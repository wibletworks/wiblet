import test from 'node:test';
import assert from 'node:assert/strict';
import { installedFormsReader, installedFormsRoute } from '../connected/installed-forms-reader.ts';

const ref = '00000000-0000-4000-8000-000000000001';
const path = '#/plugins/forms/one/question', hash = path + '?open=' + ref + '&stage=test';
const menu = { v: 1, stage: 'test', action: 'menu' } as const;
const target = { v: 1, stage: 'test', page: 'one', thing: 'question' } as const;
const records = { ...target, action: 'records' } as const;
const detail = { ...target, action: 'detail', ref } as const;
const denied = { v: 1, status: 'unavailable' };
const read = { id: 'forms.read', version: 1, right: 'read', available: true };
const item = { page: 'one', thing: 'question', label: 'Questions', read, actions: [],
  tabs: ['new'], tabDetails: [{ id: 'new', label: 'New', tone: 'busy' }] };
const nav = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors',
  stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' }, groups: [{ items: [item] }] };
const row = { ref, version: 3, values: { state: 'new' } };
const list = { ...target, status: 'ok', projection: 'summary', cursor: null, rows: [row] };
const opened = { ...list, projection: 'detail', rows: [{ ...row, values: { state: 'new', message: 'Sample' } }] };
function setup(replies: unknown[], route = hash) {
  let current = true;
  const sent: unknown[] = [];
  const reader = installedFormsReader(route, { current: () => current, async read(wire) {
    sent.push(JSON.parse(wire));
    return JSON.stringify(replies.shift());
  } })!;
  return { ...reader, sent, revoke() { current = false; } };
}

test('installed route requires one explicit Test stage and a canonical native address', () => {
  for (const ok of [hash, path + '?stage=test', '#/plugins/forms?stage=test']) assert.ok(installedFormsRoute(ok));
  for (const bad of [path, path + '?stage=production', path + '?stage=dev', hash + '&stage=test',
    hash + '&other=x', hash.replace('question','settings'), hash.replace('forms','else'), hash.replace(ref,'x'),
    '#/plugins/forms/settings?stage=test', '#/plugins/forms/site.forms.custom?stage=test']) assert.equal(installedFormsRoute(bad), null);
});

test('one current menu, summary and exact selected detail, no ambient repeated detail', async () => {
  const r = setup([nav, list, opened]);
  assert.deepEqual(await r.ask(menu), nav);
  assert.deepEqual(await r.ask(records), list);
  assert.deepEqual(await r.ask(detail), opened);
  assert.deepEqual(await r.ask(detail), denied);
  assert.deepEqual(r.sent, [menu, records, detail]);
});

test('reject unknown operation versions, rights, settings, actions and cross-stage navigation', async () => {
  for (const change of [{ read: { ...read, id: 'forms.other' } }, { read: { ...read, version: 2 } },
    { read: { ...read, right: 'handle' } }, { settings: true }, { actions: [read] }]) {
    const r = setup([{ ...nav, groups: [{ items: [{ ...item, ...change }] }] }]);
    assert.deepEqual(await r.ask(menu), denied);
  }
  const r = setup([{ ...nav, stage: { at: 'test', of: ['test','production'] } }]);
  assert.deepEqual(await r.ask(menu), denied);
});

test('crossed or broader requests never reach transport', async () => {
  for (const q of [{ ...records, thing: 'enquiry' }, { ...records, fields: ['message'] },
    { ...records, action: 'settings' as const }, { ...menu, stage: 'production' as const }, detail]) {
    const r = setup([nav, list]);
    await r.ask(menu);
    assert.deepEqual(await r.ask(q), denied);
    assert.deepEqual(r.sent, [menu]);
  }
  for (const route of [hash, path + '?stage=test']) {
    const r = setup([nav, list], route);
    await r.ask(menu);
    await r.ask(records);
    assert.deepEqual(await r.ask({ ...detail, ref: route === hash ? ref.replace(/1$/, '2') : ref }), denied);
    assert.deepEqual(r.sent, [menu, records]);
  }
});

