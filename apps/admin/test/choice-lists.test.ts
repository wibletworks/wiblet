import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChoiceLists, choiceNote, withChoices } from '../src/choice-lists.ts';
import type { Choice, ChoicesResult, RecordSchema } from '../src/index.ts';

const src = 'data:image/svg+xml,x';
const sea: Choice = { value: 'sea', label: 'sea.svg', src }, bank: Choice = { value: 'bank', label: 'bank.svg', src };
const schema: RecordSchema = { label: 'Exhibition', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'cover', label: 'Cover image', type: 'image', options: [{ value: 'built-in', label: 'built-in.svg', src }] }] };
const cover = schema.fields[1]!, artist = { id: 'artist', label: 'Artist', type: 'choice' as const, options: [] };
/** Each read waits to be answered by hand. */
function book() {
  const asks: { ok(r: ChoicesResult): void; no(e: Error): void }[] = [];
  const lists = new ChoiceLists({ fields: [cover, artist], gateway: { read: () => new Promise((ok, no) => asks.push({ ok, no })) } });
  const settle = () => new Promise(r => setImmediate(r));
  return { lists, asks, now: () => lists.get().cover!, say: async (n: number, r: ChoicesResult | Error) => { if (r instanceof Error) asks[n]!.no(r); else asks[n]!.ok(r); await settle(); } };
}
const ok = (...choices: Choice[]): ChoicesResult => ({ status: 'ok', choices: { cover: choices, artist: [] } });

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
  assert.equal(b.now().phase, 'failed'); assert.equal(b.lists.get().artist!.phase, 'ready', 'the other field’s list is fine');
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

test('a field the answer leaves out offers nothing, and never the built-in examples', async () => {
  const b = book(); void b.lists.read(); await b.say(0, { status: 'ok', choices: { artist: [{ value: 'alex', label: 'Alex' }] } });
  assert.deepEqual(b.now(), { phase: 'denied', choices: [] });
  assert.equal(b.lists.get().artist!.phase, 'ready');
});

test('each state is named, and an unavailable value is never explained as deleted or forbidden', () => {
  const say = (phase: any, choices: Choice[], value: string | null, locked = false) => choiceNote({ phase, choices }, value, locked);
  assert.equal(say('ready', [sea], 'sea'), null);
  assert.equal(say('ready', [sea], null), null);
  assert.match(say('ready', [sea], 'gone')!.text, /isn’t available to you\. It may have been removed/);
  assert.match(say('ready', [sea], 'gone')!.text, /stays until you choose another/);
  assert.doesNotMatch(say('ready', [sea], 'gone', true)!.text, /choose another/);
  assert.match(say('ready', [], null)!.text, /nothing to choose from/);
  assert.equal(say('failed', [], 'sea')!.retry, true);
  assert.match(say('failed', [sea], 'sea')!.text, /out of date/);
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
