import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, asksMenu, asksPage, firstOf, hasMenu, nearest, onStage, placeOf, readNavigation, readPage, routeOf, trailOf, viewOf, withoutNumbers, type Route } from '../src/plugin-navigation.ts';

const op = (id: string, more: object = {}) => ({ id: `forms.${id}`, right: 'read', version: 1, available: true, ...more });
const DETAILS = [{ id: 'new', label: 'New entries', tone: 'busy', count: 3 }, { id: 'open', label: 'open', tone: 'none', count: 0 }, { id: 'aside', label: 'aside', tone: 'none' }];
const item = (page: string, thing: string | undefined, label: string, more: object = {}) => ({ page, ...(thing ? { thing } : {}), label, read: op('read'), actions: [op('export', { right: 'export', label: 'Download entries', available: false, reason: 'not_registered' })], tabs: ['new', 'open', 'aside'], tabDetails: DETAILS, ...more });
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
  const nav = read(answer({ title: 'forms', icon: 'spaceship', stage: { at: 'production', of: ['production'] } }))!;
  assert.deepEqual([nav.name, nav.icon, nav.stages], ['Forms', 'extension', ['production']]);
  for (const icon of ['constructor', '__proto__', 'toString']) assert.equal(read(answer({ icon }))!.icon, 'extension', icon);
  const own = read(answer({ groups: [{ items: [item('all', undefined, 'All', { tabs: ['to-confirm'], tabDetails: [{ id: 'to-confirm', label: 'to-confirm', tone: 'ok' }], actions: [op('print-all', { label: 'print-all', available: false, reason: 'not_ready' }), op('y', { label: 'y' })] })] }] }))!.groups[0]!.items[0]!;
  assert.deepEqual([own.tabs.map(t => t.label), own.actions.map(a => [a.label, a.why])], [['To confirm'], [['Print all', 'Not available just now'], ['Y', undefined]]]);
});

test('an ID can be 63 characters long, and what the site’s own project adds has its place', () => {
  const plugin = `a${'b'.repeat(22)}-${'c'.repeat(39)}`, as = (x: object) => JSON.parse(JSON.stringify(x).replaceAll('"forms.', `"${plugin}.`).replaceAll('"forms"', `"${plugin}"`)); assert.equal(plugin.length, 63);
  const nav = readNavigation(as(answer({ title: 'forms' })), { plugin, stage: 'production' })!; assert.equal(nav.name, `A${plugin.slice(1).replace('-', ' ')}`, 'which is longer than a name may be');
  const there = addressOf({ plugin, page: 'one', thing: 'hall' }); assert.equal(viewOf(nav, routeOf(there)!)!.place!.label, 'Hire the long hall', 'and its address leads back');
  const own = item('site.forms.questions', undefined, 'Questions of the week', { count: 2 }), more = read(answer({ groups: [...answer().groups, { label: 'Ninefold Yard', items: [own] }] }))!;
  assert.equal(more.groups[2]!.items[0]!.page, 'site.forms.questions'); assert.equal(viewOf(more, routeOf(addressOf({ plugin: 'forms', page: 'site.forms.questions', stage: 'production' }))!)!.place!.label, 'Questions of the week');
  for (const [why, groups] of Object.entries({ 'of another plugin': [{ label: 'Site', items: [{ ...own, page: 'site.bookings.questions' }] }], 'a kept name at its end': [{ label: 'Site', items: [{ ...own, page: 'site.forms.settings' }] }], 'nothing at its end': [{ label: 'Site', items: [{ ...own, page: 'site.forms.' }] }], 'one of many': [{ label: 'Site', items: [{ ...own, thing: 'hall' }] }], 'before the plugin’s own': [{ label: 'Site', items: [own] }, ...answer().groups], 'among the plugin’s own': [{ label: 'Site', items: [own, item('all', undefined, 'All')] }], 'no name over it': [{ items: [own] }] })) assert.equal(read(answer({ groups })), null, why);
});

