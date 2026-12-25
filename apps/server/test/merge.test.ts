import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Body } from '../../admin/src/contracts.ts';
import type { Content } from '../src/releases/design.ts';
import { lineage, merge, nodeOf, type Choice, type Links, type Side, type Switch } from '../src/releases/merge.ts';

const at = (name: string) => { const [stage, generation] = name.split('-'); return { stage: stage!, generation: Number(generation) }; };
/** `p-3` is generation 3 on p. `t-2 < p-3` was brought from there. */
const history = (...names: string[]): Switch[] => names.map(n => { const [me, from] = n.split(' < '); return { ...at(me!), release: me!, bundle: me!, ...(from ? { from: at(from) } : {}) }; });
const nearest = (h: Switch[], a: string, b: string, twins: [string, string][] = []) => lineage(h, twins).nearest(nodeOf(at(a)), nodeOf(at(b))).map(x => x?.release ?? 'start').sort();

test('what two releases have in common is the nearest one that both come from', () => {
  const h = history('t-0', 't-1', 't-2', 't-3', 'p-0', 'p-1 < t-2', 'p-2');
  assert.deepEqual(nearest(h, 't-3', 'p-2'), ['t-2']);
  assert.deepEqual(nearest(h, 't-1', 'p-2'), ['t-1'], 'an older one is in it');
  assert.deepEqual(nearest(history('t-0', 't-1', 'p-0', 'p-1'), 't-1', 'p-1'), ['start']);
  // The other way too, and through a third stage.
  assert.deepEqual(nearest([...h, ...history('t-4 < p-2', 't-5', 'p-3')], 't-5', 'p-3'), ['p-2']);
  assert.deepEqual(nearest([...h, ...history('d-0', 'd-1 < t-3', 'd-2')], 'd-2', 'p-2'), ['t-2']);
  // Each side brought from the other: there are two.
  assert.deepEqual(nearest(history('t-0', 't-1', 'p-0', 'p-1', 't-2 < p-1', 'p-2 < t-1'), 't-2', 'p-2'), ['p-1', 't-1']);
  assert.deepEqual(lineage(h).ancestors('p 2').map(x => x.release), ['t-1', 't-2', 'p-1', 'p-2']);
});

test('two copies approved in one act count as one once both are live', () => {
  const h = history('t-0', 't-1', 'p-0', 'p-1');
  assert.deepEqual(nearest(h, 't-1', 'p-1', [['t 1', 'p 1']]), ['p-1']);
  assert.deepEqual(nearest(h, 't-1', 'p-1', [['t 1', 'p 2']]), ['start'], 'not before');
  assert.deepEqual(nearest([...h, ...history('t-2', 'p-2')], 't-2', 'p-2', [['t 1', 'p 1']]), ['p-1']);
});

const links: Links = { targets: (f, v) => [f === 'cover' ? (v as { asset?: string } | null)?.asset : f === 'artist' ? v as string : f === 'items' ? (v as { entry?: string }[] | null)?.map(i => i.entry) : null].flat().filter((id): id is string => typeof id === 'string' && id !== ''), name: id => id.startsWith('artist') ? 'name' : null };
const side = (records: { [id: string]: Body }, more: Partial<Content> = {}, design = 'one'): Side => ({ design, content: { records, links: {}, ...more } });
const lines = (m: ReturnType<typeof merge>) => m.lines.map(l => `${l.recordId}.${l.fieldId ?? '*'} ${l.verdict} ${l.take ?? '?'}`);
const start: Side = { design: null, content: { records: {}, links: {} } };

test('the worked example: a redesign goes, and the date that was corrected live stays', () => {
  const was = side({ tides: { title: 'Tides', opens: '14 May' } }), test = side({ tides: { title: 'Tides', opens: '14 May' } }, {}, 'two'), live = side({ tides: { title: 'Tides', opens: '16 May' } });
  const m = merge([was], test, live, links);
  assert.deepEqual([lines(m), m.design, m.exact], [['tides.opens kept target'], { verdict: 'goes', take: 'source' }, false]);
  assert.deepEqual(m.content.records, { tides: { title: 'Tides', opens: '16 May' } });
  // Test has another date as well: nobody may guess.
  const both = side({ tides: { title: 'Tides', opens: '18 May' } }, {}, 'two');
  assert.deepEqual(lines(merge([was], both, live, links)), ['tides.opens choose ?']);
  assert.equal(merge([was], both, live, links).content.records.tides!.opens, '16 May', 'the target’s until someone chooses');
  const take = (take: 'source' | 'target') => merge([was], both, live, links, [{ recordId: 'tides', fieldId: 'opens', take }]);
  assert.deepEqual([take('source').content.records.tides!.opens, take('source').exact, take('target').content.records.tides!.opens, take('target').exact], ['18 May', true, '16 May', false]);
  // A kept line turned round, and the design too.
  assert.equal(merge([was], test, live, links, [{ recordId: 'tides', fieldId: 'opens', take: 'source' }]).exact, true);
  assert.deepEqual(merge([was], test, live, links, [], 'target').design, { verdict: 'goes', take: 'target' });
});

