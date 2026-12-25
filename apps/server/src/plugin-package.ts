import { inspectSnapshot } from '../../../internal/plugin/validate.mts';
import { constants } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const FILE = 1024 * 1024, MANIFEST = 64 * 1024, TOTAL = 4 * FILE;
const fail = (why: string): never => { throw new Error(why); };
const decode = (bytes: Buffer, path: string) => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return fail(`${path} must be UTF-8 text.`); }
};

/** Inventory a stationary local folder. No package name is used as a path to open. */
async function inventory(folder: string) {
  const files = new Map<string, Buffer>(), paths = new Set<string>();
  let left = TOTAL;
  async function walk(dir: string, prefix: string, depth: number) {
    if (depth > 8) fail('A plugin folder is more than eight levels deep.');
    const entries = await opendir(dir);
    for await (const { name } of entries) {
      const path = prefix + name, at = join(dir, name);
      if (paths.size >= 256) fail('A plugin can have at most 256 files and folders.');
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name) || name.endsWith('.') || paths.has(path.toLowerCase())) {
        fail('Use distinct file names with letters, digits, underscores, dots and hyphens.');
      }
      paths.add(path.toLowerCase());
      const was = await lstat(at);
      if (was.isDirectory()) { await walk(at, path + '/', depth + 1); continue; }
      if (!was.isFile() || was.nlink !== 1) fail(`${path} must be an ordinary file, without links.`);
      if (was.size > (path === 'plugin.json' ? MANIFEST : FILE)) fail(`${path} is too large.`);
      if ((left -= was.size) < 0) fail('The plugin is larger than 4 MiB.');
      const file = await open(at, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const now = await file.stat();
        if (!now.isFile() || now.dev !== was.dev || now.ino !== was.ino || now.nlink !== 1 || now.size !== was.size) fail(`${path} changed while being read.`);
        const bytes = Buffer.alloc(was.size + 1);
        let n = 0;
        while (n < bytes.length) {
          const { bytesRead } = await file.read(bytes, n, bytes.length - n, n);
          if (!bytesRead) break;
          n += bytesRead;
        }
        if (n !== was.size || (await file.stat()).ctimeMs !== now.ctimeMs) fail(`${path} changed while being read.`);
        files.set(path, bytes.subarray(0, n));
      } finally { await file.close(); }
    }
  }
  const root = resolve(folder);
  if (!(await lstat(root)).isDirectory()) fail('Choose a plugin folder, without a link.');
  await walk(root, '', 0);
  return files;
}

