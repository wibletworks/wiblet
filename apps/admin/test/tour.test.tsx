import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Place } from '../connected/release-connection.ts';
import { HelpScreen } from '../connected/tour/help.tsx';
import { keptIn, progress as begin, type Kept, type Known } from '../connected/tour/progress.ts';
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
  assert.deepEqual(of(around({ ...off, owns: true, settings: ['#/installation'], published: true })), ['home #/home', 'content #/pages', 'media #/media', 'help #/help'], 'someone took them out of every stage, so it is on already');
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

/** Each ends with its test, also one that fails, because it asks again for as long as it is there. */
const begun: ReturnType<typeof begin>[] = [], progress = (...of: Parameters<typeof begin>) => { const line = begin(...of); begun.push(line); return line; };
afterEach(() => { for (const line of begun.splice(0)) line.end(); });

/** What the server does: a press is taken only if it was made on what is stored now, and the answer is what is stored after it. */
type Row = Kept & { mark: string };
function server(tour: Kept | null = null) {
  let there: Row | null = tour && { ...tour, mark: 'before' }; const posts: Row[] = [];
  const keep = ({ after, ...row }: Row & { after: string | null }) => { if (there?.mark !== row.mark && (there?.mark ?? null) === after) { there = row; posts.push(row); } return { tour: there }; };
  return { posts, is: () => there && { state: there.state, step: there.step }, ask: async (_: string, body?: unknown) => body === undefined ? { tour: there } : keep(body as Row & { after: string | null }) };
}
const pause = (ms = 0) => new Promise(r => setTimeout(r, ms)), going = (step: Kept['step']): Kept => ({ state: 'going', step }), DONE: Kept = { state: 'done', step: null };
/** Something that is held until it is let go. */
const gate = () => { let open = () => {}; const shut = new Promise<void>(ok => { open = ok; }); return { open: () => open(), shut }; };

test('what was done shows at once, the newest wins, and it is sent again by itself after no answer', async () => {
  const s = server(); let fails = 0, hold: Promise<void> | undefined; const line = progress(async (path, body) => { await hold; if (body !== undefined && fails > 0) { fails--; throw new Error('no answer'); } return s.ask(path, body); }, 20);
  await line.read(); assert.equal(line.get(), null);
  const g = gate(); hold = g.shut; line.set(going('home')); line.set(going('content')); line.set(going('media')); assert.deepEqual(line.get(), going('media')); g.open(); hold = undefined; await pause(5); assert.deepEqual(s.posts.map(p => p.step), ['home', 'media'], 'one wish');
  fails = 1; line.set({ state: 'left', step: 'media' }); await pause(5); assert.deepEqual([line.get(), s.is()], [{ state: 'left', step: 'media' }, going('media')]); await pause(60); assert.deepEqual(s.is(), { state: 'left', step: 'media' }, 'without coming back to the window');
  fails = 1; line.set(going('changes')); await pause(5); await line.again(); assert.deepEqual(s.is(), going('changes'), 'on coming back'); const n = s.posts.length; await line.again(); await pause(60); assert.equal(s.posts.length, n); line.end();
});

test('whatever a tab still has to send, it never undoes what another one did', async () => {
  // Its first look failed, or is on its way. Nobody can begin then, and once the server says how far they are that is what counts.
  let away = true; const one = server(), a = progress(async (path, body) => { if (away) throw new Error('no answer'); return one.ask(path, body); }, 20); await a.read(); assert.equal(a.get(), 'unknown'); a.set(going('home')); assert.equal(a.get(), 'unknown');
  const b = progress(one.ask, 20); await b.read(); b.set(DONE); await pause(5); away = false; await pause(80); assert.deepEqual([one.is(), a.get()], [DONE, DONE], 'it asked again by itself'); a.set(going('home')); await pause(5); assert.deepEqual(one.is(), going('home'), 'taking it again, on purpose'); a.end(); b.end();
  const two = server(), g = gate(), c = progress(async (path, body) => { await g.shut; return two.ask(path, body); }, 20), look = c.read(), d = progress(two.ask, 20); c.set(going('home')); await d.read(); d.set(DONE); await pause(5); g.open(); await look; await pause(60); assert.deepEqual([two.is(), c.get()], [DONE, DONE]); c.end(); d.end();
  // It knew how far they were. Its press is on its way, or waits to be sent again, when the other one finishes.
  for (const lost of [false, true]) {
    const s = server(), way = gate(); let first = lost; const e = progress(async (path, body) => { if (body !== undefined) { if (first) { first = false; throw new Error('no answer'); } await way.shut; } return s.ask(path, body); }, 20), f = progress(s.ask, 20);
    await e.read(); await f.read(); e.set(going('home')); await pause(lost ? 40 : 2); f.set(DONE); await pause(2); way.open(); await pause(60); assert.deepEqual([s.is(), e.get(), f.get()], [DONE, DONE, DONE], lost ? 'sent again' : 'on its way'); e.end(); f.end();
  }
  // Another tab that came back to the same place has still been on.
  const s = server(going('media')), way = gate(), e = progress(async (path, body) => { if (body !== undefined) await way.shut; return s.ask(path, body); }, 20), f = progress(s.ask, 20); await e.read(); await f.read(); e.set(going('home')); f.set(DONE); f.set(going('media')); await pause(5); way.open(); await pause(30); assert.deepEqual([s.is(), e.get()], [going('media'), going('media')]); e.end(); f.end();
});

