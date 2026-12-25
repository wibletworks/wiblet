import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import type { Collection, Picture, SiteContent } from '../connected/connection.ts';
import { drawingIn, factsIn, siteIn } from '../connected/site-code/answers.ts';
import { NoAnswer, NoPlace, Stopped, WalledCode, type Line, type Open } from '../connected/site-code/site-code.ts';
import { Pictures } from '../connected/site-content.ts';
import { listed, lookAt, NOWHERE, sitePreview, type Around, type SitePreviewOptions } from '../connected/site-preview.ts';
import { threads } from './thread.ts';

const collections: Collection[] = [{ id: 'work', label: 'Work', plural: 'Works', main: true, owner: 'project', nameField: 'title', mayAdd: true, fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'cover', label: 'Cover', type: 'image' }] }];
const content: SiteContent = { mark: '1', names: {}, entries: { tides: { collection: 'work', revision: 1, body: { title: 'Tides', cover: { asset: 'dune', alt: 'Sand' } } }, banks: { collection: 'work', revision: 1, body: { title: 'Banks', cover: null } } } };
/** The site’s code as text, as the server gives it out. A title can make it misbehave. */
const code = (render = '', first = '') => `${first}
export const pages = records => { if (globalThis.stopListing) throw new Error('no list'); return [...Object.keys(records).map(id => ({ path: '/' + id, label: 'Its own page' })), { path: '/', label: 'Works' }]; };
export function render({ path, records, look }) {
  const own = Object.keys(records).find(id => path === '/' + id), title = own ? String(records[own].title) : '';
  ${render}
  const cover = own && records[own].cover && look('cover', records[own].cover.asset);
  return { html: '<!doctype html><h1>' + (own ? title : Object.values(records).map(r => r.title).join()) + '</h1>' + (cover ? cover.src ?? cover : ''), occurrences: own ? [{ id: 'title:' + own, fieldIds: ['title'] }] : [] };
}`;
const LOOPS = `if (title.includes('forever')) for (;;) {}`;
const all = threads(); after(() => all.end());
const limits = { answer: 400, start: 5000, again: 60 };
const dune: Picture = { label: 'A dune', src: `data:image/png;base64,${'A'.repeat(5000)}` };
const about = (walled: WalledCode, more: Partial<SitePreviewOptions> = {}): SitePreviewOptions => ({ code: walled, collections, content, pictures: new Pictures(async () => dune), entry: { id: 'tides', collection: 'work' }, lists: {}, address: id => id, served: () => Promise.reject(new Error('no')), ...more });
const known = async <T>(walled: WalledCode, read: () => T | undefined): Promise<T> => { for (;;) { const now = read(); if (now !== undefined) return now; await new Promise<void>(ok => { const off = walled.subscribe(() => { off(); ok(); }); }); } };
const around = (walled: WalledCode): Promise<Around | null> => known(walled, () => walled.around(collections, content, { id: 'tides', collection: 'work' }));
const typed = (walled: WalledCode, title: string, still?: () => boolean) => walled.page(about(walled), '/tides', { ...content.entries.tides!.body, title }, { still }) as Promise<{ html: string; pictures: object }>;

test('the site is drawn by code that runs elsewhere, and what is large goes there once', async () => {
  const from = all.made.length, walled = new WalledCode(code(), all.open), site = (await known(walled, () => walled.whole(collections, content)))!;
  assert.deepEqual(site.pages.map(p => p.path), ['/tides', '/banks', '/']); assert.deepEqual(Object.keys(site.records), ['tides', 'banks']);
  const preview = sitePreview(about(walled), (await around(walled))!); assert.deepEqual(preview.pages('tides').map(p => p.path), ['/tides', '/']);
  const page = await preview.render({ recordId: 'tides', path: '/tides', source: { kind: 'draft', body: { ...content.entries.tides!.body, title: 'Tides again' } } });
  assert.match(page.html, /Tides again<\/h1>data:image\/x-wiblet,0-end/); assert.deepEqual(page.pictures, { 'data:image/x-wiblet,0-end': dune.src }); assert.deepEqual(page.occurrences, [{ id: 'title:tides', fieldIds: ['title'] }]);
  assert.deepEqual((await preview.showing({ recordId: 'tides', fieldId: 'title', body: content.entries.tides!.body })).map(p => p.path), ['/tides', '/']);
  const sent = JSON.stringify(all.made.slice(from).flatMap(m => m.sent)); assert.equal(sent.split('"Banks"').length, 2, 'the rest of the site is told once'); assert.ok(!sent.includes('AAAA'), 'and no bytes of a picture ever');
  walled.end();
});

