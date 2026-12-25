import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { allPartners, chosen, include, missingNames, missingParts, ownWork, partners, recall } from '../src/selection.ts';
import type { Comparison, Difference } from '../src/release-contracts.ts';
import type { Json } from '../src/contracts.ts';

const of = (fieldId: string, draft: string, more: Partial<Difference> = {}): Difference => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, live: null, draft, mine: true, ...more });
const about = (differences: Difference[], more: Partial<Comparison> = {}): Comparison => ({ destination: { id: 'test', label: 'Test site', url: '' }, serving: { releaseId: 't-1', generation: 1 }, blockers: [], records: { tides: served.tides! }, differences, ...more });
const link = of('artist', 'e-1'), name: Difference = { ...of('name', 'Iris Calloway', { kind: 'Artist' }), recordId: 'e-1', recordTitle: 'Iris Calloway' };

test('including everything ticks each change once, and keeps a value already chosen', () => {
  const rows = [of('opens', '2027-02-19'), of('summary', 'New.', { mine: undefined, others: ['Ana'] } as Partial<Difference>)];
  assert.deepEqual(include({ comparison: about(rows), unsettled: {} }, { 'tides.opens': { value: '2027-02-12' } }, rows), { 'tides.opens': { value: '2027-02-12' }, 'tides.summary': { value: 'New.' } });
});

test('what needs a look of its own is never swept in', () => {
  const rows = [of('title', 'Tides'), of('credit', 'Kit'), of('opens', '2027-02-19', { corrected: { releaseId: 't-2' } }), of('cover', 'x'), of('summary', 'New.')];
  const given = { comparison: about(rows, { blockers: [{ id: 'b', recordId: 'tides', fieldId: 'credit', message: 'No place for this.' }] }), unsettled: { tides: { cover: 'conflict' as const, summary: 'unsaved' as const } } };
  assert.deepEqual(Object.keys(include(given, {}, rows)), ['tides.title']);
});

test('a change is somebody else’s unless the server says it is one’s own', () => {
  const unsaid = { mine: undefined } as Partial<Difference>;
  assert.deepEqual([of('a', ''), of('b', '', { ...unsaid, others: ['Ana', 'Tom'], changedBy: 'Jo' }), of('c', '', { ...unsaid, changedBy: 'Tom' }), of('d', '', unsaid)].map(partners), [[], ['Ana', 'Tom'], ['Tom'], ['someone']]);
  assert.deepEqual(allPartners([of('b', '', { ...unsaid, others: ['Ana', 'Tom'] }), of('c', '', { ...unsaid, others: ['Tom'] })]), ['Ana', 'Tom']);
});

test('a link to an entry that isn’t out yet names what is missing, until it is ticked too', () => {
  const comparison = about([link, name]), given = { comparison, unsettled: {} };
  assert.deepEqual(missingNames(given, {}), []);
  assert.deepEqual(missingNames(given, { 'tides.artist': { value: 'e-1' } }), [name]);
  assert.deepEqual(missingNames(given, { 'tides.artist': { value: 'e-1' }, 'e-1.name': { value: 'Iris Calloway' } }), []);
  assert.deepEqual(missingNames({ comparison: about([link, { ...name, live: 'Iris C.' }]), unsettled: {} }, { 'tides.artist': { value: 'e-1' } }), [], 'one that is out keeps the name it has');
});

test('an entry that the design draws goes out like one with pages, and only its name is asked for where something links to it', () => {
  const its = (fieldId: string, draft: string, more: Partial<Difference> = {}): Difference => ({ ...name, fieldId, draft, drawn: 'name', ...more }), full = its('name', 'Iris Calloway'), about_ = its('about', 'Cuts lamps.'), given = { comparison: about([link, about_, full]), unsettled: {} };
  assert.deepEqual(missingNames(given, { 'tides.artist': { value: 'e-1' } }), [full], 'not what else is new in it');
  assert.deepEqual(missingNames({ ...given, comparison: about([link, about_, { ...full, live: 'Iris C.' }]) }, { 'tides.artist': { value: 'e-1' } }), [], 'a new field of one that is out stops nothing');
  assert.deepEqual(Object.keys(ownWork(given, null)).sort(), ['e-1.about', 'e-1.name', 'tides.artist']); assert.deepEqual(Object.keys(ownWork({ ...given, comparison: about([about_, full]) }, null)).sort(), ['e-1.about', 'e-1.name'], 'it needs no link to it');
  assert.deepEqual(Object.keys(ownWork(given, 'tides')).sort(), ['e-1.name', 'tides.artist']);
  const was = { picks: { 'e-1.name': { value: 'Iris Calloway', saw: 'Iris Calloway' } }, outs: [] }; assert.deepEqual(Object.keys(recall({ ...given, comparison: about([full]) }, was, {}).picks), ['e-1.name']); assert.deepEqual(recall({ ...given, comparison: about([name]) }, was, {}).picks, {}, 'and one that is only a name does');
});