type Fields = Record<string, unknown>;
function object(value: unknown, where: string): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${where} must be an object.`);
  return value as Fields;
}
function words(value: unknown, where: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500 || /[\p{Cc}\p{Cs}\p{Cf}]/u.test(value)) return fail(`${where} needs plain text of up to 500 characters.`);
  return value;
}
function identity(data: Fields, where: string) {
  const key = (field: string) => {
    const value = words(data[field], where + '.' + field);
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(value)) fail(`${where}.${field} needs a lowercase ID.`);
    return value;
  };
  const version = words(data.version, where + '.version');
  if (!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version)) fail(`${where}.version needs an exact version such as 1.0.0.`);
  return { publisher: key('publisher'), id: key('id'), version };
}

function readManifest(source: string) {
  let parsed: unknown;
  try { parsed = JSON.parse(source); } catch { return fail('plugin.json is not valid JSON.'); }
  // JSON.parse accepts duplicate keys. Read the tokens of the valid JSON once
  // so escaped spellings cannot hide an earlier declaration.
  const stack: Set<string>[] = [];
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)) {
    if (token === '{' || token === '[') {
      if (stack.length >= 24) fail('plugin.json is nested too deeply.');
      stack.push(new Set());
    } else if (token === '}' || token === ']') stack.pop();
    else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0, -1)), fields = stack.at(-1)!;
      if (fields.has(key)) fail('plugin.json repeats a key.');
      fields.add(key);
    }
  }
  return object(parsed, 'plugin.json');
}

// Preserve the folder diagnostics. The shared validator checks the same bytes before returning any pin.
async function inspectFolder(folder: string) {
  const files = await inventory(folder);
  const required = (path: string) => files.get(path) ?? fail(`The plugin is missing ${path}.`);
  const data = readManifest(decode(required('plugin.json'), 'plugin.json'));
  const allowed = ['publisher', 'id', 'version', 'contract', 'name', 'says', 'needs', 'guides', 'site', 'tables', 'operations', 'rights',
    'settings', 'secrets', 'addresses', 'uses', 'provides'];
  for (const key of Object.keys(data)) if (!allowed.includes(key)) fail(`Unsupported plugin.json field ${JSON.stringify(key).slice(0, 80)}.`);
  if (data.contract !== 1) fail('plugin.json must use contract 1.');
  const label = identity(data, 'plugin.json');
  const name = words(data.name, 'name'), says = words(data.says, 'says');
  if (!Array.isArray(data.guides) || data.guides.length !== 2 || data.guides[0] === data.guides[1]) return fail('Give two different guides, for users and developers.');
  const guides = data.guides.map((value, i) => {
    const path = words(value, `guides[${i}]`);
    if (!path.endsWith('.md') || !decode(required(path), path).trim()) fail(`${path} must be a nonempty Markdown guide.`);
    return path;
  });
  if (data.site !== undefined) {
    const site = words(data.site, 'site');
    if (!site.endsWith('/') || ![...files.keys()].some(path => path.startsWith(site))) fail('site must name a nonempty folder in the plugin, ending in /.');
  }
  for (const key of ['tables', 'operations', 'rights']) {
    if (data[key] === undefined) continue;
    for (const [id, value] of Object.entries(object(data[key], key))) {
      if (!/^[a-z][a-z0-9-]{0,62}$/.test(id)) fail(`Invalid name in ${key}.`);
      if (key === 'rights') words(value, key + '.' + id);
      else object(value, key + '.' + id);
    }
  }
  if (!Array.isArray(data.needs) || data.needs.length > 32) return fail('needs must list at most 32 dependencies.');
  const seen = new Set<string>();
  const needs = data.needs.map((value, i) => {
    const where = `needs[${i}]`, item = object(value, where), need = identity(item, where);
    if (Object.keys(item).length !== 3) fail(`${where} takes only publisher, id and version.`);
    if (seen.has(need.id)) fail(`${label.id} lists ${need.id} twice.`);
    seen.add(need.id);
    return need;
  });
  const { digest, provider } = inspectSnapshot(files);
  return { item: { ...label, contract: 1 as const, name, says, guides, needs, digest }, provider };
}

/** A valid declaration is never authority to use it. */
export async function inspectPlugin(folder: string) {
  return (await inspectFolder(folder)).item;
}

/** Inspect one proposed set, with each dependency before its users. No installed state. */
export async function inspectPlugins(folders: readonly string[]) {
  if (folders.length > 32) fail('Choose at most 32 plugin folders.');
  type Plugin = Awaited<ReturnType<typeof inspectPlugin>>;
  const chosen = new Map<string, Plugin>(), providers = new Set<string>();
  for (const folder of folders) {
    const { item, provider } = await inspectFolder(folder), other = chosen.get(item.id);
    if (provider) providers.add(item.id);
    if (other) {
      if (other.publisher !== item.publisher) fail(`${item.id} has two publishers: ${other.publisher} and ${item.publisher}.`);
      if (other.version !== item.version) fail(`${item.id} has two versions: ${other.version} and ${item.version}.`);
      if (other.digest !== item.digest) fail(`${item.id} ${item.version} has different bytes under the same version.`);
      fail(`${item.id} was supplied twice.`);
    }
    chosen.set(item.id, item);
  }

  const ordered: Plugin[] = [], done = new Set<string>(), chain: string[] = [];
  function visit(item: Plugin) {
    if (done.has(item.id)) return;
    if (chain.includes(item.id)) fail(`Plugin dependency cycle: ${[...chain, item.id].join(' -> ')}.`);
    chain.push(item.id);
    for (const need of item.needs) {
      const found = chosen.get(need.id);
      const request = `${chain.join(' -> ')} needs ${need.publisher}/${need.id}@${need.version}`;
      if (!found) return fail(`${request}, which is missing.`);
      if (found.publisher !== need.publisher || found.version !== need.version) {
        fail(`${request}, but found ${found.publisher}/${found.id}@${found.version}.`);
      }
      if (providers.has(found.id)) fail(`${request}, but a provider must be selected separately.`);
      visit(found);
    }
    chain.pop();
    done.add(item.id);
    ordered.push(item);
  }
  for (const id of [...chosen.keys()].sort()) visit(chosen.get(id)!);
  return ordered;
}
