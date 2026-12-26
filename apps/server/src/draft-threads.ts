// Discussions on the fields of a Main draft, for a signed-in person: the policy they are held under, how they are found, and
// the one request. Nothing here installs a table or an address: mcp/field-threads.md has what the server adds for that.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { sessionHost } from './database.ts';
import { actions, threadContext, threadPlace, threadStream, threadTable, type Action, type Anchor, type Route } from './field-threads.ts';
import type { Session } from './identity.ts';
import { sessionThreads, type Held } from './session-threads.ts';

/** What the server itself knows of where this draft goes. The site is the installed one, asked in each transaction. */
export type Place = Readonly<Pick<Route, 'installation' | 'stage' | 'destination'>>;
export interface Listed {
  fieldId: string; threadId: string; epoch: string; revision: number; version: number; /** Null once it was erased. */ text: string | null; at: string;
  resolved: boolean; /** The draft was saved since this was opened. */ detached: boolean;
  /** The field itself holds something else now than when this was opened. */ changed: boolean;
  assignee: { id: string; name: string | null } | null;
}
/** The newest of the open ones come first, then the resolved. More than this aren’t listed. */
const MOST = 200;
const DRAFT = /^[A-Za-z0-9_-]{1,100}$/;

const sql = readFileSync(new URL('field-threads.sql', import.meta.url), 'utf8');
/** For the migration owner only, after setUp. Safe to repeat. */
export async function setUpThreads(admin: Pool): Promise<void> {
  await admin.query(`${threadTable('drafts')};${sql}`);
}

const epochOf = (made: unknown) => createHash('sha256').update(JSON.stringify(['field-epoch-v1', made])).digest('hex');
/** The fields of this draft that this actor can read now, each with its epoch. */
async function fieldsOf(value: Value, site: string, draft: string, actor: string): Promise<Map<string, string>> {
  const said = await value('SELECT drafts.thread_fields($1, $2, $3)', [site, draft, actor]);
  return new Map(Object.entries(JSON.parse(said ?? '{}') as Record<string, unknown>).map(([id, made]) => [id, epochOf(made)]));
}

/**
 * Whoever can read a field now can discuss it. An agent’s issuer decides separately which of the six operations it has.
 * Call in a READ COMMITTED transaction that holds the actor and, for people, PEOPLE_TURN. This one holds the site’s structure as well,
 * so no field is put away before the end.
 */
export async function holdField(value: Value, place: Place, actor: string, { draftId, fieldId }: Pick<Anchor, 'draftId' | 'fieldId'>): Promise<Held | null> {
  const site = await value('SELECT installation.site()', []);
  if (!site || !DRAFT.test(draftId)) return null;
  await value('SELECT drafts.hold_delegation($1)', [actor]); // An agent that is being ended is ended first, or after this. Nothing for a person.
  await value('SELECT pg_advisory_xact_lock_shared(drafts.structure_turn($1))', [site]);
  const epoch = (await fieldsOf(value, site, draftId, actor)).get(fieldId);
  if (!epoch) return null;
  const { installation, stage, destination } = place;
  return { installation, site, stage, destination, workspace: 'main', draftId, fieldId, epoch,
    async permitted(action, recipient) {
      if (!actions.includes(action) || await value('SELECT installation.site()', []) !== site || (await fieldsOf(value, site, draftId, actor)).get(fieldId) !== epoch) return false;
      return recipient === undefined || action === 'assign' && (await people(value, site, draftId, fieldId, actor)).some(p => p.id === recipient);
    } };
}
const people = async (value: Value, site: string, draft: string, field: string, actor: string) =>
  JSON.parse((await value('SELECT drafts.thread_people($1, $2, $3, $4)', [site, draft, field, actor]))!) as { id: string; name: string }[];