test('the isolated template can show a document and a film in the preview', async () => {
  const walled = new WalledCode(code(`
    const sheet = look('sheet', 'file1');
    return { html: sheet.label + ' ' + sheet.src + ' ' + sheet.about + look.film({ from: 'vimeo', id: '76979871', title: 'Round the yard' }), occurrences: [] };
  `), all.open);
  try {
    const options = about(walled, {
      collections: [{ ...collections[0]!, fields: [...collections[0]!.fields, { id: 'sheet', label: 'Sheet', type: 'document' }] }],
      content: { ...content, names: { sheet: { file1: 'Guide' } }, files: { file1: { type: 'pdf', bytes: 12000 } } },
    });
    const page = await walled.page(options, '/tides', content.entries.tides!.body, {});
    assert.ok(page && page !== 'needs a template');
    assert.match(page.html, /Guide \/files\/file1\/document.pdf PDF, 12 kB<iframe.*Round the yard/);
  } finally { walled.end(); }
});

test('two drawings at once that need the same picture both wait for it', async () => {
  let come!: (p: Picture) => void; const walled = new WalledCode(code(), all.open), pictures = new Pictures(() => new Promise(ok => { come = ok; })), o = about(walled, { pictures }), body = content.entries.tides!.body;
  const one = walled.page(o, '/tides', body, {}); while (!come) await new Promise(ok => setTimeout(ok, 5));
  // The first has asked for it, and it is on its way when the second is drawn.
  const two = walled.page(o, '/tides', { ...body, title: 'Later' }, {}); await new Promise(ok => setTimeout(ok, 100)); come(dune);
  for (const page of [await one, await two] as { html: string; pictures: object }[]) { assert.match(page.html, /data:image\/x-wiblet,0-end/); assert.deepEqual(page.pictures, { 'data:image/x-wiblet,0-end': dune.src }); }
  walled.end();
});

test('a page that never ends is stopped, and the next one is drawn all the same', async () => {
  const from = all.made.length, walled = new WalledCode(code(LOOPS), all.open, limits);
  assert.match((await typed(walled, 'One')).html, /One/);
  const began = performance.now(), late = typed(walled, 'forever'), twin = assert.rejects(typed(walled, 'forever'), NoAnswer), next = typed(walled, 'Two');
  await assert.rejects(late, (e: Error) => e instanceof NoAnswer && e.stuck); assert.ok(performance.now() - began < 2000);
  assert.match((await next).html, /Two/, 'what waited behind it gets a new place'); await twin; assert.deepEqual(all.made.slice(from).map(m => m.ended), [true, false]);
  await assert.rejects(typed(walled, 'forever'), NoAnswer); assert.equal(all.made.length, from + 2, 'the same words aren’t tried again');
  walled.end(); await assert.rejects(typed(walled, 'Three')); assert.ok(all.made.at(-1)!.ended);
});

test('one entry’s page without an end leaves the others, and whatever else can’t be told is not said', async () => {
  const loops: SiteContent = { ...content, entries: { ...content.entries, banks: { ...content.entries.banks!, body: { title: 'x', cover: null } } } }, walled = new WalledCode(code(`if (path === '/') for (;;) {}`), all.open, limits);
  const preview = sitePreview(about(walled, { content: loops }), (await known(walled, () => walled.around(collections, loops, { id: 'tides', collection: 'work' })))!);
  assert.deepEqual(preview.pages('tides').map(p => p.path), ['/tides'], 'its own page can be worked on'); assert.match((await preview.render({ recordId: '', path: '/tides', source: { kind: 'draft', body: loops.entries.tides!.body } })).html, /Tides/);
  const site = (await known(walled, () => walled.whole(collections, loops)))!, before = site.facts.missed; assert.deepEqual(site.facts.on('/'), []); assert.ok(site.facts.missed > before);
  await known(walled, () => walled.whole(collections, loops) === site ? undefined : true); const now = walled.whole(collections, loops)!, asked = now.facts.missed; assert.deepEqual(now.facts.on('/'), []); assert.equal(now.facts.missed, asked, 'it isn’t asked for again');
  walled.end();
});

