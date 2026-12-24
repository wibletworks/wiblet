import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { DraftGateway, RecoveryStore, SaveResult } from '../src/contracts.ts';
import { DraftSession } from '../src/draft-session.ts';

const start = { opens: '2027-02-05', closes: '2027-04-04', artist: 'alex', title: 'Tides', summary: 'Pencil on card.' };
const drafts = () => new MemoryDrafts({ tides: start });
const memoryStore = (): RecoveryStore & { value: string | null } => ({ value: null, load() { return this.value; }, store(_, v) { this.value = v; }, clear() { this.value = null; } });
async function person(gateway: DraftGateway, recovery: RecoveryStore = memoryStore()) {
  const timers = new Set<() => void>(), prefix = Math.random().toString(36).slice(2);
  let n = 0;
  const session = new DraftSession({ draftId: 'tides', gateway, recovery, merges: ['summary'], newId: () => `${prefix}-${++n}`, schedule: run => { timers.add(run); return () => timers.delete(run); } });
  const settle = () => new Promise<void>(r => setImmediate(r));
  const tick = async () => { const due = [...timers]; timers.clear(); due.forEach(run => run()); await settle(); };
  await session.open();
  /** Come to a field, change it, leave, and wait for the save. */
  const change = async (f: string, ...values: string[]) => { for (const v of values) { session.edit(f, v); await tick(); } session.leave(f); };
  return { session, tick, settle, change, now: () => session.get() };
}
const values = (db: MemoryDrafts, f: string) => db.edits.get('tides')!.map(e => [e.actor, e.body[f]]);

test('a saved change can be undone by writing the value before it as a new edit', async () => {
  const db = drafts(), jo = await person(db.as('Jo'));
  assert.deepEqual(jo.now().undo, {});
  jo.session.edit('opens', '2027-02-12'); assert.deepEqual(jo.now().undo, {}, 'not before it is saved');
  await jo.tick(); assert.deepEqual(jo.now().undo, { opens: { was: '2027-02-05', changed: false } });
  jo.session.undo('opens'); assert.deepEqual([jo.now().phase, jo.now().body.opens, jo.now().undo], ['waiting', '2027-02-05', {}]);
  await jo.tick();
  assert.deepEqual(values(db, 'opens'), [['Jo', '2027-02-12'], ['Jo', '2027-02-05']]); assert.equal(new Set(db.edits.get('tides')!.map(e => e.operationId)).size, 2);
  assert.deepEqual([jo.now().phase, jo.now().undo], ['saved', {}], 'an undo isn’t offered to be undone');
});

test('changes made in one visit to a field are undone together, and a later visit by itself', async () => {
  const db = drafts(), jo = await person(db.as('Jo'));
  await jo.change('title', 'Tides a', 'Tides and', 'Tides and banks');
  assert.equal(jo.now().undo.title!.was, 'Tides');
  await jo.change('title', 'Banks'); assert.equal(jo.now().undo.title!.was, 'Tides and banks');
  // Left before the save was sent, it still belongs to that visit.
  jo.session.edit('opens', '2027-02-12'); await jo.tick(); jo.session.edit('opens', '2027-02-13'); jo.session.leave('opens'); await jo.tick();
  assert.equal(jo.now().undo.opens!.was, '2027-02-05');
  await jo.change('closes', '2027-04-05', '2027-04-04'); assert.equal(jo.now().undo.closes, undefined, 'back where it was, there is nothing to undo');
});

test('a value someone else has changed since is kept, and undoing asks instead', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  await jo.change('opens', '2027-02-12'); await kit.session.refresh(); await kit.change('opens', '2027-02-19'); await jo.session.refresh();
  assert.deepEqual(jo.now().undo, { opens: { was: '2027-02-05', changed: true, by: 'Kit' } });
  jo.session.undo('opens'); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().conflicts], ['conflict', { opens: { mine: '2027-02-05', theirs: '2027-02-19', by: 'Kit', undo: true } }]);
  assert.equal(db.edits.get('tides')!.length, 2, 'nothing was written');
  jo.session.resolve('opens', 'theirs'); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().undo, db.edits.get('tides')!.length], ['saved', {}, 2]);
});

test('a newer value this page hasn’t heard of stops the undo when it arrives', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  await jo.change('opens', '2027-02-12'); await kit.session.refresh(); await kit.change('opens', '2027-02-19');
  jo.session.undo('opens'); await jo.tick();
  assert.deepEqual(jo.now().conflicts, { opens: { mine: '2027-02-05', theirs: '2027-02-19', by: 'Kit', undo: true } }); assert.equal(db.current('tides').body.opens, '2027-02-19');
  jo.session.resolve('opens', 'mine'); await jo.tick();
  assert.deepEqual([db.current('tides').body.opens, jo.now().undo], ['2027-02-05', {}]);
});

