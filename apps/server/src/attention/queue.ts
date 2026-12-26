// Private operational review only. No job table writes or provider calls.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Job } from '../../../bridge/src/jobs.ts';
import type { Value, Host } from '../../../../internal/persistence/gateway.ts';
import type { Action, View, Command } from '../../../../internal/operations/attention.ts';

export type Target = {
  installation: string; workspace: string; site: string; stage: 'test';
  destination: string; resource: string;
};
export type { Action, View, Command } from '../../../../internal/operations/attention.ts';
type Phase = View['phase'];
export type Access = {
  target: Target; actor: string; sponsor: string; epoch: string;
  /** `null` only for a grant that its owner saved as never expiring, and only for an agent: `operator` and `inbox` refuse it. */
  expires: number | null;
  rights: readonly Action[];
};
type RecordEntry = {
  origin: string; identity: string; revision: number; version: number; phase: Phase; due: number;
  observed: number; at: number; action: Exclude<Action,'status'> | 'observe';
  party: string; prior: number;
};
const digest = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
/** What one request goes by there. */
export const commandOf = (request: string) => digest('command',request);
export const alias = (v: unknown): v is string => typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const integer = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
function need(ok: unknown): asserts ok { if (!ok) throw Error('Review unavailable'); }
/** What a review goes by in the table. It says nothing of where the job came from. */
export function ticketOf(t: Target) {
  need(t.stage === 'test' && alias(t.resource) && [t.installation,t.workspace,t.site,t.destination].every(
    x => typeof x === 'string' && x.length > 0 && x.length <= 256 && !/[\x00-\x1f*]/.test(x)));
  return digest(t.installation,t.workspace,t.site,t.stage,t.destination,t.resource);
}
const closed = (phase: Phase) => phase === 'confirmed' || phase === 'handled';
async function latest(value: Value, ticket: string): Promise<RecordEntry | null> {
  const raw = await value('SELECT record FROM attention_review WHERE ticket=$1 ORDER BY version DESC LIMIT 1',[ticket]);
  if (!raw) return null;
  const row: RecordEntry = JSON.parse(raw);
  need(['open','requested','acknowledged','handled','confirmed'].includes(row.phase) &&
    [row.at,row.observed,row.due,row.version,row.revision].every(integer) && row.at >= row.observed &&
    row.version > 0 && row.revision > 0 && [row.identity,row.origin].every(id => /^[a-f0-9]{64}$/.test(id)));
  return row;
}
async function append(value: Value, ticket: string, command: string, row: RecordEntry) {
  need(integer(row.version) && integer(row.due));
  const saved = await value(`INSERT INTO attention_review(ticket,version,command,due,record,origin)
    VALUES ($1,$2,$3,CAST(NULLIF($4,'') AS bigint),$5,$6) ON CONFLICT DO NOTHING RETURNING ticket`,
  [ticket,String(row.version),command,closed(row.phase) ? '' : String(row.due),JSON.stringify(row),row.origin]);
  need(saved === ticket);
}

// Trusted receipt importer only. Read a committed job and its original mapping
// together. The imported alias never comes from a tool or browser argument.
export async function observe(value: Value, target: Target, job: Job, source: {
  receipt: string; release: string; binding: string; handler: number; observed: number;
}) {
  const ticket = ticketOf(target);
  const { receipt,release,binding,handler,observed } = source;
  need(job.kind === 'external' && job.stage === target.stage && alias(job.name) && job.key && job.key.length <= 128 &&
    integer(job.revision) && job.revision > 0 && [receipt,release,binding].every(alias) &&
    integer(handler) && handler > 0 && integer(observed) && observed <= 8_639_999_998_200_000 && (job.state === 'unknown' || job.state === 'done'));
  const origin = digest(job.name,job.key);
  const identity = digest(origin,receipt,release,binding,handler);
  const row = await latest(value,ticket);
  if (row) {
    need(identity === row.identity);
    if (job.revision < row.revision) return;
    if (job.revision === row.revision) {
      need((job.state === 'done') === (row.phase === 'confirmed'));
      return;
    }
    need(row.phase !== 'confirmed' && observed >= row.observed);
  }
  // A confirmed observation arriving first is a closed watermark. An older
  // delayed timeout must never reopen the incident after a restart.
  const phase = job.state === 'done' ? 'confirmed' : 'open';
  // Another unknown cannot postpone a running deadline.
  const due = row && !closed(row.phase) ? row.due : observed + 30 * 60_000;
  await append(value,ticket,digest('observe',identity,job.revision), {
    origin, identity, revision:job.revision, version:(row?.version ?? 0)+1, phase, due, observed,
    at:Math.max(row?.at ?? 0,observed), action:'observe', party:'system', prior:row?.version ?? 0,
  });
}

