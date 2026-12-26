// Host-side project lock resolver. No filesystem, network, package execution or credentials.
import { createHash, verify, type KeyObject } from 'node:crypto';
import { validatePlugins } from './validate.mts';
import { canonical } from '../publishing/delivery.ts';

type Pin = ReturnType<typeof validatePlugins>[number];
export type Source = Readonly<{ kind: 'local'; path: string } |
  { kind: 'git'; id: string; commit: string; path: string }>;
type Entry = Pin & { required: boolean; source: Source };
export type Lock = { format: 1; plugins: Entry[] };
export type ProjectPluginScope = { site: string; stage: 'dev' | 'test' | 'production'; database: string; epoch: number; generation: number };
export type ProjectPluginRecord = Pin & { source: Source; sourcePin: string; state: 'off' | 'enabled' };
type Origin = 'retained' | 'cache' | 'source';
export type ProjectPluginCapture = { id: string; origin: Origin; source: Source; sourcePin: string; files: ReadonlyMap<string, Uint8Array> };
export type ProjectPluginInputs = { manifest: string; scope: ProjectPluginScope; inventory: readonly ProjectPluginRecord[];
  configuredGit: readonly { id: string; pin: string }[]; captures: readonly ProjectPluginCapture[] };
const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const ID = /^[a-z][a-z0-9-]{0,60}$/;
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const fingerprint = (value: unknown) => hash(canonical(value));

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error('Project plugins: ' + reason);
}
function matches(s: unknown, pattern: RegExp): s is string {
  return typeof s === 'string' && pattern.test(s);
}
function id(s: unknown): s is string {
  return matches(s, ID) && s !== 'prototype' && !Object.hasOwn(Object.prototype, s);
}
function exact(value: unknown, keys: string) {
  const names = keys.split(' ');
  check(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)), 'unexpected or missing property');
}
function list(items: unknown, max: number) {
  check(Array.isArray(items) && items.length <= max, 'list size');
}
function boundedPath(path: unknown, root = false) {
  check(typeof path === 'string' && path.length <= 500, 'source path');
  if (root && path === '') return;
  const parts = path.split('/');
  check(parts.length <= 8 && parts.every(p => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(p)
    && !p.endsWith('.')), 'source path must be relative');
}
function source(s: Source) {
  if (s?.kind === 'git') {
    exact(s, 'kind id commit path');
    check(id(s.id) && matches(s.commit, /^[a-f0-9]{40}$/), 'expected configured Git source and exact commit');
    boundedPath(s.path, true);
  } else {
    exact(s, 'kind path');
    check(s.kind === 'local', 'source kind');
    boundedPath(s.path);
  }
}
function pin(p: Pin) {
  check(id(p.id) && p.id !== 'site' && id(p.publisher) && matches(p.version, VERSION) &&
    matches(p.digest, HASH), 'invalid exact pin');
}
const pins = ({ id, publisher, version, digest }: Pin): Pin => ({ id, publisher, version, digest });
const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const compareId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const family = (s: Source) => s.kind === 'git' ? [s.kind, s.id, s.path] : [s.kind, s.path];

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}

/** Parse bounded JSON, including detection of duplicate/escaped keys. No project code executes. */
export function readProjectPluginLock(text: string): Readonly<Lock> {
  check(typeof text === 'string' && Buffer.byteLength(text) <= 65536, 'lock exceeds 64 KiB');
  let lock: Lock;
  try { lock = JSON.parse(text); } catch { throw Error('Project plugins: invalid JSON'); }
  const stack: Set<string>[] = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)) {
    if (token === '{' || token === '[') {
      check(stack.length < 12, 'lock depth');
      stack.push(new Set());
    } else if (token === '}' || token === ']') stack.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1)), seen = stack.at(-1)!;
      check(!seen.has(key), 'duplicate property');
      seen.add(key);
    }
  }
  exact(lock, 'format plugins');
  check(lock.format === 1, 'lock format');
  list(lock.plugins, 32);
  const ids = new Set<string>();
  for (const entry of lock.plugins) {
    exact(entry, 'id publisher version digest required source');
    pin(entry);
    check(!ids.has(entry.id) && typeof entry.required === 'boolean', 'duplicate plugin or invalid requirement');
    ids.add(entry.id); source(entry.source);
  }
  lock.plugins.sort(compareId);
  return freeze(lock);
}