test('a page design that is made for new pages and menus isn’t sent without them unasked', () => {
  const at = (recordId: string, fieldId: string, draft: Json, more: object = {}) => ({ ...of(fieldId, ''), recordId, recordTitle: recordId, draft, ...more });
  const rows = [of('title', 'Tides'), at('home', 'page_path', '/'), at('home', 'lead', 'Three rooms.'), at('menu_main', 'menu_items', [{ label: 'Visit', entry: 'home' }], { live: [] }), at('site_details', 'phone', '01632 960 077'), at('about', 'page_path', '/about', { live: '/us' }), at('idea', 'page_path', null), at('idea', 'lead', 'Later.')];
  const missing = (picks: object = {}, more: object = {}) => missingParts({ comparison: about(rows, more), unsettled: {} }, picks as never).map(d => d.recordId);
  assert.deepEqual(missing(), ['home', 'menu_main', 'site_details'], 'not an exhibition, a page that is out, or one with no address');
  const home = { 'home.page_path': { value: '/' }, 'home.lead': { value: 'Three rooms.' } };
  assert.deepEqual(missing({ ...home, 'menu_main.menu_items': { value: [] } }), ['site_details']);
  assert.deepEqual(missing({ 'home.page_path': { value: '/' } }), ['home', 'menu_main', 'site_details'], 'a page whose opening words stay behind, as when a colleague changed only those');
  assert.deepEqual(missing({}, { blockers: [{ recordId: 'site_details', fieldId: 'phone', message: 'Someone asked.' }] }), ['home', 'menu_main'], 'one that can’t go isn’t offered');
});

test('someone’s own work is ticked for them, and nobody else’s', () => {
  const theirs = { mine: undefined, others: ['Ana'] } as Partial<Difference>, unknown = { mine: undefined } as Partial<Difference>;
  const rows = [of('title', 'Tides'), link, name, of('summary', 'Half a sente', theirs), of('cover', 'x', unknown), of('opens', '2027-02-19', { corrected: { releaseId: 't-2' } }), { ...of('title', 'Banks'), recordId: 'banks' }];
  assert.deepEqual(Object.keys(ownWork({ comparison: about(rows), unsettled: {} }, 'tides')).sort(), ['e-1.name', 'tides.artist', 'tides.title']);
  // A name someone else wrote is asked about. It isn’t theirs to send without looking.
  const written = rows.map(d => d === name ? { ...name, ...theirs } as Difference : d);
  assert.deepEqual(Object.keys(ownWork({ comparison: about(written), unsettled: {} }, 'tides')), ['tides.title', 'tides.artist']);
});

test('someone who comes to all of their changes finds their own ticked in every entry', () => {
  const theirs = { mine: undefined, others: ['Ana'] } as Partial<Difference>;
  const rows = [of('title', 'Tides'), of('summary', 'Half a sente', theirs), { ...of('title', 'Banks'), recordId: 'banks' }, { ...of('summary', 'Theirs', theirs), recordId: 'banks' }, { ...of('opens', '2027-02-19'), recordId: 'low-water' }];
  const given = { comparison: about(rows), unsettled: {} };
  assert.deepEqual(Object.keys(ownWork(given, null)), ['tides.title', 'banks.title', 'low-water.opens']);
  assert.deepEqual(Object.keys(ownWork(given, 'banks')), ['banks.title'], 'one entry is still only that one');
  assert.deepEqual(Object.keys(ownWork(given, null, ['banks'])), ['tides.title', 'low-water.opens'], 'nor where the draft may be older than what they wrote');
  // A new name goes with what links to it. By itself no page would show it, and the server refuses the copy.
  const linked = (mine: object) => ({ comparison: about([{ ...link, ...mine } as Difference, name, of('title', 'Tides')]), unsettled: {} });
  assert.deepEqual(Object.keys(ownWork(linked({}), null)).sort(), ['e-1.name', 'tides.artist', 'tides.title']);
  assert.deepEqual(Object.keys(ownWork(linked(theirs), null)), ['tides.title'], 'a colleague made the link');
});

