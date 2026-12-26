// Call inside the issuer/session's held READ COMMITTED transaction. A throw must roll it back.
import { createHash } from 'node:crypto';

export const actions = ['read', 'open', 'reply', 'assign', 'resolve', 'reopen'] as const;
export type Action = typeof actions[number];
export type Anchor = { context: string; draftId: string; fieldId: string; threadId: string; epoch: string; revision: number };
export type Command = Anchor & { operationId?: string; version?: number; text?: string; assignee?: string };
type Owner = { kind: 'human'; actor: string } |
  { kind: 'agent'; actor: string; sponsor: string; client: string; grant: string };
export type Route = { installation: string; site: string; stage: 'test' | 'production'; destination: string; workspace: 'main' };
export type ThreadLease = Route & {
  schema: string; owner: Owner; draftId: string; fieldId: string; epoch: string;
  // Bound to the same PostgreSQL client as the issuer and policy locks.
  query(sql: string, values: (string | number)[]): Promise<{ rows: Record<string, unknown>[] }>;
  // Check current route, principal, restricted field and action. Assignment additionally requires
  // a visible, eligible human recipient in this workspace with current thread read permission.
  permitted(action: Action, recipient?: string): Promise<boolean>;
};

const digest = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
// An optimistic precondition for the route shown to the caller. It confers no authority.
export const threadContext = (route: Route) =>
  digest(['thread-route-v1', route.installation, route.site, route.workspace, route.stage, route.destination]);
export const threadResource = (a: Pick<Anchor, 'draftId' | 'fieldId' | 'epoch'>) =>
  digest(['field-thread-v1', a.draftId, a.fieldId, a.epoch]);
// Finding the discussions on one draft is a resource of its own: it covers every field of the draft that the caller can read.
export const threadsResource = (draftId: string) => digest(['draft-threads-v1', draftId]);
const id = { type: 'string', pattern: '^[A-Za-z0-9_.:-]{1,128}$' };
const number = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
export function threadSchema(action: Action) {
  const properties = {
    context: { type: 'string', pattern: '^[a-f0-9]{64}$' }, draftId: id, fieldId: id, threadId: id, epoch: id, revision: number,
    ...(action === 'read' ? {} : { operationId: id, version: number }),
    ...(action === 'open' || action === 'reply' ? { text: { type: 'string', minLength: 1, maxLength: 4000 } } : {}),
    ...(action === 'assign' ? { assignee: id } : {}),
  };
  return { type: 'object' as const, additionalProperties: false as const, properties, required: Object.keys(properties) };
}

export function threadInput(action: Action, raw: unknown): Command | undefined {
  if (!actions.includes(action) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const keys = threadSchema(action).required, data = raw as Record<string, unknown>;
  if (Object.keys(data).length !== keys.length) return;
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    if (!Object.hasOwn(data, key)) return;
    const value = data[key];
    if (key === 'revision' || key === 'version') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return;
    } else if (key === 'context') {
      if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return;
    } else if (key === 'text') {
      if (typeof value !== 'string' || !value.trim() || value.includes('\0') || /\p{Cs}/u.test(value) || [...value].length > 4000) return;
    } else if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value)) return;
    result[key] = value;
  }
  return Object.freeze(result) as Command;
}

function schema(name: string) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw Error('Invalid application schema');
  return '"' + name + '"';
}

// Migration owner only. The application role needs SELECT and INSERT, never UPDATE or DELETE.
// `place` is the same for every discussion on one draft of one route, so they can be found without a field or thread ID.
export function threadTable(name: string) {
  return `CREATE TABLE IF NOT EXISTS ${schema(name)}.field_thread_events (
    place text NOT NULL, stream text NOT NULL, version integer NOT NULL CHECK (version BETWEEN 1 AND 256),
    receipt text NOT NULL UNIQUE, payload text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (stream, version))`;
}
export const threadPlace = (route: Route, draftId: string) => digest(['field-threads-of-v1', threadContext(route), draftId]);
export const threadStream = (route: Route, a: Pick<Anchor, 'draftId' | 'fieldId' | 'epoch' | 'threadId'>) => {
  const { installation, site, stage, destination, workspace } = route;
  return digest([{ installation, site, stage, destination, workspace }, threadResource(a), a.threadId]);
};

const denied = { status: 'denied' } as const;
type Event = { route: Route; owner: Owner; action: Action; input: Command };
const author = (o: Owner) => o.kind === 'human' ? [o.kind, o.actor] : [o.kind, o.actor, o.sponsor, o.client, o.grant];

export async function threadRevision(tx: ThreadLease, actor: string) {
  const result = await tx.query(`SELECT revision FROM ${schema(tx.schema)}.load_draft($1,$2,$3) WHERE body ? $4`,
    [tx.site, tx.draftId, actor, tx.fieldId]);
  const raw = result.rows[0]?.revision;
  if (result.rows.length !== 1 || typeof raw !== 'number' && !(typeof raw === 'string' && /^\d+$/.test(raw))) return;
  const revision = Number(raw);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : undefined;
}

