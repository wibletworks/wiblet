import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { personalId, validPersonalRequest, validPersonalScope, type PersonalScope as Scope, type PersonalRequest } from './personal-plan.ts';

type Action = 'request' | 'status' | 'approve' | 'revoke';
export interface PersonalGrant {
  scope: Scope;
  operation: 'personal.request' | 'personal.status';
}
export interface Registration {
  scope: Scope;
  owner: string;
  ownerKey: KeyObject;
  developerKey: KeyObject;
  deviceKey: KeyObject;
  deadline: number;
}
export interface Proposal {
  format: 1;
  request: PersonalRequest;
  owner: string;
  ownerSha256: string;
  developerSha256: string;
  expiresAt: number;
}
type State = 'pending' | 'approved' | 'revoked';
export type ReviewResult = { format: 1; canPair: false } & (
  | { ok: true; receipt: string; state: State; expiresAt: number }
  | { ok: false; error: 'invalid' | 'denied' | 'expired' | 'conflict' }
);

export function fingerprint(key: KeyObject): string {
  return createHash('sha256').update(key.export({ format: 'der', type: 'spki' })).digest('hex');
}

const bytes = (action: Action, proposal: Proposal) =>
  Buffer.from('wiblet personal review v1\n' + canonical({ action, proposal }));

/** Developer and device jointly sign requests and status. The owner signs a decision alone. */
export function reviewWire(action: Action, proposal: Proposal, actor: KeyObject, device?: KeyObject): string {
  const message = bytes(action, proposal);
  return canonical({ action, proposal, signature: sign(null, message, actor).toString('base64url'),
    deviceSignature: device ? sign(null, message, device).toString('base64url') : null });
}

function authentic(key: KeyObject, message: Buffer, signature: unknown): boolean {
  if (typeof signature !== 'string' || signature.length !== 86) return false;
  const decoded = Buffer.from(signature, 'base64url');
  return decoded.toString('base64url') === signature && verify(null, message, key, decoded);
}

export function scopeOf({ buildSha256, privateBridgeOrigin, ...scope }: PersonalRequest): Scope { return scope; }
const target = (scope: Scope) => canonical([scope.installation, scope.site, scope.environment]);
type Entry = { registration: Registration; receipt?: string; state: State; disabled: boolean };
const fail = (error: 'invalid' | 'denied' | 'expired' | 'conflict'): ReviewResult =>
  ({ format: 1, canPair: false, ok: false, error });

/** Trusted host owns register/disable. Keep the human and agent entrypoints separate. No network or disk. */
export function personalRegistry(clock = Date.now) {
  const entries = new Map<string, Entry>();
  let latest = 0;
  function observeTime() {
    // The trusted clock may synchronously advance the registry. Read the floor after it returns.
    const sample = clock();
    if (!Number.isSafeInteger(sample) || sample < 0) throw new Error('Invalid personal clock');
    latest = Math.max(latest, sample);
    return latest;
  }

  function register(binding: Registration) {
    const { scope, owner, ownerKey, developerKey, deviceKey, deadline } = binding;
    const now = observeTime();
    const prior = entries.get(target(scope));
    const keys = [ownerKey, developerKey, deviceKey];
    if (!validPersonalScope(scope)
      || !personalId(owner) || owner === scope.developer || !Number.isSafeInteger(deadline) || deadline <= now
      || keys.some(key => key.type !== 'public' || key.asymmetricKeyType !== 'ed25519')
      || new Set(keys.map(fingerprint)).size !== 3 || fingerprint(deviceKey) !== scope.deviceSha256
      || (prior && scope.epoch <= prior.registration.scope.epoch)) throw new Error('Invalid personal registration');
    entries.set(target(scope), { registration: { ...binding, scope: { ...scope } }, disabled: false, state: 'pending' });
  }

  function disable(scope: Scope) {
    const entry = entries.get(target(scope));
    if (entry && canonical(entry.registration.scope) === canonical(scope)) entry.disabled = true;
  }

  function submit(wire: string, grant: PersonalGrant | null = null): ReviewResult {
    try {
      if (typeof wire !== 'string' || wire.length > 8192) return fail('invalid');
      const { action, proposal, signature, deviceSignature } = JSON.parse(wire);
      // Rebuild both envelopes. Exact equality rejects extra fields, duplicate keys and alternate encodings.
      const { format, request, owner, ownerSha256, developerSha256, expiresAt } = proposal;
      if (format !== 1 || !validPersonalRequest(request) || !Number.isSafeInteger(expiresAt)
        || !['request', 'status', 'approve', 'revoke'].includes(action)
        || typeof signature !== 'string' || !(deviceSignature === null || typeof deviceSignature === 'string')
        || wire !== canonical({ action, proposal: { format, request, owner, ownerSha256, developerSha256, expiresAt },
          signature, deviceSignature })) return fail('invalid');
      if (grant !== null && ((action !== 'request' && action !== 'status')
        || grant.operation !== 'personal.' + action || canonical(grant.scope) !== canonical(scopeOf(request)))) return fail('denied');
      const entry = entries.get(target(request));
      if (!entry || entry.disabled) return fail('denied');
      const current = entry.registration;
      if (canonical(scopeOf(request)) !== canonical(current.scope) || owner !== current.owner
        || ownerSha256 !== fingerprint(current.ownerKey) || developerSha256 !== fingerprint(current.developerKey)
        || expiresAt > current.deadline) return fail('denied');
      const message = bytes(action, proposal);
      const decision = action === 'approve' || action === 'revoke';
      if (decision ? deviceSignature !== null || !authentic(current.ownerKey, message, signature)
        : !authentic(current.developerKey, message, signature) || !authentic(current.deviceKey, message, deviceSignature)) {
        return fail('denied');
      }
      if (observeTime() >= expiresAt) return fail('expired');
      if (entry.disabled || entries.get(target(request)) !== entry) return fail('denied');

      const receipt = sha256(canonical(proposal));
      if (!entry.receipt && action === 'request') entry.receipt = receipt;
      if (entry.receipt !== receipt) return fail('conflict');
      if (action === 'revoke') entry.state = 'revoked';
      if (action === 'approve') {
        if (entry.state === 'revoked') return fail('denied');
        entry.state = 'approved';
      }
      return { format: 1, ok: true, canPair: false, state: entry.state, receipt, expiresAt };
    } catch { return fail('invalid'); }
  }
  // A transport must supply a trusted, current grant, never one taken from the signed input.
  function agent(wire: string, grant?: PersonalGrant): ReviewResult {
    return grant ? submit(wire, grant) : fail('denied');
  }
  return { register, disable, human: (wire: string) => submit(wire), agent };
}
