import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { column, describePlugin } from './describe.mjs';

export const MOST_COLUMNS = 4;
const SHOWN = ['form', 'text', 'long', 'email'];
const hash = data => createHash('sha256').update(data).digest('hex');

function need(ok, at, reason) {
  if (!ok) throw Error('Page preview refused at ' + at + ': ' + reason + '.');
}
function shape(value, at, required, optional = []) {
  need(value && typeof value === 'object' && !Array.isArray(value), at, 'expected an object');
  need(required.every(key => Object.hasOwn(value, key)), at, 'needs ' + required.join(', '));
  need(Object.keys(value).every(key => required.includes(key) || optional.includes(key)), at,
    'has a part that is not known here');
}
function id(value, at) {
  need(typeof value === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(value) && !Object.hasOwn(Object.prototype, value) &&
    value !== 'prototype', at, 'expected a short name in lowercase letters, digits and hyphens');
}
function words(value, limit, at) {
  need(typeof value === 'string' && value.trim() && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value), at,
    'expected 1 to ' + limit + ' plain characters');
}
// Compact JSON only. A repeated key or another spelling of a number is refused, never tidied.
function parse(text, at) {
  need(typeof text === 'string' && Buffer.byteLength(text) <= 65536, at, 'expected JSON text of up to 65,536 bytes');
  let value;
  try { value = JSON.parse(text); } catch { need(false, at, 'is not JSON'); }
  need(JSON.stringify(value) === text, at, 'is not in the exact form that JSON.stringify writes');
  return value;
}

/** Checks the page against the table and returns what it uses. Offline: a host still decides who sees any of it. */
function check(page, at, { table, name, operations, prefix, project }) {
  shape(page, at, ['version', 'id', 'title', 'right', 'read', 'blocks'],
    project ? ['move'] : ['personal', 'move', 'note', 'export', 'delete']);
  need(page.version === 2, at + '.version', 'expected 2');
  need(typeof page.id === 'string' && page.id.startsWith(prefix), at + '.id', 'expected to start with ' + prefix);
  id(page.id.slice(prefix.length), at + '.id');
  words(page.title, 40, at + '.title');
  const uses = [];
  function use(key, action, right, where, columns) {
    const operation = typeof key === 'string' ? operations.get(key) : undefined;
    need(operation?.action === action && operation.table === name, where, 'expected a ' + action + ' operation of this table');
    need(right === operation.right, where, 'expected the right ' + operation.right);
    uses.push({ operation, columns });
    return operation;
  }

  const last = Array.isArray(page.blocks) ? page.blocks.length - 1 : -1;
  need(last >= 0 && last <= 2, at + '.blocks', 'expected one table or list after at most one heading and one text');
  const kinds = new Set();
  for (const [index, block] of page.blocks.slice(0, last).entries()) {
    const where = at + '.blocks.' + index;
    shape(block, where, ['kind', 'words']);
    need(['heading', 'text'].includes(block.kind) && !kinds.has(block.kind), where, 'expected one heading or one text');
    kinds.add(block.kind);
    words(block.words, block.kind === 'heading' ? 40 : 120, where + '.words');
  }
  const block = page.blocks[last], where = at + '.blocks.' + last;
  shape(block, where, ['kind', 'columns', 'size']);
  need(['table', 'list'].includes(block.kind), where, 'expected a table or a list');
  need(Number.isInteger(block.size) && block.size >= 1 && block.size <= 30, where + '.size', 'expected 1 to 30');
  need(Array.isArray(block.columns) && block.columns.length >= 1 && block.columns.length <= MOST_COLUMNS,
    where + '.columns', 'expected 1 to ' + MOST_COLUMNS);
  const shown = [];
  for (const [index, item] of block.columns.entries()) {
    const place = where + '.columns.' + index;
    shape(item, place, ['field', 'label']);
    need(typeof item.field === 'string' && item.field !== 'state' && table.list.includes(item.field) &&
      !shown.some(other => other.name === item.field), place, 'expected another column that the table lists, other than state');
    words(item.label, 20, place + '.label');
    const found = column(table, item.field);
    need(SHOWN.includes(found.kind), place, 'a page can’t show this kind of column');
    shown.push(found);
  }
  // Wiblet draws the state of a record itself, so whoever opens the page needs that column too.
  need(!table.personal.includes('state'), at, 'the state of this table is personal');
  const personal = shown.filter(item => item.personal).map(item => item.name);
  need(!project || !personal.length, where + '.columns', 'a page of the site can’t show a personal column');
  if (!project) need(isDeepStrictEqual(page.personal ?? [], personal) && (!('personal' in page) || personal.length),
    at + '.personal', 'expected exactly the personal columns that the page shows, in their order');
  use(page.read, 'list', page.right, at + '.read', [...shown.map(item => item.name), 'state']);

  if ('move' in page) {
    shape(page.move, at + '.move', ['operation', 'right']);
    use(page.move.operation, 'move', page.move.right, at + '.move', ['state']);
  }
  if ('note' in page) {
    shape(page.note, at + '.note', ['operation', 'right', 'column']);
    const operation = use(page.note.operation, 'set', page.note.right, at + '.note', [page.note.column]);
    need(operation.columns.some(item => item.name === page.note.column), at + '.note.column', 'expected a column that the operation writes');
  }
  if ('export' in page) {
    shape(page.export, at + '.export', ['operation', 'right', 'columns']);
    const { columns } = page.export;
    const operation = use(page.export.operation, 'export', page.export.right, at + '.export', columns);
    need(Array.isArray(columns) && columns.length && new Set(columns).size === columns.length &&
      columns.every(key => operation.columns.some(item => item.name === key)), at + '.export.columns', 'expected different columns of the table');
  }
  if ('delete' in page) {
    shape(page.delete, at + '.delete', ['operation', 'right']);
    use(page.delete.operation, 'delete', page.delete.right, at + '.delete', []);
  }
  return uses;
}

