import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreement, asAsked, choose, chooseDesign, common, compareAgain, designOf, dropped, loses, movedOn, movesTo, NOTHING, reasonOf, stillStands, takeOf, unchosen } from '../src/bring.ts';
import { movesAway, type Moved } from '../src/moves.ts';
import type { Between, BringLine, DrawnCollection } from '../src/index.ts';

const side = (id: string, label: string, n: number) => ({ id, label, url: '', releaseId: `${id[0]}-${n}`, generation: n });
const line = (fieldId: string | null, more: Partial<BringLine> = {}): BringLine => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, source: 'theirs', target: 'ours', take: null, ...more });
const goes = line('title', { take: 'source' }), kept = line('opens', { take: 'target', since: 'p-11' }), both = line('closes');
const between = (more: Partial<Between> = {}): Between => ({ from: side('test', 'Test site', 4), to: side('production', 'Production', 11), base: ['p-10'], goes: [goes], kept: [kept], choose: [both], exact: false, nothing: false, drops: [], removes: [], wrong: [], ...more });

test('a line goes where the server says until someone turns it round, and turned back it is no choice', () => {
  const b = between();
  assert.deepEqual([goes, kept, both].map(l => takeOf(b, NOTHING, l)), ['source', 'target', null]);
  assert.deepEqual(asAsked(NOTHING), { choices: [] });
  let c = choose(b, choose(b, NOTHING, both, 'target'), kept, 'source');
  assert.deepEqual([goes, kept, both].map(l => takeOf(b, c, l)), ['source', 'source', 'target']);
  assert.deepEqual(asAsked(c), { choices: [{ recordId: 'tides', fieldId: 'closes', take: 'target' }, { recordId: 'tides', fieldId: 'opens', take: 'source' }] }, 'and what the person saw isn’t sent');
  c = choose(b, c, kept, 'target'); assert.deepEqual(asAsked(c).choices.map(x => x.fieldId), ['closes']);
  c = choose(b, c, both, 'source'); assert.deepEqual(asAsked(c).choices, [{ recordId: 'tides', fieldId: 'closes', take: 'source' }], 'one that both changed is always said');
});

test('a page design is chosen the same way', () => {
  const as = (verdict: 'goes' | 'kept' | 'choose') => between({ design: { source: 'd2', target: 'd1', verdict, take: null } });
  assert.deepEqual((['goes', 'kept', 'choose'] as const).map(v => designOf(as(v), NOTHING)), ['source', 'target', null]); assert.equal(designOf(between(), NOTHING), null);
  assert.deepEqual(asAsked(chooseDesign(as('kept'), NOTHING, 'source')), { choices: [], design: 'source' });
  assert.deepEqual(asAsked(chooseDesign(as('goes'), NOTHING, 'source')), { choices: [] });
  assert.deepEqual(asAsked(chooseDesign(as('choose'), NOTHING, 'target')), { choices: [], design: 'target' });
  assert.deepEqual([unchosen(as('choose'), NOTHING), unchosen(as('kept'), NOTHING), unchosen(as('choose'), chooseDesign(as('choose'), NOTHING, 'target'))], [2, 1, 1]);
});

test('when a stage moves, a choice stands only while both values are what the person saw', () => {
  const b = between({ design: { source: 'd2', target: 'd1', verdict: 'choose', take: null } }), whole = line(null, { recordId: 'banks', has: 'target', source: null, target: null }), more = { ...b, choose: [both, whole] };
  const c = chooseDesign(b, choose(more, choose(more, NOTHING, both, 'target'), whole, 'target'), 'source');
  assert.deepEqual(stillStands(more, c), { choosing: c, lost: 0 });
  // The other side of the same field was corrected. The page design is as it was.
  const later = { ...more, to: side('production', 'Production', 12), choose: [{ ...both, target: 'corrected' }, whole] }, left = stillStands(later, c);
  assert.equal(left.lost, 2, 'nor does one about a whole entry, because nobody can say here what changed in it'); assert.deepEqual(asAsked(left.choosing), { choices: [], design: 'source' });
  assert.equal(takeOf(later, left.choosing, later.choose[0]!), null, 'so it asks again');
  // One that differs no more has no line, and a design that differs no more has no choice.
  assert.equal(stillStands({ ...more, choose: [whole] }, c).lost, 1);
  const { design: _, ...plain } = more; assert.equal(stillStands(plain, c).lost, 1); assert.equal(stillStands(plain, c).choosing.design, null);
  // Only the release moved, as after an unrelated correction.
  assert.deepEqual(asAsked(stillStands({ ...more, to: side('production', 'Production', 12) }, choose(more, NOTHING, both, 'target')).choosing).choices.length, 1);
});

