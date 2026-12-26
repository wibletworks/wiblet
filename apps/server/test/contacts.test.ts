import assert from 'node:assert/strict';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { contactTool as op } from '../../../internal/plugin/contact-contract.mts';
import { installOff, installedOff } from '../../../internal/plugin/store.mts';
import { contacts } from '../src/contacts.ts';
import { files, fixture, scope } from './contacts-kit.ts';

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'contact-check-'));
  const open = () => new DatabaseSync(join(dir, 'private.sqlite'));
  const db = open();
  t.after(() => { db.close(); rmSync(dir, { recursive: true }); });
  return { ...fixture(db), db, open };
}
const search = { query: '', state: 'active', offset: 0 };
const create = { request: 'add', name: 'Alex' };
const denied = { status: 'unavailable' };
const refused = { status: 'not-applied' };

test('the package is pinned and discovery, execution and revocation share the same authority', async t => {
  const { db, rpc, send, call, access, operations } = setup(t);
  const changed = new Map(files);
  changed.set('guides/use.md', Buffer.from('changed'));
  assert.throws(() => contacts(db, scope, changed, () => access));
  assert.throws(() => contacts(db, { ...scope, stage: 'production' as 'test' }, files, () => access));
  assert.equal((await send('initialize')).serverInfo.name, 'wiblet');
  assert.equal((await send('tools/list')).tools.length, 8);
  assert.equal(await rpc(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: op('create'), arguments: create } })), undefined);
  assert.deepEqual((await call(op('list'), search)).rows, []);
  assert.deepEqual(await call(op('create'), { ...create, site: 'other' }), { status: 'invalid' });
  operations.clear();
  operations.add('core_entry_set_field_v1');
  assert.deepEqual(await send('tools/list'), { tools: [] });
  assert.deepEqual(await call(op('create'), create), denied);
  operations.add(op('list'));
  assert.equal((await send('tools/list')).tools[0].name, op('list'));
  access.enabled = false;
  assert.deepEqual(await call(op('list'), search), denied);
  access.enabled = true;
  access.expires = 0;
  assert.deepEqual(await send('tools/list'), { tools: [] });
});

test('same names remain separate across restart, stale writes and lost answers', async t => {
  const h = setup(t);
  const one = await h.call(op('create'), create);
  const two = await h.call(op('create'), { ...create, request: 'next' });
  assert.notEqual(one.ref, two.ref);
  const second = h.open();
  try {
    const { call } = fixture(second);
    assert.deepEqual(await call(op('create'), create), one);
    assert.deepEqual(await call(op('create'), { ...create, name: 'other' }), { status: 'mismatch' });
    const edit = { ref: one.ref, revision: 1, request: 'change', name: 'Robin' };
    assert.deepEqual(await call(op('edit'), edit), one);
    assert.deepEqual(await h.call(op('edit'), { ...edit, request: 'late' }), { status: 'stale' });
    assert.equal((await h.call(op('list'), { ...search, query: 'rob' })).rows[0].ref, one.ref);
    assert.deepEqual(await h.call(op('archive'), { ref: one.ref, revision: 2, request: 'archive' }), one);
    assert.deepEqual((await call(op('list'), search)).rows.map((r: { ref: string }) => r.ref), [two.ref]);
    assert.equal((await call(op('list'), { ...search, state: 'archived' })).rows[0].ref, one.ref);
  } finally { second.close(); }
});

test('row filtering precedes paging, and hidden tags and activity leave the detail unchanged', async t => {
  const h = setup(t);
  const { ref } = await h.call(op('create'), create);
  for (let i = 0; i < 22; i++) await h.call(op('create'), { request: 'hidden' + i, name: 'A hidden' });
  const reader = fixture(h.db);
  reader.access.visible = id => id === ref;
  reader.operations.delete('contacts_directory_read_tags_v1');
  reader.access.sourceVisible = () => false;
  const before = await reader.call(op('read'), { ref });
  assert.deepEqual(await reader.call(op('list'), search), { status: 'ok', rows: [before.person], more: false });
  const tags = { ref, revision: 1, request: 'tag', tags: 'private' };
  assert.deepEqual(await reader.call(op('tags'), tags), denied);
  assert.equal((await h.call(op('tags'), tags)).status, 'saved');
  h.reviews.set('proof', h.review(ref, 'link', 0));
  assert.equal((await h.call(op('link'), { request: 'link', ref, review: 'proof' })).status, 'saved');
  assert.deepEqual(await reader.call(op('read'), { ref }), before);
  reader.access.visible = () => false;
  assert.deepEqual(await reader.call(op('read'), { ref }), denied);
  assert.deepEqual(await reader.call(op('create'), create), denied);
});

test('installation, site, stage and instance isolate identical requests, records and reviews', async t => {
  const h = setup(t);
  const { ref } = await h.call(op('create'), create);
  for (const change of [{ installation: 'other' }, { site: 'other' }, { stage: 'dev' as const }, { instance: 'other' }]) {
    const other = fixture(h.db, { ...scope, ...change });
    assert.deepEqual(await other.call(op('read'), { ref }), denied);
    const local = await other.call(op('create'), create);
    assert.notEqual(local.ref, ref);
    other.reviews.set('wrong', h.review(local.ref, 'link', 0));
    assert.deepEqual(await other.call(op('link'), { request: 'r', ref: local.ref, review: 'wrong' }), refused);
    Object.assign(h.access, change);
    assert.deepEqual(await h.call(op('read'), { ref }), denied);
    Object.assign(h.access, scope);
  }
});

