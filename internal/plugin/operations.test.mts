import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { operationEngine, syntheticOperations, type Access, type CheckedForm } from './operations.mts';
import { validatePlugins } from './validate.mts';

const guide = readFileSync(new URL('../../docs/architecture/02a-plugin-system.md', import.meta.url), 'utf8');
const manifest = JSON.parse(guide.split('```json\n')[1]!.split('```')[0]!);
const digest = 'd'.repeat(64);
const checked: CheckedForm = {
  id: 'question', to: 'forms.send', digest, initial: 'new', answers: 'more',
  fields: [
    { id: 'name', label: 'Name', kind: 'line', required: true },
    { id: 'from', label: 'Email', kind: 'email', required: false },
    { id: 'message', label: 'Message', kind: 'long', required: false },
    { id: 'day', label: 'Which day?', kind: 'date', required: true },
  ],
};
const answers = { name: 'Sample', day: '2028-02-29', from: 'test@example.invalid' };
const send = { form: 'question', digest, fields: answers };
const page = { columns: ['form', 'state'], offset: 0, limit: 10 };
const key = 'first-attempt-001';
const request = (operation: string, input: unknown) => JSON.stringify({ operation, input });
function setup(data = manifest, form = checked) {
  const files = new Map<string, Uint8Array>([
    ['plugin.json', Buffer.from(JSON.stringify(data))], ['site/source.js', Buffer.from('throw Error()')],
    ['guides/build.md', Buffer.from('Build')], ['guides/use.md', Buffer.from('Use')],
  ]);
  const pin = validatePlugins([files])[0]!;
  const scope = { site: 'studio', stage: 'test', pin };
  const run = syntheticOperations(scope, [files], [form]);
  const visitor: Extract<Access, { kind: 'visitor' }> = {
    ...scope, enabled: true, operation: pin.id + '.send', kind: 'visitor', digest, key, trapped: false,
  };
  const person: Extract<Access, { kind: 'person' }> = {
    ...scope, enabled: true, operation: pin.id + '.read', kind: 'person', actor: 'reader',
    rights: ['read'], table: 'enquiry', rows: 'all', columns: Object.keys(data.tables.enquiry.columns), view: 'standard',
  };
  function call(access: Access, input: unknown) { return run(access, request(access.operation, input)); }
  function read(access = person, input = page) {
    const reply = call(access, input);
    assert.equal(reply.result, 'page');
    return reply.rows;
  }
  return { run, scope, files, visitor, person, call, read };
}

test('verified private bytes, exact enabled scope and current human grants on each request', () => {
  const { run, scope, files, visitor, person, call, read } = setup();
  files.set('guides/use.md', Buffer.from('changed'));
  assert.throws(() => syntheticOperations(scope, [files], [checked]));
  call(visitor, send);
  assert.equal(read().length, 1);
  for (const change of [
    { site: 'other' }, { stage: 'live' }, { enabled: false }, { rights: [] }, { actor: '' },
    { table: 'other' }, { operation: 'other.read' }, { operation: 'forms.handle' },
    ...['editor', 'agent', 'member', 'visitor'].map(kind => ({ kind })),
    ...['publisher', 'id', 'digest', 'version'].map(k => ({ pin: { ...person.pin, [k]: 'wrong' } })),
  ]) assert.throws(() => call({ ...person, ...change } as Access, page));
  for (const body of [
    request('forms.export', page), request('forms.read', { ...page, actor: 'owner' }),
    '{"operation":"forms.note","operation":"forms.read","input":' + JSON.stringify(page) + '}',
    '{"operation":"forms.read","actor":"owner","input":{}}', 'bad', ' '.repeat(200001),
  ]) assert.throws(() => run(person, body));
  assert.throws(() => call({ ...person, operation: 'forms.send' }, send));
  assert.throws(() => call({ ...visitor, operation: 'forms.read' }, page));
  assert.throws(() => call({ ...visitor, stage: 'other' }, send));
});

