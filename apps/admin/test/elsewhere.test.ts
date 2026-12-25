import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Body, SessionState } from '../src/index.ts';
import { Elsewhere, tellOthers, type Channel } from '../connected/elsewhere.ts';

/** Tabs of one browser: each hears the others and never itself. */
function browser() {
  const all = new Map<string, Set<Channel>>();
  return (name: string): Channel => {
    const on = all.get(name) ?? new Set(); all.set(name, on);
    const c: Channel = { onmessage: null, close: () => { on.delete(c); }, postMessage: m => { for (const o of [...on]) if (o !== c) o.onmessage?.({ data: structuredClone(m) }); } };
    on.add(c);
    return c;
  };
}
function editing(body: Body, more: Partial<SessionState> = {}) {
  let state = { phase: 'saved', body, revision: 3, unsaved: [], ...more } as unknown as SessionState, tell = () => {};
  return { get: () => state, subscribe: (l: () => void) => { tell = l; return () => { tell = () => {}; }; }, now(next: Partial<SessionState>) { state = { ...state, ...next }; tell(); } };
}
const content = { entries: { tides: { collection: 'work', revision: 3, body: { title: 'Tides', room: 'North' } }, banks: { collection: 'work', revision: 1, body: { title: 'Banks' } } } };
const titleIn = (e: Elsewhere, over = content) => e.over(over).entries.tides.body.title;

test('a letter typed in one tab is in the other at once, and what is saved stays while it is on its way', () => {
  const open = browser(), jo = editing({ title: 'Tides', room: 'North' }), done = tellOthers('jo', 'tides', jo, open);
  let told = 0; const other = new Elsewhere('jo', () => { told++; }, open);
  assert.equal(told, 1, 'it asks when it opens, however long the other tab has been there'); assert.equal(other.over(content), content, 'nothing differs, so nothing is made anew');
  jo.now({ body: { title: 'Tide', room: 'North' }, unsaved: ['title'] }); assert.equal(titleIn(other), 'Tide'); assert.equal(other.over(content).entries.banks, content.entries.banks);
  // Saved there, and this tab hasn’t read it yet.
  jo.now({ revision: 4, unsaved: [] }); assert.equal(titleIn(other), 'Tide'); assert.equal(other.ahead(content), true);
  const read = structuredClone(content); Object.assign(read.entries.tides, { revision: 4, body: { title: 'Tide', room: 'North' } });
  assert.equal(other.ahead(read), false); assert.equal(other.over(read), read);
  // A colleague saved after that. What the first tab has on its screen is old by now.
  Object.assign(read.entries.tides, { revision: 5, body: { title: 'High tide', room: 'South' } }); assert.equal(titleIn(other, read), 'High tide');
  jo.now({ body: { title: 'Tide', room: 'East' }, unsaved: ['room'] }); assert.deepEqual(other.over(read).entries.tides.body, { title: 'High tide', room: 'East' }, 'only what isn’t saved yet goes over it');
  done(); assert.equal(other.over(read), read, 'and it goes with the tab');
});

test('a field that this tab wasn’t given stays out, whatever another tab says', () => {
  const open = browser(), jo = editing({ title: 'Tides', fee: '400' }, { revision: 9, unsaved: ['fee', 'title'] }); tellOthers('jo', 'tides', jo, open); tellOthers('jo', 'secret', editing({ title: 'Hidden' }), open);
  const other = new Elsewhere('jo', () => {}, open), { entries } = other.over(content);
  assert.deepEqual(Object.keys(entries), ['tides', 'banks']); assert.deepEqual(entries.tides.body, { title: 'Tides', room: 'North' });
  assert.equal(new Elsewhere('kit', () => assert.fail('told of someone else’s'), open).over(content), content);
});

test('a tab that went without a word is forgotten once it has been asked twice', () => {
  const open = browser(), jo = editing({ title: 'Never saved', room: 'North' }, { unsaved: ['title'] }), kept = editing({ title: 'Banks, again' }, { unsaved: ['title'], revision: 1 });
  tellOthers('jo', 'banks', kept, open); let lost: Channel | undefined;
  tellOthers('jo', 'tides', jo, name => lost = open(name));
  const other = new Elsewhere('jo', () => {}, open); lost!.close();
  other.ask(); assert.equal(titleIn(other), 'Never saved'); other.ask(); assert.equal(titleIn(other), 'Tides'); assert.equal(other.over(content).entries.banks.body.title, 'Banks, again');
});

test('of two tabs with one entry, the one that changed last is shown', () => {
  const open = browser(), a = editing({ title: 'A' }, { unsaved: ['title'] }), b = editing({ title: 'B' }, { unsaved: ['title'] }); tellOthers('jo', 'tides', a, open); tellOthers('jo', 'tides', b, open);
  const other = new Elsewhere('jo', () => {}, open);
  a.now({ body: { title: 'A2' } }); assert.equal(titleIn(other), 'A2'); other.ask(); assert.equal(titleIn(other), 'A2', 'answering again isn’t a change'); b.now({ body: { title: 'B2' } }); assert.equal(titleIn(other), 'B2');
});

test('nothing is told of a draft that isn’t open or was taken away, and anything odd is ignored', () => {
  const open = browser(), jo = editing({}, { phase: 'loading' }), heard: unknown[] = [], spy = open('wiblet:screen:jo'); spy.onmessage = e => heard.push(Object.keys(e.data as object)[0]);
  tellOthers('jo', 'tides', jo, open); jo.now({ phase: 'waiting', body: { title: 'X' }, unsaved: ['title'] }); jo.now({ phase: 'denied', body: {} }); jo.now({ phase: 'denied' });
  assert.deepEqual(heard, ['on', 'gone']);
  const other = new Elsewhere('jo', () => assert.fail('told of nothing'), open);
  for (const odd of [null, 'on', { on: null }, { on: { from: 'x', entry: 'tides', revision: '4', body: {}, unsaved: [] } }, { on: { from: 'x', entry: 'tides', revision: 4, body: [], unsaved: [] } }, { gone: 'nobody' }]) spy.postMessage(odd);
  assert.equal(other.over(content), content);
  const none = new Elsewhere('jo', () => {}, () => null); none.ask(); assert.equal(none.over(content), content); none.close(); tellOthers('jo', 'tides', jo, () => null)();
});