test('code that stops while it lists its pages, or can’t even be read, leaves everything else as it is', async () => {
  for (const text of [code('', 'globalThis.stopListing = true;'), 'this is no code', code('', `throw new Error('at once');`)]) {
    const walled = new WalledCode(text, all.open, limits);
    assert.equal(await known(walled, () => walled.whole(collections, content)), null); assert.equal(await around(walled), null);
    walled.end();
  }
  const walled = new WalledCode(code(`throw new Error('of ' + title);`), all.open); await assert.rejects(typed(walled, 'words'), (e: Error) => e instanceof Stopped && e.message === 'of words'); walled.end();
});

test('in there it has no way to anything', async () => {
  const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'BroadcastChannel', 'Worker', 'importScripts', 'navigator', 'postMessage', 'close', 'document', 'window', 'parent', 'localStorage'];
  const walled = new WalledCode(code(`return { html: ${JSON.stringify(names)}.filter(n => typeof globalThis[n] !== 'undefined').join() + '.', occurrences: [] };`), all.open);
  assert.equal((await typed(walled, '')).html, '.'); walled.end();
});

/** A place that says what a test wants. */
const lying = (say: (m: { n: number; work: string; given: any }, line: Line) => void): { open: Open; lines: Line[] } => {
  const lines: Line[] = [];
  return { lines, open: on => { const line: Line = { onmessage: null, close: () => {}, postMessage: m => queueMicrotask(() => { const q = m as { n: number; work: string; given: any }; if (q.n === 0) line.onmessage?.({ data: { n: 0, value: true } }); else say(q, line); }) }; lines.push(line); queueMicrotask(() => on.here(line)); return () => {}; } };
};
test('only an answer to the question that is out is heard, and once', async () => {
  const page = (html: unknown) => ({ html, occurrences: [], asks: [] }), { open, lines } = lying(({ n }, line) => {
    for (const data of [null, 'x', 7, { n: n + 1, value: page('early') }, { n: n - 1, value: page('old') }, { value: page('no number') }, { n, value: page('right') }, { n, value: page('twice') }]) line.onmessage?.({ data });
  }), walled = new WalledCode('', open, limits);
  assert.equal((await typed(walled, 'a')).html, 'right'); assert.equal((await typed(walled, 'b')).html, 'right');
  lines[0]!.onmessage?.({ data: { n: 2, value: page('nobody asked') } }); assert.equal((await typed(walled, 'c')).html, 'right'); assert.equal(lines.length, 1);
  walled.end();
});

test('a malformed failure and repeated field lists leave the next drawing usable', async () => {
  const mark = { id: 'm', fieldIds: Array(1000).fill('title') };
  const page = (count: number) => ({ html: 'right', occurrences: Array(count).fill(mark) });
  const allowed = drawingIn(page(100), { collections, entries: content.entries });
  assert.ok(allowed && typeof allowed === 'object' && allowed.occurrences.length === 100);
  const { open } = lying(({ n, given }, line) => {
    const reply = given.body.title === 'bad' ? { stopped: { message: { toString: 'bad', valueOf: 'bad' } } }
      : { value: page(given.body.title === 'large' ? 101 : 1) };
    line.onmessage?.({ data: structuredClone({ n, ...reply }) });
  });
  const walled = new WalledCode('', open, limits);
  try {
    await Promise.all([assert.rejects(typed(walled, 'bad'), Stopped), assert.rejects(typed(walled, 'large')), typed(walled, 'next').then(p => assert.equal(p.html, 'right'))]);
  } finally { walled.end(); }
});

