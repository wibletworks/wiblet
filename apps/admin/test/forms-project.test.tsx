import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { extendPages, registerPages, type Registration } from '../src/plugin-pages.ts';
import { readNavigation, viewOf } from '../src/plugin-navigation.ts';
import { matches, profiles, projectMenu, projectRoute, projectRows, type FormsProject } from '../connected/forms-project.ts';
import { SummaryTable } from '../connected/installed-forms-view.tsx';

const reg: Registration = {
  site: 'workshop', stage: 'test', pin: 'example', plugin: 'forms', table: 'enquiry',
  list: ['form', 'message'], states: ['new', 'open'], publicOperations: ['read'],
  operations: { read: { by: 'read', do: 'list', of: 'enquiry' } }
};
const page = {
  version: 1, id: 'site.forms.followup', title: 'Follow-up', read: 'read', right: 'read',
  blocks: [{ kind: 'heading', words: 'Workshop requests' },
    { kind: 'table', size: 1, columns: [{ field: 'form', label: 'Source form' }] }],
  custom: { element: 'chart', tokens: 1 }
};
const base = registerPages(reg, [{ ...page, id: 'forms.one' }]);
const add = (view: unknown) => extendPages(base, { ...reg, revision: 'reviewed' }, { version: 1, plugin: 'forms', pages: [view] });
const source: FormsProject = {
  catalogue: add(page), siteName: 'Workshop', revision: 'inventory', forms: ['enquiry', 'question'],
  access: { site: 'workshop', stage: 'test', person: 'reader', enabled: true, allowed: ['read'], approvedRevision: 'reviewed',
    grant: { ...reg, person: 'reader', rights: ['read'] } }
};
const hash = '#/plugins/forms/site.forms.followup?stage=test';
const at = projectRoute(hash, source, 'inventory')!;
const ref = '00000000-0000-4000-8000-000000000001';
const tabs = [{ id: 'new', label: 'New', tone: 'busy' }, { id: 'open', label: 'Open', tone: 'none' }];
const items = ['enquiry', 'question', 'other'].map(thing => ({
  page: 'one', thing, label: thing, actions: [], tabs: ['new', 'open'], tabDetails: tabs,
  read: { id: 'forms.read', version: 1, right: 'read', available: true }
}));
const menu = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors',
  stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' }, groups: [{ items }] };

function fixture(mode = 'normal') {
  const requests: string[] = [];
  const controller = new AbortController();
  const host = { current: () => !controller.signal.aborted, revision: 'inventory', async read(wire: string) {
    const q = JSON.parse(wire);
    if (q.action === 'menu') { requests.push('menu'); return JSON.stringify(menu); }
    requests.push(q.action + '/' + q.thing);
    if (mode === 'withdraw') controller.abort();
    if (q.thing === 'question' && mode === 'deny') return '{"status":"denied"}';
    const values = mode === 'extra' ? { state: 'new', message: 'private' } : { state: 'new' };
    return JSON.stringify({ v: 1, status: 'ok', page: 'one', thing: q.thing, stage: 'test',
      cursor: null, projection: 'summary', rows: [{ ref, version: 2, values }] });
  } };
  return { requests, read: () => projectRows(at, source, host, controller.signal) };
}

test('combined page uses standard controls, native links and no detail or unselected form requests', async () => {
  const nav = readNavigation(projectMenu(menu, source, 'inventory'), at)!;
  assert.equal(nav.groups.at(-1)?.label, 'Workshop');
  const place = viewOf(nav, at)!.place!;
  const f = fixture(), lines = await f.read();
  assert.deepEqual(f.requests, ['menu', 'records/enquiry', 'records/question']);
  assert.equal(new Set(lines.map(l => l.id)).size, 2);
  assert.ok(lines[0]!.href.includes('/one/enquiry?open=' + ref));
  assert.ok(lines[1]!.href.includes('/one/question?open=' + ref));
  assert.deepEqual(lines.filter(l => matches(l, '  QUEStion ')), [lines[1]]);
  assert.ok(matches(lines[0]!, 'version 2'));
  assert.ok(!matches(lines[0]!, ref));
  const profile = profiles(source, 'inventory')[0]!;
  const html = renderToStaticMarkup(<SummaryTable at={at} place={place} lines={lines} column={profile.column} profile={profile} />);
  for (const label of ['Workshop requests', 'Source form', 'Search submissions', 'Show more', 'tab=open']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /iframe|private|one\/question/);
});

test('withdrawal, denied second form and unexpected answers discard the entire combined result', async () => {
  for (const mode of ['deny', 'withdraw', 'extra']) await assert.rejects(fixture(mode).read());
});

test('invalid projects leave native navigation untouched and cannot route to Test detail or another stage', () => {
  for (const change of [{ revision: 'old' }, { forms: [] }, { access: { ...source.access, approvedRevision: 'old' } },
    { access: { ...source.access, person: null } }, { access: { ...source.access, allowed: [] } },
    { catalogue: add({ ...page, blocks: [{ kind: 'table', size: 5, columns: [{ field: 'message', label: 'Message' }] }] }) }]) {
    const bad = { ...source, ...change };
    assert.equal(projectRoute(hash, bad, 'inventory'), null);
    assert.equal(projectMenu(menu, bad, 'inventory'), menu);
  }
  for (const bad of [hash.replace('test', 'dev'), hash.replace('test', 'production'), hash.replace('?stage', '?open=' + ref + '&stage')])
    assert.equal(projectRoute(bad, source, 'inventory'), null);
});