// A discussion goes on after the draft is saved, in the same field epoch and on its first revision. Never return the draft itself.
export async function fieldThread(tx: ThreadLease, action: Action, raw: unknown) {
  const input = threadInput(action, raw);
  if (!input) return { status: 'invalid' } as const;
  const { installation, site, stage, destination, workspace, draftId, fieldId, epoch } = tx;
  const owner = { ...tx.owner };
  const route = { installation, site, stage, destination, workspace };
  if (threadContext(route) !== input.context || workspace !== 'main' || !['test', 'production'].includes(stage) || input.draftId !== draftId ||
      input.fieldId !== fieldId || input.epoch !== epoch || ![installation, site, destination, ...author(owner)].every(x => typeof x === 'string' && !!x.trim())) return denied;
  const db = schema(tx.schema);
  const current = () => tx.installation === installation && tx.site === site && tx.workspace === workspace &&
    tx.stage === stage && tx.destination === destination && tx.draftId === draftId && tx.fieldId === fieldId &&
    tx.epoch === epoch && digest(author(tx.owner)) === digest(author(owner));
  const permitted = async () => current() && await tx.permitted(action, input.assignee) === true && current();
  if (!await permitted()) return denied;
  // Use the same row as save_edit. Read the revision in a NEW statement after waiting for the lock.
  const lock = await tx.query(`SELECT d.id FROM ${db}.drafts d JOIN ${db}.site_drafts s ON s.draft=d.id
    WHERE s.site=$1 AND s.name=$2 FOR UPDATE OF d`, [site, draftId]);
  if (lock.rows.length !== 1) return denied;
  const revision = await threadRevision(tx, owner.actor);
  if (revision === undefined || input.assignee && await threadRevision(tx, input.assignee) !== revision) return denied;
  const stream = threadStream(route, input);
  const table = db + '.field_thread_events';
  const history = await tx.query(`SELECT version, receipt, payload FROM ${table} WHERE stream=$1 ORDER BY version`, [stream]);
  const events = history.rows.map((row, i) => {
    if (Number(row.version) !== i + 1 || typeof row.payload !== 'string') throw Error('Incomplete thread');
    const saved = JSON.parse(row.payload) as Event;
    if (threadStream(saved.route, saved.input) !== stream ||
        saved.input.version !== i || (i === 0) !== (saved.action === 'open') ||
        digest([stream, author(saved.owner), saved.input.operationId]) !== row.receipt)
      throw Error('Invalid thread event');
    return saved;
  });
  const anchor = events[0]?.input.revision;
  const resolved = events.findLast(e => e.action === 'resolve' || e.action === 'reopen')?.action === 'resolve';
  const event: Event = { route, owner, action, input };
  const receipt = digest([stream, author(owner), input.operationId]);
  const apply = async () => {
    if (anchor !== undefined && anchor !== input.revision) return { status: 'stale' } as const;
    if (action === 'read') {
      if (!events.length) return { status: 'missing' } as const;
      const assignee = events.findLast(e => e.action === 'assign')?.input.assignee;
      return { status: 'ok', version: events.length, resolved, detached: revision !== anchor,
        assigned: !!assignee, assignedToMe: owner.kind === 'human' && assignee === owner.actor,
        events: events.map(e => ({ action: e.action, mine: digest(author(e.owner)) === digest(author(owner)), text: e.input.text ?? null })) } as const;
    }
    const prior = history.rows.findIndex(row => row.receipt === receipt);
    if (prior >= 0) return JSON.stringify(events[prior]!.input) === JSON.stringify(input) && events[prior]!.action === action
      ? { status: 'saved', version: prior + 1 } as const : { status: 'mismatch' } as const;
    // Only opening needs the draft as it is. Later events keep the first revision as their anchor, checked above.
    if (action === 'open' && revision !== input.revision || events.length !== input.version) return { status: 'stale' } as const;
    if ((action === 'open') !== !events.length || (action === 'reopen') !== resolved || events.length >= 256)
      return { status: 'conflict' } as const;
    const version = events.length + 1;
    await tx.query(`INSERT INTO ${table} (place,stream,version,receipt,payload) VALUES ($1,$2,$3,$4,$5)`,
      [threadPlace(route, draftId), stream, version, receipt, JSON.stringify(event)]);
    return { status: 'saved', version } as const;
  };
  const result = await apply();
  if (await threadRevision(tx, owner.actor) !== revision || input.assignee && await threadRevision(tx, input.assignee) !== revision || !await permitted())
    throw Error('Thread authority changed');
  return result;
}