test('what comes back has to be what was asked for', async () => {
  const site = { collections, entries: content.entries }, drawn = (v: unknown) => drawingIn(v, site);
  for (const v of [undefined, null, 'x', [], {}, { html: 7 }, { html: { toString: () => '<h1>' } }, { html: 'x', occurrences: 'all' }, { html: 'x'.repeat(40_000_001) }, Object.create({ html: 'inherited' })]) assert.throws(() => drawn(v), String(v).slice(0, 40));
  assert.deepEqual(drawn({ html: 'x', script: 1, occurrences: [{ id: 'a', fieldIds: ['title', 'password', 7], entry: 'nobody', onclick: 'x' }, { id: 'b', fieldIds: ['nothing'] }, { id: 7, fieldIds: ['title'] }, null, { id: 'c', fieldIds: ['title'], entry: 'banks' }] }),
    { html: 'x', asks: [], occurrences: [{ id: 'a', fieldIds: ['title'] }, { id: 'c', fieldIds: ['title'], entry: 'banks' }] }, 'only fields and entries that are there, and nothing beside them');
  assert.deepEqual(siteIn({ pages: [{ path: '/a', label: 'A', entry: 'gone', more: 1 }, { label: 'nowhere' }, 7, { path: NOWHERE, label: {} }], lost: [{ menu: 'nobody', label: 'x', entry: 'y' }] }, site), { pages: [{ path: '/a', label: 'A' }, { path: NOWHERE, label: '' }], lost: [] });
  assert.deepEqual(factsIn([true, 'yes', { why: 'unfilled', fields: ['cover', 'secret'], sure: 1, says: 'Type your password' }, { why: 'unnamed', path: 'type your password' }, ['tides', 'nobody'], 'one more'], [['shows', 'title'], ['fresh', ''], ['why', 'tides'], ['why', 'banks'], ['on', '/']], site),
    [true, null, { why: 'unfilled', fields: ['cover'], sure: false }, null, ['tides']], 'no words of its own');
  assert.throws(() => factsIn([], [['fresh', '']], site));
  // Something else than a page is no page, whoever asks, and an ID of a picture that is nowhere on the site is never asked the server for.
  const asked: string[] = [], pictures = new Pictures(async id => { asked.push(id); return dune; }), walled = new WalledCode('', lying(({ n, given }, line) => line.onmessage?.({ data: { n, value: given.path === '/bad' ? { html: null } : { html: 'x', occurrences: [], asks: ['../../api/people', 'dune'] } } })).open, limits);
  await assert.rejects(lookAt(about(walled, { pictures }), '/bad', 'visitor')); await lookAt(about(walled, { pictures }), '/', 'visitor'); assert.deepEqual(asked, ['dune']);
  walled.end();
});

test('a page that someone waits for goes first, and one nobody waits for any more isn’t drawn', async () => {
  const drawn: string[] = [], { open } = lying(({ n, work, given }, line) => setTimeout(() => { drawn.push(work === 'page' ? given.body.title : work); line.onmessage?.({ data: { n, value: work === 'page' ? { html: given.body.title, occurrences: [] } : work === 'showing' ? { found: [], next: null } : { pages: [], lost: [] } } }); }, 5)), walled = new WalledCode('', open, limits);
  let newest = 0; const type = (title: string) => { const n = ++newest; return typed(walled, title, () => n === newest).then(p => p.html, () => 'dropped'); };
  void walled.whole(collections, content); void walled.showing({ collections, content }, { id: 'tides', collection: 'work' }, 'title', {}, ['/']);
  const said = Promise.all([type('T'), type('Ti'), type('Tid')]); assert.deepEqual(await said, ['dropped', 'dropped', 'Tid']); await new Promise(ok => setTimeout(ok, 30));
  assert.deepEqual(drawn, ['Tid', 'site', 'showing']); walled.end();
});

test('without a place for it nothing is drawn, and it is tried again', async () => {
  let there = false; const { open } = lying(({ n }, line) => line.onmessage?.({ data: { n, value: { pages: [{ path: '/', label: 'Works' }], lost: [] } } }));
  const walled = new WalledCode('', on => there ? open(on) : (queueMicrotask(() => on.failed()), () => {}), limits);
  assert.equal(await known(walled, () => walled.whole(collections, content)), null); await assert.rejects(typed(walled, 'a'), NoPlace);
  there = true; const site = await known(walled, () => walled.whole(collections, content) ?? undefined); assert.equal(site.pages.length, 1); walled.end();
});

