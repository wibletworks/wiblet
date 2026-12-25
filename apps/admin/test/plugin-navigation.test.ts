import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, firstOf, hasMenu, onStage, placeOf, readNavigation, routeOf, viewOf, type Route } from '../src/plugin-navigation.ts';

const op = (id: string, more: object = {}) => ({ id, right: 'read', version: 1, available: true, ...more });
const item = (page: string, thing: string | undefined, label: string, more: object = {}) => ({ page, ...(thing ? { thing } : {}), label, read: op('forms.read'), actions: [op('forms.export', { right: 'export', label: 'Download entries', available: false, reason: 'not_registered' })], tabs: ['new', 'open', 'aside'], tabDetails: [{ id: 'new', label: 'New entries', tone: 'busy', count: 3 }, { id: 'open', label: 'open', tone: 'none', count: 0 }, { id: 'aside', label: 'Set aside', tone: 'none' }], ...more });
/** As the server’s side answers at f72b4907, with invented names. */
const answer = (more: object = {}) => ({ v: 1, status: 'ok', stage: { at: 'production', of: ['dev', 'production'] }, plugin: 'forms', title: 'Visitors’ forms', things: { one: 'form', many: 'Forms' }, icon: 'form', place: 'visitors', settings: true,
  groups: [{ items: [item('all', undefined, 'All submissions', { count: 5 })] }, { label: 'Forms', items: [item('one', 'schools', 'School visits', { count: 0 }), item('one', 'hall', 'Hire the long hall', { word: 'Closed', settings: true }), item('one', 'contact', 'contact', { count: 3 })] }], ...more });
const asked = { plugin: 'forms', stage: 'production' } as const, read = (x: unknown) => readNavigation(x, asked);

test('the answer becomes a menu, in the order of names, and leaves out nothing', () => {
  const nav = read(answer())!;
  assert.deepEqual(nav.groups.map(g => [g.label, g.items.map(i => [i.label, i.count, i.word])]), [[undefined, [['All submissions', 5, undefined]]], ['Forms', [['contact', 3, undefined], ['Hire the long hall', undefined, 'Closed'], ['School visits', 0, undefined]]]]);
  assert.deepEqual(nav.groups[0]!.items[0]!.tabs, [{ id: 'new', label: 'New entries', tone: 'busy', count: 3 }, { id: 'open', label: 'Open', tone: 'none', count: 0 }, { id: 'aside', label: 'Set aside', tone: 'none' }], 'a number that is missing isn’t nothing');
  assert.deepEqual(nav.groups[0]!.items[0]!.actions, [{ id: 'forms.export', right: 'export', version: 1, label: 'Download entries', why: 'Not available yet' }]);
  assert.deepEqual([nav.name, nav.things, nav.icon, nav.settings, nav.stages], ['Visitors’ forms', { one: 'form', many: 'Forms' }, 'form', true, ['production', 'dev']], 'Production comes first');
});

test('what has no name of its own gets a readable one', () => {
  const long = `a${'b'.repeat(20)}-${'c'.repeat(39)}`, bare = { ...answer({ title: 'forms', icon: 'spaceship' }), things: undefined, stage: { at: 'production', of: ['production'] } }, nav = read(bare)!;
  assert.deepEqual([nav.name, nav.things, nav.icon, nav.stages], ['Forms', { one: 'one', many: 'Forms' }, 'extension', ['production']]);
  assert.equal(readNavigation({ ...bare, plugin: long, title: long }, { plugin: long, stage: 'production' })!.name, `A${long.slice(1).replace('-', ' ')}`, 'an ID can be longer than a name');
  const own = read(answer({ groups: [{ items: [item('all', undefined, 'All', { tabDetails: [{ id: 'to-confirm', label: 'to-confirm' }, { id: 'aside' }], actions: [op('b.print-all', { label: 'print-all', available: false, reason: 'not_ready' }), op('b.y', { available: false, reason: 'the disk is full' })] })] }] }))!.groups[0]!.items[0]!;
  assert.deepEqual([own.tabs.map(t => t.label), own.actions.map(a => [a.label, a.why])], [['To confirm', 'Set aside'], [['Print all', 'Not available just now'], ['Y', 'Not available just now']]], 'and no reason of the server’s own is passed on');
});

