import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { Body, DraftGateway, RecoveryStore, SaveRequest, SaveResult } from '../src/contracts.ts';
import { DraftSession } from '../src/draft-session.ts';

const start = { opens: '2027-02-05', closes: '2027-04-04', summary: 'Pencil on card.', cover: 'a.svg' };
const drafts = () => new MemoryDrafts({ tides: start });

function memoryStore(): RecoveryStore & { value: string | null } {
  return { value: null, load() { return this.value; }, store(_, v) { this.value = v; }, clear() { this.value = null; } };
}
/** Timers are collected and run by the test, so nothing here waits or races. */
function open(gateway: DraftGateway, recovery?: RecoveryStore) {
  const timers = new Set<() => void>();
  let n = 0;
  const prefix = Math.random().toString(36).slice(2);
  const session = new DraftSession({
    draftId: 'tides', gateway, ...(recovery ? { recovery } : {}),
    newId: () => `${prefix}-${++n}`,
    schedule: run => { timers.add(run); return () => timers.delete(run); },
  });
  const settle = () => new Promise<void>(r => setImmediate(r));
  const tick = async () => { const due = [...timers]; timers.clear(); due.forEach(run => run()); await settle(); };
  return { session, tick, settle, timers };
}
async function opened(gateway: DraftGateway, recovery?: RecoveryStore) {
  const o = open(gateway, recovery);
  await o.session.open();
  return o;
}
/** Holds each save until the test answers it. */
function held(server: DraftGateway) {
  const calls: { request: SaveRequest; reply(): Promise<void>; lose(): void }[] = [];
  const gateway: DraftGateway = {
    read: id => server.read(id),
    save: request => new Promise<SaveResult>((resolve, reject) => calls.push({
      request,
      reply: async () => resolve(await server.save(request)),
      lose: () => reject(new Error('Reply lost')),
    })),
  };
  return { gateway, calls };
}

test('an edit is unsaved until the server acknowledges it', async () => {
  const db = drafts();
  const { session, tick } = await opened(db.as('jo'));
  assert.equal(session.get().phase, 'saved');
  session.edit('opens', '2027-02-12');
  assert.equal(session.get().phase, 'waiting');
  assert.equal(session.get().body.opens, '2027-02-12');
  assert.deepEqual(session.get().unsaved, ['opens']);
  assert.equal(db.current('tides').revision, 0);
  await tick();
  assert.equal(session.get().phase, 'saved');
  assert.equal(session.get().revision, 1);
  assert.deepEqual(session.get().unsaved, []);
});

test('typing during a save is kept and sent next', async () => {
  const db = drafts();
  const h = held(db.as('jo'));
  const { session, tick, settle } = await opened(h.gateway);
  session.edit('opens', '2027-02-12');
  await tick();
  session.edit('opens', '2027-02-13');
  session.edit('summary', 'Ink on card.');
  assert.equal(session.get().phase, 'saving');
  await h.calls[0]!.reply(); await settle();
  assert.equal(session.get().body.opens, '2027-02-13');
  assert.deepEqual(session.get().unsaved.sort(), ['opens', 'summary']);
  assert.notEqual(session.get().phase, 'saved');
  await tick();
  assert.equal(h.calls[1]!.request.baseRevision, 1);
  await h.calls[1]!.reply(); await settle();
  assert.equal(session.get().phase, 'saved');
  assert.deepEqual(db.current('tides').body, { ...start, opens: '2027-02-13', summary: 'Ink on card.' });
});

test('a lost reply repeats the same operation and stores the edit once', async () => {
  const db = drafts();
  const { session, tick } = await opened(db.as('jo'));
  db.failNext('lose-reply');
  session.edit('opens', '2027-02-12');
  await tick();
  assert.equal(session.get().phase, 'unconfirmed');
  session.edit('closes', '2027-04-11');
  assert.equal(session.get().phase, 'unconfirmed');
  await tick();
  await tick();
  assert.equal(session.get().phase, 'saved');
  assert.deepEqual(db.edits.get('tides')!.map(e => e.body.closes), ['2027-04-04', '2027-04-11']);
});

test('offline work is kept and sent by an explicit retry', async () => {
  const db = drafts();
  const { session, tick, settle } = await opened(db.as('jo'));
  db.offline = true;
  session.edit('opens', '2027-02-12');
  await tick(); await tick();
  assert.equal(session.get().phase, 'unconfirmed');
  assert.equal(session.get().body.opens, '2027-02-12');
  db.offline = false;
  session.retry(); await settle();
  assert.equal(session.get().phase, 'saved');
  assert.equal(db.edits.get('tides')!.length, 1);
});

