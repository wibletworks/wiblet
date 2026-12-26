// Host-owned transport. Never accept a URL, trust roots, key paths or a listener from CLI arguments.
import { once } from 'node:events';
import { isIPv4, type Socket } from 'node:net';
import { connect, createServer, type TLSSocket } from 'node:tls';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { acceptPersonalControl, controlledPersonal, matchesPersonalBuild, type ControlIdentity } from './personal-control.ts';
import { personalCommand, type PersonalDriver, type PersonalResult } from './personal-lifecycle.ts';
import { fingerprint, type Proposal } from './personal-review.ts';
import { validPersonalScope } from './personal-plan.ts';

type Manifest = Parameters<typeof controlledPersonal>[1];
export interface PersonalEndpoint {
  manifest: Manifest;
  decision: string;
  identity: ControlIdentity;
  current(): string | null;
  cert: Buffer;
  key: Buffer;
  peer: Buffer;
}
const loopback = '127.0.0.1';
const protocol = 'wiblet-personal/1';

function options(endpoint: PersonalEndpoint, management: boolean) {
  const { manifest, decision } = endpoint;
  const { bridge, management: admin } = manifest.tls.spkiSha256;
  const cert = new X509Certificate(endpoint.cert), peer = new X509Certificate(endpoint.peer);
  if (!validPersonalScope(manifest.scope) || sha256(canonical(manifest)) !== decision ||
      manifest.tls.version !== 'TLSv1.3' || !manifest.tls.mutual || bridge === admin ||
      cert.ca || peer.ca || !cert.checkPrivateKey(createPrivateKey(endpoint.key)) ||
      fingerprint(cert.publicKey) !== (management ? admin : bridge) ||
      fingerprint(peer.publicKey) !== (management ? bridge : admin)) throw Error('Invalid private endpoint');
  return { minVersion: 'TLSv1.3' as const, maxVersion: 'TLSv1.3' as const, rejectUnauthorized: true,
    ALPNProtocols: [protocol], key: Buffer.from(endpoint.key), cert: Buffer.from(endpoint.cert),
    ca: Buffer.from(endpoint.peer) };
}

/** Dedicated local management mount. A separately reviewed private ingress may use
 * acceptPersonalControl directly. This mount cannot publish a port on other interfaces. */
export async function mountPersonalControl(endpoint: PersonalEndpoint) {
  const { decision, manifest, identity, current } = endpoint;
  if (current() !== decision) throw Error('Inactive private endpoint');
  const sockets = new Set<Socket>();
  let active: Awaited<ReturnType<typeof acceptPersonalControl>> = null;
  let closed = false;
  const server = createServer({ ...options(endpoint, true), requestCert: true, handshakeTimeout: 4000 }, socket => {
    if (closed || socket.remoteAddress !== loopback || socket.alpnProtocol !== protocol || active) {
      socket.destroy();
      return;
    }
    void acceptPersonalControl(socket, 'management', identity, manifest, decision, current, () => { active = null; })
      .then(handle => {
        if (!handle) return;
        if (closed || !handle.current()) handle.close();
        else active = handle;
      }).catch(() => socket.destroy());
  });
  server.maxConnections = 1;
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  const close = () => {
    closed = true;
    active?.close();
    for (const socket of sockets) socket.destroy();
    return new Promise<void>(resolve => server.close(() => resolve()));
  };
  try {
    server.listen({ host: loopback, port: 0, exclusive: true });
    await once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    server.on('error', () => { void close(); });
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== loopback || current() !== decision)
      throw Error('Private mount unavailable');
    return { host: loopback, port: address.port, close, connected: () => active?.current() === true };
  } catch (error) { await close(); throw error; }
}

// Only an independently enrolled management address. The proposal describes a
// Bridge origin and cannot select where the device sends a connection.
export function privateManagementAddress(host: string, port: number) {
  return isIPv4(host) && Number.isInteger(port) && (host === loopback ? port >= 1024 && port <= 65535 :
    port === 443 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host));
}

export function personalDispatch(endpoint: PersonalEndpoint, proposal: Proposal, driver: PersonalDriver,
  route: { host: string; port: number }) {
  const { decision, manifest, identity, current } = endpoint;
  const { host, port } = route;
  if (!privateManagementAddress(host, port)) throw Error('Invalid private management address');
  const settings = options(endpoint, false);
  const controller = controlledPersonal(proposal, manifest, decision, driver, identity, current);
  const { environment, buildSha256 } = proposal.request;
  let pending: TLSSocket | undefined;
  return async (argv: readonly string[], plan?: unknown): Promise<PersonalResult> => {
    const [flag, ref, ...args] = argv;
    const command = personalCommand(args);
    if (flag !== '--target' || ref !== decision || !command || command.environment !== environment)
      return { ok: false, error: 'wrong_target' };
    if (command.action === 'stop') pending?.destroy();
    if (command.action === 'stop' || command.action === 'status') return controller.cli(args);
    if (pending) return { ok: false, error: 'busy' };
    const denied = { ok: false, error: 'denied' } as const;
    let socket: TLSSocket | undefined, retained = false;
    try {
      if (!matchesPersonalBuild(plan, buildSha256) || current() !== decision) return denied;
      socket = pending = connect({ ...settings, host, port });
      socket.on('error', () => socket?.destroy());
      await once(socket, 'secureConnect', { signal: AbortSignal.timeout(5000) });
      if (socket.destroyed || socket.remoteAddress !== host || socket.remotePort !== port ||
          socket.alpnProtocol !== protocol || !socket.authorized || current() !== decision) return denied;
      const result = await controller.cli(args, { socket, plan });
      retained = result.ok && result.state === 'running';
      return result;
    } catch { return denied; }
    finally {
      if (!retained) socket?.destroy();
      pending = undefined;
    }
  };
}