test('only checked questions, kinds and attempts can create rows', () => {
  const { visitor, call, read } = setup();
  for (const patch of [
    { day: '2027-02-29' }, { from: 'a@' }, { name: ' ' }, { name: 'a\nb' }, { message: 'x'.repeat(5001) },
    { day: null }, { from: ['file'] }, { name: undefined }, { state: 'open' }, { note: 'x' }, { like: 'x' },
  ]) assert.throws(() => call(visitor, { ...send, fields: { ...answers, ...patch } }));
  for (const patch of [{ form: 'other' }, { digest: 'a'.repeat(64) }, { key }, { trapped: true }])
    assert.throws(() => call(visitor, { ...send, ...patch }));
  for (const patch of [{ key: 'short' }, { digest: 'a'.repeat(64) }])
    assert.throws(() => call({ ...visitor, ...patch }, send));
  for (const patch of [{ to: 'forms.note' }, { initial: 'unknown' }, { answers: 'note' },
    { fields: [...checked.fields, { id: 'note', label: 'Edit', kind: 'long' as const, required: false }] }]) {
    const bad = setup(manifest, { ...checked, ...patch });
    assert.throws(() => bad.call(bad.visitor, send));
  }
  assert.deepEqual(read(), []);
  assert.equal(call(visitor, send).result, 'added');
  assert.equal(call(visitor, send).result, 'replay');
  assert.throws(() => call(visitor, { ...send, fields: { ...answers, name: 'Changed' } }));
  assert.equal(read().length, 1);
});

test('project view filters and pages visible records only, including state metadata', () => {
  const { visitor, person, call, read } = setup();
  call(visitor, send);
  call({ ...visitor, trapped: true, key: key + 'b' }, send);
  call({ ...visitor, key: key + 'c' }, send);
  const [, spam, last] = read();
  const dashboard = { ...person, rows: new Set([spam!.ref, last!.ref]),
    view: { operations: ['forms.read'], columns: ['form', 'state'] } };
  assert.deepEqual(read(dashboard, { ...page, offset: 1, limit: 1 }), [last]);
  assert.deepEqual(read(dashboard, { ...page, ...{ state: 'new' } }), [last]);
  assert.deepEqual(spam!.values, { form: 'question', state: 'spam' });
  for (const patch of [{ columns: ['name'] }, { columns: ['form', 'form'] }, { columns: ['unknown'] },
    { limit: 51 }, { offset: -1 }, { state: 'missing' }, { predicate: {} }])
    assert.throws(() => call(dashboard, { ...page, ...patch }));
  assert.throws(() => call({ ...dashboard, columns: ['form'] }, { ...page, columns: ['form'], state: 'new' }));
  assert.throws(() => call({ ...dashboard, view: { ...dashboard.view, operations: [] } }, page));
  assert.throws(() => call(person, { ...page, columns: ['note'] }));
});

