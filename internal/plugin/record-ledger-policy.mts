// Offline proposed next-release policy. A hash compares bytes, never grants authority.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { formsPin, type RecordSourceV1 } from './record-view-v1.mts';

type Scope = RecordSourceV1['scope'];
type Row = RecordSourceV1['rows'][number];
export type Policy = {
  v: 1; scope: Scope; form: string; digest: string; notice: string;
  days: { unhandled: number; handled: number; spam: number };
};
export type Release = { status: 'draft' | 'active'; policy: Policy; approval: string };
export type Original = {
  receipt: string; policyDigest: string; notice: string; received: number;
  deadline: number; initial: 'new' | 'spam';
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Receipt policy unavailable.');
}
function keys(value: object, names: string) {
  check(Object.keys(value).sort().join(' ') === names && Object.keys(value).every(k => !k.includes(' ')));
}
export function policyDigest(policy: Policy) {
  keys(policy, 'days digest form notice scope v');
  keys(policy.days, 'handled spam unhandled');
  keys(policy.scope, 'candidate database generation pin plugin revision site stage');
  const { site, stage, database, generation, plugin, pin, revision, candidate } = policy.scope;
  const { unhandled, handled, spam } = policy.days;
  check(policy.v === 1 && pin === formsPin && plugin === 'forms' && typeof policy.notice === 'string' &&
    policy.notice.length <= 2000 && /[^\p{Z}\p{Cc}\p{Cf}]/u.test(policy.notice) &&
    !/[\0\p{Cs}]/u.test(policy.notice));
  for (const [n, max] of [[unhandled,730],[handled,365],[spam,30]] as const)
    check(Number.isSafeInteger(n) && n > 0 && n <= max);
  return createHash('sha256').update(JSON.stringify([1,site,stage,database,generation,plugin,pin,revision,
    candidate,policy.form,policy.digest,policy.notice,unhandled,handled,spam])).digest('hex');
}
// Called only with the original host-verified admission scope and submitted schema.
// Proposal uses elapsed 24-hour days solely for the initial synthetic deadline.
export function freezeReceipt(scope: Scope, row: Row, receipt: string, release: Release): Original {
  const { policy, approval } = release;
  check(release.status === 'active' && isDeepStrictEqual(policy.scope, scope) &&
    policy.form === row.form && policy.digest === row.digest && approval === policyDigest(policy));
  check(typeof receipt === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(receipt));
  check(row.version === 1 && !row.history.length && (row.state === 'new' || row.state === 'spam'));
  const deadline = row.received + policy.days[row.state === 'spam' ? 'spam' : 'unhandled'] * 86400000;
  check(Number.isSafeInteger(row.received) && row.received > 0 && Number.isSafeInteger(deadline));
  return Object.freeze({ receipt, policyDigest: approval, notice: policy.notice, received: row.received,
    deadline, initial: row.state });
}