function reviewInventory(input: ProjectPluginInputs) {
  const { scope, inventory, configuredGit } = input;
  exact(scope, 'site stage database epoch generation');
  check(id(scope.site) && ['dev', 'test', 'production'].includes(scope.stage) && matches(scope.database, UUID)
    && Number.isSafeInteger(scope.epoch) && scope.epoch > 0 &&
    Number.isSafeInteger(scope.generation) && scope.generation >= 0, 'invalid host destination');
  list(inventory, 4096); list(configuredGit, 128);
  for (const config of configuredGit) {
    exact(config, 'id pin');
    check(id(config.id) && matches(config.pin, HASH), 'configured source ID and trust pin');
  }
  check(new Set(configuredGit.map(c => c.id)).size === configuredGit.length, 'duplicate configured source ID');
  const history = structuredClone([...inventory]);
  const versions = new Map<string, ProjectPluginRecord>(), families = new Map<string, ProjectPluginRecord>(), enabled = new Set<string>();
  for (const record of history) {
    exact(record, 'id publisher version digest source sourcePin state');
    pin(record); source(record.source);
    check(['off', 'enabled'].includes(record.state) && matches(record.sourcePin, HASH), 'invalid custody or provenance state');
    const version = record.id + '@' + record.version, before = families.get(record.id);
    check(!versions.has(version), 'duplicate retained version');
    check(!before || (before.publisher === record.publisher && before.sourcePin === record.sourcePin && equal(family(before.source), family(record.source))),
      'retained publisher or source conflict');
    check(record.state !== 'enabled' || !enabled.has(record.id), 'multiple enabled versions');
    if (record.state === 'enabled') enabled.add(record.id);
    versions.set(version, record); families.set(record.id, record);
  }
  history.sort((a,b) => compareId(a,b) || (a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  return { versions, families, history, scope: structuredClone(scope), configuredGit: structuredClone([...configuredGit]).sort(compareId) };
}

/** Exact content addresses follow the existing package validator; bounded before copying. */
function captureBytes(files: ProjectPluginCapture['files'], budget: { left: number }) {
  check(files instanceof Map && files.size > 0 && files.size <= 256, 'capture must be a bounded file map');
  let total = 0;
  const paths: [string,string][] = [];
  const copy = new Map<string, Buffer>();
  for (const [path, bytes] of files) {
    check(typeof path === 'string' && path.length <= 908 && bytes instanceof Uint8Array &&
      bytes.byteLength <= 1048576 && (path !== 'plugin.json' || bytes.byteLength <= 65536), 'file bound');
    total += bytes.byteLength;
    budget.left -= bytes.byteLength;
    check(total <= 4194304 && budget.left >= 0, 'capture byte limit');
    const data = Buffer.from(bytes);
    copy.set(path, data); paths.push([path, hash(data)]);
  }
  paths.sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  // validatePlugins also checks all path/case/depth collisions and package declaration semantics.
  check(copy.has('plugin.json'), 'missing plugin.json');
  return { copy, paths, digest: hash(JSON.stringify(paths)) };
}

function plan(input: ProjectPluginInputs) {
  const lock = readProjectPluginLock(input.manifest);
  const { versions, families, history, scope, configuredGit } = reviewInventory(input);
  const entries = new Map(lock.plugins.map(p => [p.id, p]));
  for (const entry of lock.plugins) {
    const before = families.get(entry.id), same = versions.get(entry.id + '@' + entry.version);
    check(!before || (entry.publisher === before.publisher && equal(family(entry.source), family(before.source))),
      'publisher or source change requires a separate review: ' + entry.id);
    check(!same || (same.digest === entry.digest && equal(same.source, entry.source)),
      'same version with different bytes or source: ' + entry.id);
  }
  list(input.captures, 96);
  const budget = { left: 128 * 1024 * 1024 };
  const supplied = new Map<string, ReturnType<typeof captureBytes> & { sourcePin: string }>();
  const provenance = new Map<string,string>();
  for (const candidate of input.captures) {
    exact(candidate, 'id origin source sourcePin files');
    const entry = entries.get(candidate.id);
    check(entry && ['retained','cache','source'].includes(candidate.origin), 'unknown capture');
    source(candidate.source);
    check(equal(candidate.source, entry.source) && matches(candidate.sourcePin, HASH), 'capture source differs: ' + entry.id);
    const before = families.get(entry.id);
    const observed = provenance.get(entry.id);
    check((!before || before.sourcePin === candidate.sourcePin) && (!observed || observed === candidate.sourcePin),
      'source trust changed: ' + entry.id);
    provenance.set(entry.id, candidate.sourcePin);
    const gitId = entry.source.kind === 'git' ? entry.source.id : undefined;
    const configured = configuredGit.find(c => c.id === gitId);
    check(!configured || configured.pin === candidate.sourcePin, 'configured source identity differs: ' + entry.id);
    const index = entry.id + ':' + candidate.origin;
    check(!supplied.has(index), 'duplicate capture');
    if (candidate.origin === 'retained')
      check(versions.has(entry.id + '@' + entry.version), 'retained capture lacks custody record');
    // A verified owner-held cache can work disconnected. A new resolution requires a configured Git alias.
    if (candidate.origin === 'source' && entry.source.kind === 'git')
      check(configured, 'Git source is not configured: ' + entry.source.id);
    const captured = captureBytes(candidate.files, budget);
    check(captured.digest === entry.digest, 'capture bytes differ from lock: ' + entry.id);
    supplied.set(index, { ...captured, sourcePin: candidate.sourcePin });
  }
  const inventoryDigest = fingerprint(history);
  const lockDigest = fingerprint(lock);
  const chosen = new Map<string, ReturnType<typeof captureBytes> & { sourcePin: string }>();
  const origins = new Map<string, Origin>();
  const missing: { id: string; required: boolean; source: Source; next: string }[] = [];
  for (const entry of lock.plugins) {
    const origin = (['retained','cache','source'] as const).find(o => supplied.has(entry.id + ':' + o));
    const retained = versions.get(entry.id + '@' + entry.version);
    // A retained record must be re-opened rather than silently trusting a different cache copy.
    if (retained && origin !== 'retained') {
      missing.push({ id: entry.id, required: true, source: entry.source, next: 'reopen-retained' });
      continue;
    }
    if (!origin) {
      missing.push({ id: entry.id, required: entry.required, source: entry.source,
        next: entry.source.kind === 'git' && !configuredGit.some(c => c.id === (entry.source as Extract<Source,{kind:'git'}>).id) ? 'offline-copy-only' : 'acquire-configured-source' });
      continue;
    }
    chosen.set(entry.id, supplied.get(entry.id + ':' + origin)!);
    origins.set(entry.id, origin);
  }
  const blocked = missing.some(x => x.required);
  const common = { format: 1 as const, scope, inventoryDigest, lockDigest };
  if (blocked) return { review: freeze({ ...common, status: 'blocked' as const, missing }), batch: [] };
  // No incomplete dependency closure may reach approval. Optional means omitted only if no selected package needs it.
  const sorted = validatePlugins([...chosen.values()].map(x => x.copy), history.map(pins));
  for (const entry of sorted) {
    const expected = entries.get(entry.id);
    check(expected && equal(pins(expected), entry), 'validated identity differs from lock');
  }
  check(sorted.length === chosen.size && sorted.every(p => chosen.get(p.id)?.digest === p.digest),
    'package does not match its declared lock entry');
  const requiredBy = new Map<string, string[]>();
  for (const p of sorted) {
    const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(chosen.get(p.id)!.copy.get('plugin.json')!));
    for (const need of manifest.needs as Pick<Pin,'id'>[]) {
      const parents = requiredBy.get(need.id) ?? [];
      parents.push(p.id);
      requiredBy.set(need.id, parents);
    }
  }
  const packages = sorted.map(p => {
    const entry = entries.get(p.id)!, captured = chosen.get(p.id)!;
    // Safe to inspect the closed, validated declaration after full-set validation.
    const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(captured.copy.get('plugin.json')!));
    const retained = versions.get(p.id + '@' + p.version);
    const needs = (manifest.needs as Pick<Pin,'id'|'publisher'|'version'>[]).map(n => pins(entries.get(n.id)!));
    const parents = (requiredBy.get(p.id) ?? []).sort();
    const enabled = history.find(old => old.id === p.id && old.state === 'enabled');
    return { ...p, required: entry.required, requiredBy: parents, effectiveRequired: entry.required || parents.length > 0,
      previousEnabled: enabled ? pins(enabled) : null, source: entry.source, sourcePin: captured.sourcePin, origin: origins.get(p.id)!,
      action: retained ? 'retain' as const : 'acquire-off' as const,
      state: retained?.state ?? 'off' as const, needs,
      requested: {
        rights: manifest.rights ?? {}, operations: Object.entries(manifest.operations ?? {}).map(([id, rule]) =>
          ({ id, by: (rule as { by: string }).by })).sort(compareId),
        services: { uses: manifest.uses ?? [], provides: manifest.provides ?? [] },
        settings: manifest.settings ?? {}, secrets: manifest.secrets ?? {}, addresses: manifest.addresses ?? {},
      },
      documents: (manifest.guides as string[]).map(path => ({ path, digest: hash(captured.copy.get(path)!) })),
      files: captured.paths, docsReadiness: 'required-guides-present' as const,
      runtimeAuthority: 'unchanged' as const };
  });
  const review = { ...common, status: 'ready' as const, missing, packages,
    action: 'acquire-off-only' as const, activation: false as const, grants: false as const };
  // Copies remain private. The review never contains executable bytes or settings/secret values.
  return { review: freeze({ ...review, digest: fingerprint(review) }),
    batch: packages.filter(p => p.action === 'acquire-off').map(p => ({
      record: freeze({ ...pins(p), source: structuredClone(p.source), sourcePin: p.sourcePin, state: 'off' as const }),
      files: chosen.get(p.id)!.copy,
    })) };
}