const routeOf = (place: Place, site: string): Route => ({ installation: place.installation, stage: place.stage, destination: place.destination, site, workspace: 'main' });
/** Every discussion on this draft that this actor can read now, and what opening one takes. Null where there is nothing for them. */
async function listed(value: Value, place: Place, site: string, draftId: string, actor: string) {
  const route = routeOf(place, site), fields = await fieldsOf(value, site, draftId, actor), epochs = Object.fromEntries(fields);
  if (!fields.size) return null;
  const revision = Number(await value('SELECT revision FROM drafts.load_draft($1, $2, $3)', [site, draftId, actor]));
  // Those on a field that this actor can’t see are left out before anything is counted.
  const found = JSON.parse((await value(`WITH opened AS (
      SELECT o.stream, o.recorded_at, o.payload::jsonb -> 'input' AS i FROM drafts.field_thread_events o WHERE o.place = $1 AND o.version = 1
    ), seen AS (
      SELECT o.*, l.version, l.resolved, l.assignee FROM opened o CROSS JOIN LATERAL (
        SELECT max(e.version) AS version, coalesce((array_agg(e.payload::jsonb ->> 'action' ORDER BY e.version DESC) FILTER (WHERE e.payload::jsonb ->> 'action' IN ('resolve', 'reopen')))[1] = 'resolve', false) AS resolved,
          (array_agg(e.payload::jsonb #>> '{input,assignee}' ORDER BY e.version DESC) FILTER (WHERE e.payload::jsonb ->> 'action' = 'assign'))[1] AS assignee
        FROM drafts.field_thread_events e WHERE e.stream = o.stream) l
      WHERE $2::jsonb ->> (o.i ->> 'fieldId') = o.i ->> 'epoch' ORDER BY l.resolved, o.recorded_at DESC, o.stream LIMIT ${MOST + 1}
    ), now AS (SELECT d.body FROM drafts.load_draft($3, $4, $5) d)
    SELECT coalesce(json_agg(json_build_object('fieldId', s.i -> 'fieldId', 'threadId', s.i -> 'threadId', 'epoch', s.i -> 'epoch', 'revision', s.i -> 'revision', 'version', s.version, 'text', s.i -> 'text',
        'at', to_char(s.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'resolved', s.resolved, 'assignee', s.assignee,
        'changed', coalesce(nullif((SELECT e.body -> (s.i ->> 'fieldId') FROM drafts.edits e JOIN drafts.site_drafts m ON m.draft = e.draft WHERE m.site = $3 AND m.name = $4 AND e.revision = (s.i ->> 'revision')::bigint), 'null'), '[]')
          <> coalesce(nullif((SELECT body FROM now) -> (s.i ->> 'fieldId'), 'null'), '[]')) ORDER BY s.resolved, s.recorded_at DESC, s.stream), '[]') FROM seen s`,
    [threadPlace(route, draftId), JSON.stringify(epochs), site, draftId, actor]))!) as (Omit<Listed, 'detached' | 'assignee'> & { assignee: string | null })[];
  return { context: threadContext(route), revision, fields, more: found.length > MOST, discussions: found.slice(0, MOST).map(d => ({ ...d, detached: d.revision !== revision })) };
}

/** What an agent gets of a discussion before it reads it: only the beginning of the first comment, and nobody’s name or ID. */
const BEGINNING = 280;
export type DraftListing = Readonly<Route & { draftId: string; actor: string; /** The draft still has a field for this agent. */ permitted(): Promise<boolean>; list(): Promise<AgentListing> }>;
export type AgentListing = { status: 'denied' } | { status: 'ok'; context: string; revision: number; more: boolean; fields: { [id: string]: { epoch: string } };
  discussions: { fieldId: string; threadId: string; epoch: string; revision: number; version: number; /** Null once it was erased. */ beginning: string | null; at: string; resolved: boolean; detached: boolean; changed: boolean; assigned: boolean }[] };
/**
 * As holdField, for finding the discussions on one draft. Call it in the transaction that holds the agent’s issuer. The list has what a
 * person with the same fields would find, and a field that this agent loses meanwhile ends it.
 */
