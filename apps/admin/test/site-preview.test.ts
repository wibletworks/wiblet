import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Body, PreviewAdapter } from '../src/contracts.ts';
import type { Collection, Picture, SiteContent } from '../connected/connection.ts';
import { Pictures, SiteStore } from '../connected/site-content.ts';
import { everything, MISSING, type Template } from '../connected/site-code/template.ts';
import { listed, lookAt, NOWHERE, sitePreview, titleOf } from '../connected/site-preview.ts';
import { directly } from './directly.ts';

const text = (id: string, more: object = {}) => ({ id, label: id.replace(/^\w+_/, ''), type: 'text' as const, ...more });
const collections: Collection[] = [
  { id: 'work', label: 'Work', plural: 'Works', main: true, nameField: 'title', mayAdd: true, fields: [text('title'), { id: 'cover', label: 'Cover', type: 'image' }, { id: 'maker', label: 'Maker', type: 'choice', target: 'person' }] },
  { id: 'person', label: 'Person', plural: 'People', nameField: 'name', mayAdd: true, fields: [text('name')] },
  { id: 'page', label: 'Page', plural: 'Pages', part: 'pages', nameField: 'page_title', mayAdd: true, templates: [{ id: 'words', label: 'Words', fields: ['lead'] }, { id: 'front', label: 'Front', fields: ['lead', 'aside'] }],
    fields: [text('page_title'), { id: 'page_path', label: 'Address', type: 'address' }, { id: 'page_template', label: 'Template', type: 'option', of: [{ value: 'words', label: 'Words' }, { value: 'front', label: 'Front' }] }, text('lead'), text('aside')] },
  { id: 'menu', label: 'Menu', plural: 'Menus', part: 'menus', nameField: 'menu_name', mayAdd: false, fields: [text('menu_name'), { id: 'menu_items', label: 'Items', type: 'menu' }] },
  { id: 'details', label: 'Site details', plural: 'Site details', part: 'details', mayAdd: false, fields: [text('phone')] },
  { id: 'design', label: 'Design', plural: 'Design', part: 'design', mayAdd: false, fields: [{ id: 'accent', label: 'Accent', type: 'colour' }] },
];
const entry = (collection: string, body: Body) => ({ collection, revision: 1, body });
const content: SiteContent = { mark: 'm', names: { cover: { dune: 'A dune' } }, entries: {
  tides: entry('work', { title: 'Tides', cover: { asset: 'dune', alt: 'Sand' }, maker: 'iris' }), banks: entry('work', { title: 'Banks', cover: null, maker: null }), iris: entry('person', { name: 'Iris Calloway' }),
  home: entry('page', { page_title: 'Home', page_path: '/', page_template: 'front', lead: 'Hello', aside: 'Aside' }), visit: entry('page', { page_title: 'Visit', page_path: '/visit', page_template: 'words', lead: 'Come in', aside: 'Left over' }),
  shop: entry('page', { page_title: 'Shop', page_path: null, page_template: 'words', lead: 'Soon', aside: null }),
  menu_main: entry('menu', { menu_name: 'Main', menu_items: [{ label: 'Visit us', entry: 'visit' }] }), site_details: entry('details', { phone: '01' }), site_design: entry('design', { accent: '#aa0000' }),
} };
/** The works on one page that has their own words in code, and the site’s pages, menu, phone and colour on every page. */
const template: Template = {
  pages: records => [...Object.keys(records).map(id => ({ path: `/works/${id}`, label: 'Its own page' })), { path: '/works', label: 'Works' }],
  render({ path, records, look, site, page }) {
    const occurrences: { id: string; fieldIds: string[]; entry?: string }[] = [], mark = (id: string, field: string, entry?: string) => { occurrences.push({ id, fieldIds: [field], ...(entry ? { entry } : {}) }); return id; };
    const own = Object.keys(records).find(id => path === `/works/${id}`), name = (id: string) => { const found = look('maker', id); return typeof found === 'string' ? `(${found})` : found.label; };
    const image = (v: unknown) => { const found = v ? look('cover', String(Object(v).asset)) : 'none'; return typeof found === 'string' ? `(${found})` : `[${found.label} ${found.src}]`; };
    const main = page ? `${page.title}: ${mark(`lead:${page.id}`, 'lead')} ${page.values.lead ?? ''} ${page.values.aside ?? ''}`
      : own ? `${mark(`title:${own}`, 'title')} ${records[own]!.title} by ${name(String(records[own]!.maker))} ${image(records[own]!.cover)}`
        : path === '/works' ? Object.entries(records).map(([id, b]) => `${mark(`card:${id}`, 'title')} ${b.title}`).join(', ') : 'none';
    return { occurrences, html: `${site.design.accent} ${(site.menus.main ?? []).map(l => `${l.label}${l.here ? '*' : ''}>${l.href}`)} | ${main} | ${mark('phone', 'phone')} ${site.details.phone}` };
  },
};
const code = directly(template), dune: Picture = { label: 'A dune', src: 'data:image/png;base64,AA' };
const preview = (id: string, get: (id: string) => Promise<Picture | null> = async () => dune, over = content, code = directly(template)) =>
  sitePreview({ code, collections, content: over, pictures: new Pictures(get), entry: { id, collection: over.entries[id]!.collection }, lists: {}, address: id => `#${id}`, served: async (path, from) => ({ html: `${from} serves ${path}`, occurrences: [] }) }, code.around(collections, over, { id, collection: over.entries[id]!.collection })!);
