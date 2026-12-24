import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { Body, DraftGateway, RecoveryStore, SaveRequest, SaveResult } from '../src/contracts.ts';
import { DraftSession, accessOf, unsureOf } from '../src/draft-session.ts';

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

for (const outcome of ['offline', 'lose-reply'] as const) test(`a save with no answer (${outcome}) says the draft may hold either value, and asking again settles which`, async () => {
  const db = drafts(), store = memoryStore();
  const { session, tick } = await opened(db.as('jo'), store);
  assert.deepEqual(session.get().unsure, {});
  db.failNext(outcome); session.edit('opens', '2027-02-12'); await tick();
  assert.equal(db.edits.get('tides')!.length, outcome === 'offline' ? 0 : 1);
  const s = session.get();
  assert.deepEqual([s.phase, s.revision, s.saved.opens, s.body.opens, s.unsure, s.unsaved], ['unconfirmed', 0, '2027-02-05', '2027-02-12', { opens: '2027-02-12' }, ['opens']], 'the same whichever it was, and only that field');
  await tick();
  assert.deepEqual([session.get().phase, session.get().revision, session.get().saved.opens, session.get().unsure, db.edits.get('tides')!.length], ['saved', 1, '2027-02-12', {}, 1]);
});

test('it stays unknown while asking again, and after closing and reopening', async () => {
  const db = drafts(), store = memoryStore(), h = held(db.as('jo'));
  const { session, tick, settle } = await opened(h.gateway, store);
  session.edit('opens', '2027-02-12'); await tick();
  assert.deepEqual([session.get().phase, session.get().unsure], ['saving', {}], 'a first try is only on its way');
  h.calls[0]!.lose(); await settle(); await tick();
  assert.deepEqual([session.get().phase, session.get().unsure], ['saving', { opens: '2027-02-12' }]);
  session.close();
  const h2 = held(db.as('jo')), again = open(h2.gateway, store); void again.session.open(); await again.settle();
  assert.deepEqual([again.session.get().phase, again.session.get().unsure], ['saving', { opens: '2027-02-12' }]);
  await h2.calls[0]!.reply(); await again.settle();
  assert.deepEqual([again.session.get().phase, again.session.get().unsure, h2.calls[0]!.request.operationId], ['saved', {}, h.calls[0]!.request.operationId]);
});

test('changing a field back after a save with no answer isn’t called saved, and the change back is sent once that is settled', async () => {
  const db = drafts();
  const { session, tick } = await opened(db.as('jo'), memoryStore());
  db.failNext('lose-reply'); session.edit('opens', '2027-02-12'); await tick();
  session.edit('opens', '2027-02-05');
  assert.deepEqual([session.get().unsure, session.get().unsaved], [{ opens: '2027-02-12' }, ['opens']], 'the draft may hold what was sent');
  await tick(); await tick();
  assert.deepEqual([session.get().phase, session.get().unsaved, session.get().unsure], ['saved', [], {}]);
  assert.deepEqual(db.edits.get('tides')!.map(e => e.body.opens), ['2027-02-12', '2027-02-05']);
});

test('an answer that nothing was written settles it, even if the draft can’t be read yet', async () => {
  const db = drafts(), server = db.as('jo'); let cut = false;
  const { session, tick } = await opened({ read: id => cut ? Promise.reject(new Error('No connection')) : server.read(id), save: r => server.save(r) }, memoryStore());
  db.failNext('offline'); session.edit('opens', '2027-02-12'); await tick();
  assert.deepEqual(session.get().unsure, { opens: '2027-02-12' });
  await db.as('ana').save({ draftId: 'tides', operationId: 'ana-1', baseRevision: 0, body: { ...start, summary: 'Ink on card.' } });
  cut = true; await tick();
  assert.deepEqual([session.get().phase, session.get().unsure], ['unconfirmed', {}]);
  cut = false; await tick(); await tick();
  assert.deepEqual([session.get().phase, db.current('tides').body.opens, db.current('tides').body.summary], ['saved', '2027-02-12', 'Ink on card.']);
});

test('refused when asked again, it is still unknown until the draft is read', async () => {
  const db = drafts(), server = db.as('jo'); let cut = false;
  const { session, tick, settle } = await opened({ read: id => cut ? Promise.reject(new Error('No connection')) : server.read(id), save: r => server.save(r) }, memoryStore());
  db.failNext('lose-reply'); session.edit('opens', '2027-02-12'); await tick();
  db.access = 'read'; cut = true; await tick();
  assert.deepEqual([session.get().phase, session.get().unsure], ['read-only', { opens: '2027-02-12' }]);
  cut = false; await session.refresh(); await settle();
  assert.deepEqual([session.get().unsure, session.get().saved.opens, session.get().unsaved], [{}, '2027-02-12', []]);
});

