import { Client } from 'pg';
import { ageOf, type Clock, type Instant } from './clock.ts';
import { advance, restoreJob, schedule, tick, type Job } from './jobs.ts';

type Address = { host: string; port: number; database: string; user: string; password: string };
type Scope = Pick<Job, 'stage' | 'name'> & { epoch: number };
type Definition = Pick<Job, 'key' | 'kind'> & { request: string; scheduled: number };
type Command =
  | (Definition & { role: 'worker'; action: 'enqueue' })
  | (Definition & { role: 'restore'; action: 'restore'; original: Job })
  | ({ key: string; revision: number } & (
    | { role: 'worker'; action: 'tick' | 'failedBeforeSend' | 'localDone' | 'confirmed' | 'uncertain' }
    | { role: 'worker'; action: 'recordSend'; policy: number; request: string }
    | { role: 'owner'; action: 'ownerConfirmed' | 'ownerVerifiedAbsent'; fenced: true }
  ));

function time(clock: Clock): Instant {
  const { wall, up, boot } = clock();
  if (!Number.isSafeInteger(wall) || wall < 0 || !Number.isSafeInteger(up) || up < 0 ||
      typeof boot !== 'string' || !boot || boot.length > 128) throw new Error('Invalid worker clock');
  return { wall, up, boot };
}

// SQL constraints enforce the state-specific columns. Keep bigint conversions inside their checked range.
function decode(scope: Scope, row: Record<string, string>): Job {
  const { key, kind, state, revision, tries, due, wall, up, boot } = row;
  const common = { stage: scope.stage, name: scope.name, key: key!, kind: kind as Job['kind'], revision: Number(revision), tries: Number(tries) };
  switch (state) {
    case 'waiting': return { ...common, state, due: Number(due) };
    case 'claimed': case 'sending': return { ...common, state, since: { wall: Number(wall), up: Number(up), boot: boot! } };
    case 'done': case 'stopped': case 'unknown': return { ...common, state };
    default: throw new Error('Invalid job state');
  }
}