test('a first time, everything goes. With no agreement about what was there before, someone has to choose', () => {
  const m = merge([start], side({ tides: { title: 'Tides' }, banks: { title: 'Banks' } }, {}, 'two'), side({}, {}, 'one'), links);
  assert.deepEqual([lines(m), m.design, m.exact], [['banks.* goes source', 'tides.* goes source'], { verdict: 'goes', take: 'source' }, true]);
  // Both made it, each alone.
  assert.deepEqual(lines(merge([start], side({ tides: { title: 'A', summary: 'x' } }), side({ tides: { title: 'B', summary: null } }), links)), ['tides.summary goes source', 'tides.title choose ?']);
  const [one, two] = [side({ tides: { title: 'A' } }), side({ tides: { title: 'B' } })];
  assert.deepEqual(lines(merge([one, two], one, two, links)), ['tides.title choose ?']);
  assert.deepEqual(lines(merge([one, one], one, two, links)), ['tides.title kept target']);
});

test('missing, null and empty are the same, so a field that only one side knows isn’t a change', () => {
  const m = merge([side({ tides: { title: 'Tides' } })], side({ tides: { title: 'Tides', room: null } }), side({ tides: { title: 'Tides', summary: '' } }), links);
  assert.deepEqual(m.lines, []); assert.deepEqual(m.content.records, { tides: { room: null, summary: '', title: 'Tides' } });
});

test('an entry that one side took away goes only if the other hasn’t changed it', () => {
  const was = side({ tides: { title: 'Tides' } }), edited = side({ tides: { title: 'Tides, longer' } }), gone = side({});
  assert.deepEqual(lines(merge([was], gone, was, links)), ['tides.* goes source']); assert.deepEqual(merge([was], gone, was, links).content.records, {});
  assert.deepEqual(lines(merge([was], was, gone, links)), ['tides.* kept target']); assert.deepEqual(merge([was], was, gone, links).content.records, {});
  assert.deepEqual(lines(merge([was], gone, edited, links)), ['tides.* choose ?']); assert.deepEqual(merge([was], gone, edited, links).content.records, edited.content.records);
  assert.deepEqual(lines(merge([was], edited, gone, links)), ['tides.* choose ?']); assert.deepEqual(merge([was], edited, gone, links).content.records, {});
  const back: Choice[] = [{ recordId: 'tides', fieldId: null, take: 'source' }];
  assert.deepEqual(merge([was], edited, gone, links, back).content.records, edited.content.records);
  assert.deepEqual(merge([was], was, gone, links, back).content.records, was.content.records, 'and any line can be turned round');
});

test('names come after what links to them, and a side without one has no say', () => {
  const linked = (name: string, id = 'artist-1') => ({ linked: { [id]: { name } } }), tides = { title: 'Tides', artist: 'artist-1' };
  // Corrected live, unchanged on Test.
  const kept = merge([side({ tides }, linked('Ada'))], side({ tides: { ...tides, title: 'Tides 2' } }, linked('Ada')), side({ tides }, linked('Ada B')), links);
  assert.deepEqual([lines(kept), kept.content.linked], [['tides.title goes source', 'artist-1.name kept target'], { 'artist-1': { name: 'Ada B' } }]);
  assert.deepEqual(lines(merge([side({ tides }, linked('Ada'))], side({ tides }, linked('Ada A')), side({ tides }, linked('Ada B')), links)), ['artist-1.name choose ?']);
  // Only Test links to someone new. Production never had the name, so there is nothing to weigh.
  const next = merge([side({ tides }, linked('Ada'))], side({ tides: { ...tides, artist: 'artist-2' } }, linked('Bo', 'artist-2')), side({ tides }, linked('Ada')), links);
  assert.deepEqual([lines(next), next.content.linked, next.exact], [['tides.artist goes source'], { 'artist-2': { name: 'Bo' } }, true]);
  // The base had it under a name that neither has now, and it isn’t linked to in the end.
  const off = merge([side({ tides }, linked('Ada'))], side({ tides: { ...tides, artist: null } }), side({ tides }, linked('Ada B')), links);
  assert.deepEqual([lines(off), off.content.linked], [['tides.artist goes source'], undefined]);
  // While nobody has chosen the artist, both names count.
  assert.deepEqual(lines(merge([side({ tides: { title: 'Tides', artist: null } }, linked('Ada'))], side({ tides }, linked('Ada A')), side({ tides: { ...tides, artist: 'artist-2' } }, { linked: { 'artist-2': { name: 'Bo' }, 'artist-1': { name: 'Ada B' } } }), links)), ['tides.artist choose ?', 'artist-1.name choose ?']);
});

