import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { operationStorage, type Decision } from './operation-storage.mts';
import { validatePlugins } from './validate.mts';
import type { CheckedForm } from './operations.mts';

const guide = readFileSync(new URL('../../docs/architecture/02a-plugin-system.md', import.meta.url), 'utf8');
const manifest = guide.split('```json\n')[1]!.split('```')[0]!;
const packages = [new Map([
  ['plugin.json', Buffer.from(manifest)], ['site/example.js', Buffer.from('throw Error()')],
  ['guides/use.md', Buffer.from('Use')], ['guides/build.md', Buffer.from('Build')],
])];
const scope = {
  site: 'workshop', stage: 'test', database: 'test-db', pin: validatePlugins(packages)[0]!,
  schema: createHash('sha256').update(JSON.stringify(JSON.parse(manifest).tables)).digest('hex'),
  candidate: 'sha256:' + 'a'.repeat(64), generation: 4,
};
const digest = 'd'.repeat(64);
const form: CheckedForm = { id: 'question', digest, initial: 'new', answers: 'more', to: 'forms.send',
  fields: [
    { id: 'message', label: 'Question', kind: 'long', required: true },
    { id: 'day', label: 'When?', kind: 'date', required: true },
    { id: 'private', label: 'Private', kind: 'line', required: true },
  ],
};
const issued = 2_000_000_000_000;
const visitor: Decision = { ...scope, enabled: true, kind: 'visitor', key: 'visitor-attempt-1',
  operation: 'forms.send', digest, trapped: false, issued };
const person: Decision = { ...scope, enabled: true, kind: 'person', actor: 'reader', table: 'enquiry',
  rows: 'all', columns: ['state', 'message', 'more', 'note'], rights: ['read', 'handle', 'export', 'delete'],
  operation: 'forms.read', view: 'standard', issued };
const send = { form: form.id, digest, fields: { message: 'Hello', day: '2028-02-29', private: 'Hidden' } };
const page = { limit: 20, offset: 0, columns: ['state', 'message'] };
const wire = (operation: string, input: unknown) => JSON.stringify({ operation, input });

function fixture(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'synthetic-operations-'));
  const file = join(folder, 'fixture.sqlite');
  const secret = randomBytes(32);
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(folder, { recursive: true, force: true }); });
  let now = issued;
  const connect = (mode: 'open' | 'create') => operationStorage(db, scope, secret, packages, [form], mode, () => now);
  let invoke = connect('create');
  function call(decision: Decision, input: unknown) {
    return invoke(() => decision, wire(decision.operation, input));
  }
  function read(decision: Decision = person, input = page) {
    const result = call(decision, input);
    assert.equal(result.result, 'page');
    return result.rows;
  }
  return { call, read, secret, get db() { return db; }, get invoke() { return invoke; },
    advance(ms: number) { now += ms; },
    reopen() { db.close(); db = new DatabaseSync(file); invoke = connect('open'); },
  };
}

test('lost commit reply survives reopen, with exact retry, row CAS and delete replay', t => {
  const f = fixture(t);
  const exec = f.db.exec.bind(f.db);
  t.mock.method(f.db, 'exec', (sql: string) => {
    exec(sql);
    if (sql === 'COMMIT') throw Error('lost reply');
  });
  assert.equal(f.call(visitor, send).result, 'unknown');
  f.reopen();
  assert.equal(f.call(visitor, send).result, 'added');
  assert.equal(f.call(visitor, { ...send, fields: { ...send.fields, message: 'Other' } }).result, 'refused');
  const rows = f.read();
  assert.equal(rows.length, 1);
  const ref = rows[0]!.ref;
  const handler = { ...person, operation: 'forms.sort', changeKey: 'change-attempt-1' };
  const move = { ref, version: 1, key: 'change-attempt-1', state: 'handled' };
  assert.equal(f.call({ ...handler, changeKey: 'wrong-attempt-01' }, move).result, 'refused');
  assert.equal(f.call(handler, move).result, 'changed');
  f.reopen();
  assert.equal(f.call(handler, move).result, 'changed');
  assert.equal(f.call(handler, { ...move, state: 'open' }).result, 'refused');
  assert.equal(f.call({ ...handler, changeKey: 'change-attempt-2' }, { ...move, key: 'change-attempt-2', state: 'open' }).result, 'refused');
  assert.equal(f.call({ ...handler, rights: ['read'] }, move).result, 'refused');
  assert.equal(f.read()[0]!.version, 2);
  const note = { ref, version: 2, key: 'change-attempt-2', column: 'note', value: 'Follow up' };
  assert.equal(f.call({ ...person, operation: 'forms.note', changeKey: note.key }, note).result, 'changed');
  const remove = { ref, version: 3, key: 'change-attempt-3' };
  const deleter = { ...person, operation: 'forms.delete', changeKey: remove.key };
  assert.equal(f.call(deleter, remove).result, 'changed');
  f.reopen();
  assert.equal(f.call(deleter, remove).result, 'changed');
  assert.equal(f.call(visitor, send).result, 'added');
  assert.deepEqual(f.read(), []);
  assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM attempts').all()), /Hello|Follow up|Hidden|reader/);
});

