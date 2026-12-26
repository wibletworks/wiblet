import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Place } from '../connected/release-connection.ts';
import { HelpScreen } from '../connected/tour/help.tsx';
import { keptIn, progress, type Kept, type Known } from '../connected/tour/progress.ts';
import { goOn, stepsFor, type Around, type List } from '../connected/tour/steps.ts';
import { TourPanel } from '../connected/tour/tour.tsx';

const item = (label: string, href: string) => ({ label, href });
const HOME = item('Home', '#/home'), PAGES = item('Pages', '#/pages'), MEDIA = item('Media', '#/media'), CHANGES = item('Changes', '#/changes'), RELEASES = item('Releases', '#/releases'), WORDS = item('Exhibitions', '#/exhibitions');
const place = (id: string, label: string, may: string[], more: object = {}) => ({ id, label, url: 'http://127.0.0.1:1', may, ...more }) as Place;
const TEST = place('test', 'Test', ['prepare', 'publish'], { private: true }), LIVE = place('production', 'Production', ['prepare']);
const ALL: List = { some: true, adds: true, changes: true }, READS: List = { some: true, adds: false, changes: false };
const around = (more: Partial<Around> & { top?: object[]; content?: object[]; site?: object[] } = {}): Around => {
  const { top = [HOME, CHANGES], content = [PAGES, WORDS, MEDIA], site = [RELEASES], ...rest } = more;
  return { sections: [{ items: top }, { label: 'Content', items: content }, { label: 'Site', items: site }] as Around['sections'], settings: [], places: [TEST, LIVE], lists: { '#/pages': ALL, '#/exhibitions': ALL }, owns: false, ...rest };
};
const of = (a: Around) => stepsFor(a).map(s => `${s.id} ${s.href}`), says = (a: Around, id: string) => stepsFor(a).find(s => s.id === id)?.says ?? '';

test('each step is a place in this person’s own list, and there are five at most', () => {
  assert.deepEqual(of(around()), ['home #/home', 'content #/pages', 'media #/media', 'changes #/changes', 'help #/help']);
  assert.deepEqual(of(around({ top: [HOME], site: [], places: [] })), ['home #/home', 'content #/pages', 'media #/media', 'help #/help'], 'no part in publishing');
  assert.deepEqual(of(around({ top: [HOME], places: [place('test', 'Test', ['approve', 'publish'])] })).at(-2), 'changes #/releases', 'only approves');
  assert.deepEqual(of(around({ top: [HOME], content: [WORDS], site: [], places: [] })), ['home #/home', 'content #/exhibitions', 'help #/help']);
  assert.deepEqual(of(around({ top: [], content: [], site: [], places: [] })), ['help #/help']);
  const all = JSON.stringify(stepsFor(around({ top: [HOME], content: [WORDS], site: [], places: [] }))); assert.doesNotMatch(all, /Media|Changes|Releases|Production|People|agent/i, 'what they don’t have isn’t named');
});

test('an owner whose publishing is off is led to where it is turned on, and nobody else is', () => {
  const off = { top: [HOME], site: [], places: [] };
  assert.equal(of(around({ ...off, owns: true, settings: ['#/installation'] })).at(-2), 'changes #/installation');
  assert.equal(of(around({ ...off, owns: true })).length, 4); assert.equal(of(around({ ...off, settings: ['#/installation'] })).length, 4);
});

test('the words fit what someone may do, and name only the stages they take part in', () => {
  assert.match(says(around(), 'changes'), /not published yet\. You send what is ready, and someone else approves it\. What others send is under Releases\. Visitors see Production\. Test is private, for checking\.$/);
  assert.doesNotMatch(says(around({ places: [LIVE] }), 'changes'), /Releases/, 'someone who only sends');
  assert.match(says(around({ places: [{ ...TEST, alone: true }, LIVE] }), 'changes'), /You publish to Test yourself\. For Production, someone else approves\./, 'approval is set for each stage');
  assert.match(says(around({ places: [{ ...LIVE, alone: true }] }), 'changes'), /publish it yourself\. Visitors see Production\.$/); assert.doesNotMatch(says(around({ places: [LIVE] }), 'changes'), /Test/);
  assert.doesNotMatch(says(around({ places: [place('test', 'Test site', ['prepare'])] }), 'changes'), /Test site|visitors/, 'a single test site, of which nothing special is known');
  assert.match(says(around({ places: [place('dev', 'Development', ['prepare'], { private: true }), TEST, LIVE] }), 'changes'), /Visitors see Production\. Development and Test are private, for checking\.$/); assert.doesNotMatch(says(around({ places: [place('test', 'Test', ['prepare'], { private: false }), LIVE] }), 'changes'), /private/, 'someone opened it');
  const reads = around({ lists: { '#/pages': READS, '#/exhibitions': READS } }); assert.match(says(reads, 'content'), /You can look at everything here\. Others make the changes\./); assert.equal(stepsFor(reads).some(s => s.practice), false); assert.doesNotMatch(says(reads, 'help'), /practise/);
  assert.match(says(around({ owns: true }), 'help'), /People, where you invite others/); assert.doesNotMatch(says(around(), 'help'), /People/);
});

