import { createHash } from 'node:crypto';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(value);
const label = value => typeof value === 'string' && /^[^\p{C}\p{Zl}\p{Zp}]{1,200}$/u.test(value) && /[\p{L}\p{N}]/u.test(value);
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hash = data => createHash('sha256').update(data).digest('hex');
const problem = (code, message) => ({ code, message });

function localFile(path) {
  if (typeof path !== 'string') return false;
  const parts = path.split('/');
  let here = '.';
  for (const [i, name] of parts.entries()) {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(name) || name.endsWith('.') ||
        /^(?:con|aux|prn|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name)) return false;
    here = join(here, name);
    const info = lstatSync(here);
    if (i === parts.length - 1) return info.isFile() && info.nlink === 1;
    if (!info.isDirectory()) return false;
  }
  return false;
}

// Deliberately narrower than the site compiler. Never open a path supplied by the manifest.
function configuration(read) {
  const bad = problem('config_shape', 'Use a format 1 wiblet.json with the documented site fields.');
  let m;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(read('wiblet.json'));
    m = JSON.parse(text);
    // Require the normal JSON spelling, ignoring inter-token whitespace. Reject duplicate keys.
    const compact = text.replace(/"(?:[^"\\]|\\.)*"|[ \t\r\n]+/g, token => token[0] === '"' ? token : '');
    if (JSON.stringify(m) !== compact) return bad;
  } catch {
    return bad;
  }
  const fields = ['format', 'id', 'name', 'template', 'fixtures', 'schema', 'parts', 'records', 'pictures'];
  if (!object(m) || m.format !== 1 || !Object.keys(m).every(key => fields.includes(key))) return bad;
  if (!id(m.id)) return problem('config_id', 'Set an ID starting with a lowercase letter, followed by lowercase letters, digits or dashes (63 characters maximum).');
  if (!label(m.name)) return problem('config_name', 'Set a one-line site name with a letter or number, up to 200 characters.');
  try {
    if (!localFile(m.template)) throw Error();
  } catch {
    return problem('config_template', 'Point template to a regular, unlinked project file using a portable relative path.');
  }
  const s = m.schema;
  if (s !== undefined || m.fixtures !== undefined) {
    try {
      if (!localFile(m.fixtures)) throw Error();
    } catch {
      return problem('config_fixtures', 'Provide schema and an unlinked local fixtures file together, or omit both.');
    }
    const invalid = problem('config_schema', 'Check schema label, unique field IDs, types, labels and the text titleField.');
    if (!object(s) || !label(s.label) || !Array.isArray(s.fields)) return invalid;
    const seen = new Set();
    for (const field of s.fields) {
      if (!object(field) || typeof field.id !== 'string' || !/^[a-z][a-zA-Z0-9_-]{0,62}$/.test(field.id) ||
          seen.has(field.id) || !label(field.label) ||
          !['text', 'long-text', 'date', 'choice', 'image', 'document', 'video'].includes(field.type)) return invalid;
      seen.add(field.id);
    }
    if (!s.fields.some(field => field.id === s.titleField && field.type === 'text')) return invalid;
  }
  return { site: m.id, fields: s?.fields.length ?? 0 };
}

// Match apps/server/src/project.ts build(). Traverse only the exact fixture inventory.
function fixture(site, read, pack) {
  if (!lstatSync('dist').isDirectory()) throw Error();
  const bytes = read('dist/wiblet-build.json');
  const m = JSON.parse(bytes.toString('utf8'));
  if (!object(m) || Object.keys(m).join(',') !== 'format,kind,publishable,site,project,digest,files' ||
      m.format !== 1 || m.kind !== 'fixture' || m.publishable !== false || m.site !== site ||
      !hex(m.project) || !object(m.files) || !Object.hasOwn(m.files, 'index.html') ||
      !bytes.equals(Buffer.from(JSON.stringify(m, null, 2) + '\n')) ||
      hash(JSON.stringify([m.project, m.files])) !== m.digest) throw Error();
  const paths = Object.keys(m.files);
  const folded = new Map();
  const tree = new Map([['dist', new Set(['wiblet-build.json'])]]);
  for (const [i, path] of paths.entries()) {
    if ((i && paths[i - 1] >= path) || !/^(?:[A-Za-z0-9_-]+\/)*index\.html$/.test(path) || !hex(m.files[path])) throw Error();
    let directory = 'dist';
    for (const name of path.split('/')) {
      if (pack) {
        const key = directory + '/' + name.toLowerCase();
        if (folded.has(key) && folded.get(key) !== name) throw Error();
        folded.set(key, name);
      }
      tree.get(directory).add(name);
      if (name === 'index.html') break;
      directory = join(directory, name);
      if (!tree.has(directory)) tree.set(directory, new Set());
    }
  }
  for (const [directory, names] of tree) {
    if (!lstatSync(directory).isDirectory()) throw Error();
    const actual = readdirSync(directory);
    if (actual.length !== names.size || !actual.every(name => names.has(name))) throw Error();
  }
  const files = [];
  let size = 0;
  function capture(path, data) {
    if (!pack) return;
    size += data.length;
    if (size > 4 * 1024 * 1024) throw Error();
    files.push({ path, base64: data.toString('base64') });
  }
  capture('wiblet-build.json', bytes);
  for (const path of paths) {
    const file = join('dist', path);
    if (!localFile(file)) throw Error();
    const data = read(file);
    if (hash(data) !== m.files[path]) throw Error();
    capture(path, data);
  }
  return { kind: 'fixture', publishable: false, sourceFreshness: 'unchecked', pages: paths.length, buildSha256: m.digest,
    ...(pack ? { encoding: 'base64', files } : {}) };
}

export function preflight(command, action, read) {
  if (process.versions.node.split('.')[0] !== '24') return problem('node_version', 'Use Node 24.');
  const config = configuration(read);
  if (config.code) return config;
  if (command === 'config') return { configFormat: 1, fields: config.fields, compiled: false };
  let build;
  try {
    build = fixture(config.site, read, command === 'export');
  } catch {
    return problem('fixture_invalid', 'Rebuild a clean fixture in dist with the trusted site compiler. Check site ID, inventory and file digests. Exports require unique case-insensitive paths and at most 4 MiB.');
  }
  if (command === 'build' || command === 'export') return build;
  const report = { ...build, stage: 'dev', capability: 'preview-synthetic', canPair: false, connected: false };
  if (action === 'doctor') return report;
  return { ...report, preview: '127.0.0.1', transport: 'private-mtls',
    requires: ['verified-installation', 'developer-and-device', 'personal-environment-and-epoch',
      'private-origin', 'owner-review', 'isolated-runtime-and-storage', 'fresh-credentials'] };
}

export function describePreflight(report) {
  if (report.configFormat) return 'Local configuration checks passed. Schema fields: ' + report.fields + '. No compilation.';
  const lines = ['Verified ' + report.pages + ' fixture pages. Not publishable. Source freshness unchecked.', 'Build SHA-256: ' + report.buildSha256];
  if (report.stage) lines.push('Personal Dev only. Synthetic preview. Offline, no pairing authority.');
  if (report.requires) lines.push('Plan: loopback preview over a private Bridge connection with mutual TLS.',
    'Still required: ' + report.requires.join(', '));
  return lines.join('\n');
}