test('another person’s change to a different field is merged, not overwritten', async () => {
  const db = drafts();
  const jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  ana.session.edit('summary', 'Ink on card.'); await ana.tick();
  jo.session.edit('opens', '2027-02-12'); await jo.tick(); await jo.tick();
  assert.equal(jo.session.get().phase, 'saved');
  assert.deepEqual(db.current('tides').body, { ...start, opens: '2027-02-12', summary: 'Ink on card.' });
  assert.equal(jo.session.get().body.summary, 'Ink on card.');
});

test('two values for one field stop for a choice and nothing is overwritten', async () => {
  const db = drafts();
  const jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  ana.session.edit('opens', '2027-02-19'); await ana.tick();
  jo.session.edit('opens', '2027-02-12');
  jo.session.edit('closes', '2027-04-11'); await jo.tick(); await jo.tick();
  const s = jo.session.get();
  assert.equal(s.phase, 'conflict');
  assert.deepEqual(s.conflicts.opens, { mine: '2027-02-12', theirs: '2027-02-19', by: 'ana' });
  assert.equal(db.current('tides').body.opens, '2027-02-19');
  assert.equal(db.current('tides').body.closes, '2027-04-11', 'other fields still save');
  jo.session.resolve('opens', 'mine'); await jo.tick();
  assert.equal(db.current('tides').body.opens, '2027-02-12');
  assert.equal(jo.session.get().phase, 'saved');
});

test('choosing the other person’s value writes nothing new', async () => {
  const db = drafts();
  const jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  ana.session.edit('opens', '2027-02-19'); await ana.tick();
  jo.session.edit('opens', '2027-02-12'); await jo.tick(); await jo.tick();
  jo.session.resolve('opens', 'theirs'); await jo.tick();
  assert.equal(jo.session.get().phase, 'saved');
  assert.equal(jo.session.get().body.opens, '2027-02-19');
  assert.equal(db.edits.get('tides')!.length, 1);
});

test('a conflict that moves again shows the newest value', async () => {
  const db = drafts();
  const jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  ana.session.edit('opens', '2027-02-19'); await ana.tick();
  jo.session.edit('opens', '2027-02-12'); await jo.tick();
  ana.session.edit('opens', '2027-02-26'); await ana.tick();
  await jo.session.refresh();
  assert.equal(jo.session.get().conflicts.opens?.theirs, '2027-02-26');
  jo.session.resolve('opens', 'mine'); await jo.tick();
  assert.equal(db.current('tides').body.opens, '2027-02-12');
});

test('refresh brings in other people’s work without touching unsaved edits', async () => {
  const db = drafts();
  const jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  jo.session.edit('opens', '2027-02-12');
  ana.session.edit('cover', 'b.svg'); await ana.tick();
  await jo.session.refresh();
  assert.equal(jo.session.get().body.cover, 'b.svg');
  assert.equal(jo.session.get().body.opens, '2027-02-12');
  assert.deepEqual(jo.session.get().unsaved, ['opens']);
});

test('a refused value stays on screen with the reason, and a new value clears it', async () => {
  const db = drafts();
  db.validate = b => (b.opens === '2027-05-01' ? { opens: 'Opens after it closes.' } : null);
  const { session, tick, timers } = await opened(db.as('jo'));
  session.edit('opens', '2027-05-01'); await tick();
  assert.equal(session.get().phase, 'rejected');
  assert.equal(session.get().issues.opens, 'Opens after it closes.');
  assert.equal(session.get().body.opens, '2027-05-01');
  assert.equal(timers.size, 0, 'does not hammer the server with a value it refused');
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'saved');
  assert.deepEqual(session.get().issues, {});
});

test('losing write access keeps the unsent value to copy but stops sending', async () => {
  const db = drafts();
  const { session, tick, timers } = await opened(db.as('jo'));
  db.access = 'read';
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'read-only');
  assert.equal(session.get().body.opens, '2027-02-12');
  session.edit('closes', '2027-04-11');
  assert.equal(session.get().body.closes, '2027-04-04');
  assert.equal(timers.size, 0);
});

test('losing read access removes the draft from the screen and the device', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session, tick } = await opened(db.as('jo'), store);
  db.access = 'none';
  session.edit('opens', '2027-02-12');
  assert.match(store.value!, /2027-02-12/);
  await tick();
  assert.equal(session.get().phase, 'denied');
  assert.deepEqual(session.get().body, {});
  assert.equal(store.value, null);
});