test('a read after a refusal settles a save with no answer, even when the draft hasn’t moved', async () => {
  const db = drafts(), server = db.as('jo'); let denied = false;
  const { session, tick, settle, timers } = await opened({ read: id => server.read(id), save: r => denied ? Promise.resolve({ status: 'denied' }) : server.save(r) }, memoryStore());
  db.failNext('offline'); session.edit('opens', '2027-02-12'); await tick();
  session.edit('opens', '2027-02-05'); denied = true; await tick(); await settle();
  assert.deepEqual([session.get().unsure, session.get().unsaved, session.get().phase, timers.size], [{}, [], 'saved', 0], 'the draft still has the old value, which is what is on screen');
});

test('a draft that is gone leaves no question about a save with no answer', async () => {
  const db = drafts(), server = db.as('jo'); let gone = false;
  const { session, tick } = await opened({ read: id => server.read(id), save: r => gone ? Promise.resolve({ status: 'missing' }) : server.save(r) }, memoryStore());
  db.failNext('offline'); session.edit('opens', '2027-02-12'); await tick(); gone = true; await tick();
  assert.deepEqual([session.get().phase, session.get().unsure, session.get().body.opens], ['missing', {}, '2027-02-12']);
});

test('what was sent is told apart from what was changed or half typed after it', async () => {
  const db = drafts();
  const { session, tick } = await opened(db.as('jo'), memoryStore());
  assert.equal(unsureOf(session.get(), 'opens'), null);
  db.failNext('lose-reply'); session.edit('opens', '2027-02-12'); await tick();
  assert.deepEqual([unsureOf(session.get(), 'opens'), unsureOf(session.get(), 'summary')], ['sent', null]);
  session.hold('opens', '13 f'); assert.equal(unsureOf(session.get(), 'opens'), 'newer');
  session.hold('opens', null); assert.equal(unsureOf(session.get(), 'opens'), 'sent');
  session.edit('opens', '2027-02-13'); assert.equal(unsureOf(session.get(), 'opens'), 'newer');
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

for (const when of ['before it is sent', 'while it is out'] as const) test(`a cover replaced again after mine was chosen, ${when}, asks again and overwrites nothing`, async () => {
  const db = drafts(), ana = await opened(db.as('ana')), { gateway, calls } = held(db.as('jo')), jo = await opened(gateway);
  ana.session.edit('cover', { asset: 'river', alt: 'A river' }); await ana.tick();
  jo.session.edit('cover', { asset: 'red', alt: '' }); await jo.tick(); await calls[0]!.reply(); await jo.settle();
  jo.session.resolve('cover', 'mine');
  const newer = { asset: 'lines', alt: 'Newer lines' };
  if (when === 'while it is out') { await jo.tick(); assert.deepEqual([calls.length, jo.session.get().phase], [2, 'saving']); }
  ana.session.edit('cover', newer); await ana.tick();
  if (when === 'while it is out') { await calls[1]!.reply(); await jo.settle(); } else await jo.session.refresh();
  assert.deepEqual(db.current('tides').body.cover, newer);
  assert.deepEqual([jo.session.get().phase, jo.session.get().conflicts.cover], ['conflict', { mine: { asset: 'red', alt: '' }, theirs: newer, by: 'ana' }]);
  await jo.tick(); assert.equal(calls.length, when === 'while it is out' ? 2 : 1, 'and nothing more is sent');
});

test('a field the site no longer has can’t leave someone with a question nobody can answer', async () => {
  const db = drafts(), jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  jo.session.edit('opens', '2027-02-12'); jo.session.hold('closes', '3 ap');
  ana.session.edit('opens', '2027-02-19'); await ana.tick();
  await jo.tick();
  assert.equal(jo.session.get().conflicts.opens?.theirs, '2027-02-19');
  assert.deepEqual(jo.session.retire(['summary', 'opens', 'closes']), { opens: true, closes: false }, 'and says nothing of a field nobody was in the middle of');
  await jo.tick(); await jo.tick();
  assert.deepEqual([jo.session.get().phase, jo.session.get().typed, jo.session.get().unsaved], ['saved', {}, []]);
  assert.equal(db.current('tides').body.opens, '2027-02-12', 'after theirs, so both are in the history');
  assert.deepEqual(jo.session.retire(['opens', 'closes']), {}, 'once');
});

test('what was refused, or is locked, in a field the site has dropped doesn’t hold back the rest', async () => {
  const db = drafts(), own = db.as('jo'); let locked: string[] = [];
  const jo = await opened({
    read: async id => { const said = await own.read(id); return said.status === 'ok' ? { ...said, draft: { ...said.draft, readOnly: locked } } : said; },
    save: async op => op.body.opens === start.opens ? own.save(op) : { status: 'invalid', issues: { opens: 'There is no such field.' } },
  });
  jo.session.edit('opens', '2027-02-12'); await jo.tick(); assert.equal(jo.session.get().phase, 'rejected');
  assert.deepEqual(jo.session.retire(['opens']), { opens: false });
  jo.session.edit('closes', '2027-04-11'); await jo.tick();
  assert.deepEqual([jo.session.get().phase, db.current('tides').body.closes], ['saved', '2027-04-11']);
  jo.session.edit('cover', 'b.svg'); locked = ['cover']; await jo.session.refresh(); assert.deepEqual([jo.session.get().phase, jo.session.get().unsaved], ['held', ['cover']]);
  assert.deepEqual(jo.session.retire(['cover']), { cover: false }); assert.deepEqual([jo.session.get().phase, jo.session.get().body.cover], ['saved', 'a.svg']);
});

test('what someone writes after an undo that asked is theirs', async () => {
  const db = drafts(), jo = await opened(db.as('jo')), ana = await opened(db.as('ana'));
  jo.session.edit('opens', '2027-02-12'); await jo.tick(); jo.session.leave('opens');
  await ana.session.refresh(); ana.session.edit('opens', '2027-02-19'); await ana.tick(); await jo.session.refresh();
  jo.session.undo('opens'); assert.equal(jo.session.get().conflicts.opens?.undo, true);
  jo.session.edit('opens', '2027-02-26'); assert.deepEqual(jo.session.get().conflicts.opens, { mine: '2027-02-26', theirs: '2027-02-19', by: 'ana' });
  assert.deepEqual(jo.session.retire(['opens']), { opens: true }); await jo.tick();
  assert.equal(db.current('tides').body.opens, '2027-02-26');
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

test('a refusal shows only readable reasons about what was sent', async () => {
  const refusal = async (issues: unknown) => {
    const { session, tick } = await opened({ read: id => drafts().as('jo').read(id), save: async () => ({ status: 'invalid', issues }) as SaveResult });
    session.edit('summary', 'Refused words'); await tick();
    assert.deepEqual([session.get().phase, session.get().body.summary, session.get().unsaved], ['rejected', 'Refused words', ['summary']], JSON.stringify(issues));
    return session.get().issues;
  };
  assert.deepEqual(await refusal({ summary: 'Too long.' }), { summary: 'Too long.' });
  assert.deepEqual(await refusal({ summary: 'Too long.', budget: 'Must be under $4,000.' }), { summary: 'Too long.' }, 'the person can’t see that field, so not its reason either');
  for (const odd of [undefined, null, 'Too long.', ['Too long.'], { summary: { text: 'Too long.' } }, { summary: 4 }, { summary: null }, { summary: '' }, { summary: ' ' }]) assert.deepEqual(await refusal(odd), {}, JSON.stringify(odd));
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

test('a first load that failed is asked again by a refresh, without a word until there is an answer', async () => {
  const db = drafts(), store = memoryStore();
  const first = await opened(db.as('jo'), store);
  first.session.edit('summary', 'Kept from before.'); first.session.close();
  db.offline = true;
  const { session, tick } = await opened(db.as('jo'), store);
  const phases: string[] = []; session.subscribe(() => phases.push(session.get().phase));
  await session.refresh(); await session.refresh();
  assert.deepEqual([session.get().phase, phases], ['unavailable', []], 'nothing to announce again');
  db.offline = false;
  await session.refresh(); await tick();
  assert.equal(session.get().phase, 'saved');
  assert.equal(db.current('tides').body.summary, 'Kept from before.');
  assert.ok(!phases.includes('loading'));
});

test('asking by hand during a quiet read shows that it is asking, and sends no second read', async () => {
  let reads = 0, answer = (_: 'yes' | 'no') => {};
  const server = drafts().as('jo');
  const { session, settle } = open({ save: r => server.save(r), read: id => { reads++; return new Promise((ok, no) => { answer = said => said === 'yes' ? ok(server.read(id)) : no(new Error('offline')); }); } });
  const opening = session.open(); answer('no'); await opening;
  const quiet = session.refresh();
  assert.equal(session.get().phase, 'unavailable');
  session.retry(); void session.refresh();
  assert.deepEqual([session.get().phase, reads], ['loading', 2]);
  answer('no'); await quiet;
  assert.equal(session.get().phase, 'unavailable', 'and says so if there is still no answer');
  const again = session.refresh(); answer('yes'); await again; await settle();
  assert.deepEqual([session.get().phase, reads], ['saved', 3]);
  // Access that went in the meantime is still an end, not something to keep asking about.
  const gone = open({ save: r => server.save(r), read: async () => { reads++; if (reads === 4) throw new Error('offline'); return { status: 'denied' }; } });
  await gone.session.open(); await gone.session.refresh(); await gone.session.refresh();
  assert.deepEqual([gone.session.get().phase, reads], ['denied', 5]);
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

test('finishing what was held asks if someone replaced the value it began from, also after leaving and coming back', async () => {
  const db = drafts(), store = memoryStore(), kit = await opened(db.as('kit'));
  const first = await opened(db.as('jo'), store);
  first.session.hold('cover', 'b.sv'); first.session.hold('cover', 'b.svg');
  kit.session.edit('cover', 'kit.svg'); await kit.tick();
  await first.session.refresh(); first.session.close();
  const jo = await opened(db.as('jo'), store);
  assert.deepEqual([jo.session.get().body.cover, jo.session.get().typed], ['kit.svg', { cover: 'b.svg' }]);
  jo.session.finish('cover', 'b.svg'); await jo.tick();
  assert.deepEqual([jo.session.get().phase, jo.session.get().conflicts.cover!.mine, jo.session.get().conflicts.cover!.theirs, jo.session.get().typed], ['conflict', 'b.svg', 'kit.svg', {}]);
  assert.equal(db.current('tides').body.cover, 'kit.svg', 'nothing of theirs is replaced unasked');
  // Theirs is taken, and a new value begun on it is an ordinary edit.
  jo.session.resolve('cover', 'theirs'); jo.session.hold('cover', 'c'); jo.session.finish('cover', 'c.svg'); await jo.tick();
  assert.deepEqual([db.current('tides').body.cover, jo.session.get().conflicts], ['c.svg', {}]);
  // Going back to what it began from says nothing against theirs.
  jo.session.hold('cover', 'x'); await kit.session.refresh(); kit.session.edit('cover', 'kit.svg'); await kit.tick(); await jo.session.refresh();
  jo.session.finish('cover', 'c.svg'); await jo.tick();
  assert.deepEqual([jo.session.get().phase, jo.session.get().body.cover, jo.session.get().conflicts], ['saved', 'kit.svg', {}]);
  // A field that was empty when it began is a beginning too.
  jo.session.edit('cover', null); await jo.tick(); jo.session.hold('cover', 'd'); await kit.session.refresh(); kit.session.edit('cover', 'kit.svg'); await kit.tick(); await jo.session.refresh();
  jo.session.finish('cover', 'd.svg'); assert.equal(jo.session.get().conflicts.cover?.theirs, 'kit.svg');
  // One of the browser’s own windows, such as that for a colour, holds nothing here. It says itself what it began from.
  jo.session.resolve('cover', 'theirs'); await kit.session.refresh(); kit.session.edit('cover', 'new.svg'); await kit.tick(); await jo.session.refresh();
  jo.session.finish('cover', 'e.svg', 'kit.svg'); assert.equal(jo.session.get().conflicts.cover?.theirs, 'new.svg');
  jo.session.finish('cover', 'f.svg', 'e.svg'); assert.deepEqual([jo.session.get().conflicts.cover?.mine, jo.session.get().conflicts.cover?.theirs], ['f.svg', 'new.svg'], 'and the question keeps up with it');
  jo.session.resolve('cover', 'theirs'); jo.session.finish('cover', 'g.svg', 'new.svg'); await jo.tick(); assert.deepEqual([db.current('tides').body.cover, jo.session.get().conflicts], ['g.svg', {}]);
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

const lock = (db: MemoryDrafts, limits: { hidden?: string[]; locked?: string[] }) => db.limits.set('jo', limits);

test('access is taken from the newest read even when the revision has not moved', async () => {
  const db = drafts();
  const { session } = await opened(db.as('jo'));
  assert.equal(accessOf(session.get(), 'opens'), 'edit');
  lock(db, { locked: ['opens'], hidden: ['summary'] });
  await session.refresh();
  assert.equal(session.get().revision, 0);
  assert.equal(accessOf(session.get(), 'opens'), 'read');
  assert.equal(accessOf(session.get(), 'summary'), 'none');
  assert.equal('summary' in session.get().body, false);
  session.edit('opens', '2027-02-12'); session.hold('opens', '12 f'); session.edit('summary', 'x'); session.hold('summary', 'x');
  assert.deepEqual(session.get().unsaved, [], 'neither takes an edit');
  lock(db, {});
  await session.refresh();
  assert.equal(accessOf(session.get(), 'opens'), 'edit');
  assert.equal(session.get().body.summary, 'Pencil on card.');
});

test('a read that changes nothing leaves the state alone', async () => {
  const db = drafts();
  const { session } = await opened(db.as('jo'));
  const before = session.get();
  await session.refresh();
  assert.equal(session.get(), before);
});

test('null and an empty text are values; a field left out is not', async () => {
  const db = new MemoryDrafts({ tides: { ...start, credit: null, note: '' } });
  lock(db, { hidden: ['summary'] });
  const { session, tick } = await opened(db.as('jo'));
  assert.equal(accessOf(session.get(), 'credit'), 'edit');
  assert.equal(accessOf(session.get(), 'note'), 'edit');
  assert.equal(accessOf(session.get(), 'summary'), 'none');
  assert.equal(session.get().body.credit, null);
  session.edit('credit', 'Jo'); session.edit('note', null); await tick();
  assert.equal(session.get().phase, 'saved');
  assert.deepEqual(db.edits.get('tides')![0]!.asked, { opens: start.opens, closes: start.closes, cover: start.cover, credit: 'Jo', note: null }, 'the hidden field isn’t named');
  assert.equal(db.current('tides').body.summary, 'Pencil on card.');
});

test('without readOnly nothing may be changed, because the server didn’t say', async () => {
  const db = drafts();
  const server = db.as('jo');
  let quiet = true;
  const { session } = await opened({ save: server.save, read: async id => { const r = await server.read(id); if (quiet && r.status === 'ok') delete r.draft.readOnly; return r; } });
  assert.equal(session.get().phase, 'read-only');
  assert.equal(session.get().body.opens, '2027-02-05', 'it can still be read');
  session.edit('opens', '2027-02-12');
  assert.equal(session.get().body.opens, '2027-02-05');
  quiet = false;
  await session.refresh();
  assert.equal(session.get().phase, 'saved');
  assert.equal(accessOf(session.get(), 'opens'), 'edit');
});

test('an unsent edit to a field that becomes locked is kept, not sent, while others still save', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session, tick, settle, timers } = await opened(db.as('jo'), store);
  session.edit('opens', '2027-02-12'); session.edit('summary', 'Ink.');
  lock(db, { locked: ['opens'] });
  await session.refresh();
  assert.equal(session.get().body.opens, '2027-02-12');
  assert.equal(session.get().saved.opens, '2027-02-05');
  await tick();
  assert.equal(db.current('tides').body.summary, 'Ink.');
  assert.equal(db.current('tides').body.opens, '2027-02-05', 'sent back unchanged');
  assert.equal(session.get().phase, 'held');
  assert.deepEqual(session.get().unsaved, ['opens']);
  assert.equal(timers.size, 0);
  assert.match(store.value!, /2027-02-12/);
  // Being allowed again doesn’t send it. The person does.
  lock(db, {});
  await session.refresh(); await tick();
  assert.equal(session.get().phase, 'held');
  assert.equal(db.current('tides').revision, 1);
  session.retry(); await settle();
  assert.equal(session.get().phase, 'saved');
  assert.equal(db.current('tides').body.opens, '2027-02-12');
});

test('a value kept for a locked field can be let go', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session, tick } = await opened(db.as('jo'), store);
  session.edit('opens', '2027-02-12'); session.hold('closes', '11 ap');
  lock(db, { locked: ['opens', 'closes'] });
  await session.refresh();
  await db.as('ana').save({ draftId: 'tides', operationId: 'a', baseRevision: 0, body: { ...start, opens: '2027-02-19' } });
  await session.refresh();
  assert.equal(session.get().conflicts.opens?.theirs, '2027-02-19');
  session.resolve('opens', 'mine');
  assert.ok(session.get().conflicts.opens, 'theirs can’t be replaced');
  session.discard('opens'); session.discard('closes'); await tick();
  assert.equal(session.get().body.opens, '2027-02-19');
  assert.equal(session.get().phase, 'saved');
  assert.equal(store.value, null);
  assert.equal(db.current('tides').revision, 1);
});

test('losing sight of a field removes its value and any unsent edit from the screen and the device', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session, tick } = await opened(db.as('jo'), store);
  session.edit('summary', 'Pencil on card, and a secret.'); session.edit('opens', '2027-02-12'); session.hold('closes', '11 ap');
  assert.match(store.value!, /Pencil/);
  lock(db, { hidden: ['summary', 'closes'] });
  await session.refresh();
  const s = session.get();
  assert.doesNotMatch(JSON.stringify(s), /Pencil|secret|2027-04-04|11 ap/);
  assert.doesNotMatch(store.value!, /Pencil|secret|2027-04-04|11 ap/);
  assert.deepEqual(s.conflicts, {}, 'nothing is offered as an empty value of theirs');
  assert.deepEqual([...s.withdrawn].sort(), ['closes', 'summary'], 'the person is told which edits went');
  assert.equal(s.body.opens, '2027-02-12');
  await tick();
  assert.equal(session.get().phase, 'saved');
  assert.equal(db.current('tides').body.summary, 'Pencil on card.');
  session.dismissWithdrawn();
  assert.deepEqual(session.get().withdrawn, []);
});

test('says so when a hidden field’s text could not be removed from the device', async () => {
  const db = drafts();
  const store = memoryStore();
  const { session } = await opened(db.as('jo'), store);
  session.edit('summary', 'Secret.');
  const { store: write, clear } = store;
  store.store = () => { throw new Error('Full'); };
  lock(db, { hidden: ['summary'] });
  await session.refresh();
  assert.equal(store.value, null, 'removing it is enough');
  assert.equal(session.get().uncleared, false);
  store.store = write;
  lock(db, {}); await session.refresh();
  session.edit('summary', 'Secret.');
  store.store = store.clear = () => { throw new Error('Blocked'); };
  lock(db, { hidden: ['summary'] });
  await session.refresh();
  assert.equal(session.get().uncleared, true);
  store.store = write; store.clear = clear;
  session.edit('opens', '2027-02-12');
  assert.equal(session.get().uncleared, false, 'a later write replaced it');
  assert.doesNotMatch(store.value!, /Secret/);
});

test('a save refused because access narrowed keeps everything and sends nothing until asked', async () => {
  const db = drafts();
  const { gateway, sent } = counting(db.as('jo'));
  const { session, tick, settle, timers } = await opened(gateway);
  session.edit('opens', '2027-02-12'); session.edit('summary', 'Ink.');
  lock(db, { locked: ['opens'] });
  await tick();
  assert.equal(session.get().phase, 'held');
  assert.equal(accessOf(session.get(), 'summary'), 'edit', 'the rest stays open');
  assert.deepEqual([...session.get().unsaved].sort(), ['opens', 'summary']);
  session.edit('summary', 'Ink on card.');
  assert.equal(timers.size, 0, 'typing isn’t choosing to send');
  await session.refresh(); await tick();
  assert.equal(sent.length, 1);
  session.retry(); await settle();
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1]!.operationId, sent[0]!.operationId);
  assert.equal(db.current('tides').body.summary, 'Ink on card.');
  assert.equal(db.current('tides').body.opens, '2027-02-05');
});

test('reopening shows no kept text for a field that is now hidden, and doesn’t send a request that names it', async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const first = await opened(h.gateway, store);
  first.session.edit('summary', 'Secret.'); first.session.edit('opens', '2027-02-12'); await first.tick();
  h.calls[0]!.lose(); await first.settle();
  first.session.close();
  assert.match(store.value!, /Secret/);
  lock(db, { hidden: ['summary'] });
  const { gateway, sent } = counting(db.as('jo'));
  const again = open(gateway, store);
  const shown: string[] = [];
  again.session.subscribe(() => shown.push(JSON.stringify(again.session.get())));
  await again.session.open(); await again.tick();
  assert.doesNotMatch(shown.join(), /Secret|Pencil/, 'not even for a moment');
  assert.doesNotMatch(store.value!, /Secret|Pencil/);
  assert.equal(sent.length, 0);
  assert.equal(again.session.get().body.opens, '2027-02-12');
  assert.equal(again.session.get().phase, 'held');
  again.session.retry(); await again.settle();
  assert.equal(db.current('tides').body.opens, '2027-02-12');
  assert.equal(db.current('tides').body.summary, 'Pencil on card.');
});

test('a kept edit to a field that was locked waits for the person when the draft is reopened', async () => {
  const db = drafts();
  const store = memoryStore();
  const first = await opened(db.as('jo'), store);
  first.session.edit('opens', '2027-02-12');
  lock(db, { locked: ['opens'] });
  await first.session.refresh();
  first.session.close();
  lock(db, {});
  const again = await opened(db.as('jo'), store);
  await again.tick();
  assert.equal(again.session.get().phase, 'held');
  assert.equal(db.current('tides').revision, 0);
});

/** Every read waits for the test. What it says is fixed when it was asked for. */
function slowReads(server: DraftGateway) {
  const reads: ((answer?: 'fail') => Promise<void>)[] = [];
  const now = { slow: false };
  const gateway: DraftGateway = { save: server.save, read: async id => {
    const r = await server.read(id);
    if (!now.slow) return r;
    return new Promise((ok, no) => reads.push(async answer => { answer ? no(new Error('No connection')) : ok(r); await new Promise(go => setImmediate(go)); }));
  } };
  return { gateway, reads, now };
}
const breath = () => new Promise(go => setImmediate(go));

test('an older read can’t give back what a newer one took away', async () => {
  const db = drafts();
  const { gateway, reads, now } = slowReads(db.as('jo'));
  const { session } = await opened(gateway);
  now.slow = true;
  void session.refresh(); await breath();
  lock(db, { hidden: ['summary'], locked: ['opens'] });
  void session.refresh(); await breath();
  await reads[1]!(); await reads[0]!();
  assert.equal(accessOf(session.get(), 'summary'), 'none');
  assert.equal(accessOf(session.get(), 'opens'), 'read');
});

test('wider access is believed only from a read asked for after the narrower answer', async () => {
  const db = drafts();
  const { gateway, reads, now } = slowReads(db.as('jo'));
  const { session } = await opened(gateway);
  now.slow = true;
  lock(db, { hidden: ['summary'] });
  void session.refresh(); await breath();
  lock(db, {});
  void session.refresh(); await breath();
  await reads[0]!();
  assert.equal(accessOf(session.get(), 'summary'), 'none');
  await reads[1]!();
  assert.equal(accessOf(session.get(), 'summary'), 'none', 'the two were out together');
  assert.equal(reads.length, 3, 'so it is asked for once more');
  await reads[2]!();
  assert.equal(accessOf(session.get(), 'summary'), 'edit');
  assert.equal(reads.length, 3);
});

test('a read that fails changes no access, and a denial still clears everything', async () => {
  const db = drafts();
  const { gateway, reads, now } = slowReads(db.as('jo'));
  const { session } = await opened(gateway);
  lock(db, { hidden: ['summary'], locked: ['opens'] });
  await session.refresh();
  const before = session.get();
  now.slow = true;
  void session.refresh(); await breath(); await reads[0]!('fail');
  assert.equal(session.get(), before);
  void session.refresh(); await breath();
  db.access = 'none';
  void session.refresh(); await breath();
  await reads[2]!(); await reads[1]!();
  assert.equal(session.get().phase, 'denied');
  assert.deepEqual(session.get().body, {});
});

test('a read asked for before a save was refused can’t reopen a field', async () => {
  const db = drafts();
  const { gateway, reads, now } = slowReads(db.as('jo'));
  const { session, tick, settle } = await opened(gateway);
  now.slow = true;
  void session.refresh(); await breath();
  session.edit('opens', '2027-02-12');
  db.access = 'read';
  await tick(); await settle();
  await reads[1]!('fail');
  assert.equal(session.get().phase, 'read-only');
  await reads[0]!();
  assert.equal(session.get().phase, 'read-only');
  assert.equal(reads.length, 3);
  await reads[2]!();
  assert.equal(session.get().phase, 'read-only');
});

test('waiting for the person ends with the work it was about', async () => {
  const db = drafts();
  const { session, tick } = await opened(db.as('jo'));
  lock(db, { locked: ['opens'] });
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'held');
  session.discard('opens');
  assert.equal(session.get().phase, 'saved');
  session.edit('summary', 'Ink.');
  assert.equal(session.get().phase, 'waiting');
  await tick();
  assert.equal(db.current('tides').body.summary, 'Ink.');
});

