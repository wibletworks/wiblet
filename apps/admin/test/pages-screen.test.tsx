import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListScreen } from '../connected/entry-list.tsx';
import { MenusScreen, siteItems } from '../connected/menus.tsx';
import { PagesScreen } from '../connected/pages.tsx';
import { onStage, type Compared } from '../connected/release-area.tsx';
import type { Connection } from '../connected/connection.ts';
import { SiteStore } from '../connected/site-content.ts';
import type { Template } from '../connected/site-preview.ts';
import * as quarry from '../../../projects/quarry-steps/template/site.ts';
import { exampleSite } from './example-site.ts';

const { collections, content } = exampleSite('quarry-steps');
/** The list as it is first drawn, as words, one row a line. */
const draw = (more: object = {}, at = '#/pages') => renderToStaticMarkup(<PagesScreen template={quarry as unknown as Template} collections={collections} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }}
  address={id => `#to/${id}`} link={{} as Connection} changes={undefined} at={at} {...more} />);
const rows = (html: string) => [...html.matchAll(/<li class="wb-row"[^>]*>(.*?)<\/li>/g)].map(m => [/href="([^"]*)"/.exec(m[1]!)?.[1], m[1]!.replace(/<[^>]+>/g, '|').split('|').filter(Boolean).join(' ')].join(' ')).slice(0, 3);

test('each page says where it is, what visitors have of it, and leads to where it is changed', () => {
  assert.deepEqual(rows(draw({ changes: new Map([['about', 'new'], ['visit', 'changed']]) })), ['#to/home Exhibitions / Published Front page', '#to/about About the quarry /about Not published yet Words', '#to/visit Visit /visit Changed Visit']);
  assert.doesNotMatch(draw(), /Published|Changed/, 'nothing is said of it while that isn’t known');
});

test('with several stages the states name the one they are about, and the group does too', () => {
  const html = draw({ stage: 'Test site', changes: new Map([['about', 'new'], ['visit', 'changed']]) });
  assert.deepEqual(rows(html), ['#to/home Exhibitions / On Test site Front page', '#to/about About the quarry /about Not on Test site yet Words', '#to/visit Visit /visit Changed Visit']);
  assert.match(html, /On the site<span> 3<\/span><span>, compared with Test site<\/span>/);
  assert.doesNotMatch(draw({ stage: 'Test site' }), /compared with|On Test site/, 'nothing is said of it while that isn’t known');
  const list = (stage?: string) => renderToStaticMarkup(<ListScreen title="Exhibitions" stage={stage} reading="" onRead={() => {}} empty={{ title: '', detail: '' }} things={[{ id: 'a', title: 'A', href: '#a', changed: 'new' }, { id: 'b', title: 'B', href: '#b', changed: 'changed' }, { id: 'c', title: 'C', href: '#c' }]} />);
  assert.deepEqual(rows(list('Production')), ['#a A Not on Production yet', '#b B Changed', '#c C']); assert.deepEqual(rows(list()), ['#a A Changed', '#b B Changed', '#c C']);
});

test('an entry counts as new on a stage that has nothing of it, and not for a field someone may not see', () => {
  const states = (records: Compared['records']) => [...onStage({ of: 'test', label: 'Test site', changes: new Map(Object.keys(records).map(id => [id, 'changed'])), records }, ['', 'title', 'menu_items']).values()];
  assert.deepEqual(states({ a: { title: null, room: null }, b: { title: 'B', room: null }, c: { room: null }, d: {}, menu_main: { menu_items: null }, menu_foot: { menu_items: [{ label: 'A', href: '/' }] } }), ['new', 'changed', 'changed', 'changed', 'new', 'changed']);
  assert.deepEqual(states({ page: { page_path: '/x', title: null } }), ['changed'], 'a page is there if it has an address');
});

test('it is never called empty before it is read, and a failed read keeps what was there', () => {
  const reading = draw({ state: { content: undefined, failed: false } }); assert.match(reading, /Reading the pages…/); assert.doesNotMatch(reading, /no pages/);
  assert.match(draw({ state: { content: undefined, failed: true } }), /Can’t read the pages\..*Try again/);
  const old = draw({ state: { content, failed: true } }); assert.equal(rows(old).length, 3); assert.match(old, /What you see may be out of date\./);
});

test('someone who may not add pages gets no button for it, and an address that isn’t there says so', () => {
  assert.match(draw(), /New page/); assert.doesNotMatch(draw({ collections: collections.map(c => ({ ...c, mayAdd: false })) }), /New page/);
  assert.match(draw({}, '#/pages/look/nowhere'), /There is no such page\./);
});

test('the list on the left has the site’s parts, each once, and marks the one that is open', () => {
  const entries = (collection: string) => Object.keys(content.entries).filter(id => content.entries[id]!.collection === collection).map(id => ({ id })), address = (id: string) => `#to/${id}`;
  const { content: written, site } = siteItems(collections, entries, address, 'design');
  assert.deepEqual([...written, ...site].map(i => [i.label, i.href, i.icon, !!i.current]), [['Pages', '#/pages', 'page', false], ['Menus', '#/menus', 'menu', false], ['Site details', '#to/site_details', 'details', false], ['Design', '#to/site_design', 'design', true]]);
  assert.deepEqual(siteItems(collections, () => [], address, undefined).site, [], 'someone who can see none of them has no place for them');
});

test('a menu says what is in it, what visitors have, and what goes nowhere', () => {
  const list = (over: object = {}, changes = new Map<string, 'new' | 'changed'>()) => rows(renderToStaticMarkup(<MenusScreen template={quarry as unknown as Template} collections={collections} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content: { ...content, entries: { ...content.entries, ...over } }, failed: false }} address={id => `#to/${id}`} changes={changes} />));
  assert.deepEqual(list(), ['#to/menu_main Main menu Exhibitions, Visit, About Published 3 items']);
  assert.deepEqual(list({}, new Map([['menu_main', 'changed']])), ['#to/menu_main Main menu Exhibitions, Visit, About Changed 3 items']);
  const { about } = content.entries;
  assert.deepEqual(rows(renderToStaticMarkup(<MenusScreen template={{ ...quarry, pages() { throw new Error('stopped'); } } as unknown as Template} collections={collections.map(c => c.part === 'menus' ? { ...c, menus: ['menu_foot'] } : c)} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }} address={id => `#to/${id}`} changes={new Map()} />)),
    ['#to/menu_main Main menu Exhibitions, Visit, About Not on any page now 3 items'], 'a menu that the design had before, and its name also when the template stops');
  assert.deepEqual(list({ about: { ...about!, body: { ...about!.body, page_path: null } } }), ['#to/menu_main Main menu Exhibitions, Visit, About 1 item goes nowhere 3 items']);
});