test('its own earlier press, of which the answer was lost, is no other tab', async () => {
  const s = server(); let calls = 0; const line = progress(async (path, body) => { if (body === undefined) return s.ask(path); calls++; if (calls === 1) { await s.ask(path, body); throw new Error('the answer was lost'); } if (calls === 2) throw new Error('it never arrived'); return s.ask(path, body); }, 20);
  await line.read(); line.set(going('content')); await pause(2); line.set(DONE); await pause(100); assert.deepEqual([s.is(), line.get()], [DONE, DONE], 'the last press wins'); line.end();
  // The same press again, which the server had the first time.
  const t = server(); let once = true; const same = progress(async (path, body) => { const said = await t.ask(path, body); if (body !== undefined && once) { once = false; throw new Error('the answer was lost'); } return said; }, 20); await same.read(); same.set(going('home')); await pause(60); assert.deepEqual([t.is(), same.get(), t.posts.length], [going('home'), going('home'), 1]); same.end();
});

test('an answer that can’t be read is no answer: it asks again by itself, and nothing goes from the screen', async () => {
  for (const odd of [{}, null, 'x', { tour: 7 }, { tour: { state: 'later', step: null, mark: 'a' } }]) {
    const s = server(); let bad = true, asked = 0; const line = progress(async (path, body) => { asked++; return bad ? odd : s.ask(path, body); }, 20);
    await line.read(); assert.equal(line.get(), 'unknown'); await pause(150); assert.ok(asked > 2 && asked < 8, `asked ${asked} times, ever less often`); bad = false; await pause(250); assert.equal(line.get(), null, JSON.stringify(odd)); const n = asked; await pause(80); assert.equal(asked, n, 'and then no more'); line.end();
  }
  // In the middle of it, on coming back to the window.
  const newer = { tour: { state: 'later', step: null, mark: 'a' } }; for (const odd of [{}, 'x', { tour: 7 }, newer]) { const s = server(going('media')); let bad = false; const line = progress(async (path, body) => bad ? odd : s.ask(path, body), 20); await line.read(); bad = true; await line.again(); assert.deepEqual(line.get(), going('media'), JSON.stringify(odd)); bad = false; line.set(going('help')); await pause(5); assert.deepEqual(s.is(), going('help')); line.end(); }
  // After a press, too: it stays what this person did, and is sent until there is an answer that can be read.
  const s = server(going('media')); let bad = false; const line = progress(async (path, body) => bad ? newer : s.ask(path, body), 20); await line.read(); bad = true; line.set(going('help')); await pause(100); assert.deepEqual(line.get(), going('help')); bad = false; await pause(200); assert.deepEqual([s.is(), line.get()], [going('help'), going('help')]); line.end();
});

test('an answer that was overtaken says nothing', async () => {
  // It was on its way when someone pressed.
  const s = server(); let g = gate(), slow = false; const late = progress(async (path, body) => { const said = await s.ask(path, body); if (body === undefined && slow) await g.shut; return said; }, 60_000); await late.read(); slow = true; const reading = late.read(); late.set(going('home')); await pause(2); g.open(); await reading; assert.deepEqual(late.get(), going('home')); late.end();
  // Two looks, of which the first answers last: another tab finished in between.
  const answers: ((v: unknown) => void)[] = [], two = progress(() => new Promise(ok => { answers.push(ok); }), 60_000), older = two.read(), newer = two.read();
  answers[1]!({ tour: { ...DONE, mark: 'b' } }); await newer; answers[0]!({ tour: null }); await older; assert.deepEqual(two.get(), DONE); two.end();
  // One that was overtaken only by a look that failed still counts.
  let asked = 0; const lost = progress(async () => { if (++asked === 2) throw new Error('no answer'); await pause(5); return { tour: null }; }, 60_000); await Promise.all([lost.read(), lost.read()]); assert.equal(lost.get(), null); lost.end();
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
  assert.match(renderToStaticMarkup(<HelpScreen tour={tour(null)} steps={steps} />), /href="\/docs" target="_blank" rel="noopener noreferrer"/);
  assert.match(help(null), /Five short steps .* Start the tour A page to practise on .* Open it/); assert.match(help({ state: 'left', step: null }), /Start the tour/);
  assert.match(help({ state: 'left', step: 'media' }), /You left at step 3 of 5, Media\. Carry on Start again/); assert.match(help({ state: 'done', step: null }), /Take it again/); assert.match(help({ state: 'going', step: 'help' }), /You are at step 5 of 5\. Start again/);
  assert.match(help('unknown'), /Wiblet hasn’t said how far you are with it\. It asks again by itself\. Start the tour/); for (const early of ['unknown', undefined] as const) assert.match(renderToStaticMarkup(<HelpScreen tour={tour(early)} steps={steps} />), /aria-disabled="true">Start the tour/); assert.match(renderToStaticMarkup(<HelpScreen tour={tour(null)} steps={steps} />), /aria-disabled="false">Start the tour/); assert.match(help({ state: 'going', step: 'help' }, steps.slice(-2)), /It goes on once you can use more of this site again\.$/); assert.match(help(null, steps.slice(-2)), /It begins once you can use more of this site\.$/);
  const none = help(null, [], 'It begins once a site is in.'); assert.match(none, /It begins once a site is in\.$/); assert.doesNotMatch(none, /Start|practise/);
});