test('it goes to what can be written, and says what is so of the list there', () => {
  const some = (pages: List, words: List) => around({ lists: { '#/pages': pages, '#/exhibitions': words } });
  assert.equal(of(some(READS, ALL))[1], 'content #/exhibitions', 'they can only read the pages'); assert.match(says(some(READS, { some: true, adds: true, changes: false }), 'content'), /^Make a new one, and write it/);
  assert.match(says(some({ some: true, adds: false, changes: 'some' }, READS), 'content'), /If you can’t change it, it says Read only\./);
  assert.match(says(some({ ...ALL, some: false }, { ...ALL, some: false }), 'content'), /^There are none yet\. Make the first/); assert.match(says(some({ ...READS, some: false }, { ...READS, some: false }), 'content'), /^There are none yet\. Once others have made some/);
  assert.equal(of(some({ adds: true, changes: false }, ALL))[1], 'content #/pages', 'not known yet whether there are any');
  assert.equal(of(some({ ...ALL, some: false }, ALL))[1], 'content #/exhibitions');
  const only = around({ lists: { '#/pages': { ...ALL, some: false } }, content: [PAGES, MEDIA] }); assert.match(says(only, 'content'), /only a developer can change them/); assert.equal(stepsFor(only).some(s => s.practice), false);
});

test('someone goes on where they were, or at the next place that they still have', () => {
  const all = stepsFor(around()), few = stepsFor(around({ top: [HOME], content: [WORDS], site: [], places: [] }));
  assert.deepEqual([goOn(all, 'media').id, goOn(few, 'media').id, goOn(few, 'home').id, goOn(all, null).id], ['media', 'help', 'home', 'home']);
});

test('an answer that isn’t understood asks nobody anything', () => {
  assert.equal(keptIn({ tour: null }), null); assert.deepEqual(keptIn({ tour: { state: 'going', step: 'media' } }), { state: 'going', step: 'media' });
  for (const odd of [null, {}, 'x', { tour: 7 }, { tour: { state: 'later' } }]) assert.equal(keptIn(odd), 'unknown');
  assert.deepEqual(keptIn({ tour: { state: 'going', step: 'from-a-newer-one' } }), { state: 'left', step: null });
});

test('what the server hasn’t had is sent again by itself, unless another tab went on meanwhile', async () => {
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), at = (step: Kept['step']): Kept => ({ state: 'going', step });
  let there: Kept | null = null, lost = 0; const posts: Kept[] = [];
  const tab = () => progress(async (_, body) => { if (body === undefined) return { tour: there }; if (lost > 0) { lost--; throw new Error('no answer'); } there = body as Kept; posts.push(there); return {}; }, 20);
  const a = tab(); await a.read(); lost = 1; a.set(at('content')); await wait(60); assert.deepEqual([there, posts.length], [at('content'), 1], 'without coming back to the window');
  const b = tab(); await b.read(); lost = 1; a.set(at('media')); await wait(5); b.set({ state: 'done', step: null }); await wait(60);
  assert.deepEqual([there, a.get(), b.get()], [{ state: 'done', step: null }, { state: 'done', step: null }, { state: 'done', step: null }], 'what the other tab finished stays finished'); a.end(); b.end();
  // The server had the first press and its answer was lost, and the second press never came through. Its own older press is no other tab.
  let calls = 0; there = null; const c = progress(async (_, body) => { if (body === undefined) return { tour: there }; calls++; if (calls === 1) { there = body as Kept; throw new Error('the answer was lost'); } if (calls === 2) throw new Error('it never arrived'); there = body as Kept; return {}; }, 20);
  await c.read(); c.set(at('content')); await wait(2); c.set({ state: 'done', step: null }); await wait(100); assert.deepEqual([there, c.get()], [{ state: 'done', step: null }, { state: 'done', step: null }], 'the last press wins'); c.end();
  // Two looks on coming back, of which the older one answers last.
  const waits: ((v: unknown) => void)[] = [], d = progress((_, body) => body !== undefined ? Promise.reject(new Error('no answer')) : new Promise(ok => { waits.push(ok); }), 60_000);
  const start = d.read(); waits.shift()!({ tour: null }); await start; d.set(at('home')); await wait(2); const [one, more] = [d.again(), d.again()]; waits[1]!({ tour: { state: 'done', step: null } }); await more; waits[0]!({ tour: at('media') }); await one; assert.deepEqual(d.get(), { state: 'done', step: null }); d.end();
});