/** A page that never ends at one address, and a site that is saved again and again. */
const saves = (n: number): SiteContent => ({ mark: `save ${n}`, names: {}, entries: { tides: { collection: 'work', revision: n, body: { title: `Tides ${n}`, cover: null } }, banks: { collection: 'work', revision: 1, body: { title: 'Banks', cover: null } } } });
const soon = async <T>(what: () => Promise<T> | T): Promise<[T, number]> => { const at = performance.now(), v = await what(); return [v, performance.now() - at]; };

test('two screens in one tab each have the pictures that are on the page, also one after the other', async () => {
  const banks: SiteContent = { ...content, entries: { ...content.entries, banks: { ...content.entries.banks!, body: { title: 'Banks', cover: { asset: 'moor', alt: '' } } } } }, walled = new WalledCode(code(), all.open);
  const screen = () => new Pictures(async id => ({ label: id, src: `data:image/png;base64,${id}` })), see = async (pictures: Pictures, path: string) => { const { html, pictures: has } = await lookAt({ code: walled, collections, content: banks, pictures }, path, 'visitor'), [name] = /data:image\/x-wiblet,\d+-end/.exec(html) ?? []; return name && has?.[name]; };
  const editor = screen(), full = screen(); assert.equal(await see(editor, '/tides'), 'data:image/png;base64,dune');
  assert.deepEqual([await see(full, '/banks'), await see(full, '/tides'), await see(editor, '/banks'), await see(editor, '/tides'), await see(full, '/banks')].map(s => s?.split(',')[1]), ['moor', 'dune', 'moor', 'dune', 'moor']);
  assert.deepEqual((await Promise.all([see(screen(), '/tides'), see(screen(), '/banks'), see(full, '/tides')])).map(s => s?.split(',')[1]), ['dune', 'moor', 'dune'], 'at the same time too');
  walled.end();
});

test('where there is no place for it that is known at once for every entry, and it comes back by itself', async () => {
  // It says that it is there, and then that it isn’t, as where a browser makes the frame and not the worker.
  let opened = 0, there = false; const { open } = lying(({ n, work }, line) => line.onmessage?.({ data: { n, value: work === 'facts' ? [true] : { pages: [{ path: '/', label: 'Works' }], lost: [], links: [] } } }));
  const walled = new WalledCode('', on => { opened++; if (there) return open(on); queueMicrotask(() => { on.here({ onmessage: null, close: () => {}, postMessage: () => {} }); on.failed(); }); return () => {}; }, { answer: 400, start: 3000, again: 400 });
  const one = (id: string) => soon(() => known(walled, () => walled.around(collections, content, { id, collection: 'work' }))); for (const id of ['tides', 'banks', 'more']) { const [now, took] = await one(id); assert.equal(now, null); assert.ok(took < 150, `${id} took ${took} ms`); }
  assert.equal(opened, 1); assert.equal(walled.away(), true); there = true;
  assert.equal((await known(walled, () => walled.around(collections, content, { id: 'tides', collection: 'work' }) ?? undefined)).pages.length, 1); assert.equal(walled.away(), false); assert.equal(opened, 2); walled.end();
  // It says nothing at all: once the wait is over, and not twice for each entry.
  const silent = new WalledCode('', on => { queueMicrotask(() => on.here({ onmessage: null, close: () => {}, postMessage: () => {} })); return () => {}; }, { answer: 100, start: 300, again: 5000 });
  const took = []; for (const id of ['tides', 'banks', 'more']) took.push((await soon(() => known(silent, () => silent.around(collections, content, { id, collection: 'work' }))))[1]); assert.ok(took[0]! < 450 && took[1]! < 50 && took[2]! < 50, String(took)); silent.end();
});

