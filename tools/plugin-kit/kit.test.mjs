import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syntheticOperations } from '../../internal/plugin/operations.mts';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { guestbook, page } from './example.test-data.mjs';

const dir = mkdtempSync(join(tmpdir(), 'plugin-kit-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const path = name => fileURLToPath(new URL(name, import.meta.url));
execFileSync(process.execPath, [path('build.mjs'), join(dir, 'kit')]);
const kit = await import(pathToFileURL(join(dir, 'kit/kit.mjs')));
const files = guestbook();
const described = kit.describePlugin(files);
const { pin } = described;
const hash = text => createHash('sha256').update(text).digest('hex');
const descriptor = (pages = [page()], rest = {}) =>
  JSON.stringify({ version: 2, pin, table: 'entry', exports: ['browse', 'mark'], pages, ...rest });
const preview = (...args) => kit.previewPages(files, [], descriptor(...args));

test('0.4.0 is inside unchanged, and the packed kit installs and type checks offline', () => {
  execFileSync(process.execPath, [path('../plugin-sdk/build.mjs'), join(dir, 'old')]);
  for (const entry of readdirSync(join(dir, 'old'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name === 'package.json') continue;
    const file = join(entry.parentPath, entry.name).slice(join(dir, 'old').length + 1);
    assert.deepEqual(readFileSync(join(dir, 'kit', file)), readFileSync(join(dir, 'old', file)), file);
  }
  const author = join(dir, 'author');
  mkdirSync(author);
  const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, encoding: 'utf8', env: {
    PATH: process.env.PATH, HOME: dir, npm_config_cache: join(dir, 'cache'), npm_config_offline: 'true',
    npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' } });
  const [pack] = JSON.parse(run(dir, 'npm', 'pack', './kit', '--json'));
  assert.equal(pack.version, '0.5.0');
  writeFileSync(join(author, 'package.json'), '{"private":true,"type":"module"}');
  run(author, 'npm', 'install', join(dir, pack.filename));
  const types = ['--strict', '--module', 'nodenext', '--target', 'es2022', '--noEmit'];
  cpSync(join(author, 'node_modules/@wiblet/plugin-kit/template'), join(author, 'guestbook'), { recursive: true });
  cpSync(join(author, 'node_modules/@wiblet/plugin-kit/example.mjs'), join(author, 'example.mjs'));
  run(author, process.execPath, 'example.mjs');
  // The 0.4.0 consumer runs against 0.5.0 as it is.
  for (const [from, to] of [['../plugin-sdk/consumer.mts', 'old.mts'], ['consumer.mts', 'new.mts']]) {
    cpSync(path(from), join(author, to));
    run(author, 'tsc', ...types, to);
  }
  run(author, process.execPath, 'old.mts');
  assert.deepEqual(JSON.parse(run(author, process.execPath, 'new.mts')),
    { sdk: '0.4.0', names: ['guestbook.browse', 'guestbook.mark'], valid: true, drawn: false });
});

test('every operation is described, and none is on', () => {
  assert.deepEqual(described.operations.map(item => [item.name, item.right, item.effect, item.approval,
    item.annotations.readOnlyHint, item.annotations.destructiveHint]), [
    ['guestbook.annotate', 'handle', 'write', 'current-grant', false, false],
    ['guestbook.browse', 'read', 'read', 'current-grant', true, false],
    ['guestbook.export', 'export', 'disclosure', 'separate-review', false, false],
    ['guestbook.mark', 'handle', 'write', 'current-grant', false, false],
    ['guestbook.remove', 'delete', 'destructive', 'separate-review', false, true],
  ]);
  assert.deepEqual(described.visitor, ['guestbook.submit']);
  assert.ok(described.operations.every(item => item.status === 'off' && !item.registered && !item.agents));
  assert.deepEqual(described.operations[1].columns.filter(item => item.personal).map(item => item.name), ['name', 'from', 'message']);
  assert.deepEqual(described.operations[1].columns.find(item => item.name === 'like'), { name: 'like', kind: 'link', personal: false });
});

test('a service that a plugin offers or asks for is named, off, and has no operation of its own', () => {
  const mailer = guestbook(manifest => {
    for (const key of ['tables', 'operations', 'rights']) delete manifest[key];
    Object.assign(manifest, { settings: { from: { type: 'email', required: true } },
      secrets: { key: { purpose: 'Send notices.', required: true, use: 'bearer', address: 'send' } },
      addresses: { send: { method: 'POST', url: 'https://mail.example.com/send' } },
      provides: [{ service: 'email.transactional', major: 1, secret: 'key', sender: 'from' }] });
  });
  assert.equal(validatePlugins([mailer]).length, 1);
  const result = kit.describePlugin(mailer);
  assert.deepEqual(result.services, [{ role: 'provider', service: 'email.transactional', major: 1, status: 'off' }]);
  assert.deepEqual([result.operations, result.visitor, described.services], [[], [], []]);
});

test('an input is valid here exactly when the host’s own rules take it', () => {
  const digest = 'd'.repeat(64), scope = { site: 'studio', stage: 'test', pin };
  const call = syntheticOperations(scope, [files], [{ id: 'question', to: 'guestbook.submit', digest, initial: 'new',
    fields: [{ id: 'message', kind: 'long', required: true, label: 'Message' }] }]);
  const person = { ...scope, enabled: true, kind: 'person', actor: 'reader', rights: ['read', 'handle', 'export', 'delete'],
    table: 'entry', rows: 'all', columns: Object.keys(JSON.parse(files.get('plugin.json')).tables.entry.columns), view: 'standard' };
  let rows = 0, attempts = 0;
  const attempt = () => 'synthetic-attempt-' + ++attempts;
  function record() {
    call({ ...scope, enabled: true, operation: 'guestbook.submit', kind: 'visitor', digest, trapped: false, key: attempt() },
    JSON.stringify({ operation: 'guestbook.submit', input: { form: 'question', digest, fields: { message: 'Hello ' + attempts } } }));
    return call({ ...person, operation: 'guestbook.browse' }, JSON.stringify({ operation: 'guestbook.browse',
      input: { columns: ['state'], offset: rows++, limit: 1 } })).rows[0];
  }
  const list = { columns: ['form', 'name', 'state'], offset: 0, limit: 50 };
  const cases = {
    browse: [list, { ...list, state: 'new' }, { ...list, columns: ['like'] }, { ...list, columns: ['note'] }, { ...list, columns: [] },
      { ...list, columns: ['form', 'form'] }, { ...list, limit: 51 }, { ...list, limit: 1.5 }, { ...list, offset: -1 }, { ...list, offset: 100001 },
      { ...list, state: 'gone' }, { ...list, actor: 'owner' }, { columns: ['form'], offset: 0 }, { ...list, columns: 'form' }],
    export: [{ ...list, columns: ['note', 'more', 'like'] }, { ...list, columns: ['unknown'] }, { ...list, columns: ['toString'] }],
    mark: [{ state: 'handled' }, { state: 'gone' }, { state: 'handled', version: 0 }, { state: 'handled', key: 'short' }, {}, { state: 'handled', extra: 1 }],
    annotate: [{ column: 'note', value: 'one\ntwo' }, { column: 'note', value: '' }, { column: 'tag', value: 'one' }, { column: 'tag', value: 'one\ntwo' },
      { column: 'tag', value: 'a\u2028b' }, { column: 'note', value: 'a\0' }, { column: 'note', value: '\ud800' }, { column: 'note', value: 'x'.repeat(5000) },
      { column: 'note', value: 'x'.repeat(5001) }, { column: 'message', value: 'x' }, { column: 'note', value: 1 }, { column: 'note' }],
    remove: [{}, { state: 'new' }, { version: '1' }],
  };
  let taken = 0, refused = 0;
  for (const [name, inputs] of Object.entries(cases)) for (const partial of inputs) {
    const change = !['browse', 'export'].includes(name);
    const { ref, version } = change ? record() : {};
    const input = change ? { ref, version, key: attempt(), ...partial } : partial;
    let host = true;
    const operation = 'guestbook.' + name;
    try { call({ ...person, operation }, JSON.stringify({ operation, input })); } catch { host = false; }
    if (host && name === 'remove') rows--;
    assert.equal(described.valid(operation, JSON.stringify(input)), host, operation + ' ' + JSON.stringify(partial).slice(0, 80));
    host ? taken++ : refused++;
  }
  assert.ok(taken >= 10 && refused >= 25, taken + ' taken, ' + refused + ' refused');
  for (const [name, text] of [['guestbook.submit', '{}'], ['toString', '{}'], ['guestbook.remove', 'null'], ['guestbook.remove', '[]'],
    ['guestbook.browse', ' ' + JSON.stringify(list)], ['guestbook.browse', '{"columns":["form"],"columns":["form"],"offset":0,"limit":1}']])
    assert.equal(described.valid(name, text), false);
});

test('a page may use up to four columns, a note, export and deletion, each with what it takes', () => {
  const result = preview();
  assert.deepEqual(result.reference[0].operations.map(item => [item.name, item.right, item.approval, item.columns, item.personal, item.readable]), [
    ['guestbook.browse', 'read', 'current-grant', ['name', 'message', 'form', 'state'], ['name', 'message'], undefined],
    ['guestbook.mark', 'handle', 'current-grant', ['state'], [], undefined],
    ['guestbook.annotate', 'handle', 'current-grant', ['note'], ['note'], false],
    ['guestbook.export', 'export', 'separate-review', ['form', 'state', 'message'], ['message'], undefined],
    ['guestbook.remove', 'delete', 'separate-review', [], [], undefined],
  ]);
  assert.deepEqual([result.state, result.drawn, result.registered, result.grants, result.provider], ['off', false, false, false, false]);
});

test('what is refused says where, and never repeats what was written', () => {
  const table = (columns, rest) => page({ blocks: [{ kind: 'table', size: 20, columns }], ...rest });
  const label = 'Label', secret = 'zz-not-for-a-message';
  for (const [change, where] of [
    [page({ personal: ['name'] }), 'pages.0.personal'], [page({ personal: ['message', 'name'] }), 'pages.0.personal'],
    [table([{ field: 'form', label }], { personal: [] }), 'pages.0.personal'],
    [table([{ field: 'note', label }]), 'pages.0.blocks.0.columns.0'], [table([{ field: 'like', label }]), 'pages.0.blocks.0.columns.0'],
    [table([{ field: 'state', label }]), 'pages.0.blocks.0.columns.0'], [table([{ field: secret, label }]), 'pages.0.blocks.0.columns.0'],
    [table(['form', 'name', 'from', 'message', 'form'].map(field => ({ field, label }))), 'pages.0.blocks.0.columns'],
    [page({ note: { operation: 'annotate', right: 'handle', column: 'message' } }), 'pages.0.note.column'],
    [page({ note: { operation: 'mark', right: 'handle', column: 'note' } }), 'pages.0.note'],
    [page({ export: { operation: 'export', right: 'read', columns: ['form'] } }), 'pages.0.export'],
    [page({ export: { operation: 'export', right: 'export', columns: [secret] } }), 'pages.0.export.columns'],
    [page({ export: { operation: 'export', right: 'export', columns: 'form' } }), 'pages.0.export.columns'],
    [page({ delete: { operation: 'export', right: 'delete' } }), 'pages.0.delete'],
    [page({ delete: { operation: 'toString', right: 'delete' } }), 'pages.0.delete'],
    [page({ read: 'export' }), 'pages.0.read'], [page({ custom: { element: secret, tokens: 1 } }), 'pages.0'],
    [page({ [secret]: 1 }), 'pages.0'], [page({ id: 'site.guestbook.entries' }), 'pages.0.id'],
    [page({ title: 'a\u202eb' }), 'pages.0.title'], [page({ version: 1 }), 'pages.0.version'],
    [page({ blocks: [] }), 'pages.0.blocks'], [null, 'pages.0'],
  ]) assert.throws(() => preview([change]), error => error.message.startsWith('Page preview refused at ' + where + ':') &&
    !error.message.includes(secret), JSON.stringify(change));
  assert.throws(() => preview([page(), page()]), /at pages: two pages/);
  assert.throws(() => preview([page()], { exports: ['export'] }), /at exports/);
  assert.throws(() => preview([page()], { pin: { ...pin, digest: 'a'.repeat(64) } }), /at pin/);
  assert.throws(() => preview([page()], { table: 'constructor' }), /at table/);
  assert.throws(() => kit.previewPages(files, [], ' ' + descriptor()), /exact form/);
  const shut = guestbook(manifest => { manifest.tables.entry.personal.push('state'); });
  const other = kit.describePlugin(shut).pin;
  assert.throws(() => kit.previewPages(shut, [], descriptor([page()], { pin: other })), /state of this table is personal/);
});

test('a page of the site gets opened operations and no personal column, note, export or deletion', () => {
  const site = { version: 2, id: 'site.guestbook.queue', title: 'Inbox', right: 'read', read: 'browse',
    blocks: [{ kind: 'list', size: 10, columns: [{ field: 'form', label: 'Form' }] }] };
  function extend(change = {}, exports = ['browse'], rest = {}) {
    const text = descriptor([page()], { exports });
    const file = JSON.stringify({ version: 2, plugin: 'guestbook', pages: [{ ...site, ...change }] });
    return kit.previewPages(files, [], text, { revision: 'a'.repeat(40), file, digest: hash(file), registration: hash(text), ...rest });
  }
  assert.equal(extend().reference[1].origin, 'project');
  assert.equal(extend().extension.pages[0].id, 'site.guestbook.queue');
  assert.throws(() => extend({}, []), /not opened to the site/);
  assert.throws(() => extend({ move: { operation: 'mark', right: 'handle' } }), /not opened to the site/);
  assert.throws(() => extend({ blocks: [{ kind: 'list', size: 10, columns: [{ field: 'name', label: 'Name' }] }] }), /personal column/);
  for (const key of ['personal', 'note', 'export', 'delete']) assert.throws(() => extend({ [key]: page()[key] }), /at project\.pages\.0:/);
  for (const rest of [{ digest: hash('') }, { registration: hash('') }, { revision: 'main' }]) assert.throws(() => extend({}, ['browse'], rest));
});