test('pressing Save again twice doesn’t repeat what the first press had refused', async () => {
  const db = drafts();
  const { gateway: counted, sent } = counting(db.as('jo'));
  const { gateway, reads, now } = slowReads(counted);
  const { session, tick, settle, timers } = await opened(gateway);
  db.access = 'read';
  session.edit('opens', '2027-02-12'); await tick(); await settle();
  db.access = 'write'; await session.refresh();
  assert.equal(session.get().phase, 'held');
  now.slow = true;
  session.retry(); session.retry(); await breath();
  db.access = 'read';
  await reads[0]!(); await settle();
  assert.equal(sent.length, 2, 'the first press');
  db.access = 'write'; // Allowed again, a moment later.
  await reads[2]!('fail'); await reads[1]!(); await reads[3]!(); await settle();
  assert.equal(session.get().phase, 'held');
  assert.equal(sent.length, 2, 'refused since the second press, so that needs a new choice');
  assert.equal(timers.size, 0);
  assert.equal(session.get().body.opens, '2027-02-12');
});

for (const waiting of ['still out', 'unanswered'] as const) test(`access lost while a save is ${waiting} is noticed, and its late reply changes nothing`, async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const { session, tick, settle, timers } = await opened(h.gateway, store);
  session.edit('opens', '2027-02-12'); session.edit('summary', 'Secret.'); await tick();
  if (waiting === 'unanswered') { h.calls[0]!.lose(); await settle(); assert.equal(session.get().phase, 'unconfirmed'); }
  lock(db, { hidden: ['summary'] });
  await session.refresh();
  assert.doesNotMatch(JSON.stringify(session.get()) + store.value, /Secret|Pencil/);
  assert.deepEqual(session.get().withdrawn, ['summary']);
  assert.equal(session.get().body.opens, '2027-02-12');
  assert.equal(session.get().phase, 'held', 'whether it arrived isn’t known');
  assert.equal(timers.size, 0, 'the request names a hidden field, so it isn’t repeated');
  // It had arrived after all.
  await db.as('ana').save({ draftId: 'tides', operationId: 'late', baseRevision: 0, body: { ...start, opens: '2027-02-12' } });
  if (waiting === 'still out') { await h.calls[0]!.reply(); await settle(); assert.equal(session.get().phase, 'held'); }
  await session.refresh();
  assert.equal(session.get().phase, 'saved', 'the draft shows it did');
  assert.equal(h.calls.length, 1);
  session.edit('opens', '2027-02-13'); await tick();
  db.access = 'none';
  await session.refresh();
  assert.equal(session.get().phase, 'denied');
  assert.equal(store.value, null);
});