test('reopening after a lost reply reconciles by the original operation', async () => {
  const db = drafts();
  const store = memoryStore();
  const first = await opened(db.as('jo'), store);
  db.failNext('lose-reply');
  first.session.edit('opens', '2027-02-12'); await first.tick();
  first.session.edit('summary', 'Ink on card.');
  first.session.close();
  const ana = await opened(db.as('ana'));
  ana.session.edit('cover', 'b.svg'); await ana.tick();

  const again = await opened(db.as('jo'), store);
  await again.settle(); await again.tick(); await again.tick();
  assert.equal(again.session.get().phase, 'saved');
  assert.deepEqual(db.current('tides').body, { ...start, opens: '2027-02-12', summary: 'Ink on card.', cover: 'b.svg' });
  assert.equal(db.edits.get('tides')!.length, 3);
  assert.equal(store.value, null);
});

test('reopening without access discloses nothing that was kept', async () => {
  const db = drafts();
  const store = memoryStore();
  const first = await opened(db.as('jo'), store);
  first.session.edit('opens', '2027-02-12');
  first.session.close();
  db.access = 'none';
  const again = await opened(db.as('jo'), store);
  assert.equal(again.session.get().phase, 'denied');
  assert.deepEqual(again.session.get().body, {});
  assert.equal(store.value, null);
});

test('damaged recovery data is never sent, and the person is told', async () => {
  for (const damaged of ['{"local":', '{"base":{"revision":0,"body":{}},"local":{},"inflight":null,"conflicts":3}']) {
    const db = drafts();
    const store = memoryStore();
    store.value = damaged;
    const { session } = await opened(db.as('jo'), store);
    assert.equal(session.get().phase, 'saved');
    assert.deepEqual(session.get().body, start as Body);
    assert.equal(session.get().lostCopy, true);
    session.dismissLostCopy();
    assert.equal(session.get().lostCopy, false);
  }
});

test('a first load that fails can be retried', async () => {
  const db = drafts();
  db.failNext('offline');
  const { session, settle } = await opened(db.as('jo'));
  assert.equal(session.get().phase, 'unavailable');
  session.retry(); await settle();
  assert.equal(session.get().phase, 'saved');
});

test('half-typed text counts as unsaved', async () => {
  const { session } = await opened(drafts().as('jo'));
  session.hold('opens', '12 f');
  assert.equal(session.get().phase, 'waiting');
  assert.deepEqual(session.get().unsaved, ['opens']);
  assert.equal(session.get().typed.opens, '12 f');
  session.hold('opens', null);
  assert.equal(session.get().phase, 'saved');
});

test('a server that always answers stale is retried with a pause, not in a loop', async () => {
  const db = drafts();
  let saves = 0;
  const server = db.as('jo');
  const { session, tick, settle } = await opened({ read: server.read, save: async () => (saves++, { status: 'stale' }) });
  session.edit('opens', '2027-02-12'); await tick(); await settle();
  assert.equal(saves, 1);
  assert.equal(session.get().body.opens, '2027-02-12');
  assert.notEqual(session.get().phase, 'saved');
});

test('a regained permission lets the person send what they kept', async () => {
  const db = drafts();
  const { session, tick, settle } = await opened(db.as('jo'));
  db.access = 'read';
  session.edit('opens', '2027-02-12'); await tick();
  db.access = 'write';
  session.retry(); await settle();
  assert.equal(session.get().phase, 'saved');
  assert.equal(db.current('tides').body.opens, '2027-02-12');
});

test('an open choice survives closing and reopening', async () => {
  const db = drafts();
  const store = memoryStore();
  const jo = await opened(db.as('jo'), store), ana = await opened(db.as('ana'));
  ana.session.edit('opens', '2027-02-19'); await ana.tick();
  jo.session.edit('opens', '2027-02-12'); jo.session.edit('closes', '2027-04-11');
  await jo.tick(); await jo.tick();
  assert.equal(jo.session.get().phase, 'conflict');
  jo.session.close();
  const again = await opened(db.as('jo'), store);
  await again.tick(); await again.tick();
  assert.deepEqual(again.session.get().conflicts.opens, { mine: '2027-02-12', theirs: '2027-02-19', by: 'ana' });
  assert.equal(again.session.get().phase, 'conflict');
  assert.equal(db.current('tides').body.opens, '2027-02-19');
});

