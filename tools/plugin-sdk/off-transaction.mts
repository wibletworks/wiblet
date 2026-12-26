import { verify, type KeyObject } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { requestAcquisition, type Host, type Inputs, type Repository } from './acquisition.mts';

type Job = { id: string; request: string; issued: number; expires: number; state: 'pending-owner' };
export type Locked = {
  input: Inputs; repositories: ReadonlyMap<string, Repository>; job: Job;
  owner: { id: string; current: true; publicKey: KeyObject }; now: () => number;
};
type Write = {
  job: string; request: string; scope: Inputs['scope']; nextGeneration: number; expires: number;
  additions: { record: Inputs['inventory'][number]; files: Map<string, Buffer> }[];
};
// Host owns the current job and stage inventory lock, transaction rollback,
// final expiry check and single publication of additions + generation + spent job.
export type OffTransaction = (prepare: (locked: Locked) => Write) => 'committed';
function check(value: unknown): asserts value {
  if (!value) throw Error('Inactive acquisition refused.');
}

function fresh(job: Job, now: number) {
  check(job.state === 'pending-owner' && Number.isSafeInteger(now) && Number.isSafeInteger(job.issued) &&
    Number.isSafeInteger(job.expires) && job.issued >= 0 && job.issued <= now &&
    job.expires > now && job.expires - job.issued <= 900);
}

/** Private host review and domain-separated bytes for a human owner's signature. */
export function ownerReview(host: Host, locked: Locked) {
  const { job, input, owner, repositories } = locked;
  fresh(job, locked.now());
  check(typeof job.id === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(job.id) &&
    owner.current === true && typeof owner.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(owner.id) &&
    owner.publicKey.type === 'public' && owner.publicKey.asymmetricKeyType === 'ed25519');
  const request = requestAcquisition(host, input, repositories);
  check(request.status === 'pending-owner' && request.identity === job.request && request.review.packages);
  const s = input.scope;
  check(Number.isSafeInteger(s.generation + 1));
  const message = Buffer.from(JSON.stringify(['wiblet-owner-acquire-off/v2', owner.id,
    job.id, job.issued, job.expires, request.identity, request.review.digest,
    s.site, s.stage, s.database, s.epoch, s.generation]));
  return { request, message };
}

// For an asynchronous host transaction already holding the stage and job locks.
export function prepareOff(host: Host, locked: Locked, signature: string): Write {
  check(typeof signature === 'string' && /^[a-f0-9]{128}$/.test(signature));
  const { message, request } = ownerReview(host, locked);
  const { input, job, owner } = locked;
  check(verify(null, message, owner.publicKey, Buffer.from(signature, 'hex')));
  const selected = request.review.packages!;
  const additions: Write['additions'] = [];
  // The planner has already bounded all inputs. Revalidate the exact copies
  // handed to storage, including dependencies retained under the lock.
  const copies = selected.map(item => {
    const capture = input.captures.find(c => c.id === item.id && c.origin === item.origin);
    check(capture);
    const files = new Map([...capture.files].map(([path, bytes]) => [path, Buffer.from(bytes)] as const));
    if (item.action === 'acquire-off') {
      const { publisher, id, version, digest, source, sourcePin } = item;
      additions.push({ files, record: { publisher, id, version, digest, source: structuredClone(source), sourcePin, state: 'off' } });
    }
    return files;
  });
  check(additions.length && additions.length <= 32 && input.inventory.length + additions.length <= 4096);
  const verified = host.planProject(copies, input.inventory.map(({ id, publisher, version, digest }) => ({ id, publisher, version, digest }))).prepare;
  check(verified.length === selected.length && selected.every(({ publisher, id, version, digest }, i) =>
    isDeepStrictEqual(verified[i]?.pin, { publisher, id, version, digest })));
  fresh(job, locked.now());
  return { job: job.id, request: job.request, scope: structuredClone(input.scope),
    nextGeneration: input.scope.generation + 1, expires: job.expires, additions };
}

/** Synchronous, host-only contract. The caller never receives the private batch. */
export function commitOff(host: Host, transact: OffTransaction, signature: string) {
  check(typeof signature === 'string' && /^[a-f0-9]{128}$/.test(signature));
  let prepared = false, accepting = true;
  const prepare = (locked: Locked): Write => {
    check(accepting && !prepared);
    accepting = false;
    const write = prepareOff(host, locked, signature);
    prepared = true;
    return write;
  };
  try { check(transact(prepare) === 'committed' && prepared); }
  finally { accepting = false; }
}