const drawn = (p: PreviewAdapter, id: string, path: string, change: Body = {}) => p.render({ recordId: id, path, source: { kind: 'draft', body: { ...content.entries[id]!.body, ...change } } });

test('a list page shows the whole list, with the open draft in place of what is stored', async () => {
  const { html } = await drawn(preview('tides'), 'tides', '/works', { title: 'Tides again' });
  assert.match(html, /Tides again.*Banks/);
});

test('its own page comes first, then the pages that show it, and not each other entry’s', () => {
  assert.deepEqual(preview('tides').pages('tides'), [{ path: '/works/tides', label: 'Its own page' }, { path: '/works', label: 'Works' }]);
  assert.deepEqual(preview('visit').pages('visit').map(p => p.path), ['/visit', '/', '/works'], 'the menu names it on every page');
  assert.deepEqual(preview('site_design').pages('site_design').map(p => [p.path, p.label]), [['/', 'Home'], ['/visit', 'Visit'], ['/works', 'Works'], ['/works/tides', 'Each work, such as Tides']], 'a setting is on all of those too, so there is one to see it on');
  assert.deepEqual(preview('visit').reach!('/works/banks'), { path: '/works/banks', label: 'Its own page' }, 'and a link still leads anywhere');
});

test('what belongs to another entry is named, and is not this one’s to edit', async () => {
  const { occurrences } = await drawn(preview('tides'), 'tides', '/works');
  assert.deepEqual(occurrences, [{ id: 'card:tides', fieldIds: ['title'] }, { id: 'card:banks', fieldIds: ['title'], other: { says: 'title of Banks', href: '#banks', entry: 'banks' } }, { id: 'phone', fieldIds: ['phone'], other: { says: 'phone in Site details', href: '#site_details', entry: 'site_details' } }]);
  // Nor is it offered to someone who may not change that entry.
  const theirs = (mayChange: string[]) => drawn(preview('tides', undefined, { ...content, mayChange }), 'tides', '/works');
  assert.deepEqual([(await theirs(['tides', 'site_details'])).occurrences, (await theirs([])).occurrences].map(all => all.map(o => o.id)), [['card:tides', 'phone'], ['card:tides']]);
});

test('a page keeps its place in the editor while its address is being changed', async () => {
  const p = preview('visit'), moved = await drawn(p, 'visit', '/visit', { page_path: '/find-us', lead: 'New' });
  assert.match(moved.html, /Visit us\*>\/find-us \| Visit: lead:visit New/);
});