test('reviewed history is reversible and source access is checked afresh', async t => {
  const h = setup(t);
  const { ref } = await h.call(op('create'), create);
  const link = { ref, request: 'link', review: 'one' };
  h.reviews.set('one', { ...h.review(ref, 'link', 0), reviewer: h.access.actor });
  assert.deepEqual(await h.call(op('link'), link), refused);
  h.reviews.set('one', h.review(ref, 'link', 0, 2));
  assert.deepEqual(await h.call(op('link'), link), refused);
  h.reviews.set('one', h.review(ref, 'link', 0));
  const done = await h.call(op('link'), link);
  assert.equal(done.status, 'saved');
  assert.deepEqual(await h.call(op('link'), link), done);
  const detach = { ref, request: 'detach', review: 'two' };
  h.reviews.set('two', h.review(ref, 'detach', 0));
  assert.deepEqual(await h.call(op('detach'), detach), refused);
  h.reviews.set('two', h.review(ref, 'detach', 1));
  assert.equal((await h.call(op('detach'), detach)).status, 'saved');
  const detail = await h.call(op('read'), { ref });
  assert.deepEqual(detail.person.history.map((r: { action: string }) => r.action), ['link', 'detach']);
  assert.equal(JSON.stringify(detail).includes('proof'), false);
  h.access.sourceVisible = () => false;
  assert.deepEqual(await h.call(op('link'), link), denied);
  assert.equal('history' in (await h.call(op('read'), { ref })).person, false);
});

test('WAL contention and expiry fail closed without leaking the directory or a receipt', async t => {
  const h = setup(t);
  h.db.exec('PRAGMA journal_mode=WAL');
  const { ref } = await h.call(op('create'), create);
  const second = h.open();
  try {
    second.exec('BEGIN IMMEDIATE');
    assert.deepEqual(await h.call(op('read'), { ref }), denied);
    assert.deepEqual(await h.call(op('create'), create), denied);
    assert.deepEqual(h.service.tools(), []);
    assert.equal(h.db.isTransaction, false);
    second.exec('ROLLBACK');
    h.access.visible = () => { h.access.expires = 1; return true; };
    assert.deepEqual(await h.call(op('read'), { ref }), denied);
  } finally { second.close(); }
});

test('the reviewed package installs off with no credentials or provider', async t => {
  const root = mkdtempSync(join(tmpdir(), 'contact-package-'));
  t.after(() => rmSync(root, { recursive: true }));
  const store = join(root, 'store'), source = join(root, 'source');
  mkdirSync(store, { mode: 0o700 });
  cpSync(new URL('../../../plugins/contacts/', import.meta.url), source, { recursive: true });
  chmodSync(source, 0o700);
  assert.equal(scope.digest, '0590c0ffd8875eb16b2db428d14cea282d4d71fa30eed97e893819e1544f28f0');
  const pin = await installOff(store, source, scope.digest);
  assert.equal(pin.state, 'off');
  assert.deepEqual(await installedOff(store), [pin]);
});

test('a hidden new contact rolls back before either reference or request receipt is released', async t => {
  const h = setup(t);
  let checked = false;
  h.access.visible = ref => {
    checked = !!h.db.prepare('SELECT 1 FROM contacts_directory WHERE ref=?').get(ref);
    return false;
  };
  assert.deepEqual(await h.call(op('create'), create), denied);
  assert.equal(checked, true);
  assert.deepEqual(await h.call(op('create'), create), denied);
  assert.equal(h.db.prepare('SELECT count(*) AS n FROM contacts_directory').get()?.n, 0);
  assert.equal(h.db.prepare('SELECT count(*) AS n FROM contacts_requests').get()?.n, 0);
  h.access.visible = () => true;
  const saved = await h.call(op('create'), create);
  assert.equal(saved.status, 'saved');
  assert.deepEqual(await h.call(op('create'), create), saved);
  assert.equal((await h.call(op('list'), search)).rows.length, 1);
});

test('a mistyped review is correctable while an inaccessible receipt stays uncertain', async t => {
  const h = setup(t);
  const { ref } = await h.call(op('create'), create);
  const args = { ref, review: 'typo', request: 'attempt' };
  assert.deepEqual(await h.call(op('link'), args), refused);
  assert.equal(h.db.prepare('SELECT 1 FROM contacts_requests WHERE request=?').get(args.request), undefined);
  h.reviews.set('approved', h.review(ref, 'link', 0));
  const corrected = { ref, review: 'approved', request: 'corrected' };
  const answer = await h.call(op('link'), corrected);
  assert.equal(answer.status, 'saved');
  h.reviews.clear();
  h.access.sourceVisible = () => false;
  assert.deepEqual(await h.call(op('link'), corrected), denied);
  h.access.sourceVisible = () => true;
  assert.deepEqual(await h.call(op('link'), corrected), answer);
  assert.equal(h.db.prepare('SELECT count(*) AS n FROM contacts_history').get()?.n, 1);
});
