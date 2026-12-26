import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { registerPages, extendPages } from './plugin-pages.js';
import { generate } from './index.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
function requireValid(value) {
  if (!value) throw Error('Invalid registration');
}

// Only compact JSON data crosses this boundary. Reject duplicate keys, alternate
// number spellings and unsupported attributes rather than silently normalizing.
function parse(text) {
  requireValid(typeof text === 'string' && Buffer.byteLength(text) <= 65536);
  const value = JSON.parse(text);
  requireValid(JSON.stringify(value) === text);
  return value;
}

export function previewRegistration(files, history, descriptor, project) {
  try {
    requireValid(Array.isArray(history));
    const { report } = generate(files, history);
    const { pin, mcp } = report;
    const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
    const input = parse(descriptor);
    const { table, pages, exports } = input;
    requireValid(same(input, { version: 1, pin, table, pages, exports }) &&
      typeof table === 'string' && Object.hasOwn(manifest.tables, table) &&
      Array.isArray(exports) && new Set(exports).size === exports.length);
    const target = manifest.tables[table];
    requireValid(target.list.includes('state') && !target.personal.includes('state'));
    const operations = Object.create(null);
    for (const candidate of mcp.candidates) {
      const name = candidate.name.slice(pin.id.length + 1);
      const op = manifest.operations[name];
      if ((op.of ?? op.in) === table) operations[name] = op;
    }
    requireValid(exports.every(key => typeof key === 'string' && Object.hasOwn(operations, key)));
    const list = target.list.filter(key => key === 'form' && !target.personal.includes(key));
    // Reserved synthetic labels. A proposal has no live stage or actor.
    const reg = { site: 'preview', stage: 'offline', plugin: pin.id, pin: pin.digest,
      table, list, states: target.columns.state, operations, publicOperations: exports };
    const base = registerPages(reg, pages);
    let extension = null;
    if (project !== undefined) {
      const { revision, file, digest, registration } = project;
      requireValid(same(project, { revision, file, digest, registration }) &&
        typeof revision === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) &&
        registration === hash(descriptor));
      const data = parse(file);
      requireValid(hash(file) === digest);
      const result = extendPages(base, { site: reg.site, stage: reg.stage, pin: reg.pin, revision }, data);
      extension = { revision, digest, pages: result.project.pages };
    }
    const describe = (page, origin) => {
      const references = [page.read, ...(page.move ? [page.move.operation] : [])];
      return { origin, page: page.id, operations: references.map(key => {
        const op = operations[key];
        return { name: pin.id + '.' + key, major: 1, right: op.by, effect: op.do === 'list' ? 'read' : 'write',
          description: manifest.rights[op.by], exported: exports.includes(key) };
      }) };
    };
    return { version: 1, pin, registration: hash(descriptor), pages: base.pages, extension,
      reference: [...base.pages.map(page => describe(page, 'plugin')),
        ...(extension?.pages ?? []).map(page => describe(page, 'project'))],
      guides: manifest.guides.map(path => ({ path, digest: hash(files.get(path)) })),
      mcp, state: 'off', registered: false, grants: false, provider: false };
  } catch {
    throw Error('Registration preview unavailable');
  }
}
