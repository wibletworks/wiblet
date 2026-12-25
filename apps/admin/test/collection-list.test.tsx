import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Body } from '../src/index.ts';
import type { Collection, Connection, SiteContent } from '../connected/connection.ts';
import { columnsOf, found, lately, sorted, span, usedIn, type Line } from '../connected/collection-list.ts';
import { EntryList, type Around } from '../connected/entry-list.tsx';
import { SiteStore } from '../connected/site-content.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import { directly } from './directly.ts';
import { troubles, troublesOf } from '../connected/trouble.ts';
import { exampleSite } from './example-site.ts';
import { gallery } from './example-template.ts';

const example = exampleSite('gallery'), template = gallery as unknown as Template, main = example.collections.find(c => c.main)!;
/** Two collections an owner made: venues, which an exhibition can lead to, and portfolios, which nothing does. */
const venue: Collection = { id: 'venue', label: 'Venue', plural: 'Venues', nameField: 'venue_name', mayAdd: true, owner: 'site', fields: [{ id: 'venue_name', label: 'Name', type: 'text', owner: 'site' }] };
const portfolio: Collection = { id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', nameField: 'portfolio_name', mayAdd: true, owner: 'site', fields: [{ id: 'portfolio_name', label: 'Name', type: 'text', owner: 'site' }] };
const owned = { ...main, owner: 'project' as const, fields: [...main.fields, { id: 'venue', label: 'Venue', type: 'choice' as const, target: 'venue' }] };
const collections = [owned, ...example.collections.filter(c => !c.main), venue, portfolio];
type Entries = SiteContent['entries'];
const ids = Object.keys(example.content.entries).filter(id => example.content.entries[id]!.collection === main.id), [one, two, three] = ids as [string, string, string];
/** The gallery, with more in some entries. */
const content = (over: { [id: string]: Body } = {}, more: { [id: string]: [string, Body] } = {}): SiteContent => {
  const entries: Entries = Object.fromEntries([...Object.entries(example.content.entries).map(([id, e]) => [id, { ...e, body: { ...e.body, ...(e.collection === main.id ? { venue: null } : {}), ...over[id] } }]), ...Object.entries({ hall: ['venue', { venue_name: 'Long hall' }], shed: ['venue', { venue_name: 'Boat shed' }], work: ['portfolio', { portfolio_name: 'Paper works' }], ...more }).map(([id, [collection, body]]) => [id, { collection, revision: 1, body }])]);
  return { ...example.content, entries, mayChange: Object.keys(entries) };
};
const whole = (c: SiteContent, of = collections) => everything(template, of, c);

test('a list has the few fields that tell one entry from another, and a start and an end are one column', () => {
  const cols = columnsOf(owned, content({ [one]: { venue: 'hall', opens: '2027-03-02', closes: '2027-04-18' } }), collections);
  assert.deepEqual(cols.map(c => c.label), ['Artist', 'Opens to closes', 'Venue']);
  const body = { ...content().entries[one]!.body, artist: null, venue: 'hall', opens: '2027-03-02', closes: '2027-04-18' };
  assert.deepEqual(cols.map(c => c.of(one, body)), ['', '2 Mar to 18 Apr 2027', 'Long hall']);
  assert.equal(cols[2]!.of(one, { ...body, venue: 'attic' }), 'Not shown to you', 'nothing says which one they can’t see');
  assert.deepEqual(columnsOf(portfolio, content(), collections), [], 'its name is the only one it has');
});

test('two days are said as briefly as they are still clear', () => {
  assert.deepEqual([['2027-03-02', '2027-03-20'], ['2027-03-02', '2027-04-18'], ['2026-12-12', '2027-01-03'], ['2027-03-02', '2027-03-02'], ['2027-03-02', null], [null, '2027-03-02'], [null, null], ['soon', null]].map(([a, b]) => span(a!, b!)),
    ['2 to 20 Mar 2027', '2 Mar to 18 Apr 2027', '12 Dec 2026 to 3 Jan 2027', '2 Mar 2027', 'From 2 Mar 2027', 'Until 2 Mar 2027', '', '']);
  assert.equal(span('2027-04-18', '2027-03-02'), '18 Apr 2027 to 2 Mar 2027', 'the wrong way round is said as it is');
});

test('a last change says who, if they may know, and a time only for today', () => {
  const now = new Date(2027, 2, 9, 15), at = (d: Date) => d.toISOString(), today = new Date(2027, 2, 9, 14, 20);
  assert.deepEqual([{ at: at(today), by: 'Kit Example' }, { at: at(today), by: 'Jo', mine: true as const }, { at: at(new Date(2027, 1, 3, 9)) }, { at: at(new Date(2025, 1, 3, 9)), by: 'Jo', mine: true as const, agent: 'Tidy' }, undefined].map(l => lately(l, now)),
    ['Kit Example, 14:20', 'You, 14:20', '3 Feb', 'Tidy, 3 Feb 2025', '']);
});

const line = (id: string, more: Partial<Line> = {}): Line => ({ id, title: id, cells: [''], by: [''], trouble: [], ...more });
test('words are looked for in every column, without accents, and what has nothing comes last either way round', () => {
  const lines = [line('Tides', { cells: ['Renée Vale'], by: ['2027-03-02'], state: 'new' }), line('Banks'), line('Item 10', { cells: ['Ada'], by: ['2026-01-01'], trouble: [{ says: '', fix: '', stops: true }] }), line('Item 9')];
  assert.deepEqual([found(lines, 'renee tid'), found(lines, 'item'), found(lines, 'item', 'attention'), found(lines, '', 'changed'), found(lines, 'nobody')].map(x => x.map(l => l.id)), [['Tides'], ['Item 10', 'Item 9'], ['Item 10'], ['Tides'], []]);
  const cols = [{ key: 'opens', label: 'Opens', of: () => '', ways: ['', ''] as const }], order = (by: string, down: boolean) => sorted(lines, { by, down }, cols).map(l => l.id);
  assert.deepEqual(order('~title', false), ['Banks', 'Item 9', 'Item 10', 'Tides']);
  assert.deepEqual([order('opens', false), order('opens', true)], [['Item 10', 'Tides', 'Banks', 'Item 9'], ['Tides', 'Item 10', 'Banks', 'Item 9']]);
  assert.deepEqual(lines.map(l => l.id), ['Tides', 'Banks', 'Item 10', 'Item 9'], 'what it was given stays');
});

test('what stops an entry from going out is found, and nothing that this person can’t see', () => {
  const says = (body: Body, more: { [id: string]: [string, Body] } = {}) => troublesOf(content({ [one]: body }, more), collections, one).map(t => t.says);
  assert.deepEqual(says({}), []);
  assert.deepEqual(says({ title: ' ', cover: { asset: 'kiln', alt: '' }, opens: '2027-04-18', closes: '2027-03-02', venue: 'bare' }, { bare: ['venue', { venue_name: null }] }), ['Title is empty.', 'Closes is before Opens.', 'Cover image has no description.', 'Its venue has no name.']);
  assert.deepEqual(says({ venue: 'attic' }), [], 'one they can’t open is not spoken of');
  const c = content({ [one]: { title: null } }); delete c.entries[one]!.body.title;
  assert.deepEqual(troublesOf(c, collections, one), [], 'nor a field they can’t');
  const mine = content({ [one]: { title: null }, [two]: { title: null } });
  assert.deepEqual([...troubles(whole(mine), { ...mine, mayChange: [two] }, collections, main.id).keys()], [two], 'only what they can put right');
});

test('what doesn’t go out stops nothing', () => {
  const shed: Collection = { ...venue, fields: [...venue.fields, { id: 'photo', label: 'Photo', type: 'image' }, { id: 'from', label: 'Opened', type: 'date' }, { id: 'to', label: 'Closed', type: 'date', notBefore: 'from' }] }, of = collections.map(c => c.id === 'venue' ? shed : c);
  const c = content({ [one]: { venue: 'bare' } }, { bare: ['venue', { venue_name: '', photo: { asset: 'kiln', alt: '' }, from: '2027-04-18', to: '2027-03-02' }], spare: ['venue', { venue_name: '' }] });
  assert.deepEqual([troublesOf(c, of, 'bare'), troublesOf(c, of, 'spare')].map(t => t.map(x => [x.says, x.stops])), [[['Name is empty.', true]], [['Name is empty.', false]]], 'only a venue’s name goes out, and only with what uses it');
  assert.deepEqual([troublesOf(c, of, one), troublesOf(c, of, one, whole(c, of))].map(t => t.map(x => x.says)), [['Its venue has no name.'], []], 'no page shows the field Venue');
  assert.match(troublesOf({ ...c, mayChange: [one] }, of, one)[0]!.fix, /^Choose another, or ask a site administrator/, 'nobody is sent to change what they can’t');
});

test('an entry without a page is found beside others that have one, and not where none can', () => {
  const some = { ...template, pages: (r: never, s: never) => template.pages(r, s).filter(p => !p.path.includes(three)) } as Template, c = content(), all = everything(some, collections, c);
  assert.deepEqual([...troubles(all, c, collections, main.id)].map(([id, t]) => [id, t[0]!.says, t[0]!.stops]), [[three, 'No page yet.', false]]);
  assert.equal(troubles(all, c, collections, 'portfolio').size, 0, 'that is the collection’s own trouble, said once');
});

test('what uses an entry is counted once for each that does', () => {
  assert.deepEqual([...usedIn(content({ [one]: { venue: 'hall' }, [two]: { venue: 'hall' } }), collections, 'venue')], [['hall', [one, two]]]);
});

const nothing = () => {};
/** The screen as it is first drawn. */
const draw = (id: string, c: SiteContent | null = content(), more: object = {}, over: Partial<Around> = {}) => {
  const collection = collections.find(x => x.id === id)!, link = { keep: () => ({ load: () => null, store: nothing, clear: nothing }), lastChanges: async () => null } as unknown as Connection;
  const entries = Object.entries((c ?? content()).entries).filter(([, e]) => e.collection === id).map(([id, e]) => ({ id, title: String(e.body[collection.nameField!] ?? '') || 'Untitled', href: `#to/${id}` }));
  const around: Around = { code: directly(template), collections, store: new SiteStore({ site: async () => null, picture: async () => null }), state: { content: c ?? undefined, failed: false }, address: id => `#to/${id}`, collection, settings: id => `#/structure/${id}`, ...over };
  return renderToStaticMarkup(<EntryList kind={{ id: collection.main ? null : id, label: collection.label, plural: collection.plural, schema: { label: collection.label, titleField: collection.nameField!, fields: collection.fields as never } }} mayAdd entries={entries} unread={false} onRead={nothing} around={around} href="#here" show="" seen={{ words: '', all: false }} changes={new Map()} link={link} busy="" onBusy={nothing} unclear={new Map()} onUnclear={nothing} onCreated={nothing} {...more} />);
};
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const rows = (html: string) => [...html.matchAll(/<tr role="row"[^>]*>(.*?)<\/tr>/g)].slice(1).map(m => text(m[1]!).trim());

test('a collection says what shows it and where, how many it has, and where its settings are', () => {
  const html = draw(main.id, content({ [one]: { venue: 'hall' } }), { changes: new Map([[one, 'new'], [two, 'changed']]) });
  assert.match(text(html), /Template The site’s own, for exhibitions Address \/exhibitions\/[\w-]+ Entries 3, 1 not published, 1 changed Fields .*No page seems to show Venue, so visitors don’t see it\..* \d+, 1 on no page Settings Each exhibition has a page of its own\./);
  assert.match(html, /href="#\/structure\/exhibition"/); assert.doesNotMatch(html, /What to do/);
  assert.equal(rows(html).length, 3); assert.match(rows(html).join('\n'), /Long hall.*Not published yet/); assert.match(rows(html).join('\n'), /Changed/); assert.match(rows(html).join('\n'), /Published/);
});

test('a count that comes later has its room from the start', () => {
  const many = Array.from({ length: 120 }, (_, n) => ({ id: `e${n}`, title: `Show ${n}`, href: '#' })), filter = (html: string) => /<a [^>]*><bdi>Needs a look.*?<\/a>/.exec(html)![0];
  assert.match(filter(draw(main.id, null, { entries: many })), /Needs a look<\/bdi> <span style="min-width:3ch"><\/span>/); assert.doesNotMatch(filter(draw(main.id, null)), /<span/, 'the styles keep the room of two digits');
});

test('a collection without a page says so, and who can do what about it', () => {
  const said = text(draw('portfolio'));
  assert.match(said, /Template .*No page of the site shows portfolios\..* None Address None Entries 1 /); assert.match(said, /nothing in an exhibition leads to a portfolio\. What to do/); assert.match(said, /Paper works.*Not in use/);
  const none = { ...content(), entries: Object.fromEntries(Object.entries(content().entries).filter(([, e]) => e.collection !== 'portfolio')) }, empty = text(draw('portfolio', none));
  assert.match(empty, /What to do.*There are no portfolios yet\./, 'also before there is one');
});

test('a venue says what uses it, and only an owner hears that nothing does', () => {
  const c = content({ [one]: { venue: 'hall' } }), title = String(c.entries[one]!.body.title);
  assert.deepEqual(rows(draw('venue', c)).map(r => r.includes(title) ? 'used' : r), ['Boat shed Not in use', 'used']);
  const others = collections.map(({ owner: _, ...c }) => c), said = draw('venue', c, {}, { collections: others, collection: others.find(x => x.id === 'venue')!, settings: undefined as never });
  assert.match(rows(said)[0]!, /^Boat shed$/); assert.doesNotMatch(said, /Settings|What to do|needs attention/);
});

test('a state never says more than is known', () => {
  const linked = collections.map(c => c.id === 'portfolio' ? { ...c, fields: [...c.fields, { id: 'place', label: 'Place', type: 'choice' as const, target: 'venue' }] } : c), of = (c: SiteContent, more: object = {}) => rows(draw('venue', c, more, { collections: linked })).map(r => r.replace(/ (Give|Nothing that).*?before that\./, ''));
  assert.deepEqual(of(content({}, { work: ['portfolio', { portfolio_name: 'Paper works', place: 'hall' }] })), ['Boat shed Not in use', 'Long hall Used in Paper works Not in use'], 'a portfolio takes nothing along, because it goes nowhere itself');
  assert.match(of(content({ [one]: { venue: 'hall' } }, { hall: ['venue', { venue_name: '' }] })).join(), /Name is empty\..*Not published yet/, 'one without a name was never out, if it doesn’t differ');
  const several = draw(main.id, content(), { stage: 'Test site', changes: new Map([[one, 'new']]) }); assert.match(text(several), /Entries 3, 1 not on Test site /); assert.doesNotMatch(several, /[Pp]ublished/); assert.match(text(draw(main.id, content(), { stage: 'Test site' })), /3, all on Test site/);
  const others = collections.map(({ owner: _, ...c }) => c), none = { ...template, pages: (r: never, s: never) => template.pages(r, s).filter(p => !p.path.startsWith('/exhibitions/')) } as Template;
  const said = text(draw(main.id, content(), {}, { code: directly(none), collections: others, collection: others[0]!, settings: undefined as never })); assert.match(said, /You can’t see a page for any exhibition\./); assert.doesNotMatch(said, /None|No page/);
});

test('rows wait for what they are put in order by', () => {
  const link = (order: string) => ({ keep: () => ({ load: () => order, store: nothing, clear: nothing }), lastChanges: async () => null });
  assert.match(text(draw(main.id, content(), { link: link('~last down') })), /Reading the list…/); assert.match(text(draw(main.id, null, { link: link('opens down') })), /Reading the list…/); assert.equal(rows(draw(main.id, content(), { link: link('opens down') })).length, 3);
  const looked = { seen: { words: 'iris', all: false } }; assert.match(text(draw(main.id, null, looked)), /Reading the list…/, 'an artist isn’t called missing before the artists are read'); assert.match(text(draw(main.id, null, looked, { state: { content: undefined, failed: true } })), /Only their names could be searched/);
  assert.equal(rows(draw(main.id, null, { link: link('opens down') }, { state: { content: undefined, failed: true } })).length, 3, 'or go without, when that can’t be read');
});

test('each state of the list has its own words, and nothing is called empty or right before it is known', () => {
  const reading = text(draw(main.id, null)); assert.doesNotMatch(reading, /None|page of its own|Not in use|needs attention/); assert.equal(rows(draw(main.id, null)).length, 3, 'their names are there already');
  assert.match(text(draw(main.id, null, { entries: undefined })), /Reading the list…/); assert.match(text(draw(main.id, null, { entries: undefined, unread: true })), /Can’t read the list of exhibitions\. The server didn’t answer/);
  assert.match(text(draw(main.id, content(), { unread: true })), /What you see may be out of date/);
  assert.match(text(draw(main.id, null, {}, { state: { content: undefined, failed: true } })), /Can’t read what is in the exhibitions\. Their names are here/);
  assert.match(text(draw(main.id, content(), { seen: { words: 'zebra', all: false } })), /No exhibitions have “zebra”\..*Clear the search/);
  assert.match(text(draw(main.id, content(), { show: 'attention' })), /None of the exhibitions needs a look\..*See all exhibitions/); assert.match(text(draw(main.id, content(), { show: 'changed', stage: 'Production' })), /Nothing here differs from Production\./);
  assert.match(text(draw(main.id, content(), {}, { code: directly({ ...template, pages() { throw new Error('stopped'); } }) })), /Can’t be shown.*The site’s template stopped.*What to do/);
  assert.match(text(draw(main.id, content({ [one]: { title: null } }))), /Title is empty\. Give it a title\./);
  assert.match(text(draw(main.id, null, { show: 'attention' })), /Looking through them…/); assert.match(text(draw(main.id, content(), { show: 'changed', changes: undefined })), /Can’t tell now what visitors have\./); assert.match(text(draw(main.id, content(), { show: 'changed', changes: undefined, comparing: true })), /Looking through them…/); assert.doesNotMatch(text(draw(main.id, content(), { show: 'changed', changes: undefined, comparing: true })), /To publish 0/, 'a count isn’t none before it is known');
  const plain = draw(main.id, null, { around: undefined, changes: undefined }); assert.doesNotMatch(plain, /wb-about|wb-sift|Last change/); assert.equal(rows(plain).length, 3, 'a server that gives only names still has its list');
});

test('a list of 1,000 is worked out quickly, and draws the first 200', () => {
  const many = Object.fromEntries(Array.from({ length: 1000 }, (_, n) => [`x-${n}`, [main.id, { ...example.content.entries[one]!.body, title: `Exhibition ${n}`, venue: n % 2 ? 'hall' : null }] as [string, Body]])), c = content({}, many);
  draw(main.id, c); const from = performance.now(), html = draw(main.id, { ...c, mark: '2' }), took = performance.now() - from;
  assert.equal(rows(html).length, 200); assert.match(text(html), /Show 803 more/);
  assert.ok(took < 1500, `${Math.round(took)} ms`); console.log(`# 1,003 entries: ${Math.round(took)} ms`);
});

test('a collection with nothing in it has the Archivist for someone who may add to it, sees the whole site, and has no trouble beside it', () => {
  const bare = { ...content(), entries: {} }, owned = collections.map(c => ({ ...c, owner: 'site' })), shared = collections.map(({ owner: _, ...c }) => c as Collection);
  const seen = (of: Collection[], more: object = {}, over: Partial<Around> = {}) => { const html = draw(main.id, bare, { entries: [], ...more }, { collections: of, ...over }); assert.match(html, /There are no [^<]+ yet\./); return /crew\/archivist-day\.svg/.test(html) ? /<img [^>]*data-off/.test(html) ? 'away' : 'there' : 'nobody'; };
  assert.equal(seen(owned), 'there');
  assert.equal(seen(shared), 'nobody', 'there may be some that they aren’t shown');
  assert.equal(seen(owned, { mayAdd: false }), 'nobody');
  assert.equal(seen(owned, { around: undefined }), 'nobody', 'an older server doesn’t say what they see');
  assert.equal(seen(owned, {}, { code: directly({ ...template, pages() { throw new Error('stopped'); } } as Template) }), 'away');
  assert.equal(seen(owned, { unread: true }), 'away'); assert.equal(seen(owned, {}, { state: { content: bare, failed: true } }), 'away');
});