export async function holdDraft(value: Value, place: Place, actor: string, draftId: string): Promise<DraftListing | null> {
  const site = await value('SELECT installation.site()', []);
  if (!site || !DRAFT.test(draftId)) return null;
  await value('SELECT drafts.hold_delegation($1)', [actor]);
  await value('SELECT pg_advisory_xact_lock_shared(drafts.structure_turn($1))', [site]);
  const permitted = async () => await value('SELECT installation.site()', []) === site && (await fieldsOf(value, site, draftId, actor)).size > 0;
  if (!await permitted()) return null;
  return { ...routeOf(place, site), draftId, actor, permitted, async list() {
    const said = await listed(value, place, site, draftId, actor);
    if (!said) return { status: 'denied' };
    const now = await fieldsOf(value, site, draftId, actor);
    if ([...said.fields].some(([id, epoch]) => now.get(id) !== epoch)) throw Error('Thread authority changed');
    return { status: 'ok', context: said.context, revision: said.revision, more: said.more, fields: Object.fromEntries([...said.fields].map(([id, epoch]) => [id, { epoch }])),
      discussions: said.discussions.map(({ text, assignee, ...d }) => ({ fieldId: d.fieldId, threadId: d.threadId, epoch: d.epoch, revision: d.revision, version: d.version, beginning: text === null ? null : [...text].slice(0, BEGINNING).join(''), at: d.at, resolved: d.resolved, detached: d.detached, changed: d.changed, assigned: assignee !== null })) };
  } };
}

/** For one person at a time. Sessions, fields and people are looked up again in every request. */
export function draftThreads(pool: Pool, place: Place) {
  const list = (session: Session, draftId: string) => sessionHost(pool, session).transact(async value => {
    await value("SELECT set_config('transaction_timeout', '5s', true)", []);
    const site = await value('SELECT installation.site()', []), said = site && await listed(value, place, site, draftId, session.actor);
    if (!site || !said) return { status: 'denied' } as const;
    const who: Record<string, { id: string; name: string }[]> = {};
    for (const field of said.fields.keys()) who[field] = await people(value, site, draftId, field, session.actor);
    return { status: 'ok', context: said.context, revision: said.revision, more: said.more,
      fields: Object.fromEntries([...said.fields].map(([id, epoch]) => [id, { epoch, people: who[id]! }])),
      // Someone who can’t read the field any more has no name here.
      discussions: said.discussions.map((d): Listed => ({ ...d, assignee: d.assignee === null ? null : { id: d.assignee, name: who[d.fieldId]!.find(p => p.id === d.assignee)?.name ?? null } })) } as const;
  });

  /** Who wrote each part, and when. In the transaction that read it, after its access was checked. */
  const written = async (value: Value, actor: string, held: Held, target: Anchor) => {
    const events = JSON.parse((await value(`SELECT coalesce(json_agg(json_build_object('actor', e.payload::jsonb #> '{owner,actor}', 'agent', e.payload::jsonb #>> '{owner,kind}' = 'agent', 'assignee', e.payload::jsonb #> '{input,assignee}',
      'at', to_char(e.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) ORDER BY e.version), '[]') FROM drafts.field_thread_events e WHERE e.stream = $1`, [threadStream(held, target)]))!) as { actor: string; agent: boolean; assignee: string | null; at: string }[];
    const ids = [...new Set(events.flatMap(e => e.assignee ? [e.actor, e.assignee] : [e.actor]))];
    const names = JSON.parse((await value('SELECT drafts.thread_names($1, $2, $3, $4, ARRAY(SELECT jsonb_array_elements_text($5::jsonb)))', [held.site, held.draftId, held.fieldId, actor, JSON.stringify(ids)]))!) as Record<string, string>;
    return events.map(e => ({ by: names[e.actor] ?? null, agent: e.agent, at: e.at, to: e.assignee && (names[e.assignee] ?? null) }));
  };

  return {
    list,
    /** `sent` is `{ action: 'list', draftId }`, or one of the six actions with its exact `input`. */
    async answer(session: Session, sent: unknown): Promise<object> {
      const invalid = { status: 'invalid' };
      if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return invalid;
      const { action, draftId, input, ...more } = sent as Record<string, unknown>;
      if (Object.keys(more).length) return invalid;
      if (action === 'list') return input === undefined && typeof draftId === 'string' && DRAFT.test(draftId) ? list(session, draftId) : invalid;
      if (draftId !== undefined || !actions.includes(action as Action)) return invalid;
      return sessionThreads(pool, session, { hold: (value, actor, target) => holdField(value, place, actor, target), written })(action as Action, input);
    },
  };
}