test('revocation before commit rolls back both record and attempt and suppresses reads', t => {
  const f = fixture(t);
  function revoke(access: Decision, input: unknown) {
    let calls = 0;
    const result = f.invoke(() => {
      assert.ok(f.db.isTransaction);
      return ++calls === 1 ? access : { ...access, enabled: false };
    }, wire(access.operation, input));
    assert.equal(calls, 2);
    assert.deepEqual(result, { result: 'refused' });
  }
  revoke(visitor, send);
  assert.deepEqual(f.read(), []);
  assert.equal(f.db.prepare('SELECT * FROM attempts').all().length, 0);
  f.call(visitor, send);
  revoke(person, page);
  const ref = f.read()[0]!.ref;
  revoke({ ...person, operation: 'forms.sort', changeKey: 'change-attempt-1' }, { ref, key: 'change-attempt-1', version: 1, state: 'open' });
  assert.equal(f.read()[0]!.version, 1);
  assert.equal(f.db.prepare('SELECT * FROM attempts').all().length, 1);
});

test('destination, schema, key, grant and form bindings fail closed', t => {
  const f = fixture(t);
  for (const patch of [{ database: 'other' }, { stage: 'other' }, { site: 'other' },
    { schema: '0'.repeat(64) }, { candidate: 'sha256:' + 'c'.repeat(64) }, { generation: 5 },
    { pin: { ...scope.pin, version: '1.2.3' } }]) {
    assert.throws(() => operationStorage(f.db, { ...scope, ...patch }, f.secret, packages, [form], 'open'));
    assert.equal(f.call({ ...person, ...patch }, page).result, 'refused');
  }
  assert.throws(() => operationStorage(f.db, scope, randomBytes(32), packages, [form], 'open'));
  assert.throws(() => operationStorage(f.db, scope, f.secret, packages, [{ ...form, initial: 'open' }], 'open'));
  assert.equal(f.call({ ...person, rights: [] }, page).result, 'refused');
  assert.equal(f.call({ ...person, kind: 'agent' } as unknown as Decision, page).result, 'refused');
  assert.equal(f.call(person, { ...page, actor: 'someone' }).result, 'refused');
});

test('explicit answer projection, hidden rows, response byte budget and attempt expiry', t => {
  const f = fixture(t);
  f.call(visitor, send);
  const exporter = { ...person, operation: 'forms.export' };
  const projection = { ...page, columns: ['more'] };
  assert.deepEqual(f.read(exporter, projection)[0]!.values.more, []);
  const allowed = { ...exporter, answers: [{ digest, column: 'more', question: 'day' }] };
  assert.deepEqual(f.read(allowed, projection)[0]!.values.more, [{ id: 'day', question: 'When?', value: '2028-02-29' }]);
  assert.deepEqual(f.read({ ...allowed, rows: new Set<string>() }, projection), []);
  assert.equal(f.call({ ...allowed, columns: ['state'] }, projection).result, 'refused');
  for (let i = 0; i < 18; i++) {
    const fields = { ...send.fields, message: '日'.repeat(5000) };
    assert.equal(f.call({ ...visitor, key: 'large-submission-' + i }, { ...send, fields }).result, 'added');
  }
  assert.equal(f.call(person, page).result, 'refused');
  assert.equal(f.read(person, { ...page, limit: 1 }).length, 1);
  f.advance(90 * 86400000);
  assert.equal(f.read(person, { ...page, columns: ['state'] }).length, 19);
  assert.equal(f.db.prepare('SELECT * FROM attempts').all().length, 0);
  assert.equal(f.call(visitor, send).result, 'refused');
  f.advance(-1);
  assert.equal(f.call(person, { ...page, limit: 1 }).result, 'refused');
});

test('a full attempt ledger rolls back insertion without evicting another attempt', t => {
  const f = fixture(t);
  f.db.prepare(`WITH RECURSIVE numbers(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM numbers WHERE x<10000)
    INSERT INTO attempts SELECT 'fixture-' || x, 'synthetic', ?, 'added' FROM numbers`).run(issued);
  assert.equal(f.call(visitor, send).result, 'refused');
  assert.deepEqual(f.read(), []);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM attempts').get()!.total, 10000);
});
