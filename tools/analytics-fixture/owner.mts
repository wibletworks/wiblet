// Test-only host. Authority records and verification keys are host-owned.
// No signing, issuer discovery or transport credentials in the package.
import { verify, type KeyObject } from 'node:crypto';
import { mount, type Principal, type Registration, type Resolve } from './mount.mts';
import type { Ticket } from './store.mts';

type Role = 'registration' | 'actor' | 'sponsor' | 'consent';
type Proof = { serial: string; expires: number; signature: string };
type Owner = {
  keys: Record<Role, KeyObject>;
  // Read the current decision in the same SQLite transaction. Retired serials
  // must never be restored, including after restart.
  read(role: Role, event?: string): (Proof & { epoch?: string; data?: 'all' | 'own' }) | null;
  now(): number;
};
export function decision(role: Role, scope: Registration, value: unknown, proof: Pick<Proof, 'serial' | 'expires'>) {
  return Buffer.from(JSON.stringify(['analytics-synthetic-v1', role, scope, value, proof.serial, proof.expires]));
}

export function signedFixture(origin: Parameters<typeof mount>[0], registration: Registration,
  collector: Ticket, owner: Owner, registrationSerial: string) {
  const review = structuredClone(registration);
  const service = structuredClone(collector);
  const keys = { ...owner.keys };
  const clock = () => owner.now();
  const off = mount(origin);
  if (review.scope.stage !== 'test') return off;
  function valid(role: Role, value: unknown, proof: Proof | null, serial: string) {
    const key = keys[role];
    const now = clock();
    return origin.db.isTransaction && proof && proof.serial === serial && /^[a-f0-9]{32}$/.test(serial)
      && Number.isSafeInteger(now) && now >= 0 && Number.isSafeInteger(proof.expires) && proof.expires > now
      && key.type === 'public' && key.asymmetricKeyType === 'ed25519'
      && /^[A-Za-z0-9_-]{86}$/.test(proof.signature)
      && verify(null, decision(role, review, value, proof), key, Buffer.from(proof.signature, 'base64url'));
  }
  const host = mount(origin, {
    reviewed: review, collector: service,
    current: () => valid('registration', service, owner.read('registration'), registrationSerial) ? review : null,
    consent(event, kind) {
      const proof = owner.read('consent', event);
      if (!proof?.epoch || !valid('consent', [registrationSerial, kind, event, proof.epoch], proof, proof.serial)) return null;
      return proof.epoch;
    },
  }, clock);
  function connect(principal: Principal, resolve: Resolve) {
    const p = structuredClone(principal);
    // Shared counts and settings have no row-level ownership projection.
    function permits(role: 'actor' | 'sponsor') {
      const proof = owner.read(role);
      return proof?.data === 'all' && valid(role, [registrationSerial, p, proof.data], proof, p.approved.grantId);
    }
    const client = host.connect(p, (scope, now) => {
      const visible = resolve(scope, now);
      return permits('actor') && permits('sponsor') ? visible : null;
    });
    if (!client) return null;
    // Only the trusted application supplies the sink. It must synchronously
    // accept the final bytes while the lock is held, without re-entering.
    function emit(bytes: string | undefined, sink: (bytes: string) => boolean) {
      return bytes !== undefined && client!.handoff(() => sink(bytes));
    }
    return Object.freeze({
      async api(request: Request, sink: (bytes: string) => boolean) {
        const response = await client.api(request);
        const bytes = await response.text();
        return emit(bytes, sink);
      },
      cli: (line: string, sink: (bytes: string) => boolean) => emit(client.cli(line), sink),
      mcp: (line: string, sink: (bytes: string) => boolean) => emit(client.mcp(line), sink),
      admin: (request: Parameters<typeof client.admin>[0], sink: (bytes: string) => boolean) =>
        emit(JSON.stringify(client.admin(request)), sink),
    });
  }
  return { intake: host.intake, served: host.served, next: host.next, connect };
}
