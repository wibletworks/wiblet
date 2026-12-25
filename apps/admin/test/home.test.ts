import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetRecent, needsOf, opened, recentOf } from '../connected/home.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import { quarry } from './example-template.ts';
import { exampleSite } from './example-site.ts';

const { collections, content } = exampleSite('quarry-steps'), place = { id: 'test', label: 'Test site', url: 'http://127.0.0.1:4322', may: ['prepare', 'approve', 'publish'] as ('prepare' | 'approve' | 'publish')[] };
const copy = (candidateId: string, more: object = {}) => ({ candidateId, preparedBy: 'Kit Example', preparedAt: '2027-01-02T10:00:00Z', note: '', changes: 2, approved: false, mayApprove: true, place, ...more });
/** What waits, as words. `over` replaces what is in some entries. */
const needs = (over: { [id: string]: object } = {}, more: object = {}) => {
  const entries = Object.fromEntries(Object.entries(content.entries).map(([id, e]) => [id, { ...e, body: { ...e.body, ...over[id] } }]));
  return needsOf({ all: everything(quarry as unknown as Template, collections, { entries }), content: { entries }, collections, copies: [], several: false, owns: true, address: id => `#to/${id}`, ...more } as Parameters<typeof needsOf>[0]).map(n => [n.title, n.detail, n.href, n.tone].join(' | '));
};

test('what stops a site from going out, or isn’t whole, is named with the place to mend it', () => {
  assert.deepEqual(needs(), []);
  assert.deepEqual(needs({ about: { page_path: null } }), ['Main menu | About goes nowhere. | #to/menu_main | stop']);
  assert.deepEqual(needs({ about: { page_path: null } }, { collections: collections.map(c => c.part === 'menus' ? { ...c, menus: [] } : c) }), [], 'a menu that no page shows any more stops nothing');
  assert.deepEqual(needs({ about: { page_template: 'gone' }, menu_main: { menu_items: [] } }), ['About the quarry | It needs a template. | #to/about | stop']);
  const id = Object.keys(content.entries).find(id => content.entries[id]!.collection === collections.find(c => c.main)!.id)!;
  assert.deepEqual(needs({ about: { page_path: `/exhibitions/${id}` } }), [`About the quarry | Another page has the address /exhibitions/${id} too. | #to/about | stop`]);
});

test('a new site is led to its first entry, if this person may make one', () => {
  const main = collections.find(c => c.main)!, none = { entries: Object.fromEntries(Object.entries(content.entries).filter(([, e]) => e.collection !== main.id)) };
  assert.deepEqual(needs({}, { content: none }), [`${main.plural} | There are none yet. Open the list to make the first. | #/exhibitions | draft`]);
  assert.deepEqual(needs({}, { content: none, collections: collections.map(c => c.main ? { ...c, mayAdd: false } : c) }), []);
  assert.deepEqual(needs({}, { content: none, collections: collections.map(c => c.main ? { ...c, unused: true as const } : c) }), [], 'nobody is told to begin a list that the site has no use for');
});

test('a picture without a description is named, and one that the page doesn’t show isn’t', () => {
  const photo = { photo: { asset: 'ladder', alt: ' ' } };
  assert.deepEqual(needs({ visit: photo }), ['Visit | Picture has no description. | #to/visit | stop']);
  assert.deepEqual(needs({ about: photo }), [], 'its template has no picture');
  assert.deepEqual(needs({ visit: { ...photo, page_path: null }, menu_main: { menu_items: [] } }), [], 'a page off the site stops nothing');
  // Site details are an owner’s to change.
  const poster = collections.map(c => c.part === 'details' ? { ...c, fields: [...c.fields, { id: 'photo', label: 'Badge', type: 'image' }] } : c);
  assert.deepEqual([true, false].map(owns => needs({ site_details: photo }, { collections: poster, owns }).length), [1, 0]);
});

test('an empty name and dates the wrong way round are named, only to someone who can put them right', () => {
  const id = Object.keys(content.entries).find(id => content.entries[id]!.collection === collections.find(c => c.main)!.id)!, wrong = { [id]: { title: ' ', opens: '2027-04-18', closes: '2027-03-02' } };
  assert.deepEqual(needs(wrong), [`Untitled exhibition | Title is empty. Closes is before Opens. | #to/${id} | stop`]);
  const entries = { ...content.entries, [id]: { ...content.entries[id]!, body: { ...content.entries[id]!.body, ...wrong[id] } } };
  assert.deepEqual(needs({}, { content: { entries, mayChange: ['visit'] } }), []);
});