test('a menu is whole or it isn’t there', () => {
  const one = item('one', 'contact', 'Contact'), group = (...items: unknown[]) => answer({ groups: [{ items }] }), page = (more: object) => group({ ...one, ...more }), tabs = (...tabDetails: { id: string }[]) => page({ tabs: tabDetails.map(t => t.id), tabDetails }), act = (more: object) => page({ actions: [op('export', { label: 'Export', ...more })] }), T = DETAILS[0]!;
  assert.ok(read(page({}))); assert.ok(read(tabs(T))); assert.ok(read(act({}))); // What each of these is, before one thing is wrong with it.
  for (const [why, x] of Object.entries({
    'no answer': undefined, 'nothing': null, 'a list': [answer()], 'unavailable': { v: 1, status: 'unavailable' }, 'another version': answer({ v: 2 }), 'a cursor': answer({ cursor: 'x' }), 'another plugin': answer({ plugin: 'bookings' }), 'settings that may or may not be': answer({ settings: undefined }), 'one word for its things': answer({ things: { one: 'form' } }), 'a drawing of its own': answer({ icon: { src: 'x' } }),
    'another stage, come late': answer({ stage: { at: 'test', of: ['test'] } }), 'a stage nobody has': answer({ stage: { at: 'production', of: ['production', 'mars'] } }), 'a stage twice': answer({ stage: { at: 'production', of: ['production', 'production'] } }), 'the stage isn’t among them': answer({ stage: { at: 'production', of: ['dev'] } }),
    'no groups': answer({ groups: [] }), 'a group with nothing in it': answer({ groups: [{ items: [] }] }), 'four groups of its own': answer({ groups: ['a', 'b', 'c', 'd'].map(p => ({ items: [item(p, undefined, p)] })) }), 'a very long name over a group': answer({ groups: [{ label: 'x'.repeat(25), items: [one] }] }),
    'the same page twice': group(one, one), 'a page with and without a thing': group(one, item('one', undefined, 'One')), 'a kept name': group(item('one', 'settings', 'Contact')), 'a page that is an address': group(item('https://x', undefined, 'Contact')), 'a thing that is nothing': page({ thing: null }), 'things without a word for them': { ...answer(), things: undefined }, 'a page with more in it': page({ html: '<b>' }),
    'no name': page({ label: ' ' }), 'a very long title': answer({ title: 'x'.repeat(41) }), 'a very long name': page({ label: 'x'.repeat(41) }), 'a name that isn’t text': page({ label: 7 }),
    'half a count': page({ count: 1.5 }), 'less than nothing': page({ count: -1 }), 'a count that is text': page({ count: '5' }), 'closed, with a number': page({ word: 'Closed', count: 2 }), 'a word of its own': page({ word: 'Broken' }), 'settings that are off': page({ settings: false }), 'settings of no thing': group(item('all', undefined, 'All', { settings: true })), 'under nothing': page({ under: { page: 'all', thing: null } }), 'under another thing': group(one, item('two', 'hall', 'Hire', { under: { page: 'one', thing: 'contact' } })),
    'no operation behind it': page({ read: undefined }), 'one that can’t be read': page({ read: op('read', { available: false }) }), 'one that another plugin reads': page({ read: { ...op('read'), id: 'bookings.read' } }), 'an operation without a name': page({ read: { ...op('read'), id: 'forms.' } }), 'an operation of version 0': page({ read: op('read', { version: 0 }) }), 'no right': page({ read: op('read', { right: '' }) }),
    'an action nobody declared': page({ actions: [{ label: 'Delete all' }] }), 'an action of another plugin': act({ id: 'bookings.export' }), 'an action of version 0': act({ version: 0 }), 'an action that ends in nothing': act({ id: 'forms.export.' }), 'an action without a name': act({ label: '' }), 'a reason of its own': act({ available: false, reason: 'the disk is full' }), 'one from every object': act({ available: false, reason: 'constructor' }), 'no reason': act({ available: false }), 'a reason and yet it can': act({ reason: 'not_ready' }), 'three actions': page({ actions: ['a', 'b', 'c'].map(a => op(a, { label: a })) }), 'an action twice': page({ actions: [op('a', { label: 'a' }), op('a', { label: 'b' })] }),
    'a tone that isn’t one': tabs({ ...T, tone: 'pink' } as typeof T), 'no tone': tabs({ id: 'new', label: 'New' } as typeof T), 'a very long tab': tabs({ ...T, label: 'x'.repeat(25) }), 'a tab twice': tabs(T, T), 'seven tabs': tabs(...'abcdefg'.split('').map(id => ({ ...T, id }))), 'tabs in another order': page({ tabs: ['open', 'new', 'aside'] }), 'a tab without its words': page({ tabs: ['new', 'open', 'aside', 'spam'] }), 'words without a tab': page({ tabs: ['new', 'open'] }),
    'too many things': group(...Array.from({ length: 129 }, (_, n) => item('one', `f${n}`, `Form ${n}`))), 'one bad among good': group(one, item('one', 'hall', '')),
  })) assert.equal(read(x), null, why);
  assert.equal(read(group(...Array.from({ length: 128 }, (_, n) => item('one', `f${n}`, `Form ${n}`))))!.groups[0]!.items[127]!.label, 'Form 127', 'as many as there may be, counted as people do');
});