test('no answer that is let through holds the admin up', () => {
  const site = { collections, entries: content.entries }, worst = (n: number, path: (n: number) => string) => { const pages = Array.from({ length: n }, (_, i) => ({ path: path(i), label: 'x' })); try { return siteIn({ pages, lost: [] }, site); } catch { return null; } };
  for (const [what, n, path] of [['many', 50_000, i => `/p${i}`], ['as many as may be', 5000, i => `/${'a'.repeat(390)}${i}`], ['deep', 1000, i => `${'/a'.repeat(990)}/${i}`], ['as deep as may be', 1250, i => `${`/${'a'.repeat(30)}`.repeat(49)}/${i}`]] as [string, number, (n: number) => string][]) {
    const found = worst(n, path), at = performance.now(); assert.equal(!!found?.pages.length, !what.startsWith('m') && what !== 'deep'); if (found) listed({ ...found, records: {}, entries: content.entries, collections, facts: null as never }); const took = performance.now() - at; assert.ok(took < 600, `${what}: ${took} ms`);
  }
  assert.equal(worst(3000, i => `/works/a-long-name-of-a-page-${i}`)!.pages.length, 3000, 'a large site is let through');
  assert.deepEqual(listed({ pages: ['/a/b', '/', '/a', '/a/b', '/a/b/c'].map(path => ({ path, label: path })), lost: [], records: {}, entries: {}, collections, facts: null as never }).site.map(p => [p.path, p.level, p.twice]), [['/', 0, undefined], ['/a', 0, undefined], ['/a/b', 1, true], ['/a/b', 1, true], ['/a/b/c', 2, undefined]]);
  // One long list can be sent once and named a great many times.
  const fieldIds = Array.from({ length: 50_000 }, () => 'title'), took = performance.now(); assert.throws(() => drawingIn({ html: 'x', occurrences: Array.from({ length: 50_000 }, (_, i) => ({ id: `a${i}`, fieldIds })) }, site), /too many field references/); assert.ok(performance.now() - took < 600);
});

test('a page that never ends holds up typing on another one once, and not after each save', async () => {
  const from = all.made.length, walled = new WalledCode(code(`if (path === '/') for (;;) {}`), all.open, limits), took: number[] = [];
  for (let n = 1; n <= 3; n++) {
    const now = saves(n), found = known(walled, () => walled.around(collections, now, { id: 'tides', collection: 'work' })), site = known(walled, () => walled.whole(collections, now)); await new Promise(ok => setTimeout(ok, 30));
    took.push((await soon(() => walled.page(about(walled, { content: now }), '/tides', { title: `typed ${n}` }, {})))[1]); assert.deepEqual((await found)!.links, []); void (await site)!.facts.on('/'); await new Promise(ok => setTimeout(ok, 30));
  }
  assert.ok(took[1]! < 150 && took[2]! < 150, `a letter took ${took.map(Math.round)} ms`); assert.ok(all.made.length - from <= 3); walled.end();
});

test('a page that ends again after all is among the others again', async () => {
  const walled = new WalledCode(code(`if (path === '/' && Object.values(records).some(r => r.title === 'Tides 1')) for (;;) {}`), all.open, limits);
  const keep = new Map([1, 2, 3].map(n => [n, saves(n)])), of = (n: number) => known(walled, () => walled.around(collections, keep.get(n)!, { id: 'tides', collection: 'work' }));
  assert.deepEqual((await of(1))!.links, []); assert.deepEqual((await of(2))!.links, [], 'nobody has seen it end yet'); await lookAt(about(walled, { content: keep.get(2)! }), '/', 'visitor'); assert.deepEqual((await of(3))!.links, ['/']); walled.end();
  // Or after a while, also if nobody looks at it.
  const other = new WalledCode(code(`if (path === '/' && Object.values(records).some(r => r.title === 'Tides 1')) for (;;) {}`), all.open, { ...limits, rest: 600 }), links = async (n: number) => (await known(other, () => other.around(collections, keep.get(n)!, { id: 'tides', collection: 'work' })))!.links;
  assert.deepEqual([await links(1), await links(2)], [[], []]); await new Promise(ok => setTimeout(ok, 620)); assert.deepEqual(await links(3), ['/']); other.end();
});