test('Site details and the design can go out without their first field', () => {
  const empty = (part: string) => { const c = collections.find(c => c.part === part)!; return { [c.nameField!]: null }; };
  assert.deepEqual(needs({ site_details: empty('details'), site_design: empty('design') }), []);
});

test('what has no page is named: a whole collection to an owner, and entries beside others that have one', () => {
  const main = collections.find(c => c.main)!, portfolio = { id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', nameField: 'portfolio_name', mayAdd: true, owner: 'site' as const, fields: [{ id: 'portfolio_name', label: 'Name', type: 'text' as const }] };
  const entries = { ...content.entries, work: { collection: 'portfolio', revision: 1, body: { portfolio_name: 'Works on paper' } } }, of = (owner: object, template: object = quarry) => { const all = [...collections.map(c => c.main ? { ...c, ...owner } : c), portfolio]; return needs({}, { content: { entries }, collections: all, all: everything(template as Template, all, { entries }), address: (id: string, collection?: string) => `#to/${collection ?? ''}${id}` }); };
  assert.deepEqual(of({ owner: 'project' }), ['Portfolios | No page of the site shows portfolios. | #to/portfolio | draft']);
  assert.deepEqual(of({}), [], 'someone who isn’t one can’t change it, and may not see all it depends on');
  const [first, second] = Object.keys(content.entries).filter(id => content.entries[id]!.collection === main.id), without = (...ids: string[]) => ({ ...quarry, pages: (r: never, s: never) => (quarry as unknown as Template).pages(r, s).filter(p => !ids.some(id => p.path.includes(id))) });
  assert.match(of({ owner: 'project' }, without(first!))[0]!, new RegExp(`\\| It has no page yet\\. \\| #to/${first} \\| draft$`));
  assert.equal(of({ owner: 'project' }, without(first!, second!))[0], `${main.plural} | 2 of 3 ${main.plural.toLowerCase()} have no page yet. | #to/${main.id}/~attention | draft`);
});

test('a copy waits only for someone who may do the next thing with it', () => {
  const of = (copies: object[], more: object = {}) => needs({}, { copies, ...more });
  assert.deepEqual(of([copy('t-2')]), ['Copy t-2 waits for your approval | Kit Example made it, with 2 changes. | #/releases/t-2 | draft']);
  assert.deepEqual(of([copy('t-2', { approved: true, mayApprove: false, changes: 1 })]), ['Copy t-2 can be published | Kit Example made it, with 1 change. | #/releases/t-2 | draft']);
  assert.deepEqual(of([copy('t-2', { mayApprove: false })]), [], 'the server says that it waits for someone else');
  assert.deepEqual(of([copy('t-3', { approved: true, mayApprove: false, place: { ...place, may: ['prepare'] } })]), []);
  // What someone may do is each place’s own.
  const live = { ...place, id: 'production', label: 'Production' };
  assert.deepEqual(of([copy('t-2'), copy('p-1', { place: live })], { several: true }), ['Copy t-2 waits for your approval | Kit Example made it for Test site, with 2 changes. | #/releases/t-2 | draft', 'Copy p-1 waits for your approval | Kit Example made it for Production, with 2 changes. | #/releases/p-1 | draft']);
  assert.deepEqual(of([copy('t-3', { approved: true, mayApprove: false }), copy('p-1', { approved: true, mayApprove: false, place: { ...live, may: ['approve'] } })], { several: true }).length, 1);
});

test('someone who can’t change anything isn’t told to mend it, and a template that stops takes nothing else away', () => {
  assert.deepEqual(needs({ about: { page_path: null } }, { collections: collections.map(c => ({ ...c, mayAdd: false })) }), []);
  assert.deepEqual(needs({ visit: { photo: { asset: 'ladder' } } }, { all: null }), ['Visit | Picture has no description. | #to/visit | stop']);
});

test('what was opened last comes first, for one person, until they sign out', () => {
  const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  for (const id of ['a', 'b', 'c', 'a', 'd', 'e', 'f']) opened('jo', id, storage);
  assert.deepEqual(recentOf('jo', storage), ['f', 'e', 'd', 'a', 'c']); assert.deepEqual(recentOf('kit', storage), []);
  forgetRecent('jo', storage); assert.deepEqual([recentOf('jo', storage), kept.size], [[], 0]);
  storage.setItem('wiblet:recent:jo', '{"a":'); assert.deepEqual(recentOf('jo', storage), []);
  assert.doesNotThrow(() => opened('jo', 'a', { ...storage, setItem() { throw new Error('full'); } }));
});