test('handle requires a visible current row and approved action, export and delete stay separate', () => {
  const { visitor, person, call, read } = setup();
  call(visitor, send);
  const { ref, version } = read()[0]!;
  const move = { ref, version, key, state: 'handled' };
  const reader = { ...person, operation: 'forms.sort' };
  const handler = { ...reader, rights: ['read', 'handle'] as const };
  for (const denied of [reader, { ...handler, rows: new Set<string>() }, { ...handler, columns: ['form'] },
    { ...handler, view: { columns: ['state'], operations: ['forms.read'] } }])
    assert.throws(() => call(denied, move));
  for (const state of ['new', 'invalid']) assert.throws(() => call(handler, { ...move, state }));
  call({ ...handler, view: { operations: ['forms.read', 'forms.sort'], columns: ['state'] } }, move);
  assert.throws(() => call(handler, { ...move, key: key + '2', state: 'open' }));
  const note = { ...handler, operation: 'forms.note' };
  const set = { ref, version: 2, key: key + '2', column: 'note', value: 'Called' };
  for (const patch of [{ key }, { column: 'name' }, { value: 42 }, { value: 'x'.repeat(5001) }])
    assert.throws(() => call(note, { ...set, ...patch }));
  call(note, set);
  assert.equal(read()[0]!.version, 3);
  const remove = { ref, version: 3, key: key + '3' };
  assert.throws(() => call({ ...handler, operation: 'forms.delete' }, remove));
  assert.throws(() => call({ ...handler, operation: 'forms.export' }, page));
  const exporting = { ...person, operation: 'forms.export', rights: ['export'] as const };
  const projection = { ...page, columns: ['note', 'name', 'more', 'like', 'state'] };
  const first = read(exporting, projection)[0]!;
  assert.deepEqual(first.values, { note: 'Called', name: 'Sample', state: 'handled', like: null,
    more: [{ id: 'day', question: 'Which day?', value: '2028-02-29' }] });
  first.values.more[0]!.value = 'changed';
  call({ ...visitor, key: key + 'b' }, send);
  const [original, similar] = read(exporting, projection);
  assert.ok(Array.isArray(original!.values.more));
  assert.equal(original!.values.more[0]!.value, '2028-02-29');
  assert.equal(similar!.values.like, ref);
  assert.equal(read({ ...exporting, rows: new Set([similar!.ref]) }, projection)[0]!.values.like, null);
  call({ ...person, operation: 'forms.delete', rights: ['delete'] }, remove);
  assert.equal(call(visitor, send).result, 'replay');
  assert.equal(read().length, 1);
  assert.equal(read(exporting, projection)[0]!.values.like, null);
});

test('a different package gets its own names and declared move targets', () => {
  const other = structuredClone(manifest);
  other.id = 'requests';
  other.operations.finish = { ...other.operations.sort, to: ['handled'] };
  delete other.operations.sort;
  const { visitor, person, call, read } = setup(other, { ...checked, to: 'requests.send' });
  call(visitor, send);
  const action = { ...person, rights: ['handle'] as const, operation: 'requests.finish' };
  const change = { ref: read()[0]!.ref, version: 1, key };
  assert.throws(() => call(action, { ...change, state: 'open' }));
  call(action, { ...change, state: 'handled' });
  assert.equal(read()[0]!.values.state, 'handled');
});

test('required Forms text rejects invisible-only answers and preserves embedded joiners', () => {
  const form = { ...checked, fields: checked.fields.map(q => ({ ...q, required: true })) };
  const { visitor, call, read, person } = setup(manifest, form);
  const submit = (message: string, name = answers.name) =>
    call(visitor, { ...send, fields: { ...answers, name, message } });
  for (const blank of ['\u200b', '\u001b', '\u3000', '\u2028', ' \t\n\u00a0\u200d\u001b']) {
    assert.throws(() => submit(blank));
    assert.throws(() => submit('Question', blank));
  }
  assert.deepEqual(read(), []);
  const message = '👩\u200d🔬\n你好';
  const name = 'می\u200cنا';
  assert.equal(submit(message, name).result, 'added');
  assert.deepEqual(read(person, { ...page, columns: ['name', 'message'] })[0]!.values, { name, message });
});

test('planning checks a fresh projection without lending the caller a mutable declaration', () => {
  const { scope, files, person, visitor, read } = setup();
  const { plan } = operationEngine(scope, [files], [checked]);
  const first = plan(person, request('forms.read', page));
  assert.equal(first.kind, 'page');
  first.types.state.push('invented');
  assert.throws(() => plan(person, request('forms.read', { ...page, state: 'invented' })));
  assert.throws(() => plan(person, request('forms.read', { ...page, columns: ['note'] })));
  assert.equal(plan(visitor, request('forms.send', send)).kind, 'add');
  assert.deepEqual(read(), []);
});