async function insert(db: Client, scope: Scope, command: Extract<Command, Definition>, restoredFrom: string | null) {
  const { key, kind, scheduled, request } = command;
  if (typeof request !== 'string' || !request || Buffer.byteLength(request) > 65536 ||
      Buffer.from(request).toString() !== request) throw new Error('Invalid job request');
  let job = schedule(scope, key, kind, scheduled);
  if (command.action === 'restore') {
    const old = command.original;
    if (command.role !== 'restore' || !restoredFrom || old.key !== key || old.kind !== kind ||
        !Number.isSafeInteger(old.revision) || old.revision < 1) throw new Error('Invalid restored job');
    job = restoreJob({ stage: scope.stage, name: restoredFrom }, scope, old);
  } else if (command.role !== 'worker' || restoredFrom) throw new Error('Enqueue disabled');
  const result = await db.query(`INSERT INTO job_trial.jobs(key,kind,request,scheduled,revision,tries,state,due)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
  [key, kind, request, scheduled, job.revision, job.tries, job.state, job.state === 'waiting' ? job.due : null]);
  if (result.rowCount === 1) return job;
  if (command.action === 'restore') throw new Error('Duplicate restored job');
  const same = await db.query('SELECT FROM job_trial.jobs WHERE key=$1 AND kind=$2 AND request=$3 AND scheduled=$4',
    [key, kind, request, scheduled]);
  if (!same.rowCount) throw new Error('Conflicting job key');
  return null;
}

async function lockedSource(db: Client, scope: Scope) {
  const binding = await db.query(`SELECT restored_from FROM job_trial.binding JOIN live.bridge USING (stage,name)
    WHERE stage=$1 AND name=$2 AND epoch=$3 FOR SHARE`, [scope.stage, scope.name, scope.epoch]);
  if (binding.rowCount !== 1) throw new Error('Job identity or epoch mismatch');
  return binding.rows[0].restored_from as string | null;
}

/** Only inside the caller's transaction. A fresh external effect cannot adopt an existing job. */
export async function enqueueExternalIn(db: Client, scope: Scope, definition: Omit<Definition, 'kind'>) {
  const { key, request, scheduled } = definition;
  if (!Number.isSafeInteger(scope.epoch) || scope.epoch < 1 || typeof key !== 'string' ||
      Buffer.from(key).toString() !== key) throw new Error('Invalid job identity');
  const restored = await lockedSource(db, scope);
  const job = await insert(db, scope, { key, request, scheduled, kind: 'external', role: 'worker', action: 'enqueue' }, restored);
  if (!job) throw new Error('Existing job cannot be adopted');
}

async function apply(db: Client, scope: Scope, command: Command, clock: Clock) {
  const restoredFrom = await lockedSource(db, scope);
  const { action, key } = command;
  if (action === 'enqueue' || action === 'restore') return insert(db, scope, command, restoredFrom);
  if (restoredFrom) throw new Error('Restored queue is closed');
  if (action === 'ownerConfirmed' || action === 'ownerVerifiedAbsent') {
    if (command.role !== 'owner' || command.fenced !== true) throw new Error('Owner resolution refused');
  } else if (command.role !== 'worker') throw new Error('Worker required');

  const { rows: [row] } = await db.query('SELECT * FROM job_trial.jobs WHERE key=$1 FOR UPDATE', [key]);
  if (!row || Number(row.revision) !== command.revision) return null;
  const current = decode(scope, row);
  let policy;
  if (action === 'recordSend') {
    if (!Number.isSafeInteger(command.policy) || row.request !== command.request) throw new Error('Wrong send intent');
    const result = await db.query('SELECT wall,up,boot,fresh FROM live.policy WHERE number=$1 FOR SHARE', [command.policy]);
    policy = result.rows[0];
    if (!policy) throw new Error('Missing current policy');
  }
  const now = time(clock);
  const next = action === 'tick' ? tick(scope, [current], now)[0] : advance(current, current, action, now);
  if (!next || next === current) return null;
  const since = 'since' in next ? next.since : null;
  const result = await db.query(`UPDATE job_trial.jobs SET revision=$3, tries=$4, state=$5, due=$6, wall=$7, up=$8, boot=$9
    WHERE key=$1 AND revision=$2`, [key, current.revision, next.revision, next.tries, next.state,
    'due' in next ? next.due : null, since?.wall, since?.up, since?.boot]);
  if (result.rowCount !== 1) throw new Error('Lost job revision');

  // An expired claim can instead produce a waiting or stopped row. Never infer intent from a successful update.
  if (next.state === 'sending') {
    if (action !== 'recordSend' || current.state !== 'claimed' || !policy) throw new Error('Unexpected send transition');
    const intent = await db.query('INSERT INTO job_trial.intents(key,revision,epoch,policy) VALUES ($1,$2,$3,$4)',
      [key, next.revision, scope.epoch, command.policy]);
    if (intent.rowCount !== 1) throw new Error('Missing send intent');
    const check = time(clock);
    const published = time(() => ({ wall: Number(policy.wall), up: Number(policy.up), boot: policy.boot }));
    if (ageOf(published, check) >= policy.fresh * 1000 || tick(scope, [next], check, false)[0] !== next) {
      throw new Error('Expired policy or claim');
    }
  }
  return next;
}

/** Trusted rehearsal commands only. A committed row is a receipt, never permission to dispatch. */
export async function storeJob(address: Address, source: Scope, input: Command, clock: Clock): Promise<Job | null> {
  const scope = { ...source }, command = structuredClone(input);
  if (typeof command.key !== 'string' || !command.key || command.key.length > 128 ||
      Buffer.from(command.key).toString() !== command.key) throw new Error('Invalid job key');
  if (!Number.isSafeInteger(scope.epoch) || scope.epoch < 1) throw new Error('Invalid epoch');
  const db = new Client({ ...address, connectionTimeoutMillis: 3000,
    options: '-c lock_timeout=2s -c statement_timeout=5s -c idle_in_transaction_session_timeout=5s' });
  db.on('error', () => {});
  try {
    await db.connect();
    await db.query('BEGIN');
    const changed = await apply(db, scope, command, clock);
    if ((await db.query('COMMIT')).command !== 'COMMIT') throw new Error('Job commit failed');
    return changed;
  } finally {
    // A dedicated connection rolls back on disconnect, including after a failed clock or policy check.
    await db.end().catch(() => {});
  }
}
