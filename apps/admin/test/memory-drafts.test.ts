import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { Body, Draft } from '../src/contracts.ts';

const start: Body = { opens: '2027-02-05', summary: 'Pencil on card.', credit: null };
const drafts = () => new MemoryDrafts({ tides: start });
const read = async (db: MemoryDrafts, actor = 'jo') => { const r = await db.as(actor).read('tides'); assert.equal(r.status, 'ok'); return (r as { draft: Draft }).draft; };
let n = 0;
const save = (db: MemoryDrafts, body: Body, baseRevision = 0, operationId = `op${++n}`) => db.as('jo').save({ draftId: 'tides', operationId, baseRevision, body });

test('a read lists the fields that can’t be saved, and leaves hidden ones out', async () => {
  const db = drafts();
  assert.deepEqual((await read(db)).readOnly, []);
  db.limits.set('jo', { hidden: ['summary'], locked: ['opens', 'summary'] });
  const seen = await read(db);
  assert.deepEqual(seen.body, { opens: '2027-02-05', credit: null });
  assert.deepEqual(seen.readOnly, ['opens'], 'never names a field outside the body');
  assert.equal(seen.revision, 0, 'access moves without the revision');
  assert.deepEqual((await read(db, 'ana')).body, start, 'limits belong to one person');
  db.access = 'read';
  assert.deepEqual((await read(db)).readOnly?.sort(), ['credit', 'opens']);
});

test('who changed a hidden field isn’t said either', async () => {
  const db = drafts();
  await db.as('ana').save({ draftId: 'tides', operationId: 'a', baseRevision: 0, body: { ...start, summary: 'Ink.' } });
  db.limits.set('jo', { hidden: ['summary'] });
  assert.deepEqual((await read(db)).changedBy, {});
});

test('a save keeps what the sender can’t see, and is refused for a field they can’t change', async () => {
  const db = drafts();
  db.limits.set('jo', { hidden: ['summary'], locked: ['opens'] });
  assert.equal((await save(db, { opens: '2027-02-05', credit: 'Jo', summary: 'x' })).status, 'denied', 'names a hidden field');
  assert.equal((await save(db, { opens: '2027-02-12', credit: 'Jo' })).status, 'denied', 'changes a locked one');
  assert.equal((await save(db, { credit: 'Jo' })).status, 'stale', 'leaves out one they can see');
  assert.equal(db.current('tides').revision, 0, 'nothing was stored');
  assert.deepEqual(await save(db, { opens: '2027-02-05', credit: 'Jo' }, 0, 'kept'), { status: 'saved', revision: 1 });
  assert.deepEqual(db.current('tides').body, { opens: '2027-02-05', summary: 'Pencil on card.', credit: 'Jo' });
  assert.deepEqual(await save(db, { opens: '2027-02-05', credit: 'Jo' }, 0, 'kept'), { status: 'saved', revision: 1 }, 'an exact retry');
  db.limits.set('jo', { locked: ['credit'] });
  assert.equal((await save(db, { opens: '2027-02-05', credit: 'Jo' }, 0, 'kept')).status, 'denied', 'a retry is checked against today’s access');
});