test('someone else’s change to another field doesn’t stop an undo, or get undone', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  await jo.change('opens', '2027-02-12'); await kit.session.refresh(); await kit.change('closes', '2027-04-11');
  jo.session.undo('opens'); await jo.tick(); await jo.tick();
  assert.deepEqual(db.current('tides').body, { ...start, closes: '2027-04-11' }); assert.equal(jo.now().phase, 'saved');
});

test('only the person’s own changes are offered, and never a text that merges', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  await kit.change('opens', '2027-02-19'); await jo.session.refresh(); await jo.change('summary', 'Ink on card.');
  assert.deepEqual(jo.now().undo, {}); jo.session.undo('opens'); jo.session.undo('summary'); assert.equal(jo.now().phase, 'saved');
});

test('nothing is offered while a save of that field has no answer, and it is right once that is settled', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  await jo.change('opens', '2027-02-12');
  db.failNext('lose-reply'); jo.session.edit('opens', '2027-02-13'); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().undo], ['unconfirmed', {}]); jo.session.undo('opens'); assert.equal(jo.now().body.opens, '2027-02-13');
  await kit.session.refresh(); await kit.change('opens', '2027-02-19');
  await jo.tick(); assert.equal(jo.now().undo.opens!.was, '2027-02-12');
  await jo.session.refresh(); assert.deepEqual(jo.now().undo.opens, { was: '2027-02-12', changed: true, by: 'Kit' });
});

test('an undo whose answer is lost is repeated as the same edit', async () => {
  const db = drafts(), jo = await person(db.as('Jo'));
  await jo.change('opens', '2027-02-12'); db.failNext('lose-reply'); jo.session.undo('opens'); await jo.tick(); assert.equal(jo.now().phase, 'unconfirmed');
  await jo.tick(); assert.deepEqual([jo.now().phase, values(db, 'opens'), jo.now().undo], ['saved', [['Jo', '2027-02-12'], ['Jo', '2027-02-05']], {}]);
});

test('a field that is locked, hidden or half typed offers none, and none comes back with access or after opening again', async () => {
  const db = drafts(), store = memoryStore(), jo = await person(db.as('Jo'), store);
  await jo.change('opens', '2027-02-12'); await jo.change('artist', 'sam');
  jo.session.hold('opens', '13 f'); assert.deepEqual(Object.keys(jo.now().undo), ['artist']); jo.session.hold('opens', null); assert.deepEqual(Object.keys(jo.now().undo), ['opens', 'artist']);
  for (const limit of [{ locked: ['artist'] }, { hidden: ['opens'] }]) { db.limits.set('Jo', limit); await jo.session.refresh(); db.limits.clear(); await jo.session.refresh(); }
  assert.deepEqual(jo.now().undo, {}); jo.session.undo('opens'); assert.equal(jo.now().phase, 'saved');
  await jo.change('opens', '2027-02-13'); jo.session.close();
  assert.deepEqual((await person(db.as('Jo'), store)).now().undo, {});
  const lost = await person(db.as('Jo')); await lost.change('closes', '2027-04-11'); db.access = 'none'; await lost.session.refresh(); assert.deepEqual([lost.now().phase, lost.now().undo], ['denied', {}]);
});

test('an undo the server refuses writes nothing and can be left', async () => {
  const db = drafts(), jo = await person(db.as('Jo')); let taken = false;
  db.validate = b => taken && b.artist === 'alex' ? { artist: 'This isn’t available to you.' } : null;
  await jo.change('artist', 'sam'); taken = true; jo.session.undo('artist'); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().issues, db.current('tides').body.artist], ['rejected', { artist: 'This isn’t available to you.' }, 'sam']);
  jo.session.edit('artist', 'sam'); assert.deepEqual([jo.now().phase, jo.now().body.artist, jo.now().undo], ['saved', 'sam', {}]);
});

test('an edit made on a value that was replaced before anyone saw both keeps the two and asks', async () => {
  const db = drafts(), store = memoryStore(), jo = await person(db.as('Jo'), store), kit = await person(db.as('Kit'));
  await kit.change('title', 'Low tides'); await jo.session.refresh(); assert.equal(jo.now().body.title, 'Low tides');
  jo.session.clash('title', 'Tides!');
  assert.deepEqual([jo.now().phase, jo.now().body.title, jo.now().conflicts.title], ['conflict', 'Tides!', { mine: 'Tides!', theirs: 'Low tides', by: 'Kit' }]);
  await jo.tick(); assert.deepEqual(values(db, 'title'), [['Kit', 'Low tides']], 'nothing is sent until someone chooses');
  const again = await person(db.as('Jo'), store); assert.equal(again.now().conflicts.title?.mine, 'Tides!', 'and it is still asked after a reload');
  again.session.resolve('title', 'mine'); await again.tick(); assert.deepEqual(values(db, 'title').at(-1), ['Jo', 'Tides!']);
  again.session.clash('title', 'Tides!'); assert.equal(again.now().phase, 'saved', 'the same words are no question');
  db.limits.set('Jo', { locked: ['title'] }); await again.session.refresh(); again.session.clash('title', 'Mine'); assert.deepEqual([again.now().body.title, again.now().conflicts], ['Tides!', {}]);
});