test('what was done shows at once, the newest wins, and it is sent again after no answer', async () => {
  const sent: unknown[] = []; let fails = false, let_ = () => {}, hold: Promise<void> | null = null;
  const line = progress(async (_, body) => { if (hold) await hold; if (body === undefined) return { tour: sent.at(-1) ?? null }; if (fails) throw new Error('no answer'); sent.push(body); return { status: 'saved' }; });
  await line.read(); assert.equal(line.get(), null);
  hold = new Promise(ok => { let_ = ok; }); const at = (step: Kept['step']): Kept => ({ state: 'going', step });
  line.set(at('home')); line.set(at('content')); line.set(at('media')); assert.deepEqual(line.get(), at('media'));
  let_(); hold = null; await new Promise(r => setTimeout(r)); assert.deepEqual(sent, [at('home'), at('media')], 'one wish');
  fails = true; line.set({ state: 'left', step: 'media' }); await new Promise(r => setTimeout(r)); assert.deepEqual(line.get(), { state: 'left', step: 'media' }); assert.equal(sent.length, 2);
  fails = false; await line.again(); assert.deepEqual(sent.at(-1), { state: 'left', step: 'media' }); await line.again(); assert.equal(sent.length, 3); line.end();
  // An answer that was on its way when someone pressed is older than what they did.
  hold = new Promise(ok => { let_ = ok; }); const late = progress(async (_, body) => { if (body) return {}; await hold; return { tour: null }; }), reading = late.read(); late.set(at('home')); let_(); await reading; assert.deepEqual(late.get(), at('home'));
  // Two looks at the server, of which the first answers last: another tab finished in between.
  const answers: ((v: unknown) => void)[] = [], two = progress(() => new Promise(ok => { answers.push(ok); })), older = two.read(), newer = two.read();
  answers[1]!({ tour: { state: 'done', step: null } }); await newer; answers[0]!({ tour: null }); await older; assert.deepEqual(two.get(), { state: 'done', step: null }, 'an answer that was overtaken says nothing');
  // One that was overtaken only by a look that failed still counts.
  let asked = 0; const lost = progress(async () => { if (++asked === 2) throw new Error('no answer'); await new Promise(r => setTimeout(r, 5)); return { tour: null }; }); await Promise.all([lost.read(), lost.read()]); assert.equal(lost.get(), null);
  const none = progress(async () => { throw new Error('no answer'); }); await none.read(); assert.equal(none.get(), 'unknown');
});

const words = (of: React.ReactElement) => renderToStaticMarkup(of).replace(/<[^>]*data-off.*?<\/div>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tour = (kept: Known) => ({ kept, set() {} });
test('it asks once, only on Home, and only where there is something to show', () => {
  const steps = stepsFor(around()), panel = (kept: Known, at = '#/home', of = steps) => words(<TourPanel tour={tour(kept)} steps={of} at={at} />);
  assert.match(panel(null), /Take a look round\? Five short steps .* Show me round Not now/);
  for (const nothing of [panel(undefined), panel('unknown'), panel({ state: 'left', step: null }), panel({ state: 'left', step: 'media' }), panel({ state: 'done', step: null }), panel(null, '#/pages'), panel(null, '#/home', []), panel({ state: 'going', step: 'media' }, '#/home', []), panel(null, '#/home', steps.slice(-2))]) assert.equal(nothing, '');
  assert.match(panel({ state: 'going', step: 'media' }, '#/anywhere'), /3 of 5 Media/); assert.match(panel({ state: 'going', step: 'help' }), /Finish/); assert.equal(panel({ state: 'going', step: 'media' }, '#/help/practice'), '', 'practising has the screen');
  assert.equal(panel({ state: 'going', step: 'help' }, '#/help', steps.slice(-2)), '', 'it waits while too little is left to show'); assert.match(panel({ state: 'going', step: 'help' }, '#/help', steps.slice(-3)), /3 of 3/);
});

test('Help says where someone is with it, and never offers what isn’t there', () => {
  const steps = stepsFor(around()), help = (kept: Known, of = steps, why?: string) => words(<HelpScreen tour={tour(kept)} steps={of} why={why} />);
  assert.match(help(null), /Five short steps .* Start the tour A page to practise on .* Open it/); assert.match(help({ state: 'left', step: null }), /Start the tour/);
  assert.match(help({ state: 'left', step: 'media' }), /You left at step 3 of 5, Media\. Carry on Start again/); assert.match(help({ state: 'done', step: null }), /Take it again/); assert.match(help({ state: 'going', step: 'help' }), /You are at step 5 of 5\. Start again/);
  assert.match(help('unknown'), /Start the tour/); assert.match(help({ state: 'going', step: 'help' }, steps.slice(-2)), /It goes on once you can use more of this site again\.$/); assert.match(help(null, steps.slice(-2)), /It begins once you can use more of this site\.$/);
  const none = help(null, [], 'It begins once a site is in.'); assert.match(none, /It begins once a site is in\.$/); assert.doesNotMatch(none, /Start|practise/);
});
