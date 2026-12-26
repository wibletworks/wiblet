import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { once } from 'node:events';
import type { TLSSocket } from 'node:tls';
import { isDeepStrictEqual } from 'node:util';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { personalCommand, personalLifecycle, type PersonalDriver, type PersonalResult } from './personal-lifecycle.ts';
import { validPersonalScope } from './personal-plan.ts';
import { fingerprint, type Proposal } from './personal-review.ts';

type Manifest = Parameters<typeof personalLifecycle>[1];
type Role = 'management' | 'device';
export type ControlIdentity = {
  privateKey: KeyObject;
  peerKey: KeyObject;
  // From trusted enrollment. Never take the management signing key from the remote peer.
  managementKey: KeyObject;
};
const used = new WeakSet<TLSSocket>();

/** Consume a dedicated, already mutually authenticated stream. Neither endpoint dials a
 * proposal URL. No general RPC, HTTP forwarding, credential exchange or publication. */
export async function acceptPersonalControl(socket: TLSSocket, role: Role, keys: ControlIdentity,
  manifest: Manifest, decision: string, admitted: () => string | null, lost: () => void, clock = Date.now) {
  if (used.has(socket)) return null;
  used.add(socket);
  let closed = false, accepted = false, high = 0;
  let timer: NodeJS.Timeout | undefined;
  const ended = new AbortController();
  const end = () => {
    if (closed) return;
    closed = true;
    ended.abort();
    clearInterval(timer);
    socket.destroy();
    if (accepted) lost();
  };
  socket.once('error', end).once('close', end).once('end', end);
  const stop = AbortSignal.timeout(5000);
  stop.addEventListener('abort', end, { once: true });
  try {
    const { scope, expiresAt, tls } = manifest;
    const { management, bridge } = tls.spkiSha256;
    const other = role === 'device' ? 'management' : 'device';
    const local = socket.getX509Certificate(), peer = socket.getPeerX509Certificate();
    const signing = createPublicKey(keys.privateKey);
    if (!local || !peer || !socket.authorized || socket.isSessionReused() || socket.getProtocol() !== 'TLSv1.3' ||
        !['management', 'device'].includes(role) || tls.version !== 'TLSv1.3' || tls.mutual !== true ||
        manifest.format !== 1 || manifest.active !== false || manifest.canPair !== false ||
        manifest.purpose !== 'stage-private-preview' || !validPersonalScope(scope) ||
        !Number.isSafeInteger(expiresAt) || decision !== sha256(canonical(manifest)) ||
        fingerprint(local.publicKey) !== (role === 'device' ? bridge : management) ||
        fingerprint(peer.publicKey) !== (role === 'device' ? management : bridge) ||
        keys.privateKey.type !== 'private' || [keys.peerKey, keys.managementKey, signing].some(k =>
          k.type !== 'public' || k.asymmetricKeyType !== 'ed25519') ||
        new Set([management, bridge, scope.deviceSha256, fingerprint(keys.managementKey)]).size !== 4 ||
        !(role === 'device' ? keys.peerKey : signing).equals(keys.managementKey) ||
        fingerprint(role === 'device' ? signing : keys.peerKey) !== scope.deviceSha256) throw Error();
    const current = () => {
      try {
        const sample = clock();
        if (!Number.isSafeInteger(sample) || sample < 0) return false;
        high = Math.max(high, sample);
        return high < expiresAt && admitted() === decision && !closed && !socket.destroyed &&
          !socket.readableEnded && !socket.writableEnded;
      } catch { return false; }
    };
    if (!current()) throw Error();
    const exporter = socket.exportKeyingMaterial(32, 'EXPORTER-Wiblet-Personal-Control-v1', Buffer.from(decision, 'hex'));
    if (exporter.length !== 32 || !exporter.some(Boolean)) throw Error();
    const bytes = (side: Role) => Buffer.concat([Buffer.from('wiblet personal control v1\n' + side + '\n' + decision + '\n'), exporter]);
    const send = () => {
      if (!current()) throw Error();
      socket.write(sign(null, bytes(role), keys.privateKey));
    };
    if (role === 'device') send();
    let proof: Buffer | null;
    while (!(proof = socket.read(64))) {
      if (!current()) throw Error();
      await once(socket, 'readable', { signal: ended.signal });
    }
    if (proof.length !== 64 || socket.readableLength || !verify(null, bytes(other), keys.peerKey, proof) || !current()) throw Error();
    if (role === 'management') send();
    if (stop.aborted || !current() || socket.readableLength) throw Error();
    // Only transport closure is meaningful after the proofs. No command bytes are accepted.
    socket.once('data', end).resume();
    accepted = true;
    timer = setInterval(() => { if (!current()) end(); }, 1000).unref();
    return { current, close: end };
  } catch { end(); return null; }
  finally { stop.removeEventListener('abort', end); }
}

