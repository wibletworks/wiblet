import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SubmissionList } from '../connected/installed-forms-view.tsx';
import { routeOf, type Place } from '../src/plugin-navigation.ts';

test('native table, filter and detail links preserve the form and Test without copying the message into the list', () => {
  const ref = '00000000-0000-4000-8000-000000000001';
  const path = '#/plugins/forms/one/enquiry';
  const place: Place = {
    page: 'one', thing: 'enquiry', label: 'Workshop enquiry', settings: false, actions: [],
    read: { id: 'forms.read', version: 1, right: 'read' },
    tabs: [{ id: 'new', label: 'New', tone: 'busy' }, { id: 'open', label: 'Open', tone: 'none' }]
  };
  const at = routeOf(path + '?stage=test')!;
  const rows = [{ ref, version: 3, values: { state: 'new', message: '<sample>' } }];
  const render = (open: string | null) => renderToStaticMarkup(
    <SubmissionList at={{ ...at, open }} place={place} rows={rows} onGo={() => {}} />);
  const list = render(null);
  assert.ok(list.includes(path + '?tab=open&amp;stage=test'));
  assert.ok(list.includes(path + '?open=' + ref + '&amp;stage=test'));
  assert.match(list, /<bdi>Workshop enquiry<\/bdi>/);
  assert.doesNotMatch(list, /sample|Export|Delete|Move to/);
  assert.equal(render(ref).split('&lt;sample&gt;').length, 2);
});

test('the authenticated slot and reader render only the selected Test form and discard withdrawn detail', async () => {
  const { installedFormsSlot } = await import('../connected/installed-forms-slot.ts');
  const { installedFormsReader } = await import('../connected/installed-forms-reader.ts');
  const { readNavigation, viewOf } = await import('../src/plugin-navigation.ts');
  const ref = '00000000-0000-4000-8000-000000000001';
  const items = ['question', 'enquiry'].map(thing => ({
    page: 'one', thing, label: thing, actions: [], tabs: ['new'], tabDetails: [{ id: 'new', label: 'New', tone: 'busy' }],
    read: { id: 'forms.read', version: 1, right: 'read', available: true }
  }));
  const menu = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors',
    stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' }, groups: [{ items }] };
  for (const outcome of ['ok', 'denied', 'withdrawn']) {
    const access = new AbortController();
    const slot = installedFormsSlot({ actor: 'reader', revision: 'c'.repeat(64), withdrawn: access.signal,
      current: () => true, lost: assert.fail }, async (_, init) => {
      const q = JSON.parse(String(init.body));
      const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
      if (q.action === 'menu') return new Response(JSON.stringify(menu), { headers });
      assert.equal(q.thing, 'enquiry');
      const detail = q.action === 'detail';
      if (detail && outcome === 'withdrawn') access.abort();
      if (detail && outcome === 'denied') return new Response(null, { status: 403 });
      return new Response(JSON.stringify({ v: 1, status: 'ok', stage: 'test', thing: q.thing, page: 'one',
        cursor: null, projection: detail ? 'detail' : 'summary',
        rows: [{ ref, version: 1, values: { state: 'new', ...(detail && { message: 'Practice only' }) } }] }), { headers });
    });
    await slot.ready;
    const hash = '#/plugins/forms/one/enquiry?open=' + ref + '&stage=test';
    const at = routeOf(hash)!;
    const reader = installedFormsReader(hash, slot.get()!)!;
    const nav = readNavigation(await reader.ask({ v: 1, action: 'menu', stage: 'test' }), at)!;
    const place = viewOf(nav, at)!.place!;
    if (outcome === 'ok') {
      const rows = await reader.submissions();
      const html = renderToStaticMarkup(<SubmissionList at={at} place={place} rows={rows} onGo={() => {}} />);
      assert.match(html, /Practice only/);
      assert.doesNotMatch(html, /one\/question/);
    } else {
      await assert.rejects(reader.submissions());
      assert.equal(slot.get(), null);
    }
    reader.close();
    slot.close();
  }
});