test('reject hidden row metadata, unbounded or misdirected lists and changed detail', async () => {
  for (const invalid of [{ ...list, rows: [{ ...row, hiddenOwnerMetadata: 'canary' }] },
    { ...list, rows: opened.rows }, { ...list, cursor: 'more' }, { ...list, rows: [row,row] },
    { ...list, rows: Array.from({ length: 26 }, (_, i) => ({ ...row, ref: ref.slice(0,-2) + String(i).padStart(2,'0') })) },
    { ...list, thing: 'enquiry' }, { ...list, stage: 'dev' }]) {
    const r = setup([nav, invalid]);
    await r.ask(menu);
    assert.deepEqual(await r.ask(records), denied);
  }
  for (const invalid of [denied, ...[{ version: 4 }, { ref: ref.replace(/1$/, '2') }, { hidden: true },
    { values: { ...opened.rows[0]!.values, email: 'canary' } }, { values: { state: 'new', message: '界'.repeat(50000) } }]
    .map(change => ({ ...opened, rows: [{ ...opened.rows[0], ...change }] }))]) {
    const r = setup([nav, list, invalid]);
    await r.ask(menu);
    await r.ask(records);
    assert.deepEqual(await r.ask(detail), denied);
    assert.deepEqual(await r.ask(menu), denied);
    assert.equal(r.sent.length, 3);
  }
});

test('withdrawal, disposal or overlapping calls discard an in-flight reply even if the host ignores abort', async () => {
  for (const cause of ['withdraw', 'dispose', 'overlap']) {
    const r = setup([nav, list, opened]);
    await r.ask(menu);
    await r.ask(records);
    const pending = r.ask(detail);
    if (cause === 'withdraw') r.revoke();
    else if (cause === 'dispose') r.close();
    else assert.deepEqual(await r.ask(menu), denied);
    assert.deepEqual(await pending, denied);
    assert.deepEqual(await r.ask(menu), denied);
    assert.equal(r.sent.length, 3);
  }
  const fresh = setup([nav, list]);
  assert.deepEqual(await fresh.ask(menu), nav);
  assert.deepEqual(await fresh.ask(records), list);
});

test('reject a tabless Forms item anywhere in the menu before requesting even an empty summary', async () => {
  const empty = { ...item, tabs: [], tabDetails: [] };
  for (const items of [[empty], [item, { ...empty, thing: 'enquiry', label: 'Enquiries' }]]) {
    const r = setup([{ ...nav, groups: [{ items }] }, { ...list, rows: [] }]);
    assert.deepEqual(await r.ask(menu), denied);
    assert.deepEqual(await r.ask(records), denied);
    assert.deepEqual(r.sent, [menu]);
  }
  const valid = setup([nav, { ...list, rows: [] }]);
  assert.deepEqual(await valid.ask(menu), nav);
  assert.deepEqual(await valid.ask(records), { ...list, rows: [] });
});

test('two published forms stay separate and a state filter cannot open a different tab', async () => {
  const both = { ...nav, groups: [{ items: [
    { ...item, thing: 'enquiry', label: 'Workshop enquiry' },
    { ...item, tabs: ['new', 'open'], tabDetails: [...item.tabDetails, { id: 'open', label: 'Open', tone: 'busy' }] }
  ] }] };
  const second = { ref: ref.replace(/1$/, '2'), version: 2, values: { state: 'open' } };
  const summary = { ...list, rows: [row, second] };
  const filtered = setup([both, summary], path + '?tab=open&stage=test');
  await filtered.ask(menu);
  assert.deepEqual(await filtered.submissions(), [second]);
  assert.deepEqual(filtered.sent, [menu, records]);
  const wrong = setup([both, summary], path + '?tab=open&open=' + ref + '&stage=test');
  await wrong.ask(menu);
  await assert.rejects(wrong.submissions());
  assert.deepEqual(wrong.sent, [menu, records]);
  const other = setup([both, { ...list, thing: 'enquiry' }], '#/plugins/forms/one/enquiry?stage=test');
  await other.ask(menu);
  assert.deepEqual(await other.submissions(), [row]);
  assert.deepEqual(other.sent, [menu, { ...records, thing: 'enquiry' }]);
});

test('detail is joined only to its selected, unchanged summary', async () => {
  const second = { ...row, ref: ref.replace(/1$/, '2') };
  const r = setup([nav, { ...list, rows: [second, row] }, opened]);
  await r.ask(menu);
  assert.deepEqual(await r.submissions(), [second, ...opened.rows]);
  assert.deepEqual(r.sent, [menu, records, detail]);
});
