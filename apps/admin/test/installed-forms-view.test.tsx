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