test('a choice whose line went with another choice goes without a word, and only then', () => {
  const b = between({ design: { source: 'd2', target: 'd1', verdict: 'choose', take: null } }), c = chooseDesign(b, choose(b, choose(b, NOTHING, both, 'target'), kept, 'source'), 'source'), less = { ...b, choose: [] };
  const own = stillStands(less, c, b); assert.equal(own.lost, 0); assert.deepEqual(asAsked(own.choosing), { choices: [{ recordId: 'tides', fieldId: 'opens', take: 'source' }], design: 'source' }, 'and it isn’t sent any more');
  assert.equal(movedOn(b, less, own.lost), '');
  const { design: _, ...plain } = b, drawn = stillStands(plain, c, b); assert.deepEqual([drawn.lost, drawn.choosing.design], [0, null]);
  // A line that is still there with other values is news, and so is one that went when a stage moved.
  assert.equal(stillStands({ ...b, choose: [{ ...both, target: 'corrected' }] }, c, b).lost, 1); assert.equal(stillStands({ ...less, to: side('production', 'Production', 12) }, c, b).lost, 1);
  assert.equal(stillStands(b, c, b).choosing, c);
});

test('two stages are compared again when either moves, and only now and then without anything to go by', () => {
  const b = between(), still: [number, number] = [4, 11];
  assert.deepEqual([compareAgain(b, false, 60_000, still), compareAgain(b, false, 0, [5, 11]), compareAgain(b, false, 0, [4, 12]), compareAgain(b, false, 0, [4, -1]), compareAgain(b, false, 60_000, null)], [false, true, true, true, false]);
  for (const [was, failed] of [[undefined, true], [b, true], [null, false]] as const) assert.deepEqual([4000, 14_999, 15_000].map(waited => compareAgain(was, failed, waited, null)), [false, false, true]);
});

test('why no copy can be made is said for the first thing in the way, and otherwise what the button does', () => {
  const says = (b: Between, c = NOTHING, agreed = true) => reasonOf(b, c, agreed), chosen = choose(between(), NOTHING, both, 'target');
  assert.deepEqual(says(between()), { able: false, words: 'Choose one more first.' });
  assert.deepEqual(says(between({ choose: [both, line('room')] })).words, 'Choose 2 more first.');
  assert.deepEqual(says(between({ wrong: ['No.'] }), chosen), { able: false, words: 'No copy can be made of this as it stands. Why is written at the foot.' });
  assert.equal(says(between({ removes: [{ path: '/a', label: 'A' }] }), chosen, false).able, false);
  assert.deepEqual(says(between(), chosen), { able: true, words: 'This makes a fixed copy built on p-11, with 1 change. Nothing is published.' });
  assert.deepEqual(says(between({ choose: [], kept: [], exact: true })), { able: true, words: 'This makes a fixed copy of exactly what Test site serves. Nothing is published.' });
  assert.deepEqual(says(between({ choose: [], goes: [], nothing: true })), { able: false, words: 'Nothing would change on Production.' });
  assert.equal(says(between({ nothing: true })).words, 'Choose one more first.', 'until that is known, nobody can say that nothing changes');
});

test('what is lost has to be agreed to as it is, and is named', () => {
  const room = { fieldId: 'room', recordId: 'tides', recordTitle: 'Tides' }, page = { path: '/exhibitions/banks', label: 'Banks' }, name = (id: string) => id[0]!.toUpperCase() + id.slice(1), words = (more: Partial<Between>) => agreement(between(more), NOTHING, name);
  assert.equal(loses(between(), NOTHING), '');
  const one = loses(between({ drops: [room], removes: [page] }), NOTHING);
  assert.equal(loses(between({ drops: [{ ...room, recordId: 'banks' }, room], removes: [{ ...page, label: 'Banks and beds' }] }), NOTHING), one, 'the same fields and pages, found in other entries');
  assert.notEqual(loses(between({ drops: [room], removes: [page, { path: '/b', label: 'B' }] }), NOTHING), one); assert.notEqual(loses(between({ drops: [room] }), NOTHING), one);
  assert.deepEqual(dropped(between({ drops: [room, { ...room, recordId: 'banks' }] })), ['room']);
  assert.equal(words({ removes: [page] }), 'Take this page off Production'); assert.equal(words({ removes: [page, { path: '/b', label: 'B' }] }), 'Take these 2 pages off Production');
  assert.equal(words({ drops: [room] }), 'Let Room stop showing on Production'); assert.equal(words({ drops: [room], removes: [page] }), 'Let Room stop showing, and take this page off Production');
  assert.equal(words({ drops: ['a', 'b', 'c', 'd'].map(fieldId => ({ ...room, fieldId })) }), 'Let A, B and 2 more stop showing on Production');
  assert.equal(words({}), '');
});