// The plan is an offline build comparison. Installation, host decision and live rights
// must independently be supplied by trusted adapters, never read from CLI JSON.
export function matchesPersonalBuild(plan: unknown, build: string) {
  if (!plan || typeof plan !== 'object' || !('pages' in plan) || !Number.isSafeInteger(plan.pages) ||
      typeof plan.pages !== 'number' || plan.pages < 1) return false;
  return isDeepStrictEqual(plan, { kind: 'fixture', publishable: false, sourceFreshness: 'unchecked',
    pages: plan.pages, buildSha256: build, stage: 'dev', capability: 'preview-synthetic', canPair: false,
    connected: false, preview: '127.0.0.1', transport: 'private-mtls',
    requires: ['verified-installation', 'developer-and-device', 'personal-environment-and-epoch',
      'private-origin', 'owner-review', 'isolated-runtime-and-storage', 'fresh-credentials'] });
}

export function controlledPersonal(proposal: Proposal, manifest: Manifest, decision: string, driver: PersonalDriver,
  keys: ControlIdentity, authorize: () => string | null, clock = Date.now) {
  const { environment, buildSha256 } = proposal.request;
  let channel: Awaited<ReturnType<typeof acceptPersonalControl>> = null;
  let connecting: TLSSocket | undefined;
  const lifecycle = personalLifecycle(proposal, manifest, decision, {
    admitted: target => driver.admitted(target) && channel?.current() === true,
    pair: target => driver.pair(target),
    open: (target, database, current) => driver.open(target, database, current),
  }, clock);
  const denied = { ok: false, error: 'denied' } as const;
  async function cli(argv: readonly string[], fresh?: { socket: TLSSocket; plan: unknown }): Promise<PersonalResult> {
    const command = personalCommand(argv);
    if (!command || command.environment !== environment) return { ok: false, error: 'wrong_target' };
    if (command.action === 'stop') {
      connecting?.destroy();
      const old = channel;
      channel = null;
      old?.close();
      return lifecycle.disconnect();
    }
    if (command.action === 'status') {
      const active = channel;
      const status = await lifecycle.run(command);
      if (!status.ok && status.error !== 'busy') active?.close();
      if (status.ok && status.state === 'running' && (!active || active !== channel || !active.current())) {
        active?.close();
        return denied;
      }
      return status;
    }
    if (connecting || channel) return { ok: false, error: 'busy' };
    if (!fresh || !matchesPersonalBuild(fresh.plan, buildSha256)) return denied;
    const socket = connecting = fresh.socket;
    let control: Awaited<ReturnType<typeof acceptPersonalControl>> = null;
    control = await acceptPersonalControl(socket, 'device', keys, manifest, decision, authorize, () => {
      if (control && channel === control) {
        channel = null;
        void lifecycle.disconnect();
      }
    }, clock);
    connecting = undefined;
    if (!control || !control.current()) { control?.close(); return denied; }
    channel = control;
    const result = await lifecycle.run(command);
    if (!result.ok || channel !== control || !control.current()) {
      control.close();
      return result.ok ? denied : result;
    }
    return result;
  }
  return { cli };
}