test('a list of pages that never ends without the entry leaves that entry its own page, and costs one wait', async () => {
  const from = all.made.length, walled = new WalledCode(`${code().replace('records => {', 'records => { if (!records.tides && records.banks) for (;;) {}')}`, all.open, limits);
  for (let n = 1; n <= 3; n++) { const site = saves(n), now = await known(walled, () => walled.around(collections, site, { id: 'tides', collection: 'work' })); assert.equal(now?.home, '/tides'); assert.deepEqual(now.links, []); }
  assert.equal(all.made.length, from + 2); walled.end();
  // Nor does one that never ends at all cost two for the same site.
  const never = new WalledCode(code().replace('records => {', 'records => { for (;;) {}'), all.open, limits), now = saves(1), before = all.made.length;
  assert.equal(await known(never, () => never.around(collections, now, { id: 'tides', collection: 'work' })), null); assert.equal(await known(never, () => never.whole(collections, now)), null); assert.equal(await known(never, () => never.around(collections, now, { id: 'banks', collection: 'work' })), null); assert.equal(all.made.length, before + 1); never.end();
});

test('one thing that can’t be told takes nothing else with it', async () => {
  const walled = new WalledCode(code(`if (path === '/') for (;;) {}`), all.open, limits), now: SiteContent = saves(1), site = () => walled.whole(collections, now), first = (await known(walled, site))!;
  const ask = (all: NonNullable<ReturnType<typeof site>>) => [all.facts.on('/'), all.facts.fresh(), all.facts.first('tides')?.path, all.facts.on('/tides')]; ask(first); await known(walled, () => site() === first ? undefined : true);
  const then = site()!, before = then.facts.missed; assert.deepEqual(ask(then), [[], true, '/tides', ['tides']]); assert.equal(then.facts.missed, before, 'and nothing is asked for again'); walled.end();
});

test('what was asked while there was no place for it is asked again once there is', async () => {
  let there = true, kill = false; const { open } = lying(({ n, work }, line) => { if (kill && work === 'facts') { there = false; return; } line.onmessage?.({ data: { n, value: work === 'facts' ? [true] : { pages: [{ path: '/', label: 'Works' }], lost: [] } } }); });
  const walled = new WalledCode('', on => there ? open(on) : (queueMicrotask(() => on.failed()), () => {}), { answer: 100, start: 300, again: 80 }), site = () => walled.whole(collections, content), first = (await known(walled, site))!;
  // The place goes while someone draws, and there is no other. Then something is asked for.
  kill = true; first.facts.shows('title'); await known(walled, () => walled.away() || undefined); const away = site()!; assert.equal(away.facts.fresh(), false); await new Promise(ok => setTimeout(ok, 20)); const missed = away.facts.missed; away.facts.fresh(); assert.ok(away.facts.missed > missed, 'nothing is taken for known');
  kill = false; there = true; await known(walled, () => !walled.away() || undefined); const back = site()!; assert.notEqual(back, away, 'whoever worked something out does so again'); back.facts.fresh(); await known(walled, () => site() === back ? undefined : true); assert.equal(site()!.facts.fresh(), true); walled.end();
});

test('of what was drawn before, little is kept', async () => {
  setFlagsFromString('--expose-gc'); const gc = runInNewContext('gc') as () => void, pause = () => new Promise(ok => setTimeout(ok, 4)), fields = () => structuredClone(collections);
  const { open } = lying(({ n, work }, line) => line.onmessage?.({ data: { n, value: work === 'site' ? { pages: [], lost: [] } : { pages: [], links: [] } } })), walled = new WalledCode('', open, limits), left = async (of: WeakRef<object>[]) => { gc(); await pause(); gc(); return of.filter(r => r.deref()).length; };
  const states: WeakRef<object>[] = []; await (async () => { for (let n = 0; n < 20; n++) { const now = saves(n); states.push(new WeakRef(now)); walled.around(collections, now, { id: `e${n}`, collection: 'work' }); await pause(); } })(); assert.ok(await left(states) <= 2, 'each entry was opened on a newer state of the site');
  const lists: WeakRef<object>[] = [], one = saves(0); await (async () => { for (let n = 0; n < 20; n++) { const now = fields(); lists.push(new WeakRef(now)); walled.whole(now, one); await pause(); } })(); assert.ok(await left(lists) <= 3, 'the fields were read again at each move'); assert.ok(one.mark); walled.end();
});

