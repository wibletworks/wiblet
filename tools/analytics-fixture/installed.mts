// Test supervisor only. Reopen retained package bytes under the host's inventory
// lease. An OFF package never executes or grants permission to collect.
import { stat } from 'node:fs/promises';
import { isDeepStrictEqual as same } from 'node:util';
import { reopenOff, type Pin } from '../../internal/plugin/store.mts';
import { mount } from './mount.mts';
import { signedFixture } from './owner.mts';

type Inputs = Parameters<typeof signedFixture>;
type Lease = {
  management: string; stage: string;
  // Covers the exact target, source plan, receipt and installed inventory.
  current(): { pin: Pin; revision: string; scope: Inputs[1]['scope'] } | null;
};

export async function withInstalledOffer<T>(lease: Lease, inputs: Inputs,
  run: (host: ReturnType<typeof signedFixture>) => Promise<T>) {
  const [origin, original, collector, owner, serial] = inputs;
  const review = structuredClone(original);
  const { publisher, id, version, provides } = review.provider;
  const pin = { publisher, id, version, digest: review.packageDigest };
  const { management, stage } = lease;
  const expected = { pin, revision: review.revision, scope: review.scope };
  let open = true;
  function current() {
    try {
      if (open && same(lease.current(), expected) && management === lease.management && stage === lease.stage) return true;
    } catch { /* An uncertain lease is lost for the rest of this invocation. */ }
    open = false;
    return false;
  }
  let host: ReturnType<typeof signedFixture> = mount(origin);
  try {
    if (review.scope.stage !== 'test' || !current()) throw Error();
    const [a, b] = await Promise.all([stat(management), stat(stage)]);
    if (a.dev === b.dev && a.ino === b.ino) throw Error();
    const [local, remote] = await Promise.all([reopenOff(management, pin), reopenOff(stage, pin)]);
    if (!same(local, remote) || local.state !== 'off' || !current()) throw Error();
    const manifest = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(local.files.get('plugin.json')));
    if (!same(manifest.provides, provides) || !same(provides, [{ service: 'analytics.events', major: 1 }])) throw Error();
    host = signedFixture(origin, review, collector, {
      keys: owner.keys, now: () => owner.now(),
      read(role, event) {
        if (!open || !current()) return null;
        const proof = owner.read(role, event);
        return open && current() ? proof : null;
      },
    }, serial);
  } catch {
    // Missing optional custody leaves the source writer available.
    open = false;
  }
  try { return await run(host); }
  finally { open = false; }
}