test('a read during a save that hides nothing leaves the save alone', async () => {
  const db = drafts();
  const h = held(db.as('jo'));
  const { session, tick, settle } = await opened(h.gateway);
  session.edit('opens', '2027-02-12'); await tick();
  await session.refresh();
  assert.equal(session.get().phase, 'saving');
  await h.calls[0]!.reply(); await settle();
  assert.equal(session.get().phase, 'saved');
});

test('a read started by Check again also notices a hidden field when a save has begun meanwhile', async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const { gateway, reads, now } = slowReads(h.gateway);
  const { session, tick } = await opened(gateway, store);
  session.edit('opens', '2027-02-12');
  lock(db, { locked: ['opens'] }); await session.refresh();
  lock(db, { locked: ['opens'], hidden: ['summary'] });
  now.slow = true;
  session.retry(); await breath();
  session.edit('cover', 'b.svg'); await tick();
  assert.equal(session.get().phase, 'saving');
  await reads[0]!();
  assert.doesNotMatch(JSON.stringify(session.get()) + store.value, /Pencil/);
  assert.equal(h.calls.length, 1, 'and the request that names it isn’t followed by another');
});

test('the read after a refused save still counts when another save has begun', async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const { gateway, reads, now } = slowReads(h.gateway);
  const { session, tick } = await opened(gateway, store);
  session.edit('opens', '2027-02-12'); await tick();
  lock(db, { locked: ['opens'], hidden: ['summary'] });
  now.slow = true;
  await h.calls[0]!.reply(); await breath();
  session.discard('opens');
  session.edit('cover', 'b.svg'); await tick();
  assert.equal(session.get().phase, 'saving');
  await reads[0]!();
  assert.doesNotMatch(JSON.stringify(session.get()) + store.value, /Pencil/);
});

