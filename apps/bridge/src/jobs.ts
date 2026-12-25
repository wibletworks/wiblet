import { ageOf, type Instant } from './clock.ts';
import { STAGES, type Stage } from './folder.ts';

// Pure proposals for one stage's rows. No I/O and no permission to send.
type Source = Readonly<{ stage: Stage; name: string }>;
type Target = Source & Readonly<{ key: string; revision: number }>;
type State =
  | { state: 'waiting'; due: number }
  | { state: 'claimed' | 'sending'; since: Readonly<Instant> }
  | { state: 'unknown' | 'stopped' | 'done' };
export type Job = Target & Readonly<{ tries: number; kind: 'local' | 'external' }> & Readonly<State>;
type Action = 'localDone' | 'failedBeforeSend' | 'recordSend' | 'confirmed' | 'uncertain'
  | 'ownerConfirmed' | 'ownerVerifiedAbsent';

const lease = 30_000, attempts = 10;
export const timerBatch = 32;

function checkSource(source: Source) {
  if (!STAGES.includes(source.stage) || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(source.name)) {
    throw new Error('Invalid job source');
  }
}

function checkTime(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid job time');
}

function checkClock(now: Instant) {
  checkTime(now.wall);
  checkTime(now.up);
}

function match(source: Source, job: Job) {
  checkSource(source);
  if (source.stage !== job.stage || source.name !== job.name) throw new Error('Wrong stage or database for job');
}

export function schedule({ stage, name }: Source, key: string, kind: Job['kind'], due: number): Job {
  checkSource({ stage, name });
  checkTime(due);
  if (!key || key.length > 128 || !['local', 'external'].includes(kind)) throw new Error('Invalid job');
  return { stage, name, key, kind, revision: 1, tries: 0, state: 'waiting', due };
}

function change({ stage, name, key, kind, revision, tries }: Job, state: State): Job {
  if (!Number.isSafeInteger(revision + 1)) throw new Error('Job revision exhausted');
  return { stage, name, key, kind, revision: revision + 1, tries: tries + Number(state.state === 'claimed'), ...state };
}

function retry(job: Job, now: Instant): Job {
  if (job.tries >= attempts) return change(job, { state: 'stopped' });
  const due = now.wall + Math.min(60_000, 1000 * 2 ** Math.max(0, job.tries - 1));
  checkTime(due);
  return change(job, { state: 'waiting', due });
}

function expired(job: Job, now: Instant): Job | undefined {
  if (job.state !== 'claimed' && job.state !== 'sending') return;
  if (ageOf(job.since, now) < lease) return;
  return job.state === 'sending' ? change(job, { state: 'unknown' }) : retry(job, now);
}

/** One bounded page from the stage's queue. Reap lost leases even when no new work is allowed. */
export function tick(source: Source, page: readonly Job[], now: Instant, enabled = source.stage !== 'dev'): Job[] {
  checkSource(source);
  checkClock(now);
  if (page.length > timerBatch || new Set(page.map(row => row.key)).size !== page.length) throw new Error('Invalid timer page');
  return page.map(job => {
    match(source, job);
    if (enabled === true && job.state === 'waiting' && job.due <= now.wall && job.tries < attempts) {
      return change(job, { state: 'claimed', since: { ...now } });
    }
    return expired(job, now) ?? job;
  });
}

/** Apply against the locked current row. Stale responses and duplicate requests cannot advance it twice. */
export function advance(job: Job, target: Target, action: Action, now: Instant): Job | null {
  match(target, job);
  checkClock(now);
  if (job.key !== target.key) throw new Error('Wrong job key');
  if (target.revision !== job.revision) return null;
  const lost = expired(job, now);
  if (lost) return lost;
  if (job.state === 'claimed') {
    if (action === 'failedBeforeSend') return retry(job, now);
    if (job.kind === 'local' && action === 'localDone') return change(job, { state: 'done' });
    if (job.kind === 'external' && action === 'recordSend') return change(job, { state: 'sending', since: job.since });
  }
  if (job.state === 'sending') {
    if (action === 'confirmed') return change(job, { state: 'done' });
    if (action === 'uncertain') return change(job, { state: 'unknown' });
  }
  if (job.state === 'unknown') {
    if (action === 'ownerConfirmed') return change(job, { state: 'done' });
    if (action === 'ownerVerifiedAbsent') return retry(job, now);
  }
  throw new Error('Invalid job transition');
}

/** A lost database is different from a worker restart. Even a queued operation might have happened. */
export function restoreJob(old: Source, fresh: Source, job: Job): Job {
  match(old, job);
  checkSource(fresh);
  if (old.stage !== fresh.stage || old.name === fresh.name) throw new Error('Expected a new database for the same stage');
  return change({ ...job, name: fresh.name }, { state: job.state === 'done' ? 'done' : 'unknown' });
}
