import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { address, collection, declare, html, page, text, title } from '../../../projects/quarry-steps/template/wiblet.ts';
import { usedIn } from '../connected/collection-list.ts';
import type { Collection, Picture, SiteContent } from '../connected/connection.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addressesOf, templateOf } from '../connected/drawn-by.ts';
import { needsOf } from '../connected/home.ts';
import { onSite, pagesByEntry, showsField } from '../connected/on-site.ts';
import { Pictures, SiteStore } from '../connected/site-content.ts';
import { drawnOn, listed, madeAddress, sitePreview as previewFor, lookAt, type SitePreviewOptions, type Everything } from '../connected/site-preview.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import { directly } from './directly.ts';
function sitePreview({ template, ...o }: Omit<SitePreviewOptions, 'code'> & { template: Template }) {
  const code = directly(template);
  return previewFor({ ...o, code }, code.around(o.collections, o.content, o.entry)!);
}
const asVisitor = (all: Everything, content: SitePreviewOptions['content'], pictures: Pictures, path: string, of?: string) =>
  lookAt({ code: directly(template), collections: all.collections, content, pictures }, path, 'visitor', { of });
import { movedFrom, servedAtOf } from '../connected/served-at.ts';
import { goesOut, troubles } from '../connected/trouble.ts';
import { inAddress } from '../src/entry-pages.ts';
import type { Body, DrawnCollection, DrawnField, Served } from '../src/index.ts';

// The screen brings its own styles, which only a browser takes.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', shortCircuit: true, source: '' } : next(url, context) });
const { placeOf } = await import('../connected/full-screen.tsx'), { PagesScreen } = await import('../connected/pages.tsx'), { holdsWhat, makeable, onPages, waitedFor, withNames } = await import('../connected/structure-forms.tsx');

// A site whose code draws two collections that an owner made in the admin: makers with a page each, and loans that are only listed.
const makers = collection('maker', { label: 'Maker', plural: 'Makers' }), loans = collection('loan', { label: 'Loan' });
const maker = makers.pages('/makers', html`<h1>${title}</h1>${makers.longText('about').unlessEmpty(w => html`<p>${w}</p>`)}<i>${makers.text('fee')}</i>`);
const home = page('home', '/', 'Ninefold Yard', html`<h1>${title}</h1><p>${text('lead', 'Three rooms.')}</p><ul>${makers.each(html`<li><a href="${address}">${title}</a></li>`)}</ul>${loans.each(html`<b>${title}</b>`, { none: html`<b>None</b>` })}`);
const kept = declare(home, maker), draws = kept.parts.collections as DrawnCollection[];
const template: Template = { draws, pages: records => Object.keys(records).map(id => ({ path: `/shows/${id}`, label: id })),
  render(request) { const occurrences: any[] = [], show = kept.show(request as never, occurrences), r = request as typeof request & { entry?: unknown }, one = request.records[request.path.split('/')[2]!]; return { occurrences, html: `<!doctype html><title>x</title>${request.page ? show(request.page as never) : r.entry ? show(r.entry as never) : one ? `<h1>${one.title}</h1>` : '<h1>Nothing here</h1>'}` }; } };
const text_ = (id: string, label: string, more: object = {}) => ({ id, label, type: 'text' as const, ...more });
const collections: Collection[] = [
  { id: 'show', label: 'Show', plural: 'Shows', main: true, owner: 'project', nameField: 'title', mayAdd: true, fields: [text_('title', 'Title')] },
  { id: 'maker', label: 'Maker', plural: 'Makers', owner: 'site', seenBy: 'everyone', nameField: 'maker-name', mayAdd: true, fields: [text_('maker-name', 'Name', { shared: true }), { id: 'about', label: 'About', type: 'long-text', shared: true }, text_('fee', 'Fee', { shared: false }), text_('notes', 'Notes', { shared: true }), { id: 'town', label: 'Town', type: 'choice', target: 'town', shared: true }] },
  { id: 'loan', label: 'Loan', plural: 'Loans', owner: 'site', seenBy: 'owners', nameField: 'loan-name', mayAdd: true, fields: [text_('loan-name', 'Name', { shared: true })] },
  { id: 'town', label: 'Town', plural: 'Towns', owner: 'site', seenBy: 'everyone', nameField: 'town-name', mayAdd: true, fields: [text_('town-name', 'Name', { shared: true })] },
  { id: 'page', label: 'Page', plural: 'Pages', part: 'pages', owner: 'project', nameField: 'page_title', mayAdd: true, templates: kept.parts.pages!.templates.map(t => ({ ...t, fields: t.fields })), fields: [text_('page_title', 'Title'), { id: 'page_path', label: 'Address', type: 'address' }, { id: 'page_template', label: 'Template', type: 'option', of: [{ value: 'home', label: 'Home' }] }, text_('lead', 'Lead')] },
];
const entry = (collection: string, body: Body) => ({ collection, revision: 1, body });
const content: SiteContent = { mark: 'm', names: {}, entries: {
  dusk: entry('show', { title: 'Dusk' }), iris: entry('maker', { 'maker-name': 'Iris Calloway', about: 'Cuts lamps.', fee: '£90', notes: 'Ring first.', town: 'quay' }), oona: entry('maker', { 'maker-name': 'Oona Bly', about: null, fee: null, notes: null, town: null }),
  quiet: entry('loan', { 'loan-name': 'Quiet Loans' }), quay: entry('town', { 'town-name': 'Quay' }), home: entry('page', { page_title: 'Ninefold Yard', page_path: '/', page_template: kept.parts.pages!.templates[0]!.id, lead: 'Three rooms.' }),
} };
const known = drawnOn(collections, draws), all = everything(template, collections, content), pictures = new Pictures(async (): Promise<Picture | null> => null);
const preview = (id: string, collection: string) => sitePreview({ template, collections: known, content, pictures, entry: { id, collection }, lists: {}, address: id => `#/${id}`, served: async () => { throw new Error('unused'); } });

