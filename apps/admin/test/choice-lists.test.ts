import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChoiceLists, choiceNote, withChoices, withFields, withNames } from '../src/choice-lists.ts';
import { showValue } from '../src/values.ts';
import type { Choice, ChoicesResult, Field, RecordSchema } from '../src/index.ts';

const src = 'data:image/svg+xml,x';
const sea: Choice = { value: 'sea', label: 'sea.svg', src }, bank: Choice = { value: 'bank', label: 'bank.svg', src };
const schema: RecordSchema = { label: 'Exhibition', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'cover', label: 'Cover image', type: 'image', options: [{ value: 'built-in', label: 'built-in.svg', src }] }] };
const cover = schema.fields[1]!, artist = { id: 'artist', label: 'Artist', type: 'choice' as const, options: [] };
/** Each read waits to be answered by hand. */
function book(fields: Field[] = [cover]) {
  const asks: { field: string; ok(r: ChoicesResult): void; no(e: Error): void }[] = [];
  const lists = new ChoiceLists({ fields, gateway: { read: field => new Promise((ok, no) => asks.push({ field, ok, no })) } });
  const settle = () => new Promise(r => setImmediate(r));
  return { lists, asks, now: () => lists.get().cover!, say: async (n: number, r: ChoicesResult | Error) => { if (r instanceof Error) asks[n]!.no(r); else asks[n]!.ok(r); await settle(); } };
}
const ok = (...choices: Choice[]): ChoicesResult => ({ status: 'ok', choices });

test('a list is unread, then what the server said', async () => {
  const b = book(); void b.lists.read();
  assert.deepEqual(b.now(), { phase: 'reading', choices: [] });
  await b.say(0, ok(sea, bank));
  assert.deepEqual(b.now(), { phase: 'ready', choices: [sea, bank] });
});

test('a slower, older answer never replaces a newer one', async () => {
  const b = book(); void b.lists.read(); void b.lists.read();
  await b.say(1, ok(sea)); await b.say(0, ok(sea, bank));
  assert.deepEqual(b.now().choices, [sea]);
});

test('a failed read keeps the last list and says so, and a denial removes it', async () => {
  const b = book(); void b.lists.read(); await b.say(0, ok(sea));
  void b.lists.read(); assert.equal(b.now().phase, 'ready', 'reading again doesn’t blank the list');
  await b.say(1, new Error('offline')); assert.deepEqual(b.now(), { phase: 'failed', choices: [sea] });
  void b.lists.read(); await b.say(2, { status: 'denied' }); assert.deepEqual(b.now(), { phase: 'denied', choices: [] });
  void b.lists.read(); await b.say(3, new Error('offline')); assert.deepEqual(b.now(), { phase: 'failed', choices: [] });
});

test('images without a picture are not a list we can use', async () => {
  const b = book(); void b.lists.read(); await b.say(0, ok({ value: 'sea', label: 'sea.svg' }));
  assert.equal(b.now().phase, 'failed');
});

test('the bytes of a picture are asked for once a draft names it, and one that doesn’t come is asked for again', async () => {
  const bare = (value: string): Choice => ({ value, label: `${value}.svg` }), asked: string[] = []; let up = true;
  const lists = new ChoiceLists({ fields: [cover], gateway: { read: async () => ok(bare('sea'), bare('bank'), bare('dune')), picture: async id => { asked.push(id); if (!up) throw new Error('offline'); return id === 'dune' ? null : src; } } });
  const settle = () => new Promise(r => setImmediate(r)), now = () => lists.get().cover!.choices.map(c => [c.value, c.src]), states: string[] = [];
  lists.subscribe(() => states.push(JSON.stringify(now())));
  lists.see('cover', 'sea'); await lists.read();
  assert.deepEqual([asked, now()], [['sea'], [['sea', src], ['bank', undefined], ['dune', undefined]]]); assert.equal(states.length, 1, 'the one on screen comes with the list');
  up = false; lists.see('cover', 'bank'); await settle(); assert.deepEqual(now()[1], ['bank', undefined]); assert.equal(lists.get().cover!.phase, 'ready');
  up = true; lists.recover(); await settle(); assert.deepEqual(now()[1], ['bank', src]);
  lists.see('cover', 'bank'); lists.see('cover', 'sea'); await lists.read(); assert.deepEqual([asked, now()[1]], [['sea', 'bank', 'bank'], ['bank', src]], 'and never twice once it is here');
  lists.see('cover', 'dune'); await settle(); assert.deepEqual(now().map(c => c[0]), ['sea', 'bank'], 'one they may not see can’t be chosen');
  const before = asked.length; lists.recover(); lists.recover(); await settle(); assert.equal(asked.length, before);
});