export function decode(action: Action, raw: unknown): Command | null | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  if (action === 'status') return Object.keys(raw).length === 0 ? null : undefined;
  if (Object.keys(raw).sort().join(',') !== 'request,resource,version') return;
  const { version,request,resource } = raw as Command;
  if (integer(version) && version > 0 && alias(request) && alias(resource)) return { version,request,resource };
}
function choices(row: RecordEntry, rights: readonly Action[]) {
  const next: View['next'] = [];
  if (closed(row.phase)) return next;
  if (row.phase === 'open' && rights.includes('request')) next.push('request');
  if (row.phase !== 'acknowledged' && rights.includes('acknowledge')) next.push('acknowledge');
  if (row.phase === 'acknowledged' && rights.includes('handled')) next.push('handled');
  return next;
}
export function permitted(access: Access, action: Action, now: number) {
  need(['status','request','acknowledge','handled'].includes(action) && integer(now) &&
    (access.expires === null || integer(access.expires) && access.expires > now) && [access.actor,access.sponsor].every(id => alias(id) || typeof id === 'string' && /^[A-Za-z0-9]{32}$/.test(id)) &&
    /^[1-9][0-9]{0,18}$/.test(access.epoch) && access.rights.includes('status') && access.rights.includes(action));
}

// Host holds the current creator, actor and exact ticket grant until commit.
// A stale decision, duplicate with a different meaning or lost write rolls back.
export async function review(value: Value, access: Access, action: Action, input: unknown, now: number): Promise<View> {
  permitted(access,action,now);
  const ticket = ticketOf(access.target);
  const command = decode(action,input);
  need(command !== undefined);
  let row = await latest(value,ticket);
  need(row && now >= row.at);
  if (command && action !== 'status') {
    need(command.resource === access.target.resource);
    const id = commandOf(command.request);
    const party = digest(access.actor,access.sponsor,access.epoch);
    const replay = await value('SELECT record FROM attention_review WHERE ticket=$1 AND command=$2',[ticket,id]);
    if (replay) {
      const prior: RecordEntry = JSON.parse(replay);
      need(prior.action === action && prior.prior === command.version && prior.party === party);
    } else {
      need(command.version === row.version && choices(row,access.rights).includes(action));
      const phase = action === 'request' ? 'requested' : action === 'acknowledge' ? 'acknowledged' : 'handled';
      row = { ...row, phase, action, at:now, party, prior:row.version, version:row.version+1 };
      await append(value,ticket,id,row);
    }
  }
  return { stage:'test',resource:access.target.resource,version:row.version,phase:row.phase,
    evidence:row.phase === 'confirmed' ? 'job-confirmed' : 'unknown', delivery:'unverified',
    review:closed(row.phase) ? 'closed' : now >= row.due ? 'duty-owner' : 'operations',
    deadline:row.due,observed:row.observed,freshness:now-row.observed < 300_000 ? 'recent' : 'stale',
    next:choices(row,access.rights) };
}

// A permission read can wait across a deadline. Re-evaluate the clock after it.
export function atCommit(view: View, end: number): View {
  return { ...view, freshness:end-view.observed < 300_000 ? 'recent' : 'stale',
    review:view.review !== 'closed' && end >= view.deadline ? 'duty-owner' : view.review };
}

// A person comes with a sign-in, and a sign-in always has an end.
const signedIn = (access: Access) => need(access.expires !== null);
export type Authorize = (value: Value) => Promise<Access | null>;
export function operator(host: Host, authorize: Authorize, clock = Date.now) {
  return async (action: Action, input: unknown): Promise<View | null> => {
    try {
      return await host.transact(async value => {
        const access = structuredClone(await authorize(value));
        need(access);
        signedIn(access);
        const at = clock();
        const result = await review(value,access,action,input,at);
        need(isDeepStrictEqual(access,await authorize(value)));
        const end = clock();
        need(end >= at);
        permitted(access,action,end);
        return atCommit(result,end);
      });
    } catch { return null; }
  };
}

// The policy host supplies a bounded page of already permitted resource aliases.
// Hidden records cannot affect a page boundary, aggregate or escalation count.
export function inbox(host: Host, page: (value: Value) => Promise<readonly Access[]>, clock = Date.now) {
  return async () => {
    try {
      return await host.transact(async value => {
        const grants = structuredClone(await page(value));
        need(grants.length <= 32);
        const at = clock(), seen = new Set<string>(), items: View[] = [];
        for (const access of grants) {
          const first = grants[0]!;
          need(access.actor === first.actor && access.sponsor === first.sponsor &&
            isDeepStrictEqual({ ...access.target, resource:'' }, { ...first.target, resource:'' }));
          const ticket = ticketOf(access.target);
          need(!seen.has(ticket));
          seen.add(ticket);
          signedIn(access);
          permitted(access,'status',at);
          if (!await latest(value,ticket)) continue;
          const item = await review(value,access,'status',{},at);
          if (item.review !== 'closed') items.push(item);
        }
        need(isDeepStrictEqual(grants,await page(value)));
        const end = clock();
        need(end >= at);
        for (const grant of grants) permitted(grant,'status',end);
        return items.map(item => atCommit(item,end)).sort((a,b) => a.deadline-b.deadline || a.resource.localeCompare(b.resource));
      });
    } catch { return null; }
  };
}