test('an entry of a collection that the site’s code draws has its page, beside those there were', async () => {
  assert.deepEqual(all.pages.map(p => p.path), ['/', '/shows/dusk', '/makers/iris-calloway', '/makers/oona-bly']); assert.deepEqual([...pagesByEntry(all)], [['dusk', '/shows/dusk'], ['iris', '/makers/iris-calloway'], ['oona', '/makers/oona-bly']]);
  assert.deepEqual(known.filter(c => c.drawn).map(c => c.id), ['maker']);
  const { site, records } = listed(all); assert.deepEqual(site.map(p => p.path), ['/']); assert.deepEqual(records.map(r => [r.path, r.label, r.record]), [['/makers/iris-calloway', 'Iris Calloway', 'iris'], ['/makers/oona-bly', 'Oona Bly', 'oona'], ['/shows/dusk', 'Dusk', 'dusk']]);
  assert.deepEqual(placeOf(all, { path: '/makers/iris-calloway', at: null } as never, null), { path: '/makers/iris-calloway', key: 'iris', entry: 'iris' }); assert.equal(placeOf(all, { entry: 'oona', at: null } as never, null).path, '/makers/oona-bly');
});

test('what only owners see is in no preview, as it is in no release', async () => {
  const { html: maker } = await asVisitor(all, content, pictures, '/makers/iris-calloway'), { html: front } = await asVisitor(all, content, pictures, '/');
  assert.match(maker, /<h1>Iris Calloway<\/h1><p>Cuts lamps\.<\/p>/); assert.doesNotMatch(maker, /90|Ring/); assert.match(front, /<li><a href="\/makers\/iris-calloway">Iris Calloway<\/a><\/li><li><a href="\/makers\/oona-bly">/); assert.match(front, /<b>None<\/b>/); assert.doesNotMatch(front, /Quiet/);
});