test('what can’t even be read is nothing, and stops nobody', () => {
  let deep: unknown = 'x'; for (let n = 0; n < 50_000; n++) deep = [deep];
  assert.equal(read(answer({ title: deep })), null); const round: any = answer(); round.title = round; assert.equal(read(round), null);
});

test('a label is any words in any script, and nothing that can’t be seen for what it is', () => {
  const named = (label: string) => read(answer({ title: label, things: { one: label.slice(0, 24), many: label.slice(0, 24) }, groups: [{ label: label.slice(0, 24), items: [item('all', undefined, label, { tabs: ['new'], tabDetails: [{ ...DETAILS[0], label: label.slice(0, 24) }], actions: [op('export', { label })] })] }] }));
  for (const label of ['Booking: June', 'فرم تماس', 'می\u200cخواهم بیایم', '👩\u200d🎨 Studio', '<b>Contact</b>', 'https://forms.example', '//forms.example', 'javascript:alert(1)', 'क्\u200dष', '7', '…', 'Contact ']) {
    const nav = named(label)!; assert.ok(nav, label); const [group] = nav.groups, [i] = group!.items; assert.deepEqual([nav.name, i!.label, i!.actions[0]!.label, group!.label, i!.tabs[0]!.label], [label, label, label, label.slice(0, 24), label.slice(0, 24)], 'unchanged');
  }
  const bad = [...'\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\u206a\u206b\u206c\u206d\u206e\u206f\u2028\u2029\u0000\n\t\u007f\u0085\ud800'];
  for (const sign of bad) for (const label of [sign, `Con${sign}tact`, `Contact${sign}`]) { assert.equal(named(label), null, JSON.stringify(label)); assert.equal(read(answer({ groups: [{ items: [item('all', undefined, 'All', { actions: [op('export', { label })] })] }] })), null, 'nor in one place alone'); }
  for (const label of ['', ' ', '\u200d', '\u200c\u200d', '\u00ad', '\ufeff', '\u00a0\u3000']) assert.equal(named(label), null, `nothing to see: ${JSON.stringify(label)}`);
});

test('an answer is at most 128 KiB, counted in bytes and not in letters', () => {
  const size = (x: unknown) => Buffer.byteLength(JSON.stringify(x)), wide = (n: number, letter: string) => answer({ groups: [{ items: ['one', 'two', 'three'].flatMap(p => Array.from({ length: 128 }, (_, i) => item(p, `f${i}`, letter.repeat(n), { actions: [], tabs: [], tabDetails: [] }))) }] });
  const tabs = (x: any, n: number) => { for (const i of x.groups[0].items.slice(0, n)) { i.tabs = DETAILS.map(t => t.id); i.tabDetails = DETAILS; } return x; };
  let n = 0; while (n < 384 && size(tabs(wide(40, 'é'), n + 1)) <= 131_072) n++;
  assert.ok(n > 0 && n < 384); assert.ok(read(tabs(wide(40, 'é'), n))); const over = tabs(wide(40, 'é'), n + 1); assert.ok(JSON.stringify(over).length < 131_072, 'fewer letters than that'); assert.equal(read(over), null);
});