test('the read after a stale save still counts when another read has ended that save', async () => {
  const db = drafts();
  const store = memoryStore();
  const h = held(db.as('jo'));
  const { gateway, reads, now } = slowReads(h.gateway);
  const { session, tick } = await opened(gateway, store);
  session.edit('opens', '2027-02-12'); await tick();
  await db.as('ana').save({ draftId: 'tides', operationId: 'a', baseRevision: 0, body: { ...start, cover: 'c.svg' } });
  now.slow = true;
  lock(db, { hidden: ['closes'] });
  void session.refresh(); await breath();
  lock(db, {}); // For a moment, so this save is stale rather than refused.
  const reply = h.calls[0]!.reply();
  lock(db, { hidden: ['closes', 'summary'] });
  await reply; await breath();
  await reads[0]!();
  assert.doesNotMatch(JSON.stringify(session.get()), /2027-04-04/, 'the first read ended the save');
  await reads[1]!();
  assert.doesNotMatch(JSON.stringify(session.get()) + store.value, /Pencil/);
});

test('a read that hides one field and shows another hides at once, even if the next read fails', async () => {
  const db = drafts();
  const store = memoryStore();
  const { gateway, reads, now } = slowReads(db.as('jo'));
  lock(db, { hidden: ['cover'] });
  const { session } = await opened(gateway, store);
  session.edit('opens', '2027-02-12');
  now.slow = true;
  void session.refresh(); await breath();
  lock(db, { hidden: ['summary'], locked: ['closes'] });
  void session.refresh(); await breath();
  await reads[0]!(); await reads[1]!();
  assert.doesNotMatch(JSON.stringify(session.get()) + store.value, /Pencil/);
  assert.equal(accessOf(session.get(), 'closes'), 'read');
  assert.equal(accessOf(session.get(), 'cover'), 'none', 'shown only once a fresh read agrees');
  assert.equal(session.get().body.opens, '2027-02-12');
  await reads[2]!('fail');
  assert.equal(accessOf(session.get(), 'cover'), 'none');
  await Promise.all([session.refresh(), breath().then(() => reads[3]!())]);
  assert.equal(accessOf(session.get(), 'cover'), 'edit');
});

