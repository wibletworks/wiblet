import assert from 'node:assert/strict';
import test from 'node:test';
import { formsPin, syntheticRecordViewV1, validateRecordSourceV1,
  type RecordSourceV1, type ReviewV1 } from './record-view-v1.mts';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const digest = 'a'.repeat(64), old = 'b'.repeat(64), other = 'c'.repeat(64);
const form = 'workshop', row = { ref: uuid(1), version: 1 };
const directory = { action: 'directory' };
const list = { action: 'list', form, state: null, query: '', cursor: null, limit: 1 };
const detail = { action: 'detail', form, row };
const move = { action: 'move', form, rows: [row], to: 'handled' };
const note = { action: 'note', form, row, value: 'checked' };
function fixture() {
  const questions: RecordSourceV1['schemas'][number]['questions'] = [
    { id: 'who', role: 'name', label: 'Who?', kind: 'line', required: true },
    { id: 'reply', role: 'address', label: 'Reply?', kind: 'email', required: false },
    { id: 'topic', role: 'longText', label: 'Topic?', kind: 'long', required: false },
    { id: 'extra', role: 'answer', label: 'Extra?', kind: 'line', required: false }
  ];
  const s: RecordSourceV1 = {
    v: 1, scope: { site: 'demo', stage: 'test', database: uuid(9), generation: 1, plugin: 'forms',
      pin: formsPin, revision: other, candidate: 'sha256:' + digest },
    directory: [{ form, digest, address: '/visit', name: 'Workshop' },
      { form: 'tour', digest: other, address: '/tour', name: 'Visit' }],
    schemas: [{ form, digest, questions }, { form, digest: old, questions: questions.map(q => ({ ...q, label: 'Old ' + q.label })) },
      { form: 'tour', digest: other, questions }],
    rows: [1,2,3,4].map(i => ({ ref: uuid(i), form: i === 4 ? 'tour' : form,
      digest: i === 4 ? other : i === 1 ? old : digest, received: i > 2 ? 300 : 100,
      version: 1, state: i === 2 ? 'open' : 'new', values: [i > 2 ? 'Hidden' : 'Sample', 'mail@example.test', 'Café', 'Secret'],
      note: 'Private', duplicate: i === 1 ? uuid(3) : uuid(1), history: [{ at: 400, action: 'note' }] }))
  };
  const p: ReviewV1['forms'][number] = { form, digest, revision: 3, rows: [uuid(1),uuid(2),uuid(4)],
    rights: ['read','handle'], operations: ['forms.read','forms.sort','forms.note'],
    columns: ['form','state','message','name','from','more','note','like'],
    metadata: ['received','detail','counts','history','retention'],
    answers: [digest,old].map(digest => ({ digest, fields: ['who','topic','reply'] })) };
  const a: ReviewV1 = { v: 1, kind: 'person', mode: 'synthetic', scope: { ...s.scope }, actor: uuid(7), session: uuid(8),
    view: 'forms.enquiries', grant: 4, expires: 999999, forms: [p] };
  const host = syntheticRecordViewV1(s);
  // Observe replies as a JSON consumer, never the private source.
  function ask(q: object, now = 500) {
    return JSON.parse(JSON.stringify(host(a, JSON.stringify({ v: 1, ...q }), now)));
  }
  return { s, a, p, ask, host };
}
test('closed by default, stale authority, missing grants, expiration and monotone host clock', () => {
  const { a, ask, host, p } = fixture();
  assert.equal(host(null, '', 1).status, 'off');
  a.mode = 'unavailable';
  assert.equal(ask(list).status, 'unavailable');
  a.mode = 'synthetic';
  for (const change of [{ stage: 'dev' }, { site: 'other' }, { database: uuid(1) }, { pin: old },
    { generation: 2 }, { revision: digest }, { candidate: 'sha256:' + old }]) {
    assert.equal(host({ ...a, scope: { ...a.scope, ...change } } as ReviewV1, '', 500).status, 'stale');
  }
  p.rights = ['handle'];
  assert.equal(ask(move).status, 'forbidden');
  assert.equal(ask(directory).status, 'empty');
  p.rows = ['all'];
  assert.equal(ask(list).status, 'forbidden');
  p.rows = [];
  assert.equal(ask(list, a.expires).status, 'expired');
  assert.equal(ask(list).status, 'unavailable');
});
test('approved form directory includes visible counts, null last and no hidden forms', () => {
  const { s, ask, p } = fixture();
  s.directory[0]!.name = 'Later draft';
  assert.deepEqual(ask(directory).forms, [{ form, digest, address: '/visit', name: 'Workshop',
    total: 2, last: 100, states: { new: 1, open: 1, spam: 0, handled: 0 } }]);
  p.rows = [];
  assert.equal(ask(directory).forms[0].last, null);
  assert.equal(ask(list).status, 'empty');
  p.metadata = ['received'];
  assert.equal('total' in ask(directory).forms[0], false);
  assert.equal(ask(detail).status, 'forbidden');
  assert.equal(ask({ ...list, form: 'tour' }).status, 'forbidden');
});
test('project before filtering, preserve historical labels and gate links, notes and retention', () => {
  const { ask, p } = fixture();
  const r = ask(detail).row;
  assert.equal(r.answers[0].label, 'Old Who?');
  assert.deepEqual(r.summary, { name: 'Sample', address: 'mail@example.test', longText: 'Café' });
  assert.equal(r.answers.length, 3);
  assert.equal(r.note, 'Private');
  assert.equal(r.retentionDays, 730);
  assert.equal(r.duplicate, undefined);
  assert.equal(ask({ ...detail, row: { ...row, ref: uuid(2) } }).row.duplicate, row.ref);
  for (const query of ['hidden','secret','private','mail','Old Who?']) assert.equal(ask({ ...list, query }).status, 'empty');
  assert.equal(ask({ ...list, query: ' CAFE\u0301 ', state: 'open' }).rows[0].ref, uuid(2));
  p.answers.pop();
  p.columns = ['form','state','name'];
  const reduced = ask(detail).row;
  assert.deepEqual(reduced.answers, []);
  assert.deepEqual(reduced.history, []);
  assert.equal(reduced.note, undefined);
  assert.equal(ask({ ...list, query: 'sample', state: 'new' }).status, 'empty');
  assert.equal(ask({ ...detail, row: { ...row, ref: uuid(4) } }).status, 'unavailable');
});
test('opaque stable pagination, grant/query/view/result isolation and expiry', () => {
  const { ask, a, p } = fixture();
  const first = ask(list);
  assert.equal(first.rows[0].ref, uuid(1));
  const next = { ...list, cursor: first.cursor };
  assert.equal(ask(next).rows[0].ref, uuid(2));
  assert.equal(ask(next).cursor, null);
  for (const change of [{ limit: 2 }, { state: 'new' }, { query: 'sample' }])
    assert.equal(ask({ ...next, ...change }).status, 'stale');
  for (const change of [{ actor: uuid(2) }, { view: 'other' }, { grant: 9 }, { session: uuid(2) }]) {
    const before = { ...a };
    Object.assign(a, change);
    assert.equal(ask(next).status, 'stale');
    Object.assign(a, before);
  }
  p.revision++;
  assert.equal(ask(next).status, 'stale');
  p.revision--;
  ask(move);
  assert.equal(ask(next).status, 'stale');
  assert.equal(ask(next, 300500).status, 'expired');
});
test('whole batch validation before per-row CAS, no hidden existence oracle and fresh Undo', () => {
  const { ask } = fixture();
  assert.equal(ask({ ...move, rows: [row,row] }).status, 'invalid');
  const results = ask({ ...move, rows: [row, { ref: uuid(2), version: 2 },
    { ref: uuid(3), version: 1 }, { ref: uuid(99), version: 1 }] }).results;
  assert.deepEqual(results.map((x: {result: string}) => x.result), ['changed','stale','unavailable','unavailable']);
  const undo = { action: 'undo', form, row: { ...row, version: 2 }, token: results[0].undo };
  assert.equal(ask(move).results[0].result, 'stale');
  assert.equal(ask({ ...detail, row: undo.row }).row.retentionDays, 365);
  assert.equal(ask({ ...undo, row }).status, 'stale');
  assert.equal(ask(undo).results[0].version, 3);
  assert.equal(ask(undo).status, 'expired');
  assert.equal(ask({ ...detail, row: { ...row, version: 3 } }).row.state, 'new');
});
test('note and move require separate operations, Undo cannot overwrite a later change', () => {
  const { ask, p } = fixture();
  p.operations = ['forms.read','forms.note'];
  assert.equal(ask(move).status, 'forbidden');
  p.operations = ['forms.read','forms.sort'];
  assert.equal(ask(note).status, 'forbidden');
  p.operations.push('forms.note');
  const token = ask(move).results[0].undo;
  const changed = { ...row, version: 2 };
  assert.equal(ask({ ...note, row: changed }).results[0].version, 3);
  assert.equal(ask({ action: 'undo', form, row: changed, token }).results[0].result, 'stale');
  assert.equal(ask({ ...detail, row: { ...row, version: 3 } }).row.note, 'checked');
});
test('independent export/delete gates never release or erase data', () => {
  const { p, ask } = fixture();
  for (const action of ['export','delete'] as const) {
    assert.equal(ask({ ...detail, action }).status, 'forbidden');
    p.rights.push(action);
    assert.equal(ask({ ...detail, action }).status, 'forbidden');
    p.operations.push(`forms.${action}`);
    assert.deepEqual(ask({ ...detail, action }), { v: 1, status: 'off' });
  }
  assert.equal(ask(detail).row.version, 1);
});
test('closed wire, strict reviewed schemas, safe paths and bounded replies', () => {
  const { host, a, s, ask } = fixture();
  for (const q of [{ ...list, limit: 26 }, { ...list, query: 'x'.repeat(101) }, { ...move, to: 'deleted' },
    { ...detail, columns: ['note'] }, { ...list, actor: uuid(1) }, { ...directory, v: 2 }, { ...note, value: 'x'.repeat(5001) }])
    assert.equal(ask(q).status, 'invalid');
  assert.equal(host(a, '{"v":1,"v":1,"action":"directory"}', 500).status, 'invalid');
  for (const address of ['//elsewhere','/../admin','/x?value=1','javascript:run']) {
    const copy = structuredClone(s);
    copy.directory[0]!.address = address;
    assert.throws(() => validateRecordSourceV1(copy));
  }
  const question = s.schemas[0]!.questions[0]!;
  Object.assign(question, { style: 'x' });
  assert.throws(() => validateRecordSourceV1(s));
  s.schemas[0]!.questions[0] = { ...s.schemas[1]!.questions[0]!, role: 'address' };
  assert.throws(() => validateRecordSourceV1(s));
  const big = fixture();
  big.s.rows = Array.from({length: 25}, (_,i) => ({ ...big.s.rows[0]!, ref: uuid(i), duplicate: null,
    values: ['a'.repeat(5000),'','b'.repeat(5000),''] }));
  big.p.rows = big.s.rows.map(r => r.ref);
  assert.equal(syntheticRecordViewV1(big.s)(big.a, JSON.stringify({ v: 1, ...list, limit: 25 }), 500).status, 'too-large');
});
test('review reductions apply immediately to existing page and Undo tickets', () => {
  const { p, ask, a } = fixture();
  const token = ask(move).results[0].undo;
  const undo = { action: 'undo', form, row: { ...row, version: 2 }, token };
  p.rights = ['read'];
  assert.equal(ask(undo).status, 'forbidden');
  p.rights.push('handle');
  a.grant++;
  assert.equal(ask(undo).status, 'stale');
  const cursor = ask(list).cursor;
  p.answers = [];
  assert.equal(ask({ ...list, cursor }).status, 'stale');
  p.rows = [uuid(2)];
  assert.equal(ask(undo).status, 'stale');
  assert.equal(ask(detail).status, 'unavailable');
  assert.equal(ask(undo, 300500).status, 'expired');
  Object.assign(a, { kind: 'agent' });
  assert.equal(ask(directory, 300500).status, 'forbidden');
});