test('one page about one thing has no menu, and begins with that thing', () => {
  const nav = (...groups: unknown[][]) => read(answer({ groups: groups.map(items => ({ items })) }))!, all = item('all', undefined, 'All submissions'), contact = item('one', 'contact', 'Contact'), hall = item('one', 'hall', 'Hire');
  for (const [n, has, first] of [[nav([all]), false, 'All submissions'], [nav([all], [contact]), false, 'Contact'], [nav([contact]), false, 'Contact'], [nav([all], [contact, hall]), true, 'All submissions'], [nav([contact, hall]), true, 'Contact'], [nav([all, item('week', undefined, 'This week')]), true, 'All submissions'], [nav([contact, item('two', 'contact', 'Contact')]), true, 'Contact'], [nav([item('week', undefined, 'This week', { read: op('week') })], [contact]), true, 'This week'], [read(answer({ groups: [{ items: [contact] }, { label: 'Site', items: [item('site.forms.questions', undefined, 'Questions')] }] }))!, true, 'Contact']] as const)
    assert.deepEqual([hasMenu(n), firstOf(n).label], [has, first]);
  assert.equal(placeOf(nav([all], [contact]), { page: 'one', thing: 'hall' }), null); assert.equal(placeOf(nav([all], [contact]), { page: 'one', thing: 'contact' })!.label, 'Contact');
});

test('things stand in the order of their names wherever the plugin puts them, and pages stay where they are', () => {
  const nav = read(answer({ groups: [{ items: [item('all', undefined, 'All'), item('one', 'f10', 'Form 10'), item('one', 'f2', 'form 2'), item('one', 'b', 'Archive'), item('last', undefined, 'Aardvark')] }] }))!;
  assert.deepEqual(nav.groups[0]!.items.map(i => i.label), ['All', 'Archive', 'form 2', 'Form 10', 'Aardvark']);
});

test('a page that isn’t in the menu is read by itself, and only under a page that is', () => {
  const { groups, settings, ...head } = answer(), nav = read(answer())!, asks = { ...asked, page: 'day', thing: 'hall' }, day = (more: object = {}) => ({ ...head, item: item('day', 'hall', 'Tuesday', { under: { page: 'one', thing: 'hall' }, ...more }) }), at = routeOf('#/plugins/forms/day/hall')!;
  assert.equal(viewOf(nav, at), null); const sub = readPage(day(), asks)!; assert.equal(viewOf(nav, at, sub)!.place!.label, 'Tuesday'); assert.deepEqual([trailOf(nav, at, sub)!.label, trailOf(nav, at, sub)!.href], ['Hire the long hall', '#/plugins/forms/one/hall']);
  assert.equal(viewOf(nav, routeOf('#/plugins/forms/day/contact')!, sub), null, 'another address'); assert.equal(viewOf(nav, at, readPage(day({ under: undefined }), asks)), null);
  for (const [why, x] of Object.entries({ 'under nothing that is there': { ...head, item: item('day', 'hall', 'Tuesday') } })) assert.equal(viewOf(nav, at, readPage(x, asks)), null, why);
  for (const [why, x] of Object.entries({ 'another page': day({ page: 'week' }), 'another thing': day({ thing: 'contact', under: { page: 'one', thing: 'contact' } }), 'another stage': { ...day(), stage: { at: 'test', of: ['test'] } }, 'the whole menu': answer(), 'both': { ...day(), groups, settings }, 'more in it': day({ html: '' }), 'unavailable': { v: 1, status: 'unavailable' }, 'nothing yet': undefined })) assert.equal(readPage(x, asks), null, why);
  assert.equal(viewOf(nav, at, readPage(day({ label: 'Hire the long hall' }), asks))!.place!.label, 'Day', 'called as its own thing, it would be there twice'); assert.equal(nearest(nav, { ...at, tab: 'spam' }, sub), '#/plugins/forms/day/hall');
  assert.deepEqual([JSON.stringify(asksPage('test', 'day', null)), JSON.stringify(asksMenu('dev'))], ['{"v":1,"action":"open","stage":"test","page":"day","thing":null}', '{"v":1,"action":"menu","stage":"dev"}']);
  assert.doesNotMatch(JSON.stringify(withoutNumbers(nav)), /count/); assert.match(JSON.stringify(withoutNumbers(nav)), /Closed/);
  const hall = placeOf(nav, { page: 'one', thing: 'hall' }); assert.equal(trailOf(nav, routeOf('#/plugins/forms/one/hall/settings')!, hall)!.href, '#/plugins/forms/one/hall'); assert.equal(trailOf(nav, routeOf('#/plugins/forms/one/hall')!, hall), null);
});