test('work resumes by itself once a hidden field takes the last unsent edit with it', async () => {
  const db = drafts();
  const h = held(db.as('jo'));
  const { gateway, reads, now } = slowReads(h.gateway);
  const { session, tick } = await opened(gateway);
  session.edit('summary', 'Mine.'); await tick();
  await db.as('ana').save({ draftId: 'tides', operationId: 'a', baseRevision: 0, body: { ...start, cover: 'c.svg' } });
  now.slow = true;
  lock(db, { hidden: ['closes'] });
  void session.refresh(); await breath();
  lock(db, {});
  const reply = h.calls[0]!.reply();
  lock(db, { hidden: ['closes', 'summary'] });
  await reply; await breath();
  await reads[0]!(); await reads[1]!();
  assert.deepEqual(session.get().unsaved, []);
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'saving');
});

test('work resumes by itself when a refused save’s field is hidden', async () => {
  const db = drafts();
  const h = held(db.as('jo'));
  const { session, tick } = await opened(h.gateway);
  session.edit('summary', 'Mine.'); await tick();
  lock(db, { hidden: ['summary'] });
  await h.calls[0]!.reply(); await breath();
  assert.deepEqual(session.get().unsaved, []);
  session.edit('opens', '2027-02-12'); await tick();
  assert.equal(session.get().phase, 'saving');
});
