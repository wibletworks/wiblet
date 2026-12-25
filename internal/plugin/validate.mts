import { createHash } from 'node:crypto';
import { check, declarations, fields, id, words } from './declarations.mts';

type Files = ReadonlyMap<string, Uint8Array>;
type Pin = { publisher: string; id: string; version: string; digest: string };
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

function read(bytes: Uint8Array, at: string) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error(at + ' must be UTF-8.'); }
}

function parse(bytes: Uint8Array) {
  check(bytes.length <= 65536, 'plugin.json size');
  const source = read(bytes, 'plugin.json');
  let data: unknown;
  try { data = JSON.parse(source); }
  catch { throw new Error('Invalid plugin.json.'); }
  // Parse first so each property token is unambiguous, including escaped spellings.
  const stack: Set<string>[] = [];
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]|-?[0-9][0-9.eE+-]*/g)) {
    if (token === '{' || token === '[') {
      check(stack.length < 24, 'depth');
      stack.push(new Set());
    } else if (token === '}' || token === ']') stack.pop();
    else if (!token.startsWith('"')) check(/^[0-9]+$/.test(token), 'integer');
    else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0, -1)), keys = stack.at(-1)!;
      check(!keys.has(key), 'duplicate key');
      keys.add(key);
    }
  }
  return fields(data, 'plugin.json', ['publisher', 'id', 'version', 'contract', 'name', 'says', 'guides', 'needs'],
    ['site', 'tables', 'operations', 'rights', 'settings', 'secrets', 'addresses', 'uses', 'provides']);
}

function identity(data: Record<string, unknown>) {
  const version = data.version;
  check(typeof version === 'string' && /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(version), 'version');
  const key = id(data.id, 'id'), publisher = id(data.publisher, 'publisher');
  check(key !== 'site' && key.length <= 61 && publisher.length <= 61, 'build pin');
  return { id: key, publisher, version };
}

/** Validate one inventory. The caller must still resolve dependencies and check stage history. */
export function inspectSnapshot(files: Files) {
  check(files.size <= 256, 'files');
  const paths = [...files.keys()];
  for (const path of paths) check(typeof path === 'string' && path.length <= 908, 'path');
  paths.sort();
  const seen = new Map<string, string>();
  let total = 0;
  for (const path of paths) {
    const parts = path.split('/');
    check(parts.length <= 9, 'path depth');
    let prefix = '';
    for (const [index, part] of parts.entries()) {
      check(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(part) && !part.endsWith('.'), 'path');
      prefix += part;
      const key = prefix.toLowerCase();
      if (index < parts.length - 1) prefix += '/';
      check(!seen.has(key) || seen.get(key) === prefix, 'path collision');
      seen.set(key, prefix);
      check(seen.size <= 256, 'entries');
    }
    const size = files.get(path)!.byteLength;
    total += size;
    check(size <= 1048576 && total <= 4194304, 'file size');
  }
  const bytes = files.get('plugin.json');
  check(bytes, 'plugin.json');
  const data = parse(bytes);
  check(data.contract === 1, 'contract');
  const label = identity(data);
  words(data.name, 'name');
  words(data.says, 'says');
  check(Array.isArray(data.guides) && data.guides.length === 2 && data.guides[0] !== data.guides[1], 'guides');
  for (const path of data.guides) {
    check(typeof path === 'string' && path.length <= 500 && path.endsWith('.md') && files.has(path) &&
      read(files.get(path)!, 'guide').trim(), 'guides');
  }
  const site = data.site;
  if (site !== undefined) check(typeof site === 'string' && site.length <= 500 && site.endsWith('/') &&
    paths.some(path => path.startsWith(site)), 'site');
  check(Array.isArray(data.needs) && data.needs.length <= 32, 'needs');
  const needs = data.needs.map(item => identity(fields(item, 'needs', ['id', 'publisher', 'version'])));
  check(new Set(needs.map(need => need.id)).size === needs.length, 'duplicate dependency');
  declarations(data);
  const digest = hash(JSON.stringify(paths.map(path => [path, hash(files.get(path)!)])));
  return { ...label, digest, needs, provider: Object.hasOwn(data, 'provides') };
}

/** Check one stage's proposed set against trusted pins from that stage. No I/O. */
export function validatePlugins(packages: readonly Files[], history: readonly Pin[] = []) {
  check(packages.length <= 32 && history.length <= 4096, 'set size');
  const publishers = new Map<string, string>(), digests = new Map<string, string>();
  function remember(pin: Pin) {
    const key = pin.id + '@' + pin.version;
    check(!publishers.has(pin.id) || publishers.get(pin.id) === pin.publisher, 'publisher conflict');
    check(!digests.has(key) || digests.get(key) === pin.digest, 'same version with different bytes');
    publishers.set(pin.id, pin.publisher);
    digests.set(key, pin.digest);
  }
  for (const pin of history) {
    identity(fields(pin, 'history', ['id', 'publisher', 'version', 'digest']));
    check(typeof pin.digest === 'string' && /^[a-f0-9]{64}$/.test(pin.digest), 'history.digest');
    remember(pin);
  }
  const pending = new Map<string, ReturnType<typeof inspectSnapshot>>();
  for (const files of packages) {
    const item = inspectSnapshot(files);
    remember(item);
    check(!pending.has(item.id), 'duplicate package');
    pending.set(item.id, item);
  }
  const ordered: Pin[] = [], visiting = new Set<string>(), done = new Set<string>();
  function visit(key: string) {
    if (done.has(key)) return;
    check(!visiting.has(key), 'dependency cycle');
    visiting.add(key);
    const { needs, provider: _provider, ...pin } = pending.get(key)!;
    for (const need of needs) {
      const found = pending.get(need.id);
      check(found && !found.provider && found.publisher === need.publisher && found.version === need.version, 'needs.' + need.id);
      visit(need.id);
    }
    ordered.push(pin);
    visiting.delete(key);
    done.add(key);
  }
  for (const key of [...pending.keys()].sort()) visit(key);
  return ordered;
}