test('coming back finds the same ticks, unless a value was changed by someone else meanwhile', () => {
  const theirs = { mine: undefined, others: ['Ana'] } as Partial<Difference>;
  const was = about([of('title', 'Tides'), of('opens', '2027-02-19'), of('closes', '2027-04-04'), of('summary', 'Words.', theirs), of('room', 'Loft'), of('cover', 'x')]);
  const kept = chosen(was, { 'tides.title': { value: 'Tides' }, 'tides.opens': { value: '2027-02-12' }, 'tides.closes': { value: '2027-04-04' }, 'tides.summary': { value: 'Words.' }, 'tides.cover': { value: 'x' } }, ['tides.room']);
  // Meanwhile this person corrected the title and wrote a credit, and Ana the text and the cover. The closing date went back to what is served.
  const now = { comparison: about([of('title', 'Tides and banks'), of('opens', '2027-02-26'), of('summary', 'Other words.', theirs), of('room', 'Lower loft'), of('cover', 'y', theirs), of('credit', 'Jo')]), unsettled: {} };
  const back = recall(now, kept, ownWork(now, 'tides'));
  assert.deepEqual(back.picks, { 'tides.title': { value: 'Tides and banks' }, 'tides.opens': { value: '2027-02-12' }, 'tides.credit': { value: 'Jo' } }, 'a tick taken off stays off, and a date chosen on purpose stays');
  assert.deepEqual(back.untick.map(d => d.fieldId), ['summary', 'cover']);
  assert.deepEqual(recall({ comparison: was, unsettled: {} }, kept, {}).untick, []);
  // They went to correct something and it isn’t saved, so the draft still has what they were correcting.
  const stuck = recall(now, kept, ownWork(now, null, ['tides']), ['tides']);
  assert.deepEqual([stuck.picks, stuck.untick], [{ 'tides.opens': { value: '2027-02-12' } }, []], 'a date chosen on purpose doesn’t come from the draft');
});

test('a new name doesn’t come back by itself once its link was taken off', () => {
  const both = { comparison: about([link, name]), unsettled: {} };
  assert.deepEqual(recall(both, chosen(both.comparison, ownWork(both, null), []), {}, ['tides']).picks, {}, 'or left behind where the draft may be older');
  const first = { comparison: about([link]), unsettled: {} }, kept = chosen(first.comparison, {}, ['tides.artist']), now = { comparison: about([link, name]), unsettled: {} };
  assert.deepEqual(recall(now, kept, ownWork(now, null)).picks, {});
});

test('a tick from before something was put away, or brought back, is asked for again', () => {
  const on = of('title', 'Tides'), off = { ...on, draft: null, away: true as const } as Difference, given = (d: Difference) => ({ comparison: about([d]), unsettled: {} }), key = 'tides.title';
  const sent = chosen(given(on).comparison, { [key]: { value: 'Tides' } }, []), taken = chosen(given(off).comparison, { [key]: { value: null } }, []);
  assert.deepEqual(recall(given(off), sent, {}).untick.length, 1); assert.deepEqual(recall(given(off), taken, {}).picks, { [key]: { value: null } });
  const cleared = recall(given({ ...on, draft: null } as Difference), taken, {}); assert.deepEqual([cleared.picks, cleared.untick.length], [{}, 1], 'also when a colleague emptied it in the draft');
  // What the draft has in it goes nowhere, so nothing about that is in the way.
  assert.deepEqual(Object.keys(include({ comparison: about([off]), unsettled: { tides: { title: 'conflict' } } }, {}, [off])), [key]);
});
