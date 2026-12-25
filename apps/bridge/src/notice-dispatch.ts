// Disconnected mock worker. No package loader, credential value, timer, transport or active registration.
import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { request, type Decision, type DispatchRequest, type Event, type Pin, type Registry } from '../../../internal/plugin/providers.mts';
import { inspectSnapshot } from '../../../internal/plugin/validate.mts';

type Source = Readonly<{ site: string; stage: 'dev' | 'test' | 'production'; database: string; epoch: number }>;
export type Outbox = Readonly<{
  source: Source; event: Event; decision: Decision; created: number; payload: string;
}>;
export type Approval = Readonly<{
  source: Source; registry: Registry; external: boolean; sender: string; office: string;
  files: ReadonlyMap<string, Uint8Array>;
}>;
type Credential = Source & Readonly<{
  provider: Pin; generation: number; secret: string; method: 'POST'; url: string; job: string;
}>;
type Result = 'accepted' | 'unknown' | 'failed' | 'quota' | 'conflict' | 'rate-held' | { waitSeconds: number };
type State = Exclude<Result, object> | 'ready' | 'claimed' | 'sending' | 'held' | 'exhausted';
type Row = { source: string; job: string; receipt: string; proof: string; created: number; updated: number;
  state: State; revision: number; attempts: number; due: number; lease: number };
type Param = string | number;
export type Statement = (sql: string, params: Param[]) => Promise<Row | undefined>;
// pg returns int8 as decimal text. Never compare a concatenated text timestamp.
function normalized(row: Row): Row {
  const times = { created: Number(row.created), updated: Number(row.updated), lease: Number(row.lease), due: Number(row.due) };
  if (!Object.values(times).every(validTime)) throw Error('Invalid dispatch time');
  return { ...row, ...times };
}

type Adapter = {
  pin: Pin;
  prepare: (selection: DispatchRequest, sender: string, office: string) => string | undefined;
  classify: (reply: unknown) => Result;
};
export type Evidence = Readonly<{ outbox: Outbox; approval: Approval }>;
export type MockHost = {
  source: Source;
  clock: () => number;
  // Read fresh host evidence, never a caller's proposed destination or a fallback provider.
  read: (job: string) => Promise<Evidence | undefined>;
  // Lock current authority and the sending ticket through synchronous initiation only.
  handoff: (job: string, initiate: (locked: Row, fresh: Evidence) => boolean) => Promise<void>;
  adapter: Adapter;
  // An opaque operation bound by the trusted host. Only a fake implementation exists.
  resolve: (ref: Credential) => Promise<((payload: string) => Promise<unknown>) | undefined>;
};

const leaseMs = 30_000, windowMs = 86_400_000;
const validTime = (t: number) => Number.isSafeInteger(t) && t >= 0 && t <= Number.MAX_SAFE_INTEGER - windowMs;
const pin = (p: Pin) => [p.publisher, p.id, p.version, p.contract, p.digest];
const identity = (s: Source) => JSON.stringify([s.site, s.stage, s.database, s.epoch]);
const samePin = (a: Pin, b: Pin) => JSON.stringify(pin(a)) === JSON.stringify(pin(b));

function fingerprint({ source, event, decision: d, created, payload }: Outbox) {
  if (d.status !== 'queued' || !validTime(created) || typeof payload !== 'string' || !payload ||
    Buffer.byteLength(payload) > 65536 || payload.includes('\0') || Buffer.from(payload).toString() !== payload ||
    source.site !== event.site || source.stage !== event.stage || !source.database ||
    !Number.isSafeInteger(source.epoch) || source.epoch < 1 || d.site !== event.site || d.stage !== event.stage ||
    d.job !== event.job || d.event !== event.event || !samePin(d.consumer, event.consumer)) return;
  return createHash('sha256').update(JSON.stringify([identity(source), event.event, event.job,
    pin(event.consumer), pin(d.provider), d.generation, d.notice.uses, d.notice.major, d.notice.purpose,
    d.notice.template, d.notice.recipient, created, payload])).digest('hex');
}

/** Only at fresh operation admission, in its transaction. Never manufacture tickets while polling. */
export async function admitDispatch(one: Statement, outbox: Outbox) {
  if (outbox.decision.status !== 'queued') return false;
  const proof = fingerprint(outbox);
  if (!proof) throw Error('Invalid queued notice');
  const row = await one(`INSERT INTO notice_dispatch(job,receipt,proof,created,updated,revision,state,attempts,due,lease,source)
    VALUES ($1,$2,$3,$4,$4,1,'ready',0,$4,0,$5) RETURNING *`,
    [outbox.event.job, outbox.event.event, proof, outbox.created, identity(outbox.source)]);
  if (!row) throw Error('Missing dispatch reservation');
  return true;
}

// Use the operation's existing client without committing or opening a second connection.
export async function reserveMockIn(client: PoolClient, outbox: Outbox) {
  if (!await admitDispatch(async (sql, args) => (await client.query(sql, args)).rows[0], outbox))
    throw Error('Missing queued decision');
}