test('an address leads to a page this person has, or to nothing', () => {
  const nav = read(answer())!, view = (hash: string, n = nav) => { const v = viewOf(n, routeOf(hash)!); return v && [v.at.page, v.at.thing, v.at.settings, v.place?.label]; };
  assert.deepEqual(view('#/plugins/forms'), ['all', null, false, 'All submissions'], 'where one begins'); assert.deepEqual(view('#/plugins/forms/one/hall'), ['one', 'hall', false, 'Hire the long hall']);
  assert.deepEqual(view('#/plugins/forms/settings'), [null, null, true, undefined]); assert.deepEqual(view('#/plugins/forms/one/hall/settings'), ['one', 'hall', true, 'Hire the long hall']);
  for (const [why, hash] of [['never there', '#/plugins/forms/one/nobody'], ['a page of many without which', '#/plugins/forms/one'], ['no such page', '#/plugins/forms/week'], ['may read it and not set it', '#/plugins/forms/one/contact/settings'], ['a tab they don’t have', '#/plugins/forms/all?tab=spam'], ['another stage than this menu’s', '#/plugins/forms/all?stage=dev'], ['another plugin than this menu’s', '#/plugins/bookings/all'], ['the start of another', '#/plugins/bookings']] as const) assert.equal(view(hash), null, why);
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
  for (const hash of ['', '#/pages', '#/plugins/', '#/plugins/Forms', `#/plugins/${'x'.repeat(64)}`, `#/plugins/forms/${'x'.repeat(62)}`, '#/plugins/forms/site.bookings.all', '#/plugins/forms/site.forms.', '#/plugins/forms/site.forms.all/x', '#/plugins/constructor', '#/plugins/forms/../x', '#/plugins/forms/all/x/y', '#/plugins/forms/all/settings', '#/plugins/forms/one/settings/settings', '#/plugins/forms/all?stage=live', '#/plugins/forms/all?stage=', '#/plugins/forms/all?tab=%3Cb%3E', '#/plugins/forms/all?open=', `#/plugins/forms/all?open=${'x'.repeat(129)}`, '#/plugins/forms/%61ll'])
    assert.equal(routeOf(hash), null, hash);
});

test('who chose another stage gets the nearest there is on it', () => {
  const nav = readNavigation(answer({ stage: { at: 'dev', of: ['dev'] }, settings: false }), { plugin: 'forms', stage: 'dev' })!, from = (hash: string) => nearest(nav, routeOf(hash)!);
  assert.equal(from('#/plugins/forms/all?tab=spam&stage=dev'), '#/plugins/forms/all?stage=dev', 'the same page, without the tab'); assert.equal(from('#/plugins/forms/one/gone?stage=dev'), '#/plugins/forms?stage=dev'); assert.equal(from('#/plugins/forms/settings?stage=dev'), '#/plugins/forms?stage=dev');
});
