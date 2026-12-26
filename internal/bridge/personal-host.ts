import { verify, type KeyObject } from 'node:crypto';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { checkPersonalPlan } from './personal-plan.ts';
import { fingerprint, personalRegistry, type Proposal, type Registration } from './personal-review.ts';

type Role = 'owner' | 'developer' | 'device';
type Pins = { management: string; bridge: string };
const inactive = { format: 1, active: false, canPair: false } as const;
const denied = { ...inactive, ok: false, error: 'denied' } as const;
const digest = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s) && !/^0+$/.test(s);

// Keep the private-preview decision format compatible with the installed join.
// Binding and pins come from the host, never from an endpoint in a proposal.
function manifest(proposal: Proposal, registration: Registration, binding: string, pins: Pins) {
  return { ...inactive, purpose: 'stage-private-preview', binding, receipt: sha256(canonical(proposal)),
    expiresAt: proposal.expiresAt, scope: { ...registration.scope },
    tls: { version: 'TLSv1.3', mutual: true, spkiSha256: { ...pins } } } as const;
}
type Manifest = ReturnType<typeof manifest>;
export function decisionBytes(role: Role, manifest: Manifest) {
  return Buffer.from('wiblet personal decision v1\n' + canonical({ role, manifest }));
}

function evidence(wire: string, step: 'owner' | 'developer', r: Registration, m: Manifest) {
  if (typeof wire !== 'string' || wire.length > 512) return false;
  const { signature, deviceSignature } = JSON.parse(wire);
  const exact = step === 'owner' ? { step, signature } : { step, signature, deviceSignature };
  if (canonical(exact) !== wire) return false;
  function signed(role: Role, key: KeyObject, value: unknown) {
    if (typeof value !== 'string' || value.length !== 86) return false;
    const proof = Buffer.from(value, 'base64url');
    return proof.length === 64 && proof.toString('base64url') === value && verify(null, decisionBytes(role, m), key, proof);
  }
  return step === 'owner' ? signed(step, r.ownerKey, signature)
    : signed(step, r.developerKey, signature) && signed('device', r.deviceKey, deviceSignature);
}

/** One trusted host registration for an offline rehearsal. A new epoch needs a new host.
 * No caller-supplied connection, credential, provisioning or routing operation. */
export function personalHost(registration: Registration, binding: string, pins: Pins, clock = Date.now) {
  const r = { ...registration, scope: { ...registration.scope } };
  const trusted = { ...pins };
  if (!digest(binding) || Object.keys(trusted).sort().join(',') !== 'bridge,management' ||
      !digest(trusted.management) || !digest(trusted.bridge) ||
      new Set([trusted.management, trusted.bridge, ...[r.ownerKey, r.developerKey, r.deviceKey].map(fingerprint)]).size !== 5)
    throw Error('Invalid host binding');
  let observed = 0;
  const registry = personalRegistry(() => {
    const sample = clock();
    if (Number.isSafeInteger(sample)) observed = Math.max(observed, sample);
    return sample;
  });
  registry.register(r);
  let prepared: Manifest | undefined;
  function parse(wire: string, action: string): Proposal {
    if (typeof wire !== 'string' || wire.length > 8192) throw Error('Invalid review');
    const input = JSON.parse(wire);
    if (input.action !== action) throw Error('Unexpected action');
    return input.proposal;
  }
  return {
    request(wire: string) {
      try {
        const proposal = parse(wire, 'request');
        const result = registry.human(wire);
        if (!result.ok || result.state !== 'pending') return denied;
        prepared = manifest(proposal, r, binding, trusted);
        return { ...inactive, ok: true, state: 'pending', manifest: structuredClone(prepared) } as const;
      } catch { return denied; }
    },
    approve(wire: string, proof: string) {
      try {
        parse(wire, 'approve');
        if (!prepared || !evidence(proof, 'owner', r, prepared)) return denied;
        const result = registry.human(wire);
        return result.ok && result.state === 'approved' && result.receipt === prepared.receipt
          ? { ...inactive, ok: true, state: 'owner_recorded', decision: sha256(canonical(prepared)) } as const : denied;
      } catch { return denied; }
    },
    confirm(status: string, proof: string) {
      try {
        const { request, owner, expiresAt } = parse(status, 'status');
        if (!prepared || !evidence(proof, 'developer', r, prepared)) return denied;
        // Use the registry's final time sample. No external callback follows its verdict.
        const result = registry.human(status);
        if (!result.ok || result.state !== 'approved' || result.receipt !== prepared.receipt) return denied;
        const plan = checkPersonalPlan({ format: 1, request, review: { request, owner, expiresAt, decision: 'approved' } }, observed);
        return plan.ok
          ? { ...inactive, ok: true, state: 'staged', decision: sha256(canonical(prepared)), plan } as const : denied;
      } catch { return denied; }
    },
    withdraw(wire: string) {
      try {
        parse(wire, 'revoke');
        const result = registry.human(wire);
        return result.ok && result.state === 'revoked' ? { ...result, active: false } as const : denied;
      } catch { return denied; }
    },
    disable() { registry.disable(r.scope); },
  };
}