test('a list that is read again while a picture is on its way still gets it', async () => {
  let send = (_: string) => {}; const coming = new Promise<string>(ok => { send = ok; }), settle = () => new Promise(r => setImmediate(r)); let asked = 0;
  const lists = new ChoiceLists({ fields: [cover], gateway: { read: async () => ok({ value: 'sea', label: 'sea.svg' }), picture: () => { asked++; return coming; } } });
  lists.see('cover', 'sea'); const first = lists.read(), second = lists.read(); await settle(); assert.equal(lists.get().cover!.phase, 'reading');
  send(src); await Promise.all([first, second]);
  assert.deepEqual([lists.get().cover, asked], [{ phase: 'ready', choices: [{ value: 'sea', label: 'sea.svg', src }] }, 1]);
});

test('a value the list doesn’t have is looked for once', async () => {
  const b = book(); void b.lists.read();
  b.lists.see('cover', 'new'); assert.equal(b.asks.length, 1, 'the first list is still on its way');
  await b.say(0, ok(sea));
  b.lists.see('cover', 'sea'); b.lists.see('cover', null); assert.equal(b.asks.length, 1);
  b.lists.see('cover', 'new'); b.lists.see('cover', 'new'); assert.equal(b.asks.length, 2);
  await b.say(1, ok(sea)); b.lists.see('cover', 'new'); assert.equal(b.asks.length, 2);
});

test('an unchanged answer tells nobody, and a closed one changes nothing', async () => {
  const b = book(); void b.lists.read(); await b.say(0, ok(sea));
  let told = 0; b.lists.subscribe(() => { told++; });
  void b.lists.read(); await b.say(1, ok({ ...sea })); assert.equal(told, 0);
  void b.lists.read(); b.lists.close(); await b.say(2, ok(bank)); assert.deepEqual(b.now().choices, [sea]);
  void b.lists.read(); assert.equal(b.asks.length, 3);
});

test('the schema offers the server’s list, and its own only when the server has none', () => {
  const options = (phase: 'ready' | 'unlisted' | 'denied' | 'failed' | 'reading', choices: Choice[] = []) => { const f = withChoices(schema, { cover: { phase, choices } }).fields[1]!; return f.type === 'image' ? f.options.map(o => o.value) : null; };
  assert.deepEqual(options('ready', [sea]), ['sea']);
  assert.deepEqual(options('unlisted'), ['built-in']);
  for (const phase of ['ready', 'denied', 'failed', 'reading'] as const) assert.deepEqual(options(phase), [], phase);
});

test('each field’s list stands alone, and only a failed one is asked for again', async () => {
  const b = book([cover, artist]); void b.lists.read();
  assert.deepEqual(b.asks.map(a => a.field), ['cover', 'artist']);
  await b.say(1, ok({ value: 'alex', label: 'Alex' })); assert.equal(b.now().phase, 'reading');
  await b.say(0, new Error('offline'));
  assert.deepEqual([b.now().phase, b.lists.get().artist!.phase], ['failed', 'ready']);
  b.lists.recover(); assert.deepEqual(b.asks.slice(2).map(a => a.field), ['cover']);
});