/** Previews version 2 pages. Version 1 pages keep their own preview, previewRegistration. */
export function previewPages(files, history, descriptor, project) {
  const plugin = describePlugin(files, history);
  const { pin } = plugin;
  const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
  const input = parse(descriptor, 'descriptor');
  shape(input, 'descriptor', ['version', 'pin', 'table', 'pages', 'exports']);
  need(input.version === 2, 'version', 'expected 2');
  need(isDeepStrictEqual(input.pin, pin), 'pin', 'is for another package');
  need(typeof input.table === 'string' && Object.hasOwn(manifest.tables ?? {}, input.table), 'table', 'is not in this package');
  const table = manifest.tables[input.table];
  const operations = new Map(plugin.operations.map(operation => [operation.name.slice(pin.id.length + 1), operation]));
  const open = input.exports;
  need(Array.isArray(open) && new Set(open).size === open.length && open.every(key => typeof key === 'string' &&
    ['list', 'move'].includes(operations.get(key)?.action) && operations.get(key).table === input.table),
  'exports', 'expected different list or move operations of this table');

  function review(pages, prefix, site) {
    const at = site ? 'project.pages' : 'pages';
    need(Array.isArray(pages) && pages.length >= 1 && pages.length <= 8, at, 'expected 1 to 8');
    const reference = pages.map((page, index) => {
      const uses = check(page, at + '.' + index, { table, name: input.table, operations, prefix, project: site });
      return { origin: site ? 'project' : 'plugin', page: page.id, operations: uses.map(({ operation, columns }) => {
        const key = operation.name.slice(pin.id.length + 1);
        need(!site || open.includes(key), at + '.' + index, 'uses an operation that the plugin has not opened to the site');
        return { name: operation.name, major: operation.major, right: operation.right, effect: operation.effect,
          approval: operation.approval, description: operation.description, exported: open.includes(key), columns,
          personal: columns.filter(name => table.personal.includes(name)),
          // No list operation can read a column that the table doesn't list, so a page can't show what it replaces.
          ...(operation.action === 'set' && { readable: table.list.includes(columns[0]) }) };
      }) };
    });
    need(new Set(pages.map(page => page.id)).size === pages.length, at, 'two pages have the same id');
    return reference;
  }
  const reference = review(input.pages, pin.id + '.', false);
  let extension = null;
  if (project !== undefined) {
    shape(project, 'project', ['revision', 'file', 'digest', 'registration']);
    const { revision, file, digest, registration } = project;
    need(typeof revision === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision), 'project.revision', 'expected a full commit');
    need(registration === hash(descriptor), 'project.registration', 'is for other pages');
    const added = parse(file, 'project.file');
    need(digest === hash(file), 'project.digest', 'is for another file');
    shape(added, 'project.file', ['version', 'plugin', 'pages']);
    need(added.version === 2 && added.plugin === pin.id, 'project.file', 'expected version 2 and this plugin');
    reference.push(...review(added.pages, 'site.' + pin.id + '.', true));
    extension = { revision, digest, pages: added.pages };
  }
  return { version: 2, pin, registration: hash(descriptor), pages: input.pages, extension, reference,
    guides: manifest.guides.map(path => ({ path, digest: hash(files.get(path)) })),
    state: 'off', drawn: false, registered: false, grants: false, provider: false };
}