test('a menu is whole or it isn’t there', () => {
  const one = item('one', 'contact', 'Contact'), group = (...items: unknown[]) => answer({ groups: [{ items }] });
  for (const [why, x] of Object.entries({
    'no answer': undefined, 'unavailable': { v: 1, status: 'unavailable' }, 'another version': answer({ v: 2 }), 'another plugin': answer({ plugin: 'bookings' }),
    'another stage, come late': answer({ stage: { at: 'test', of: ['test'] } }), 'a stage nobody has': answer({ stage: { at: 'production', of: ['production', 'mars'] } }), 'no groups': answer({ groups: [] }), 'a group with nothing in it': answer({ groups: [{ items: [] }] }),
    'the same page twice': group(one, one), 'a kept name': group(item('one', 'settings', 'Contact')), 'a page that is an address': group(item('https://x', undefined, 'Contact')), 'no name': group({ ...one, label: ' ' }), 'a very long name': group({ ...one, label: 'x'.repeat(41) }),
    'half a count': group({ ...one, count: 1.5 }), 'less than nothing': group({ ...one, count: -1 }), 'no operation behind it': group({ ...one, read: undefined }), 'an action nobody declared': group({ ...one, actions: [{ label: 'Delete all' }] }), 'a tone that isn’t one': group({ ...one, tabDetails: [{ id: 'new', label: 'New', tone: 'pink' }] }), 'three actions': group({ ...one, actions: [op('a'), op('b'), op('c')] }),
    'too many things': group(...Array.from({ length: 129 }, (_, n) => item('one', `f${n}`, `Form ${n}`))), 'one bad among good': group(one, item('one', 'hall', '')),
  })) assert.equal(read(x), null, why);
  assert.equal(read(group(...Array.from({ length: 128 }, (_, n) => item('one', `f${n}`, `Form ${n}`))))!.groups[0]!.items[127]!.label, 'Form 127', 'as many as there may be, counted as people do');
});

test('one page about one thing has no menu, and begins with that thing', () => {
  const nav = (...groups: unknown[][]) => read(answer({ groups: groups.map(items => ({ items })) }))!, all = item('all', undefined, 'All submissions'), contact = item('one', 'contact', 'Contact'), hall = item('one', 'hall', 'Hire');
  for (const [n, has, first] of [[nav([all]), false, 'All submissions'], [nav([all], [contact]), false, 'Contact'], [nav([contact]), false, 'Contact'], [nav([all], [contact, hall]), true, 'All submissions'], [nav([contact, hall]), true, 'Contact'], [nav([all, item('week', undefined, 'This week')]), true, 'All submissions']] as const)
    assert.deepEqual([hasMenu(n), firstOf(n).label], [has, first]);
  assert.equal(placeOf(nav([all], [contact]), { page: 'one', thing: 'hall' }), null); assert.equal(placeOf(nav([all], [contact]), { page: 'one', thing: 'contact' })!.label, 'Contact');
});

test('an address leads to a page this person has, or to nothing', () => {
  const nav = read(answer())!, view = (hash: string, n = nav) => { const v = viewOf(n, routeOf(hash)!); return v && [v.at.page, v.at.thing, v.at.settings, v.place?.label]; };
  assert.deepEqual(view('#/plugins/forms'), ['all', null, false, 'All submissions'], 'where one begins'); assert.deepEqual(view('#/plugins/forms/one/hall'), ['one', 'hall', false, 'Hire the long hall']);
  assert.deepEqual(view('#/plugins/forms/settings'), [null, null, true, undefined]); assert.deepEqual(view('#/plugins/forms/one/hall/settings'), ['one', 'hall', true, 'Hire the long hall']);
  for (const [why, hash] of [['never there', '#/plugins/forms/one/nobody'], ['a page of many without which', '#/plugins/forms/one'], ['no such page', '#/plugins/forms/week'], ['may read it and not set it', '#/plugins/forms/one/contact/settings']] as const) assert.equal(view(hash), null, why);
  assert.equal(view('#/plugins/forms/settings', read(answer({ settings: false }))!), null);
});

test('each view has one address, and the address gives the view back', () => {
  const at = (more: Partial<Route> = {}): Route => ({ plugin: 'forms', page: null, thing: null, settings: false, stage: 'production', tab: null, open: null, ...more });
  for (const [route, hash] of [
    [at(), '#/plugins/forms'], [at({ page: 'all' }), '#/plugins/forms/all'], [at({ page: 'one', thing: 'contact' }), '#/plugins/forms/one/contact'], [at({ settings: true }), '#/plugins/forms/settings'], [at({ page: 'one', thing: 'contact', settings: true, stage: 'test' }), '#/plugins/forms/one/contact/settings?stage=test'],
    [at({ page: 'all', tab: 'handled', open: 'a/b&c=é', stage: 'dev' }), '#/plugins/forms/all?tab=handled&open=a%2Fb%26c%3D%C3%A9&stage=dev'],
  ] as const) { assert.equal(addressOf(route), hash); assert.deepEqual(routeOf(hash), route, hash); }
  assert.equal(addressOf(at({ page: 'all', tab: 'new' }), 'new'), '#/plugins/forms/all', 'the first tab isn’t said');
  assert.equal(onStage(at({ page: 'all', tab: 'open', open: 'r1' }), 'test'), '#/plugins/forms/all?tab=open&stage=test');
});

test('an address that isn’t one of ours is none, and never becomes Production', () => {
  for (const hash of ['', '#/pages', '#/plugins/', '#/plugins/settings', '#/plugins/Forms', '#/plugins/forms/../x', '#/plugins/forms/all/x/y', '#/plugins/forms/all/settings', '#/plugins/forms/one/settings/settings', '#/plugins/forms/all?stage=live', '#/plugins/forms/all?stage=', '#/plugins/forms/all?tab=%3Cb%3E', '#/plugins/forms/all?open=', `#/plugins/forms/all?open=${'x'.repeat(129)}`, '#/plugins/forms/%61ll'])
    assert.equal(routeOf(hash), null, hash);
});