test('its page follows its draft, also to another address, and its fields are found on it', async () => {
  const p = preview('iris', 'maker'), pages = p.pages('iris'); assert.deepEqual(pages, [{ path: '/makers/iris-calloway', label: 'Its own page' }, { path: '/', label: 'Ninefold Yard' }]);
  const body = { ...content.entries.iris!.body, 'maker-name': 'Iris Callow' }, drawn = await p.render({ recordId: 'iris', path: '/makers/iris-calloway', source: { kind: 'draft', body } } as never);
  assert.match(drawn.html, /Iris Callow</); assert.deepEqual(drawn.occurrences.map(o => [o.fieldIds, o.other]), [[['maker-name'], undefined], [['about'], undefined]].map(([f, o]) => [f, o]));
  const front = await p.render({ recordId: 'iris', path: '/', source: { kind: 'draft', body } } as never); assert.match(front.html, /\/makers\/iris-callow"/); assert.equal(front.occurrences.find(o => o.other?.entry === 'oona')?.other?.href, '#/oona');
  assert.deepEqual((await p.showing({ recordId: 'iris', fieldId: 'about', body } as never)).map(x => x.path), ['/makers/iris-calloway']); assert.deepEqual((await p.showing({ recordId: 'iris', fieldId: 'maker-name', body } as never)).map(x => x.path), ['/makers/iris-calloway', '/']);
});

test('every screen says the same of a collection: which has pages, which is closed, and what goes out', () => {
  assert.deepEqual(onSite(all, known, 'maker'), { own: 'all', where: 'Each maker has a page of its own, at an address made from its name.', problem: null, without: [], named: [] });
  const c = known.find(c => c.id === 'maker')!; assert.equal(addressesOf(c, all), '/makers/…'); assert.equal(templateOf(c, onSite(all, known, 'maker'), true), 'The site’s own, for makers');
  const closed = onSite(all, known, 'loan'); assert.equal(closed.problem?.why, 'closed'); assert.match(closed.problem!.says, /only owners can see them here/); assert.equal(onSite(all, known, 'town').problem?.why, 'unlinked');
  assert.deepEqual(['show', 'maker', 'loan', 'town'].map(id => goesOut(known, id)), [true, true, false, false]);
  assert.deepEqual([...usedIn(content, known, 'town')], [['quay', ['iris']]]); assert.deepEqual([...usedIn(content, known, 'town', x => goesOut(known, x))], [], 'no page asks for the town');
  const nameless = { entries: { ...content.entries, oona: entry('maker', { 'maker-name': '' }) } }; assert.deepEqual([...troubles(all, nameless, known, 'maker')].map(([id, t]) => [id, t[0]!.stops]), [['oona', true]]);
});

test('two entries with one address each keep their own page beside their fields, and both are told of it', async () => {
  const same = { ...content, entries: { ...content.entries, oona: entry('maker', { 'maker-name': 'IRIS calloway!', about: 'Turns bowls.', fee: null, notes: null, town: null }) } }, both = everything(template, collections, same);
  const at = (id: string, path = '/makers/iris-calloway') => sitePreview({ template, collections: known, content: same, pictures, entry: { id, collection: 'maker' }, lists: {}, address: id => `#/${id}`, served: async () => { throw new Error('unused'); } }).render({ recordId: id, path, source: { kind: 'draft', body: same.entries[id]!.body } } as never);
  assert.match((await at('iris')).html, /<p[^>]*>Cuts lamps\./); assert.match((await at('oona')).html, /<p[^>]*>Turns bowls\./); assert.deepEqual((await at('oona')).occurrences.map(o => o.other), [undefined, undefined], 'its own fields, to work on');
  assert.match((await asVisitor(both, same, pictures, '/makers/iris-calloway', 'oona')).html, /Turns bowls/); assert.match((await asVisitor(both, same, pictures, '/makers/iris-calloway', 'iris')).html, /Cuts lamps/);
  const town = await sitePreview({ template, collections: known, content: same, pictures, entry: { id: 'quay', collection: 'town' }, on: 'oona', lists: {}, address: id => `#/${id}`, served: async () => { throw new Error('unused'); } }).render({ recordId: 'quay', path: '/makers/iris-calloway', source: { kind: 'draft', body: same.entries.quay!.body } } as never); assert.match(town.html, /Turns bowls/, 'also while something else on it is changed');
  const said = troubles(both, same, known, 'maker'); assert.deepEqual([...said].map(([id, t]) => [id, t.map(t => [t.says, t.stops, t.field])]), ['iris', 'oona'].map(id => [id, [['Another page has the address /makers/iris-calloway too.', true, 'maker-name']]]));
  assert.match(said.get('iris')![0]!.fix, /^Its address is made from its name\. Change that here, or give the other page another address\./); assert.deepEqual([...troubles(all, content, known, 'maker')], []);
  const needs = needsOf({ all: both, content: same, collections: known, copies: [], several: false, owns: true, address: id => `#/${id}` }).filter(n => n.status === 'Stops publishing'); assert.deepEqual(needs.map(n => [n.title, n.href]), [['Iris Calloway', '#/iris'], ['IRIS calloway!', '#/oona']]);
  // A page that people keep there has it too, and theirs is still beside the entry.
  const under = { ...content, entries: { ...content.entries, about: entry('page', { page_title: 'Iris', page_path: '/makers/iris-calloway', page_template: kept.parts.pages!.templates[0]!.id, lead: 'Kept.' }) } };
  const p = sitePreview({ template, collections: known, content: under, pictures, entry: { id: 'iris', collection: 'maker' }, lists: {}, address: id => `#/${id}`, served: async () => { throw new Error('unused'); } }); assert.match((await p.render({ recordId: 'iris', path: '/makers/iris-calloway', source: { kind: 'draft', body: content.entries.iris!.body } } as never)).html, /Cuts lamps/);
  assert.deepEqual([...troubles(everything(template, collections, under), under, known, 'maker').keys()], ['iris']);
});

test('the field that an address is made from is the one that says so', () => {
  const c = { ...known.find(c => c.id === 'maker')!, drawn: { ...draws.find(d => d.id === 'maker')!, address: 'about' } }, body = content.entries.iris!.body;
  assert.deepEqual(madeAddress(c, 'iris', body), { path: '/makers/cuts-lamps', field: 'about' }); assert.deepEqual(madeAddress(c, 'iris', { ...body, about: ' ' }), { path: '/makers/iris-calloway', field: 'maker-name' });
  const fee = { ...c, drawn: { ...c.drawn, address: 'fee' } }; assert.deepEqual(madeAddress(fee, 'iris', body), { path: '/makers/iris-calloway', field: 'maker-name' }, 'nobody but owners gets that field, so no address has it');
  const where = (c: Collection) => onSite(all, known.map(k => k.id === 'maker' ? c : k), 'maker').where; assert.match(where(c), /made from its about\.$/); assert.match(where(fee), /made from its name\.$/);
  assert.equal(madeAddress(known.find(c => c.id === 'town'), 'quay', { 'town-name': 'Quay' }), null);
});

test('a collection without pages is on the site where one with pages links to it', () => {
  const asks = known.map(c => c.id === 'maker' ? { ...c, drawn: { ...c.drawn!, fields: [...c.drawn!.fields, { id: 'town', label: 'Town', type: 'choice' as const, target: 'town' }] } } : c);
  const town = onSite(all, asks, 'town'); assert.equal(town.problem, null); assert.deepEqual(town.named.map(n => [n.collection.id, n.field.id, n.shown]), [['maker', 'town', true]]); assert.equal(town.where, 'Towns have no pages of their own. Their names show on the site where a maker has one as Town.');
  const lent = asks.map(c => c.id === 'maker' ? { ...c, fields: c.fields.map(f => f.id === 'town' ? { ...f, target: 'loan' } : f) } : c), closed = onSite(all, lent, 'loan');
  assert.equal(closed.problem?.why, 'closed'); assert.match(closed.problem!.says, /so they have no pages and are in no list\. A name still shows where something links to it\.$/); assert.equal(closed.named.length, 1);
});

test('the pages are listed by collection, each with where it is and what is wrong with it', () => {
  const twice = { ...content, entries: { ...content.entries, oona: entry('maker', { 'maker-name': 'Iris Calloway' }) } };
  const html = renderToStaticMarkup(createElement(PagesScreen, { code: directly(template), collections: known, store: new SiteStore({ site: async () => null, picture: async () => null } as never), state: { content: twice, failed: false }, address: (id: string, c?: string) => `#to/${c ?? ''}${id}`, link: {} as never, changes: undefined, at: '#/pages' } as never));
  const words = html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  assert.match(words, /\|Shows\| 1\|.*Dusk\|\/shows\/dusk.*\|Makers\| 2\|Iris Calloway\|\/makers\/iris-calloway\|Address used twice\|Maker\|Iris Calloway\|\/makers\/iris-calloway\|Address used twice\|Maker\|/); assert.doesNotMatch(words, /Dusk\|\/shows\/dusk\|Address/);
  assert.match(html, /href="#to\/iris".*href="#to\/oona"/s);
});

test('an address is made of what someone typed', () => {
  for (const [typed, made] of [['Café “Zoë” & Co.', 'cafe-zoe-co'], ['  Straße 9 ', 'strasse-9'], ['日本', ''], ['--', ''], ['Łódź på Ærø', 'lodz-pa-aero'], ['Þórður', 'thordur'], ['Выставка 2024', ''], ['2024', '2024'], ['Tokyo 東京', 'tokyo'], ['x'.repeat(200), 'x'.repeat(80)]] as const) assert.equal(inAddress(typed), made);
});

test('beside its name stands where each stage has the page now, before a new name moves it', () => {
  const at = (id: string, label: string, body: Body) => ({ destination: { id, label, url: '' }, body }) as unknown as Served, maker = known.find(c => c.id === 'maker'), kept = known.find(c => c.id === 'page');
  const where = servedAtOf([at('test', 'Test site', { 'maker-name': 'Iris Calloway' }), at('production', 'Production', { 'maker-name': ' ' })], maker, 'iris');
  assert.deepEqual(where, [{ place: 'Test site', path: '/makers/iris-calloway' }], 'without its name it isn’t out');
  assert.equal(movedFrom(where, '/makers/iris-galloway'), 'Test site has this page at /makers/iris-calloway. That address stops working there once this is published.');
  assert.deepEqual(servedAtOf([at('test', 'Test site', { page_path: '/about', page_title: 'About' })], kept, 'about'), [{ place: 'Test site', path: '/about' }]);
  assert.deepEqual([servedAtOf([at('test', 'Test site', { 'town-name': 'Quay' })], known.find(c => c.id === 'town'), 'quay'), servedAtOf(null, maker, 'iris')], [[], []]);
});

test('a link of the site’s own to an entry that the code draws counts when the code looks that up', () => {
  const by = collections.map(c => c.main ? { ...c, fields: [...c.fields, { id: 'made-by', label: 'Made by', type: 'choice' as const, target: 'maker' }] } : c);
  const with_ = (line: (r: { site: any }, made: unknown) => string): Template => ({ ...template, render(r) { const one = r.records[r.path.split('/')[2]!], page = template.render(r); return one ? { occurrences: [], html: `<h1>${one.title}</h1>${line(r as never, one['made-by'])}` } : page; } });
  const shown = (t: Template) => showsField(everything(t, by, content), 'made-by');
  assert.equal(shown(with_((r, made) => { const m = r.site.collections.maker.entries.find((e: { id: string }) => e.id === made); return m ? `<a href="${m.path}">Its maker</a>` : ''; })), true);
  assert.equal(shown(with_(() => '')), false);
});

test('a site that asks for collections gets them before there is any entry', () => {
  const asks: Template = { ...template, pages: (_, site) => Object.values((site as unknown as { collections: { [id: string]: { entries: unknown[] } } }).collections).map((c, n) => ({ path: `/list-${n}-${c.entries.length}`, label: 'List' })) };
  assert.deepEqual(everything(asks, collections, { entries: {} }).pages.map(p => p.path), draws.map((_, n) => `/list-${n}-0`));
});

test('what the code asks for and isn’t here is offered with its own ID, a name that is free, and only if it can be made', () => {
  const f = (id: string, label: string, type: DrawnField['type'] = 'text', more: Partial<DrawnField> = {}) => ({ id, label, type, sample: 'x', ...more }) as DrawnField, asked = [f('client', 'Client'), f('photo', 'Photo', 'image'), f('made-by', 'Made by', 'choice', { target: 'maker' }), f('after', 'After', 'choice', { target: 'work' }), f('shop', 'Shop', 'choice', { target: 'shop' })];
  const c = { fields: [{ id: 'name', label: 'Name', type: 'text' }, { id: 'photo', label: 'Photo', type: 'image' }], away: [{ id: 'client' }], drawn: { id: 'work', label: 'Work', plural: 'Works', fields: asked } } as never;
  assert.deepEqual(waitedFor(c).map(x => x.id), ['made-by', 'after', 'shop'], 'neither what is there nor what was put away'); assert.deepEqual(waitedFor({ fields: [] }), []);
  assert.deepEqual(makeable(asked, collections, 'work').map(x => x.id), ['client', 'photo', 'made-by', 'after'], 'a link needs what it goes to, and that can be itself');
  assert.deepEqual(withNames([asked[0]!, asked[2]!, f('client-2', ' client '), f('long', 'x'.repeat(70)), f('longer', 'x'.repeat(80))], ['Name', 'CLIENT']), [{ id: 'client', label: 'Client (2)', type: 'text' }, { id: 'made-by', label: 'Made by', type: 'choice', target: 'maker' }, { id: 'client-2', label: 'client (3)', type: 'text' }, { id: 'long', label: `${'x'.repeat(59)}…`, type: 'text' }, { id: 'longer', label: `${'x'.repeat(49)}… (2)`, type: 'text' }]);
  assert.equal(withNames([f('party', `${'y'.repeat(58)}🎉🎉🎉`)], [])[0]!.label, `${'y'.repeat(58)}🎉…`, 'no letter is cut in two');
  assert.deepEqual([asked[2]!, asked[4]!, asked[1]!].map(x => holdsWhat(x, collections)), ['A link to makers', 'A link to shop', 'A picture']);
});

test('what still shows something is counted in pages once an entry with a page of its own can show it', () => {
  const s = { collections: known, away: [] } as never, of = (id: string) => known.find(c => c.id === id)!;
  assert.deepEqual(['maker', 'town', 'loan', 'show'].map(id => onPages(s, of(id))), [true, true, false, false], 'towns by way of the makers that link to them');
  assert.deepEqual([onPages(s, of('maker'), of('maker').fields[1]), onPages(s, of('town'), of('town').fields[0])], [true, false]);
});