test('a page that is off the site is drawn all the same, and menus don’t lead to it', async () => {
  const p = preview('shop');
  assert.deepEqual(p.pages('shop')[0], { path: '/not-on-the-site-yet_', label: 'This page, off the site' });
  assert.match((await drawn(p, 'shop', p.pages('shop')[0]!.path)).html, /Shop: lead:shop Soon/);
  assert.match((await drawn(p, 'shop', p.pages('shop')[0]!.path, { page_template: null })).html, /Choose a template to see this page/);
  const { html } = await drawn(preview('visit'), 'visit', '/visit', { page_path: null });
  assert.match(html, /^#aa0000  \| Visit: lead:visit/, 'also when it was taken off just now');
});

test('where a value shows is found by changing it, for what leaves no mark', async () => {
  const where = async (id: string, fieldId: string, body = content.entries[id]!.body) => (await preview(id).showing({ recordId: id, fieldId, body })).map(p => p.path);
  assert.deepEqual(await where('site_design', 'accent'), ['/', '/visit', '/works', '/works/tides']);
  assert.deepEqual(await where('menu_main', 'menu_items'), ['/', '/visit', '/works', '/works/tides']);
  assert.deepEqual(await where('visit', 'lead'), ['/visit']);
  assert.deepEqual(await where('visit', 'aside'), [], 'its template doesn’t show it');
  assert.deepEqual(await where('tides', 'cover'), ['/works/tides']);
  assert.deepEqual(await where('iris', 'name'), [], 'and none for a page that is left out');
});

test('a page waits a moment for its pictures, and says so when one takes longer', async () => {
  const shown = await drawn(preview('tides'), 'tides', '/works/tides');
  assert.match(shown.html, /Tides by Iris Calloway \[A dune data:image\/x-wiblet,0-end\]/); assert.deepEqual(shown.pictures, { 'data:image/x-wiblet,0-end': dune.src }, 'its bytes are beside the page, so that they needn’t go along each time');
  const asked: string[] = [];
  await drawn(preview('tides', async id => { asked.push(id); return dune; }), 'tides', '/works');
  assert.deepEqual(asked, [], 'no picture is asked for that the page doesn’t need');
  let come = (_: Picture | null) => {}, told = 0;
  const pictures = new Pictures(() => new Promise(ok => { come = ok; }));
  pictures.subscribe(() => { told++; });
  await pictures.want(['dune'], 1); assert.equal(pictures.peek('dune'), 'reading'); assert.equal(told, 0);
  come(dune); await new Promise(r => setTimeout(r)); assert.deepEqual(pictures.peek('dune'), dune); assert.equal(told, 1);
  assert.match((await drawn(preview('tides', async () => null), 'tides', '/works/tides')).html, /\(This cover isn’t available to you\)/);
  assert.match((await drawn(preview('tides', () => Promise.reject(new Error('offline'))), 'tides', '/works/tides')).html, /\(Can’t show this cover now\)/);
});

test('a page that is only looked at has nothing to choose', async () => {
  const { html, occurrences } = await lookAt({ code, collections, content, pictures: new Pictures(async () => dune) }, '/works', 'editor');
  assert.match(html, /Tides.*Banks/); assert.deepEqual(occurrences, []);
});

test('a visitor’s page is asked for as a release asks for it, with everything that is in the draft', async () => {
  const asked: string[] = [], pictures = new Pictures(async () => dune), see = (path: string, over = content, off?: string, render = template.render) => lookAt({ code: directly({ ...template, render: (r: Parameters<Template['render']>[0]) => { asked.push(`${r.purpose} ${r.path}`); return render(r); } }), collections, content: over, pictures }, path, 'visitor', { off });
  const { html, occurrences, pictures: bytes } = await see('/works/tides');
  assert.match(html, /Tides by Iris Calloway \[A dune data:image\/x-wiblet,0-end\]/); assert.deepEqual(occurrences, []); assert.deepEqual(Object.values(bytes!), [dune.src]);
  assert.deepEqual([...new Set(asked)], ['public /works/tides']);
  // One that isn’t there gives what the site has for that, at an address that no page of its own has.
  asked.length = 0; assert.match((await see('/nowhere')).html, /Page not found/); assert.deepEqual(asked, ['public /not-found'], 'this template has no whole page for it');
  assert.ok(readFileSync(new URL('../../server/src/releases/template.ts', import.meta.url), 'utf8').includes(MISSING), 'then it is what a release has');
  assert.match((await see('/nowhere', content, undefined, () => ({ html: '<!DOCTYPE html><p>Lost?</p>', occurrences: [] }))).html, /Lost\?/);
  // Off the site, it is drawn for whoever asks for that very page, and nothing leads to it.
  const menu = { ...content, entries: { ...content.entries, menu_main: entry('menu', { menu_items: [{ label: 'Shop', entry: 'shop' }] }) } };
  assert.match((await see(NOWHERE, menu, 'shop')).html, /^#aa0000  \| Shop:.* Soon/); assert.match((await see(NOWHERE, menu)).html, /Page not found/);
  // A template that isn’t ready for something unfinished still shows what it shows an editor, and one that stops altogether says so to whoever asked.
  const stops = (path: string, all_: boolean) => see(path, content, undefined, r => { if (all_ || r.purpose === 'public') throw new Error('no date'); return template.render(r); });
  assert.match((await stops('/visit', false)).html, /Come in/); await assert.rejects(stops('/visit', true));
});

test('pages are listed by address and under each other, and what is off the site by itself', () => {
  const more = { ...content.entries, story: entry('page', { page_title: 'Our story', page_path: '/visit/story', page_template: 'words' }), twin: entry('page', { page_title: 'Twin', page_path: '/works', page_template: 'front' }), lost: entry('page', { page_title: null, page_path: '/lost', page_template: null }) };
  const { site, records, off } = listed(everything(template, collections, { entries: more }));
  assert.deepEqual(site.map(p => [p.path, p.label, p.template, p.level, p.twice]), [['/', 'Home', 'Front', 0, undefined], ['/visit', 'Visit', 'Words', 0, undefined], ['/visit/story', 'Our story', 'Words', 1, undefined], ['/works', 'Twin', 'Front', 0, true], ['/works', 'Works', undefined, 0, true]]);
  assert.deepEqual(records.map(p => [p.path, p.label, p.record]), [['/works/banks', 'Banks', 'banks'], ['/works/tides', 'Tides', 'tides']]);
  assert.deepEqual(off.map(p => [p.label, p.path, p.template]), [['Shop', '', 'Words'], ['Untitled page', '/lost', undefined]]);
  assert.equal(titleOf(everything(template, collections, content), 'site_design'), 'Design');
});

test('the site is read again only for something newer, and what was there stays when a read fails', async () => {
  const asked: (string | undefined)[] = [], says: (SiteContent | 'same' | null | Error)[] = [content, 'same', new Error('offline'), { ...content, mark: 'n' }], seen: unknown[] = [];
  const store = new SiteStore({ site: async mark => { asked.push(mark); const now = says.shift()!; if (now instanceof Error) throw now; return now; }, picture: async () => null });
  store.subscribe(() => { const { content, failed } = store.get(); seen.push([content?.mark, failed]); });
  for (let i = 0; i < 4; i++) await store.read();
  assert.deepEqual(asked, [undefined, 'm', 'm', 'm']); assert.deepEqual(seen, [['m', false], ['m', true], ['n', false]]);
  const none = new SiteStore({ site: async () => null, picture: async () => null });
  await none.read(); assert.equal(none.get().content, null); await none.read();
});

test('what is served comes from the release of the destination that was asked about', async () => {
  const page = (destinationId: string) => preview('visit').render({ recordId: 'visit', path: '/visit', source: { kind: 'served', destinationId } });
  assert.deepEqual([(await page('local')).html, (await page('test')).html], ['local serves /visit', 'test serves /visit']);
});