function reviewed(host: MockHost, row: Row, fresh: Evidence | undefined) {
  if (!fresh) return;
  const { outbox, approval } = fresh;
  if (identity(host.source) !== identity(outbox.source) || identity(host.source) !== identity(approval.source) ||
      outbox.event.job !== row.job || outbox.event.event !== row.receipt || fingerprint(outbox) !== row.proof) return;
  const selected = request(approval.registry, outbox.event, approval.external, outbox.decision);
  if (!selected || !samePin(selected.provider, host.adapter.pin)) return;
  const checked = inspectSnapshot(approval.files);
  if (!checked.provider || !samePin({ ...checked, contract: 1 }, selected.provider)) return;
  const manifest = JSON.parse(new TextDecoder().decode(approval.files.get('plugin.json')));
  const offer = manifest.provides[0];
  const grant = approval.registry.ownerGrants.find(g => g.consumer.id === selected.consumer.id &&
    g.site === selected.site && g.stage === selected.stage && g.service === selected.notice.uses &&
    g.purpose === selected.notice.purpose);
  if (!grant || offer.sender !== grant.sender || offer.secret !== grant.secret) return;
  const endpoint = manifest.addresses[manifest.secrets[offer.secret].address];
  const payload = host.adapter.prepare(selected, approval.sender, approval.office);
  if (!payload || payload !== outbox.payload) return;
  const { site, stage, database, epoch } = host.source;
  const ref: Credential = Object.freeze({ site, stage, database, epoch, job: row.job, provider: selected.provider,
    generation: selected.generation, secret: offer.secret, method: endpoint.method, url: endpoint.url });
  return { ref, payload };
}

// Every worker statement is a separate confirmed commit. Revision fences expired and duplicate workers.
export async function dispatch(one: Statement, job: string, host: MockHost) {
  const first = await one('SELECT * FROM notice_dispatch WHERE job=$1 AND source=$2', [job, identity(host.source)]);
  if (!first) return 'absent';
  let row = normalized(first);
  // Keep a rollback or unavailable clock terminal even if a later sample recovers.
  let high = row.updated;
  function sample() {
    try {
      const now = host.clock();
      if (validTime(now) && now >= high) return high = now;
    } catch { /* Untrusted time cannot authorise a handoff. */ }
    high = Infinity;
    return NaN;
  }
  const expired = (now: number) => !validTime(now) || now < row.updated || now >= row.created + windowMs;
  const lost = (now: number) => expired(now) || now >= row.lease;
  async function move(state: State, now: number, due = 0) {
    const until = state === 'claimed' ? now + leaseMs : state === 'sending' ? row.lease : 0;
    const next = await one(`UPDATE notice_dispatch SET state=$1, updated=$2, due=$3, lease=$4,
      revision=revision+1, attempts=attempts+$5 WHERE job=$6 AND revision=$7 AND state=$8 AND proof=$9 AND source=$10 RETURNING *`,
      [state, validTime(now) ? Math.max(row.updated, now) : row.updated, due, until,
        Number(state === 'sending' && row.state !== 'sending'), job, row.revision, row.state, row.proof, row.source]);
    if (!next) return 'stale';
    row = normalized(next);
    return state;
  }

  let now = sample();
  if (row.state === 'sending') return lost(now) ? move('unknown', now) : 'pending';
  if (row.state !== 'ready' && row.state !== 'claimed') return row.state;
  if (expired(now)) return move('unknown', now);
  if (row.state === 'claimed' && now < row.lease) return 'pending';
  if (now < row.due) return 'waiting';
  if (await move('claimed', now) !== 'claimed') return 'stale';

  function refused() {
    const at = sample();
    return move(lost(at) ? 'unknown' : 'held', at);
  }
  let send, route;
  try {
    route = reviewed(host, row, await host.read(row.job));
    if (route) send = await host.resolve(route.ref);
  } catch { return refused(); }
  now = sample();
  if (lost(now)) return move('unknown', now);
  if (!route || !send) return move('held', now);
  if (await move('sending', now) !== 'sending') return 'stale';

  // Recheck after the reservation commit and resolution, immediately before the synchronous handoff.
  let current;
  try { current = reviewed(host, row, await host.read(row.job)); } catch { return refused(); }
  now = sample();
  if (lost(now)) return move('unknown', now);
  if (!current || current.payload !== route.payload) return move('held', now);
  // Fence a worker paused during the last authority lookup. Preserve the original deadline and attempt.
  if (await move('sending', now) !== 'sending') return 'stale';
  now = sample();
  if (lost(now)) return move('unknown', now);
  // The host owns the transaction. No await between verifying locked evidence and starting the fake.
  const start = send;
  let open = true, response: Promise<Result> | undefined;
  try {
    await host.handoff(job, (locked, fresh) => {
      if (!open) return false;
      open = false;
      const ticket = normalized(locked);
      if (ticket.state !== 'sending' || ticket.job !== job || ticket.source !== row.source ||
          ticket.receipt !== row.receipt || ticket.proof !== row.proof || ticket.revision !== row.revision ||
          ticket.lease !== row.lease || ticket.created !== row.created || ticket.updated !== row.updated ||
          ticket.attempts !== row.attempts) return false;
      const checked = reviewed(host, row, fresh);
      if (!checked || checked.payload !== current.payload || lost(sample())) return false;
      // Attach rejection handling immediately, even if the host loses its commit reply.
      response = start(checked.payload).then(host.adapter.classify).catch(() => 'unknown' as const);
      return true;
    });
  } catch { return move('unknown', sample()); }
  finally { open = false; }
  if (!response) return refused();
  let result: Result;
  try { result = await response; }
  catch { return move('unknown', sample()); }
  now = sample();
  if (lost(now)) return move('unknown', now);
  if (typeof result === 'string') return move(result, now);
  if (row.attempts >= 3) return move('exhausted', now);
  const delay = result.waitSeconds;
  if (!Number.isInteger(delay) || delay < 1 || delay > 300) return move('rate-held', now);
  const due = now + delay * 1000;
  return due >= row.created + windowMs ? move('unknown', now) : move('ready', now, due);
}
