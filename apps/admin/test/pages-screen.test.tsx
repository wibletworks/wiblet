import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MenusScreen, siteItems } from '../connected/menus.tsx';
import { PagesScreen } from '../connected/pages.tsx';
import { onStage, type Compared } from '../connected/release-area.tsx';
import type { Connection } from '../connected/connection.ts';
import { SiteStore } from '../connected/site-content.ts';
import { directly } from './directly.ts';
import { quarry } from './example-template.ts';
import { exampleSite } from './example-site.ts';

const { collections, content } = exampleSite('quarry-steps');
/** The list as it is first drawn, as words, one row a line. */
const draw = (more: object = {}, at = '#/pages') => renderToStaticMarkup(<PagesScreen code={directly(quarry)} collections={collections} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }}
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
  assert.deepEqual([...written, ...site].map(i => [i.label, i.href, i.icon, !!i.current]), [['Pages', '#/pages', 'pages', false], ['Menus', '#/menus', 'menu', false], ['Site details', '#to/site_details', 'details', false], ['Design', '#to/site_design', 'design', true]]);
  assert.deepEqual(siteItems(collections, () => [], address, undefined).site, [], 'someone who can see none of them has no place for them');
});

test('a menu says what is in it, what visitors have, and what goes nowhere', () => {
  const list = (over: object = {}, changes = new Map<string, 'new' | 'changed'>()) => rows(renderToStaticMarkup(<MenusScreen code={directly(quarry)} collections={collections} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content: { ...content, entries: { ...content.entries, ...over } }, failed: false }} address={id => `#to/${id}`} changes={changes} />));
  assert.deepEqual(list(), ['#to/menu_main Main menu Exhibitions, Visit, About Published 3 items']);
  assert.deepEqual(list({}, new Map([['menu_main', 'changed']])), ['#to/menu_main Main menu Exhibitions, Visit, About Changed 3 items']);
  const { about } = content.entries;
  assert.deepEqual(rows(renderToStaticMarkup(<MenusScreen code={directly({ ...quarry, pages() { throw new Error('stopped'); } })} collections={collections.map(c => c.part === 'menus' ? { ...c, menus: ['menu_foot'] } : c)} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }} address={id => `#to/${id}`} changes={new Map()} />)),
    ['#to/menu_main Main menu Exhibitions, Visit, About Not on any page now 3 items'], 'a menu that the design had before, and its name also when the template stops');
  assert.deepEqual(list({ about: { ...about!, body: { ...about!.body, page_path: null } } }), ['#to/menu_main Main menu Exhibitions, Visit, About 1 item goes nowhere 3 items']);
});

test('only someone who sees the whole site is told by a worker that it has no pages, no such page or no menus', () => {
  const bare = { code: directly({ ...quarry, pages: () => [] } as typeof quarry), state: { content: { ...content, entries: {} }, failed: false } }, only = collections.filter(c => c.main), owned = only.map(c => ({ ...c, owner: {} }));
  const menus = (more: object) => renderToStaticMarkup(<MenusScreen code={directly(quarry)} collections={only} store={new SiteStore({ site: async () => null, picture: async () => null })} state={bare.state} address={id => `#to/${id}`} link={{} as Connection} changes={undefined} {...more} />);
  for (const [html, words, who] of [[draw({ ...bare, collections: owned }), 'There are no pages yet.', 'compositor'], [draw({ collections: owned }, '#/pages/look/nowhere'), 'There is no such page.', 'editor'], [menus({ collections: owned }), 'There are no menus.', 'archivist']] as const) { assert.match(html, new RegExp(words)); assert.match(html, new RegExp(`crew/${who}-day\\.svg`)); }
  for (const [html, words] of [[draw({ ...bare, collections: only }), 'There are no pages yet.'], [draw({ collections: only }, '#/pages/look/nowhere'), 'There is no such page.'], [menus({}), 'There are no menus.']] as const) { assert.match(html, new RegExp(words)); assert.doesNotMatch(html, /crew\/|spots\//); }
  const failed = { state: { ...bare.state, failed: true }, collections: owned };
  for (const html of [draw({ ...bare, ...failed }), draw({ ...failed, state: { content, failed: true } }, '#/pages/look/nowhere'), menus(failed)]) assert.match(html, /<img [^>]*data-off/, 'the worker leaves when trouble comes');
});