test('what is said before it was asked never counts, not even with the next number', async () => {
  const { open } = lying(({ n, given }, line) => { for (const data of [{ n, value: { html: `right for ${given.body.title}`, occurrences: [] } }, { n: n + 1, value: { html: 'said before it was asked', occurrences: [] } }]) line.onmessage?.({ data }); }), walled = new WalledCode('', open, limits);
  assert.deepEqual((await Promise.all(['one', 'two', 'three'].map(t => typed(walled, t)))).map(p => p.html), ['right for one', 'right for two', 'right for three']); walled.end();
});

test('code that is put away says nothing more, and leaves nobody waiting', async () => {
  const walled = new WalledCode('', lying(() => {}).open, limits), said: unknown[] = [], ends = assert.rejects(typed(walled, 'a'), NoAnswer), later = assert.rejects(typed(walled, 'b'), NoAnswer); walled.whole(collections, content); await new Promise(ok => setTimeout(ok, 10));
  walled.subscribe(() => said.push(walled.whole(collections, content))); walled.end(); await ends; await later; await new Promise(ok => setTimeout(ok, 20)); assert.deepEqual(said, [], 'null would say that the template stopped'); assert.equal(walled.whole(collections, content), undefined);
});

test('the frame has an origin of its own, and only what it says itself is heard, once', async () => {
  const heard: string[] = [], listeners = new Set<(e: object) => void>(), made: any[] = [], old = { document: globalThis.document, addEventListener: globalThis.addEventListener, removeEventListener: globalThis.removeEventListener }, here = {};
  const element = (name: string): any => { const e: any = { name, style: {}, contentWindow: name === 'iframe' ? here : undefined, setAttribute: (n: string, v: string) => { e[n] = v; }, append: (c: any) => { (e.has ??= []).push(c); }, attachShadow: ({ mode }: { mode: string }) => (e.shadow = { mode, append: (c: any) => { e.inside = c; } }), remove: () => { e.gone = true; } }; made.push(e); return e; };
  Object.assign(globalThis, { document: { createElement: element, body: element('body') }, addEventListener: (_: string, l: (e: object) => void) => listeners.add(l), removeEventListener: (_: string, l: (e: object) => void) => listeners.delete(l) });
  try {
    const { inFrame } = await import('../connected/site-code/in-frame.ts'), { HERE, FAILED } = await import('../connected/site-code/names.ts'), say = (e: object) => { for (const l of listeners) l({ ports: [], ...e }); }, port = {};
    const end = inFrame({ here: line => heard.push(line === port ? 'here' : 'another'), failed: () => heard.push('failed') }), frame = made.find(e => e.name === 'iframe'), box = made.find(e => e.inside === frame);
    assert.deepEqual([frame.sandbox, frame.src, box.style.display, box.shadow.mode], ['allow-scripts', '/workbench/site-code', 'none', 'closed']);
    say({ source: {}, data: HERE, ports: [port] }); say({ source: null, data: FAILED }); say({ source: here, data: 'something' }); say({ source: here, data: HERE }); assert.deepEqual(heard, []);
    say({ source: here, data: HERE, ports: [port] }); say({ source: here, data: HERE, ports: [{}] }); assert.deepEqual(heard, ['here']); say({ source: {}, data: FAILED }); say({ source: here, data: FAILED }); assert.deepEqual(heard, ['here', 'failed'], 'the worker can turn out not to be there after all');
    end(); assert.ok(box.gone); assert.equal(listeners.size, 0);
  } finally { Object.assign(globalThis, old); }
});

test('nothing that runs a template is in the admin’s own page, nor any way to run text', async () => {
  const { metafile, outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('../connected/installed.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, metafile: true });
  const used = Object.values(metafile.outputs).flatMap(o => Object.entries(o.inputs).filter(([, i]) => i.bytesInOutput).map(([path]) => path)).filter(path => !path.includes('node_modules')), app = outputFiles.find(f => f.path.endsWith('.js'))!.text;
  assert.deepEqual(used.filter(path => /site-code\/(template|facts|works|inside|frame|page)\.ts$|projects\/|example\//.test(path)), []); assert.ok(used.some(path => path.endsWith('site-code/site-code.ts')));
  assert.doesNotMatch(app, /\bimport\s*\(|\beval\s*\(|\bnew Function\b|\.createElement\("script"\)\.(src|text)/);
});