test('a late save reply cannot bring back a draft after access is lost', async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const { session, tick, settle } = await opened(h.gateway, store);
  session.edit('opens', '2027-02-12');
  db.access = 'none';
  const refreshing = session.refresh();
  await tick();
  await refreshing;
  assert.equal(session.get().phase, 'denied');
  db.access = 'write';
  await h.calls[0]!.reply(); await settle();
  assert.equal(session.get().phase, 'denied');
  assert.deepEqual(session.get().saved, {});
  assert.equal(store.value, null);
});

test('a late read cannot bring back a draft after access is lost', async () => {
  const db = drafts();
  const server = db.as('jo');
  const reads: (() => void)[] = [];
  let hold = false;
  const { session, tick } = await opened({
    save: r => server.save(r),
    read: async id => { const r = await server.read(id); if (hold) { hold = false; await new Promise<void>(go => reads.push(go)); } return r; },
  });
  await db.as('ana').save({ draftId: 'tides', operationId: 'a', baseRevision: 0, body: { ...start, summary: 'New.' } });
  hold = true;
  const refreshing = session.refresh();
  await new Promise(r => setImmediate(r));
  db.access = 'none';
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'denied');
  reads[0]!(); await refreshing;
  assert.deepEqual(session.get().body, {});
});

test('says so when the copy on this device could not be removed', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session, tick } = await opened(db.as('jo'), store);
  session.edit('opens', '2027-02-12');
  db.access = 'none';
  store.clear = () => { throw new Error('Blocked'); };
  await tick();
  assert.equal(session.get().phase, 'denied');
  assert.equal(session.get().uncleared, false, 'overwriting the copy is enough');
  assert.equal(store.value, '');
  store.store = () => { throw new Error('Blocked'); };
  session.forget();
  assert.equal(session.get().uncleared, true);
});

test('opening twice does not discard an edit', async () => {
  const db = drafts();
  const { session } = await opened(db.as('jo'));
  session.edit('opens', '2027-02-12');
  await session.open();
  assert.equal(session.get().body.opens, '2027-02-12');
});

test('half-typed text comes back after leaving, but is never sent or shown without access', async () => {
  const db = drafts();
  const store = memoryStore();
  const first = await opened(db.as('jo'), store);
  first.session.hold('opens', '31 feb');
  first.session.close();
  const again = await opened(db.as('jo'), store);
  assert.deepEqual(again.session.get().typed, { opens: '31 feb' });
  assert.equal(again.session.get().phase, 'waiting');
  await again.tick();
  assert.equal(db.edits.get('tides')!.length, 0);
  again.session.close();
  db.access = 'none';
  const denied = await opened(db.as('jo'), store);
  assert.deepEqual(denied.session.get().typed, {});
  assert.equal(store.value, null);
});

/** Counts what leaves, because the stand-in would refuse a repeat anyway and hide it. */
function counting(server: DraftGateway) {
  const sent: SaveRequest[] = [];
  const gateway = { read: server.read, save: (r: SaveRequest) => { sent.push(r); return server.save(r); } };
  return { gateway, sent };
}

test('a refused save is not repeated by itself when the read after it gets no answer', async () => {
  const db = drafts();
  const { gateway, sent } = counting(db.as('jo'));
  let down = false;
  const { session, tick, settle, timers } = await opened({ save: async r => { const a = await gateway.save(r); down = true; return a; }, read: async id => { if (down) throw new Error('No connection'); return gateway.read(id); } });
  db.access = 'read';
  session.edit('opens', '2027-02-12'); await tick(); await settle();
  assert.equal(timers.size, 0);
  assert.equal(session.get().phase, 'read-only');
  assert.equal(session.get().body.opens, '2027-02-12', 'still there to copy');
  await tick();
  assert.equal(sent.length, 1);
  down = false; db.access = 'write';
  session.retry(); await settle();
  assert.equal(sent.length, 2, 'the person chose to');
  assert.notEqual(sent[1]!.operationId, sent[0]!.operationId, 'so it is a new request');
  assert.equal(db.current('tides').body.opens, '2027-02-12');
});

test('a refused save is not sent by reopening the draft', async () => {
  const db = drafts();
  const store = memoryStore();
  const first = await opened(db.as('jo'), store);
  db.access = 'read';
  first.session.edit('opens', '2027-02-12'); await first.tick();
  first.session.close();
  db.access = 'write';
  const { gateway, sent } = counting(db.as('jo'));
  const again = await opened(gateway, store);
  await again.tick();
  assert.equal(sent.length, 0);
  assert.equal(again.session.get().body.opens, '2027-02-12');
  again.session.retry(); await again.settle();
  assert.equal(sent.length, 1);
  assert.equal(again.session.get().phase, 'saved');
});