test('another person editing a hidden form or hidden row preserves paging, changing a visible later row invalidates it', () => {
  const { host, ask, a, p } = fixture();
  p.rows = [uuid(1), uuid(2)];
  const editor: ReviewV1 = { ...a, actor: uuid(20), session: uuid(21), forms: [
    { ...p, rows: [uuid(2), uuid(3)] },
    { ...p, form: 'tour', digest: other, rows: [uuid(4)], answers: [] }
  ] };
  const next = { ...list, cursor: ask(list).cursor };
  const expected = ask(next);
  assert.equal(expected.rows[0].ref, uuid(2));
  function edit(target: string, n: number, version = 1) {
    const request = { v: 1, ...move, form: target, rows: [{ ref: uuid(n), version }],
      to: version % 2 ? 'handled' : 'open' };
    const result = host(editor, JSON.stringify(request), 500);
    assert.ok('results' in result && result.results[0]?.result === 'changed');
  }
  edit('tour', 4);
  assert.deepEqual(ask(next), expected);
  edit(form, 3);
  assert.deepEqual(ask(next), expected);
  // A full Undo cache must not evict unrelated cursors either.
  for (let v = 2; v <= 257; v++) edit(form, 3, v);
  assert.deepEqual(ask(next), expected);
  edit(form, 2);
  assert.equal(ask(next).status, 'stale');
});

test('filtered paging survives an unrelated state change until the row enters the result', () => {
  const { s, a, p } = fixture();
  p.rows = [uuid(1), uuid(2), uuid(3)];
  const host = syntheticRecordViewV1(s);
  const ask = (q: object) => host(a, JSON.stringify({ v: 1, ...q }), 500);
  const filtered = { ...list, state: 'new' };
  const first = ask(filtered);
  assert.ok('cursor' in first && first.cursor);
  const next = { ...filtered, cursor: first.cursor };
  const before = ask(next);
  assert.equal(before.status, 'ok');
  assert.equal(ask({ ...move, rows: [{ ref: uuid(2), version: 1 }] }).status, 'ok');
  assert.deepEqual(ask(next), before);
  assert.equal(ask({ ...move, rows: [{ ref: uuid(2), version: 2 }], to: 'new' }).status, 'ok');
  assert.equal(ask(next).status, 'stale');
});
