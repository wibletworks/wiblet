import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Collection, CollectionField } from '../connected/connection.ts';
import { onSite, pagesByEntry, showsField, whyNoPage } from '../connected/on-site.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import type { Everything } from '../connected/site-preview.ts';
import type { Body, RenderedPage } from '../src/index.ts';
import { exampleSite } from './example-site.ts';
import { gallery, quarry } from './example-template.ts';

const site = exampleSite('quarry-steps'), template = quarry as unknown as Template;
/** As the server gives them to an owner, who is told whose each is. */
const owned = (collections: Collection[]): Collection[] => collections.map(c => ({ ...c, owner: c.main || c.part ? 'project' : 'site' }));
const seen = (collections: Collection[]): Collection[] => collections.map(({ owner: _, ready: __, ...c }) => c);
/** What an owner makes in the admin: a collection, and a field of an exhibition that links to it. */
const portfolio: Collection = { id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', nameField: 'portfolio-name', mayAdd: true, fields: [{ id: 'portfolio-name', label: 'Name', type: 'text' }, { id: 'portfolio-blurb', label: 'Blurb', type: 'long-text' }] };
const plain = owned([...site.collections, portfolio]), main = plain.find(c => c.main)!;
const having = (...fields: CollectionField[]) => plain.map(c => c.main ? { ...c, fields: [...c.fields, ...fields] } : c);
const linked = (id: string, label: string) => having({ id, label, type: 'choice', target: 'portfolio' });
const draw = (collections: Collection[], entries: Everything['entries'] = site.content.entries, of = template) => everything(of, collections, { entries });
const without = Object.fromEntries(Object.entries(site.content.entries).filter(([, e]) => e.collection !== main.id));
const only = (records: { [id: string]: Body }) => ({ ...without, ...Object.fromEntries(Object.entries(records).map(([id, body]) => [id, { collection: main.id, body }])) });
/** A template of a few lines, for what the examples don’t do. */
const tiny = (pages: (id: string, body: Body, n: number) => string | null, body: (b: Body, records: { [id: string]: Body }) => unknown = b => b.title, more: (records: { [id: string]: Body }) => string[] = () => []): Template => {
  const own = (records: { [id: string]: Body }) => Object.entries(records).flatMap(([id, b], n) => { const path = pages(id, b, n); return path === null ? [] : [{ path, label: id }]; });
  return { pages: records => [...own(records), ...more(records).map(path => ({ path, label: path }))],
    render: ({ path, records }) => ({ html: `<!doctype html>${Object.entries(records).filter(([id, b], n) => pages(id, b, n) === path).map(([, b]) => String(body(b, records))).join()}`, occurrences: [] }) as RenderedPage };
};
const each = (id: string) => `/w/${id}`;

test('each entry of the site’s own collection has the page that the template gives it', () => {
  const all = draw(plain), ids = Object.keys(all.records);
  assert.deepEqual(onSite(all, plain, main.id), { own: 'all', where: 'Each exhibition has a page of its own.', problem: null, without: [], named: [] });
  assert.deepEqual([...pagesByEntry(all)], ids.map(id => [id, `/exhibitions/${id}`]));
  for (const id of ids) assert.equal(whyNoPage(all, id), null);
  // Nobody has made one yet. The template gives one to an empty entry, so the first will have its page.
  assert.deepEqual([onSite(draw(plain, without), plain, main.id)].map(s => [s.own, s.where]), [['all', 'A new exhibition gets a page of its own.']]);
});

test('a collection that nothing leads to says so, and what an owner can do', () => {
  const { own, problem, where } = onSite(draw(plain), plain, 'portfolio');
  assert.equal(own, 'none'); assert.equal(where, 'Portfolios have no pages of their own.');
  assert.deepEqual(problem, { why: 'unlinked', by: 'owner', says: 'No page of the site shows portfolios. The site’s code asks for none of them, and nothing in an exhibition leads to a portfolio.',
    fix: 'Add a field to Exhibitions that links to Portfolios, in Collections and fields. A developer then makes the site’s template show it. Or a developer gives portfolios pages of their own in the site’s code.' });
  // Where the project says nothing of entries, nobody can add such a field, and nobody is told of what isn’t there.
  const bare = plain.map(c => c.main ? { ...c, unused: true as const } : c), told = onSite(draw(bare, without), bare, 'portfolio').problem;
  assert.deepEqual(told, { why: 'unshown', by: 'developer', says: 'No page of the site shows portfolios. The site’s code asks for none of them.', fix: 'A developer has to ask for them in the site’s code, as collection(\'portfolio\').' });
  const ready = plain.map(c => c.main ? { ...c, ready: [{ id: 'artist', label: 'Artist', type: 'choice' as const }] } : c);
  assert.match(onSite(draw(ready), ready, 'portfolio').problem!.fix, /The site’s pages are ready to show Artist\. For any other field, a developer then makes the template show it\. Or a developer gives portfolios pages of their own in the site’s code\.$/);
});

test('a linked collection is on the site only where the template shows the name', () => {
  // This template draws the field `artist`, whatever an owner calls it, and knows nothing of any other.
  const shows = linked('artist', 'Maker'), said = onSite(draw(shows), shows, 'portfolio');
  assert.equal(said.problem, null); assert.deepEqual(said.named.map(n => [n.field.id, n.shown]), [['artist', true]]);
  assert.equal(said.where, 'Portfolios have no pages of their own. Their names show on the site where an exhibition has one as Maker.');
  const hides = linked('body-of-work', 'Body of work');
  assert.deepEqual(onSite(draw(hides), hides, 'portfolio').problem, { why: 'unshown', by: 'developer', says: 'None of the site’s pages that were tried shows portfolios. An exhibition can have one as Body of work, but the site’s template doesn’t seem to show that field.',
    fix: 'A developer has to make the template show the field “Body of work”, whose ID is body-of-work.' });
  // The field that shows has a longer name.
  const both = having({ id: 'artist', label: 'Artist', type: 'choice', target: 'portfolio' }, { id: 'guest-artist', label: 'Guest', type: 'choice' }), guest = everything({ pages: tiny(each).pages, render: ({ path, records, look }) => ({ html: Object.entries(records).filter(([id]) => each(id) === path).map(([, b]) => { const g = look('guest-artist', String(b['guest-artist'])); return typeof g === 'string' ? '' : g.label; }).join(), occurrences: [] }) }, both, site.content);
  assert.deepEqual(['artist', 'guest-artist'].map(f => showsField(guest, f)), [false, true]);
  // It decides whether there is a page, or how one looks, and its name is nowhere.
  for (const t of [tiny((id, b) => b['body-of-work'] ? each(id) : null), tiny(each, b => b['body-of-work'] ? '<p class="by">' : '')])
    assert.deepEqual([onSite(draw(hides, site.content.entries, t), hides, 'portfolio')].map(s => [s.named[0]!.shown, s.problem, s.where]), [[undefined, null, 'Portfolios have no pages of their own.']]);
});

test('a field shows if any page differs from one value to another', () => {
  const collections = having({ id: 'credit', label: 'Credit', type: 'text' }), all = draw(collections);
  assert.deepEqual([...main.fields.map(f => f.id), 'credit', 'no-such-field'].map(f => showsField(all, f)), [...main.fields.map(() => true), false, undefined]);
  const yard = exampleSite('gallery'), theirs = owned(yard.collections), there = everything(gallery as unknown as Template, theirs, yard.content), own = theirs.find(c => c.main)!;
  assert.deepEqual(own.fields.map(f => [f.id, showsField(there, f.id)]), own.fields.map(f => [f.id, true]));
});

test('a field that shows only sometimes isn’t said to show nowhere', () => {
  const collections = having({ id: 'credit', label: 'Credit', type: 'text' }), credit = (of: Template, records: { [id: string]: Body } = {}) => showsField(draw(collections, only(records), of), 'credit');
  const eight = Object.fromEntries(Array.from({ length: 8 }, (_, n) => [`e${n}`, { title: `T${n}`, credit: 'x' }]));
  assert.equal(credit(tiny(each, b => b.title === 'T6' ? b.credit : ''), eight), true, 'in one entry of eight');
  assert.equal(credit(tiny(each, (b, all) => Object.values(all).filter(o => o !== b && o.artist === b.artist).map(o => o.credit).join())), true, 'on another entry’s page');
  const today = new Date().toISOString().slice(0, 10);
  assert.deepEqual([tiny(each, b => String(b.closes) < today ? b.credit : ''), tiny(each, b => String(b.closes) > today ? b.credit : '')].map(t => credit(t)), [true, true], 'before or after a day');
  // Only a value of the right shape shows. The one that is here does, so nobody is told that it doesn’t.
  const on = tiny(each, b => String(b.opens) <= today && today <= String(b.closes) ? b.credit : ''), third = tiny(each, (b, all) => Object.values(all).indexOf(b) > 1 ? b.credit : '');
  assert.deepEqual([credit(on), credit(third, Object.fromEntries(Object.entries(eight).map(([id, b]) => [id, { ...b, credit: null }])))], [true, true], 'on now, and from the third one on, where nobody has filled it in yet');
  const link = tiny(each, b => /^https:/.test(String(b.credit)) ? b.credit : '');
  assert.deepEqual([credit(link, { one: { title: 'A', credit: 'https://example.test' } }), credit(link)], [undefined, false]);
  assert.equal(credit({ ...tiny(each), render: () => ({ html: 7, occurrences: [] }) as never }), undefined, 'a page that is no text');
  assert.equal(credit({ pages: tiny(each).pages, render() { throw new Error('no'); } }), undefined, 'a page that can’t be drawn');
  const menu = having({ id: 'links', label: 'Links', type: 'menu' });
  assert.equal(showsField(draw(menu), 'links'), undefined, 'a kind of value that can’t be made up');
});

test('an entry without a page says what it still needs, if the template makes that plain', () => {
  const picky = tiny((id, b) => b.title && b.opens && b.cover ? each(id) : null, undefined, records => Object.keys(records).length ? ['/all'] : []), full = { title: 'A', opens: '2027-01-02', closes: null, cover: { asset: 'x' }, summary: null }, bare = { ...full, opens: null, cover: null };
  const all = draw(plain, only({ whole: full, bare }), picky);
  assert.deepEqual(onSite(all, plain, main.id), { own: 'some', where: 'Wiblet finds a page for 1 of 2 exhibitions.', problem: null, without: ['bare'], named: [] });
  assert.deepEqual(whyNoPage(all, 'bare'), { why: 'unfilled', by: 'editor', fields: ['opens', 'cover'], says: 'This exhibition has no page yet, because Opens and Cover image are empty.', fix: 'Fill in Opens and Cover image. The site’s template then makes its page.' });
  // It would still be left out beside the others, or with a day that has passed. So nothing is promised.
  const two = tiny((id, b, n) => b.opens && n < 2 ? each(id) : null), soon = tiny((id, b) => String(b.opens ?? '') > new Date().toISOString() ? each(id) : null);
  const latest: Template = { ...tiny(each), pages: records => Object.entries(records).filter(([, b]) => b.opens).sort(([, x], [, y]) => String(x.opens) < String(y.opens) ? 1 : -1).slice(0, 2).map(([id]) => ({ path: each(id), label: id })) };
  for (const why of [whyNoPage(draw(plain, only({ a: full, b: full, c: bare }), latest), 'c')!, whyNoPage(draw(plain, only({ a: full, b: full, c: bare }), two), 'c')!, whyNoPage(draw(plain, only({ bare }), soon), 'bare')!]) assert.deepEqual([why.why, why.fix], ['unfilled', 'Fill in Opens. The site’s template needs it before it can make a page.']);
  const none = onSite(draw(plain, only({ bare }), picky), plain, main.id);
  assert.deepEqual([none.own, none.problem!.why, none.problem!.says, none.problem!.fix], ['none', 'unfilled', 'No exhibition has a page yet.', 'Open one to see why.']);
  // With no entry at all, a template that looks at what is in one can’t be asked.
  assert.deepEqual(onSite(draw(plain, without, picky), plain, main.id), { own: 'unknown', where: '', problem: null, without: [], named: [] });
});

test('a template that lists only some, makes none, or has an address that names nobody is for a developer', () => {
  const three = { a: { title: 'A' }, b: { title: 'B' }, c: { title: 'C' } }, two = whyNoPage(draw(plain, only(three), tiny((id, _, n) => n < 2 ? each(id) : null)), 'c')!;
  assert.deepEqual([two.why, two.by], ['left-out', 'developer']); assert.match(two.says, /by itself, but not beside the others/);
  const slug = (path: (id: string, b: Body) => string) => whyNoPage(draw(plain, only({ a7: { title: 'Slow granite' } }), tiny(path)), 'a7')!;
  const written = slug((_, b) => `/w/${String(b.title).toLowerCase().replace(' ', '-')}`), within = slug(id => `/w/slow-${id}`);
  assert.deepEqual([written.why, within.why], ['unnamed', 'unnamed']); assert.match(written.says, /^The page \/w\/slow-granite seems to be this exhibition’s/); assert.match(within.says, /between two slashes/);
  const left = draw(plain, only(three), tiny(() => null, undefined, records => Object.keys(records).length ? ['/all'] : []));
  assert.equal(whyNoPage(left, 'a')!.says, 'Wiblet finds no page of this exhibition’s own. A page of its own has the exhibition’s ID in its address.', 'a list of them is nobody’s own page');
  const rooms = draw(plain, only({ spring: { title: 'Spring', summary: 'long-shed' } }), tiny(() => null, undefined, records => ['/spring-programme', ...Object.values(records).map(b => `/rooms/${b.summary}`)]));
  assert.equal(whyNoPage(rooms, 'spring')!.why, 'left-out', 'nor is a list of what shares a room');
  const letters = draw(plain, only({ one: { title: 'Basalt' } }), tiny(() => null, undefined, records => Object.values(records).map(b => `/a-z/${String(b.title)[0]!.toLowerCase()}`)));
  assert.equal(whyNoPage(letters, 'one')!.why, 'left-out', 'nor is one for a letter');
  const slugs = onSite(draw(plain, only({ x: { title: 'A' }, y: { title: null } }), tiny((id, b) => b.title ? `/w/${b.title}-x` : null)), plain, main.id);
  assert.deepEqual([slugs.where, slugs.problem!.says], ['Wiblet finds no page for any exhibition.', 'The site’s template makes no page for any exhibition that Wiblet can recognise.']);
  const said = onSite(left, plain, main.id);
  assert.deepEqual([said.own, said.problem!.why, said.problem!.by, said.problem!.says], ['none', 'left-out', 'developer', 'The site’s template makes no page for any exhibition that Wiblet can recognise.']);
  // Two that have different reasons.
  const mixed = onSite(draw(plain, only({ a: { title: 'Never', opens: '2027-01-01' }, b: { title: 'B', opens: null } }), tiny((id, b) => b.title !== 'Never' && b.opens ? each(id) : null)), plain, main.id);
  assert.deepEqual([mixed.problem!.says, mixed.problem!.fix], ['The site’s template makes no page for any exhibition that Wiblet can recognise.', 'Open one to see why.']);
});

test('nothing is said before the site is read, a template that stops says so, and a part of the site has its own screen', () => {
  const unknown = { own: 'unknown', where: '', problem: null, without: [], named: [] };
  assert.deepEqual(onSite(undefined, plain, 'portfolio'), unknown);
  assert.deepEqual(onSite(draw(plain), plain, 'pages'), unknown); assert.deepEqual(onSite(draw(plain), plain, 'gone'), unknown);
  assert.deepEqual([onSite(null, plain, main.id), onSite(null, plain, 'portfolio')].map(s => [s.own, s.problem?.why, s.problem?.by]), [['unknown', 'stopped', 'developer'], ['unknown', 'stopped', 'developer']]);
});

test('someone who may not see everything is told only what holds all the same', () => {
  // The field that links to it is an owner’s to see, or the whole of the site’s own collection is.
  const some = seen(plain), few = [seen([portfolio])[0]!];
  for (const [collections, entries] of [[some, site.content.entries], [few, { p: { collection: 'portfolio', body: { 'portfolio-name': 'Dry stone' } } }]] as const) {
    const said = onSite(draw(collections, entries), collections, 'portfolio');
    assert.deepEqual(said, { own: 'none', where: 'Portfolios have no pages of their own.', problem: null, without: [], named: [] });
  }
  const shows = seen(linked('artist', 'Maker')), hides = seen(linked('body-of-work', 'Body of work'));
  assert.match(onSite(draw(shows), shows, 'portfolio').where, /where an exhibition has one as Maker\.$/);
  assert.deepEqual([onSite(draw(hides), hides, 'portfolio')].map(s => [s.problem, s.named[0]!.shown]), [[null, undefined]]);
  // A page that waits for something they can’t see.
  const waits = tiny((id, b) => b.title && b.secret ? each(id) : null), none = draw(some, only({ one: { title: 'A' } }), waits);
  assert.deepEqual(whyNoPage(none, 'one'), { why: 'unseen', by: 'owner', says: 'You can’t see a page for this exhibition.', fix: 'Ask a site administrator whether it should have one.' });
  assert.deepEqual([onSite(none, some, main.id)].map(s => [s.own, s.where, s.problem]), [['none', 'You can’t see a page for any exhibition.', null]]);
  // What they can fill in themselves is still said, and a field that isn’t in their answer is never called empty.
  const opens = tiny((id, b) => b.opens ? each(id) : null);
  assert.deepEqual([{ title: 'A', opens: null }, { title: 'A' }].map(b => whyNoPage(draw(some, only({ one: b }), opens), 'one')!).map(w => [w.why, w.says]), [['unfilled', 'You can’t see a page for this exhibition. Opens is empty, which may be why.'], ['unseen', 'You can’t see a page for this exhibition.']]);
  const of = (records: { [id: string]: Body }) => onSite(draw(some, only(records), opens), some, main.id).where, has = { title: 'A', opens: '2027-01-01' };
  assert.deepEqual([of({ one: has }), of({ one: has, two: { title: 'B' } }), onSite(draw(some, without), some, main.id).where], ['You can see a page for each exhibition.', 'You can see a page for 1 of 2 exhibitions.', '']);
});

test('trying a template changes nothing on screen, and one page that is no page takes no other along', () => {
  const fills = tiny(each, b => { ((b.cover ??= {}) as { crop?: unknown }).crop ??= { x: 50 }; return b.title; }), records = { one: { title: 'A', cover: { asset: 'x' }, opens: null } }, before = structuredClone(records);
  const all = draw(plain, only(records), fills);
  for (const f of main.fields) showsField(all, f.id);
  assert.deepEqual(records, before);
  const odd = draw(plain, only({ one: { title: 'A' } }), { ...tiny(each), pages: records => [{ label: 'odd' } as never, ...tiny(each).pages(records, {} as never)] });
  for (let n = 0; n < 2; n++) assert.equal(onSite(odd, plain, main.id).own, 'all');
  const worse = draw(plain, only({ one: { title: 'A' } }), { ...tiny(() => null), pages: records => (Object.keys(records).length ? [null, { label: 'odd' }] : []) as never });
  assert.deepEqual([onSite(worse, plain, main.id).own, whyNoPage(worse, 'one')!.why, showsField(worse, 'title')], ['none', 'left-out', false]);
  // The structure can be read a moment before the site is drawn from it again.
  assert.equal(onSite(draw([portfolio], {}), plain, 'portfolio').own, 'none'); assert.equal(onSite(draw([portfolio], {}), plain, main.id).own, 'unknown');
});

test('a thousand entries and hundreds of pages change little', () => {
  const [, one] = Object.entries(site.content.entries).find(([, e]) => e.collection === main.id)!, [, about] = Object.entries(site.content.entries).find(([id]) => id === 'about')!;
  const many = { ...site.content.entries, ...Object.fromEntries(Array.from({ length: 1000 }, (_, n) => [`e-${n}`, one])), ...Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`page-${n}`, { ...about, body: { ...about.body, page_path: `/more/${n}` } }])) };
  const collections = linked('body-of-work', 'Body of work');
  let drawings = 0;
  const all = draw(collections, many, { pages: template.pages, render: r => { drawings++; return template.render(r); } });
  assert.equal(onSite(all, collections, 'portfolio').problem!.why, 'unshown'); assert.equal(onSite(all, collections, 'portfolio').problem!.why, 'unshown');
  assert.ok(drawings < 200, `${drawings} pages were drawn`);
});
