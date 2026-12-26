// Host-only compatibility adapter. Never shipped to plugin authors or used to fetch.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Files, Pin, ProjectPlan } from './index.mjs';

type Address = { ssh: boolean; user: string; host: string; port: number; path: string };
export type Repository = Address & { hostKey: { kind: 'ED25519'; sha256: string } | null };
type Source = { kind: 'git'; id: string; commit: string; path: string } | { kind: 'local'; path: string };
type Entry = Pin & { source: Source; required: boolean };
type Scope = { site: string; stage: 'dev' | 'test' | 'production'; database: string; epoch: number; generation: number };
type Inventory = Pin & { source: Source; sourcePin: string; state: 'enabled' | 'off' };
type Capture = { id: string; files: Files; origin: 'source' | 'cache' | 'retained'; source: Source; sourcePin: string };
export type Inputs = { manifest: string; scope: Scope; inventory: readonly Inventory[];
  captures: readonly Capture[]; configuredGit: readonly { id: string; pin: string }[] };
type Selection = Pin & { source: Source; sourcePin: string; origin: Capture['origin']; action: 'retain' | 'acquire-off';
  required: boolean; effectiveRequired: boolean; needs: Pin[] };
type Review = { status: 'blocked' | 'ready'; missing: { id: string; required: boolean }[];
  packages?: Selection[]; digest?: string; activation?: false; grants?: false };
export type Host = {
  isAddress(value: unknown): boolean;
  readProjectPluginLock(text: string): { format: 1; plugins: Entry[] };
  inspectProjectPlugins(input: Inputs): Review;
  planProject(packages: readonly Files[], history: readonly Pin[]): ProjectPlan;
};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pin = ({ id, publisher, version, digest }: Pin): Pin => ({ id, publisher, version, digest });
function requireMatch(value: unknown): asserts value {
  if (!value) throw Error('Acquisition review mismatch.');
}

/** Proposed host fingerprint for a previously approved, normalized address. */
export function repositoryPin(isAddress: Host['isAddress'], address: Repository) {
  const { hostKey, ...remote } = address;
  requireMatch(isAddress(remote) && isDeepStrictEqual(Object.keys(remote).sort(), ['host','path','port','ssh','user']));
  if (remote.ssh) {
    requireMatch(hostKey && isDeepStrictEqual(Object.keys(hostKey).sort(), ['kind','sha256']) &&
      hostKey.kind === 'ED25519' && typeof hostKey.sha256 === 'string' && /^[A-Za-z0-9+/]{43}$/.test(hostKey.sha256) &&
      Buffer.from(hostKey.sha256, 'base64').toString('base64').slice(0, -1) === hostKey.sha256);
  } else requireMatch(hostKey === null);
  return hash(['wiblet-repository/v2', remote.ssh, remote.user, remote.host, remote.port, remote.path,
    hostKey?.kind ?? null, hostKey?.sha256 ?? null]);
}

export function requestAcquisition(host: Host, input: Inputs, repositories: ReadonlyMap<string, Repository>) {
  const lock = host.readProjectPluginLock(input.manifest);
  requireMatch(lock.format === 1 && lock.plugins.length <= 32);
  const review = host.inspectProjectPlugins(input);
  const entries = lock.plugins.map(entry => {
    const source = entry.source;
    if (source.kind === 'local') return { ...entry, repository: null };
    const address = repositories.get(source.id);
    const config = input.configuredGit.find(item => item.id === source.id);
    requireMatch(address && config && config.pin === repositoryPin(host.isAddress, address));
    return { ...entry, repository: { ssh: address.ssh, user: address.user, host: address.host,
      port: address.port, path: address.path, hostKey: structuredClone(address.hostKey), pin: config.pin } };
  });
  if (review.status === 'blocked') return { status: 'blocked' as const, entries, review };
  const selected = review.packages;
  requireMatch(review.status === 'ready' && selected && review.activation === false && review.grants === false &&
    typeof review.digest === 'string' && /^[a-f0-9]{64}$/.test(review.digest));
  const maps = selected.map(item => {
    const capture = input.captures.find(c => c.id === item.id && c.origin === item.origin);
    requireMatch(capture && capture.sourcePin === item.sourcePin);
    return capture.files;
  });
  const order = maps.length ? host.planProject(maps, input.inventory.map(pin)).prepare : [];
  requireMatch(order.length === selected.length);
  for (const [i, item] of selected.entries()) {
    const sdk = order[i], entry = entries.find(e => e.id === item.id);
    requireMatch(sdk && entry && isDeepStrictEqual(pin(item), sdk.pin) && isDeepStrictEqual(sdk.needs, item.needs) &&
      isDeepStrictEqual(pin(entry), sdk.pin) && entry.required === item.required &&
      isDeepStrictEqual(entry.source, item.source) && item.effectiveRequired ===
        (entry.required || order.some(parent => parent.needs.some(n => n.id === item.id))));
  }
  for (const entry of entries) {
    if (!selected.some(item => item.id === entry.id)) {
      requireMatch(!entry.required && review.missing.some(m => m.id === entry.id && !m.required));
    }
  }
  if (!selected.some(item => item.action === 'acquire-off')) return { status: 'no-change' as const, entries, review };
  const identity = hash(['project-acquisition-request/v2', review.digest,
    entries.map(e => [e.id, e.repository?.pin ?? null])]);
  return { status: 'pending-owner' as const, format: 2 as const, identity, entries, review };
}

/** A fresh host-only comparison. No signature, token, approval or usable package bytes. */
export function acquisitionStatus(host: Host, input: Inputs, repositories: ReadonlyMap<string, Repository>, prior?: string) {
  const closed = { v: 1 as const, registered: false as const, approval: false as const, activation: false as const };
  try {
    requireMatch(prior === undefined || (typeof prior === 'string' && /^[a-f0-9]{64}$/.test(prior)));
    const current = requestAcquisition(host, input, repositories);
    const identity = current.status === 'pending-owner' ? current.identity : null;
    const status = prior !== undefined && prior !== identity ? 'stale' as const : current.status;
    return { ...closed, status, identity: status === 'stale' ? null : identity };
  } catch {
    return { ...closed, status: 'unavailable' as const, identity: null };
  }
}