/** Host-only deterministic inspection. No source lookup, read or mutation. */
export function inspectProjectPlugins(input: ProjectPluginInputs) {
  return plan(input).review;
}

export type OffApproval = { actor: string; plan: string; expires: number; signature: string };
/** The authenticated owner signs this message using the host's existing owner key custody. */
export function projectApprovalMessage(approval: Omit<OffApproval,'signature'>) {
  check(typeof approval.actor === 'string' && approval.actor.length > 0 && approval.actor.length <= 128 &&
    matches(approval.plan, HASH) && Number.isSafeInteger(approval.expires), 'approval fields');
  return Buffer.from(canonical({ action: 'acquire-project-plugins-off/v1',
    actor: approval.actor, plan: approval.plan, expires: approval.expires }));
}

/** Recompute against current inventory and captures before returning one all-OFF batch.
 * Host must independently authenticate the owner and commit the complete batch
 * under its current inventory lock. This function never installs into the real store. */
export function approvedOffBatch(input: ProjectPluginInputs, approval: OffApproval, owner: { id: string; publicKey: KeyObject }, now: number) {
  exact(approval, 'actor plan expires signature');
  const { review, batch } = plan(input);
  check(review.status === 'ready' && 'digest' in review && approval.plan === review.digest, 'plan changed or blocked');
  check(approval.actor === owner.id && Number.isSafeInteger(now) && now >= 0 &&
    Number.isSafeInteger(approval.expires) && approval.expires > now && approval.expires - now <= 900 &&
    owner.publicKey.type === 'public' && owner.publicKey.asymmetricKeyType === 'ed25519' &&
    matches(approval.signature, /^[a-f0-9]{128}$/), 'owner approval missing, stale or invalid');
  const { signature, ...message } = approval;
  check(verify(null, projectApprovalMessage(message), owner.publicKey, Buffer.from(signature, 'hex')), 'owner signature refused');
  return { review, batch };
}