test('a page that only moves is said to move, for as long as the copy takes its new address', () => {
  const move = (path: string, source: string | null, take: BringLine['take'] = 'source') => line('page_path', { recordId: path, recordTitle: path, source, target: path, take }), name = () => 'Room', visit = move('/visit', '/visit-us'), gone = { path: '/news', label: 'News' }, old = { path: '/visit', label: 'Visit' };
  const b = between({ goes: [visit, move('/about', '/quarry'), move('/news', null)], removes: [old] }), says = (removes: Between['removes'], c = NOTHING, drops: Between['drops'] = []) => agreement({ ...b, removes, drops }, c, name);
  assert.deepEqual(['/visit', '/news', '/nowhere'].map(path => movesTo(b, NOTHING, path)), ['/visit-us', null, null], 'one that loses its address goes');
  const left = choose(b, NOTHING, visit, 'target'); assert.equal(movesTo(b, left, '/visit'), null); assert.notEqual(loses(b, left), loses(b, NOTHING), 'which is something else to agree to');
  assert.equal(says([old]), 'Let the old address stop working on Production'); assert.equal(says([old, { path: '/about', label: 'About' }]), 'Let 2 old addresses stop working on Production');
  assert.equal(says([old, gone]), 'Let 2 addresses stop working on Production'); assert.equal(says([gone]), 'Take this page off Production');
  assert.equal(says([old], NOTHING, [{ fieldId: 'room', recordId: 'tides', recordTitle: 'Tides' }]), 'Let Room stop showing, and let the old address stop working on Production');
});

test('where both come from is only what the server told, and a move is said once with what became of the choices', () => {
  assert.equal(common(between()), 'Both come from p-10.'); assert.equal(common(between({ base: ['p-10', 't-2'] })), 'Both come from p-10 and t-2.');
  assert.equal(common(between({ base: [] })), 'They have nothing in common yet.'); assert.equal(common(between({ base: [null] })), '', 'a release of a stage they may not see'); assert.equal(common(between({ base: [null, 'p-9'] })), 'Both come from p-9.');
  const was = between(), later = between({ to: side('production', 'Production', 12) });
  assert.equal(movedOn(was, between(), 0), '');
  assert.equal(movedOn(was, later, 0), 'Production went from p-11 to p-12 while you were looking, so they were compared again. What you chose still stands.');
  assert.equal(movedOn(was, { ...later, from: side('test', 'Test site', 5) }, 1), 'Test site went from t-4 to t-5, and Production went from p-11 to p-12 while you were looking, so they were compared again. One choice was about something else than what is there now. Choose again.');
  assert.match(movedOn(was, between(), 2), /^Something changed while you were looking\. 2 choices were/);
});

test('a page whose address is made from what is in it moves when that changes', () => {
  const draws: DrawnCollection[] = [{ id: 'maker', label: 'Maker', plural: 'Makers', path: '/makers', fields: [] }, { id: 'loan', label: 'Loan', plural: 'Loans', fields: [] }], from = '/makers/iris-calloway';
  const row = (was: string | null, next: string | null, more: Partial<Moved> = {}): Moved => ({ recordId: 'e-1', drawn: 'maker-name', fieldId: 'maker-name', was, next, ...more });
  assert.equal(movesAway(draws, from, [row('Iris Calloway', 'Iris Galloway')]), '/makers/iris-galloway');
  assert.equal(movesAway(draws, from, [row('Iris Calloway', '東京')]), '/makers/e-1', 'a name that no address can be made of leaves the ID');
  for (const [why, rows, of] of [['it goes', [row('Iris Calloway', null)]], ['the same address', [row('Iris Calloway', 'IRIS CALLOWAY')]], ['another page', [row('Oona Bly', 'Oona Blyth')]], ['no code asks for it', [row('Iris Calloway', 'Iris Galloway')], []], ['it has no pages', [row('Iris Calloway', 'Iris Galloway')], draws.slice(1)]] as [string, Moved[], DrawnCollection[]?][]) assert.equal(movesAway(of ?? draws, from, rows), null, why);
  // From a field of its own. What was published in its name isn’t among the changes, and may have been read.
  const own = [{ ...draws[0]!, address: 'slug' }], slug = row('iris', 'calloway', { fieldId: 'slug' });
  assert.equal(movesAway(own, '/makers/iris', [slug]), '/makers/calloway');
  assert.equal(movesAway(own, '/makers/iris', [{ ...slug, next: null }]), null, 'its address is made from its name then, and that isn’t known');
  assert.equal(movesAway(own, '/makers/iris', [{ ...slug, next: null }], { 'e-1': { 'maker-name': 'Iris Calloway' } }), from);
  // And in what one stage gets from another, with the words for it.
  const name = line('maker-name', { recordId: 'e-1', recordTitle: 'Iris Calloway', drawn: 'maker-name', source: 'Iris Galloway', target: 'Iris Calloway', take: 'source' }), b = between({ goes: [name], removes: [{ path: from, label: 'Iris Calloway' }] });
  assert.equal(movesTo(b, NOTHING, from, draws), '/makers/iris-galloway'); assert.equal(movesTo(b, NOTHING, from), null);
  assert.equal(agreement(b, NOTHING, String, draws), 'Let the old address stop working on Production'); assert.equal(agreement(b, NOTHING, String), 'Take this page off Production');
  assert.notEqual(loses(b, NOTHING, draws), loses(b, NOTHING), 'a page that goes is another question');
  assert.equal(movesTo(b, choose(b, NOTHING, name, 'target'), from, draws), null, 'turned round, it stays');
});