test('each state is named, and an unavailable value is never explained as one thing or the other', () => {
  const say = (phase: any, choices: Choice[], value: string | null, locked = false) => choiceNote({ phase, choices }, value, locked);
  assert.equal(say('ready', [sea], 'sea'), null);
  assert.equal(say('ready', [sea], null), null);
  assert.match(say('ready', [sea], 'gone')!.text, /isn’t available to you\. It may have been removed/);
  assert.match(say('ready', [sea], 'gone')!.text, /stays until you choose another/);
  assert.doesNotMatch(say('ready', [sea], 'gone', true)!.text, /choose another/);
  assert.match(say('ready', [], null)!.text, /nothing to choose from/);
  assert.equal(say('failed', [], 'sea')!.retry, true);
  assert.match(say('failed', [sea], 'sea')!.text, /out of date/);
  assert.deepEqual(say('failed', [], 'sea', true), { text: 'Can’t show what was chosen here now. The server didn’t answer.', retry: true });
  assert.equal(say('failed', [sea], 'sea', true), null);
  assert.match(say('denied', [], 'sea')!.text, /can’t choose/);
  assert.match(say('unlisted', [], 'sea')!.text, /built-in examples.*doesn’t check/);
  assert.equal(say('denied', [], 'sea', true), null, 'someone who can’t change the field isn’t told about its list');
});

test('only a failed list is asked for again by itself', async () => {
  const b = book(); void b.lists.read(); b.lists.recover(); assert.equal(b.asks.length, 1);
  await b.say(0, new Error('offline')); b.lists.recover(); assert.equal(b.asks.length, 2);
  b.lists.recover(); assert.equal(b.asks.length, 2, 'one at a time');
  await b.say(1, ok(sea)); b.lists.recover(); assert.equal(b.asks.length, 2);
});

test('asking is finished only when the newest question is, so nobody is told there was no answer while one is on its way', async () => {
  const { lists, asks, say, now } = book();
  let first = false; void lists.read('cover').then(() => { first = true; });
  let second = false; void lists.read('cover').then(() => { second = true; });
  await say(0, new Error('offline')); assert.deepEqual([asks.length, first, second], [2, false, false]);
  await say(1, ok(sea)); assert.deepEqual([first, second, now().phase], [true, true, 'ready']);
  let third = false; void lists.read('cover').then(() => { third = true; });
  lists.close(); await say(2, ok(sea)); assert.equal(third, true, 'and a closed list leaves nobody waiting');
});

test('names that came with a comparison go before the schema’s own, and into nothing but lists', () => {
  const own: RecordSchema = { label: 'Page', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'artist', label: 'Artist', type: 'choice', options: [{ value: 'a', label: 'Old' }, { value: 'b', label: 'Bo' }] }] };
  assert.equal(withNames(own, undefined), own);
  const { fields: [title, artist] } = withNames(own, { artist: { a: 'Ada', c: 'Cy' }, title: { x: 'no' } });
  assert.deepEqual(title, own.fields[0]);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(v => showValue(artist!, v)), ['Ada', 'Bo', 'Cy', 'A choice we can’t show']);
});

test('fields that came with a comparison go before the schema’s own, and keep its lists', () => {
  assert.deepEqual(withFields(schema), schema);
  const { fields } = withFields(schema, [{ id: 'credit', label: 'Credit', type: 'text' }, { id: 'cover', label: 'Picture', type: 'image', options: [] }]);
  assert.deepEqual(fields, [schema.fields[0], { ...cover, label: 'Picture' }, { id: 'credit', label: 'Credit', type: 'text' }]);
});

test('a field added while the draft is open gets a list, and only names are read again and again', async () => {
  const b = book(); void b.lists.read(); await b.say(0, ok(sea));
  b.lists.know([cover, artist]); b.lists.know([cover, artist]);
  assert.deepEqual(b.asks.map(a => a.field), ['cover', 'artist'], 'asked about once, and the cover not again');
  assert.deepEqual([b.lists.get().artist, b.now().phase], [{ phase: 'reading', choices: [] }, 'ready']);
  void b.lists.readNames(); assert.equal(b.asks.length, 2, 'a question is still out');
  await b.say(1, ok({ value: 'iris', label: 'Iris Calloway' }));
  void b.lists.readNames(); await b.say(2, ok({ value: 'iris', label: 'Iris Galloway' }));
  assert.deepEqual([b.asks.map(a => a.field), b.lists.get().artist!.choices[0]!.label], [['cover', 'artist', 'artist'], 'Iris Galloway']);
  void b.lists.read('artist'); await b.say(3, { status: 'unlisted' }); void b.lists.readNames(); assert.equal(b.asks.length, 4, 'there is no list to read');
});