test('a picture is what it was when it went out, so new bytes under one name are a change', () => {
  const cover = { asset: 'a', alt: 'x' }, pin = (file: string) => ({ links: { cover: { a: { label: 'a.svg', file, type: 'image/svg+xml' } } } });
  const both = { tides: { cover }, banks: { cover } }, m = merge([side(both, pin('old'))], side(both, pin('new')), side(both, pin('old')), links);
  assert.deepEqual([lines(m), m.content.links.cover!.a!.file, m.clash], [['banks.cover goes source', 'tides.cover goes source'], 'new', []]);
  const split = merge([side(both, pin('old'))], side(both, pin('new')), side(both, pin('old')), links, [{ recordId: 'tides', fieldId: 'cover', take: 'target' }]);
  assert.deepEqual(split.clash, [{ fieldId: 'cover', id: 'a' }]);
});

test('a choice about something that is the same on both sides is said to be strange', () => {
  const s = side({ tides: { title: 'Tides' } });
  assert.deepEqual(merge([s], s, s, links, [{ recordId: 'tides', fieldId: 'title', take: 'source' }]).strange.length, 1);
});

test('the site’s own pages, menus and settings go value by value too, and stay beside the records', () => {
  const kept = (records: { [id: string]: Body }, parts: { [id: string]: Body }, more: Partial<Content> = {}) => side(records, { parts, ...more });
  const home = { page_title: 'Home', page_path: '/' }, was = kept({ tides: { title: 'Tides' } }, { home, menu_main: { items: [{ label: 'Home', entry: 'home' }] }, site_design: { accent: '#111111' } });
  const items = [{ label: 'Home', entry: 'home' }, { label: 'About', entry: 'about' }];
  const test = kept({ tides: { title: 'Tides' } }, { home, about: { page_title: 'About', page_path: '/about' }, menu_main: { items }, site_design: { accent: '#222222' } });
  const live = kept({ tides: { title: 'High tides' } }, { home: { ...home, page_title: 'Welcome' }, menu_main: { items: [{ label: 'Home', entry: 'home' }] }, site_design: { accent: '#333333' } });
  const m = merge([was], test, live, links, [{ recordId: 'site_design', fieldId: 'accent', take: 'target' }]);
  assert.deepEqual(lines(m), ['about.* goes source', 'home.page_title kept target', 'menu_main.items goes source', 'site_design.accent choose target', 'tides.title kept target']);
  assert.deepEqual(m.content, { records: { tides: { title: 'High tides' } }, links: {}, parts: { about: { page_title: 'About', page_path: '/about' }, home: { ...home, page_title: 'Welcome' }, menu_main: { items }, site_design: { accent: '#333333' } } });
  // An empty menu and none are the same, and a side without any has no parts at all.
  assert.deepEqual(lines(merge([start], kept({}, { menu_main: { items: [] } }), kept({}, { menu_main: { items: null } }), links)), []);
  assert.equal('parts' in merge([start], side({ tides: { title: 'Tides' } }), side({}), links).content, false);
});

test('an entry that a newer design draws is weighed field by field, also where it was only a name', () => {
  const drawn = (entries: { [id: string]: Body }, records: { [id: string]: Body } = {}) => side(records, { entries: { artists: { name: 'name', entries } } }, 'two'), tides = { title: 'Tides', artist: 'artist-1' };
  const was = side({ tides }, { linked: { 'artist-1': { name: 'Ada' } } }), test = drawn({ 'artist-1': { name: 'Ada', about: 'Paper.' }, 'artist-2': { name: 'Bo' } }, { tides }), live = side({ tides }, { linked: { 'artist-1': { name: 'Ada B' } } });
  const m = merge([was], test, live, links);
  assert.deepEqual([lines(m), m.design?.take, m.content.linked, m.exact], [['artist-1.about goes source', 'artist-1.name kept target', 'artist-2.* goes source'], 'source', undefined, false], 'the name that was corrected live stays');
  assert.deepEqual(m.content.entries, { artists: { name: 'name', entries: { 'artist-1': { name: 'Ada B', about: 'Paper.' }, 'artist-2': { name: 'Bo' } } } }); assert.deepEqual(m.content.records, { tides });
  // Both have it whole, and each changed something.
  const both = merge([drawn({ 'artist-1': { name: 'Ada', about: 'Paper.' } })], drawn({ 'artist-1': { name: 'Ada', about: 'Paper, and lamps.' } }), drawn({ 'artist-1': { name: 'Ada B', about: 'Paper.' } }), links);
  assert.deepEqual([lines(both), both.content.entries!.artists!.entries], [['artist-1.about goes source', 'artist-1.name kept target'], { 'artist-1': { name: 'Ada B', about: 'Paper, and lamps.' } }]);
  // The base had no such key at all, and the target has none of it.
  assert.deepEqual(lines(merge([side({})], drawn({ 'artist-2': { name: 'Bo' } }), side({}), links)), ['artist-2.* goes source']);
});
