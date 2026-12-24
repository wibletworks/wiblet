import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { DraftGateway, RecoveryStore, SaveRequest, SaveResult } from '../src/contracts.ts';
import { DraftSession } from '../src/draft-session.ts';

const text = 'Pencil on card. Forty sheets.', start = { opens: '2027-02-05', summary: text, title: 'Tides' };
const drafts = () => new MemoryDrafts({ tides: start });
const memoryStore = (): RecoveryStore & { value: string | null } => ({ value: null, load() { return this.value; }, store(_, v) { this.value = v; }, clear() { this.value = null; } });
/** Timers are run by the test, as in draft-session.test.ts. Only `summary` merges. */
async function person(gateway: DraftGateway, recovery: RecoveryStore = memoryStore()) {
  const timers = new Set<() => void>(), prefix = Math.random().toString(36).slice(2);
  let n = 0;
  const session = new DraftSession({ draftId: 'tides', gateway, recovery, merges: ['summary'], newId: () => `${prefix}-${++n}`, schedule: run => { timers.add(run); return () => timers.delete(run); } });
  const settle = () => new Promise<void>(r => setImmediate(r));
  const tick = async () => { const due = [...timers]; timers.clear(); due.forEach(run => run()); await settle(); };
  await session.open();
  return { session, tick, settle, timers, now: () => session.get(), type: (words: string) => session.edit('summary', words) };
}
/** Saves wait for the test, which can answer, or lose the request or its answer. */
function held(server: DraftGateway) {
  const calls: { request: SaveRequest; reply(): Promise<void>; lose(when: 'before' | 'after'): Promise<void> }[] = [];
  const gateway: DraftGateway = { read: id => server.read(id), save: request => new Promise<SaveResult>((ok, no) => calls.push({ request,
    reply: async () => ok(await server.save(request)),
    lose: async when => { if (when === 'after') await server.save(request); no(new Error('No answer')); } })) };
  return { gateway, calls };
}
const summaries = (db: MemoryDrafts) => db.edits.get('tides')!.map(e => [e.actor, e.body.summary]);

for (const when of ['before', 'after'] as const) test(`a save cut off ${when} it is stored is settled before anything is merged, so nobody’s words are doubled`, async () => {
  const db = drafts(), h = held(db.as('Jo')), jo = await person(h.gateway), kit = await person(db.as('Kit'));
  jo.type(`${text} Mine.`); await jo.tick(); await h.calls[0]!.lose(when); await jo.settle();
  jo.type(`${text} Mine. More.`);
  await kit.session.refresh(); kit.type(`New. ${kit.now().body.summary}`); await kit.tick();
  await jo.session.refresh();
  assert.deepEqual([jo.now().phase, jo.now().body.summary], ['unconfirmed', `${text} Mine. More.`], 'nothing is merged while that is unknown');
  await jo.tick(); await h.calls[1]!.reply(); await jo.settle(); await jo.session.refresh();
  assert.deepEqual([jo.now().body.summary, jo.now().conflicts], [`New. ${text} Mine. More.`, {}]);
  assert.deepEqual(h.calls[1]!.request, h.calls[0]!.request);
  await jo.tick(); await h.calls[2]!.reply(); await jo.settle(); await kit.session.refresh();
  assert.deepEqual([jo.now().phase, kit.now().body.summary, db.current('tides').body.summary], ['saved', `New. ${text} Mine. More.`, `New. ${text} Mine. More.`]);
  assert.equal(db.edits.get('tides')!.length, when === 'after' ? 3 : 2, 'one edit for each operation');
});

/** Ways a save can be left with nobody able to say whether it was stored. In each it was. */
for (const end of ['refused when repeated', 'refused, then opened again', 'naming a field now hidden', 'naming a field hidden before any answer', 'opened again, naming a field now hidden'] as const) test(`a save that can’t be settled is never merged with itself: ${end}`, async () => {
  const db = drafts(), server = db.as('Jo'), store = memoryStore(); let cut = false;
  const h = held({ read: id => cut ? Promise.reject(new Error('No answer')) : server.read(id), save: r => server.save(r) }); let jo = await person(h.gateway, store);
  jo.type(`${text} Mine.`); await jo.tick();
  if (end.endsWith('before any answer')) await server.save(h.calls[0]!.request); else { await h.calls[0]!.lose('after'); await jo.settle(); }
  jo.type(`${text} Mine. More.`);
  if (end.startsWith('refused')) { // And the read that would show what was kept gets no answer.
    db.access = 'read'; cut = true; await jo.tick(); await h.calls[1]!.reply(); await jo.settle();
    db.access = 'write'; cut = false;
  } else db.limits.set('Jo', { hidden: ['title'] });
  const kit = await person(db.as('Kit')); kit.type(`New. ${text} Mine.`); await kit.tick();
  if (end.includes('opened again')) { jo.session.close(); jo = await person(h.gateway, store); } else await jo.session.refresh();
  await jo.settle();
  assert.deepEqual(jo.now().conflicts.summary, { mine: `${text} Mine. More.`, theirs: `New. ${text} Mine.`, by: 'Kit' }, 'it asks');
  assert.equal(db.current('tides').body.summary, `New. ${text} Mine.`);
});

test('two people’s edits in different places are both stored, as one edit each, and both see the same', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  kit.type('Pencil on card. Fifty sheets.'); jo.type('Ink on card. Forty sheets.');
  await kit.tick(); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().body.summary, jo.now().saved.summary], ['waiting', 'Ink on card. Fifty sheets.', 'Pencil on card. Fifty sheets.'], 'put together here, and not called saved');
  assert.deepEqual(jo.now().arrivals, { summary: { count: 1, how: 'joined', by: 'Kit' } });
  await jo.tick(); await kit.session.refresh();
  assert.deepEqual(summaries(db), [['Kit', 'Pencil on card. Fifty sheets.'], ['Jo', 'Ink on card. Fifty sheets.']]);
  assert.deepEqual([jo.now().phase, kit.now().phase, kit.now().body.summary], ['saved', 'saved', 'Ink on card. Fifty sheets.']);
  assert.deepEqual(kit.now().arrivals, { summary: { count: 1, how: 'alone', by: 'Jo' } }, 'Kit had nothing unsaved to put it with');
  assert.equal(new Set(db.edits.get('tides')!.map(e => e.operationId)).size, 2);
});

test('a newer text is put with unsent words when it is read, too, and sent once', async () => {
  const db = drafts(), h = held(db.as('Jo')), jo = await person(h.gateway), kit = await person(db.as('Kit'));
  jo.type(`${text} Mine.`); kit.type(`${text} Theirs.`); await kit.tick(); await jo.session.refresh();
  assert.equal(jo.now().body.summary, `${text} Theirs. Mine.`); assert.equal(h.calls.length, 0);
  await jo.tick();
  assert.deepEqual(h.calls.map(c => [c.request.baseRevision, c.request.body.summary]), [[1, `${text} Theirs. Mine.`]]);
});

test('typing goes on over a save and a merge without a word lost on either side', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  for (const [j, k] of [['One', 'Uno'], ['two.', 'dos.'], ['Three', 'Tres'], ['four.', 'cuatro.']]) {
    jo.type(`${jo.now().body.summary} ${j}`); kit.type(`${k} ${kit.now().body.summary}`);
    await jo.tick(); await kit.tick(); await kit.tick(); await jo.session.refresh();
  }
  assert.equal(db.current('tides').body.summary, `cuatro. Tres dos. Uno ${text} One two. Three four.`);
  assert.deepEqual([jo.now().body, kit.now().body], [db.current('tides').body, db.current('tides').body]);
});

test('the same words changed differently ask, and nothing is put together until someone chooses', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  kit.type('Charcoal on card. Forty sheets.'); await kit.tick(); jo.type('Ink on card. Forty sheets.'); await jo.tick();
  assert.deepEqual([jo.now().phase, jo.now().conflicts.summary], ['conflict', { mine: 'Ink on card. Forty sheets.', theirs: 'Charcoal on card. Forty sheets.', by: 'Kit' }]);
  // Mine doesn’t hold Charcoal, so comparing it with what comes after would drop that silently.
  kit.type('Charcoal on card. Forty sheets. New.'); await kit.tick(); await jo.session.refresh(); await jo.tick();
  assert.deepEqual(jo.now().conflicts.summary, { mine: 'Ink on card. Forty sheets.', theirs: 'Charcoal on card. Forty sheets. New.', by: 'Kit' });
  assert.equal(db.edits.get('tides')!.length, 2, 'nothing of mine was sent');
  jo.session.resolve('summary', 'theirs'); jo.type(`${jo.now().body.summary} Mine.`); await jo.tick();
  assert.deepEqual(summaries(db).at(-1), ['Jo', 'Charcoal on card. Forty sheets. New. Mine.']);
});

test('a title is text too, but only the fields named are put together', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  kit.session.edit('title', 'Tides and banks'); await kit.tick(); jo.session.edit('title', 'New Tides'); await jo.tick();
  assert.deepEqual([jo.now().conflicts.title, jo.now().arrivals], [{ mine: 'New Tides', theirs: 'Tides and banks', by: 'Kit' }, {}]);
});

test('two people starting an empty text keep both starts', async () => {
  const db = new MemoryDrafts({ tides: { ...start, summary: null } }), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  kit.type('Clay.'); await kit.tick(); jo.type('Willow.'); await jo.tick(); await jo.tick();
  assert.equal(db.current('tides').body.summary, 'Clay. Willow.');
});

test('unsent words come back after closing and are put with what arrived meanwhile', async () => {
  const db = drafts(), store = memoryStore(), jo = await person(db.as('Jo'), store), kit = await person(db.as('Kit'));
  jo.type(`${text} Mine.`); jo.session.close();
  kit.type(`New. ${text}`); await kit.tick();
  const again = await person(db.as('Jo'), store);
  assert.deepEqual([again.now().phase, again.now().body.summary, again.now().arrivals.summary?.how], ['waiting', `New. ${text} Mine.`, 'joined']);
  await again.tick(); assert.equal(db.current('tides').body.summary, `New. ${text} Mine.`); assert.equal(store.value, null);
});

test('after the right to save ends, unsent words reach nobody and aren’t mixed with anyone’s, and after the right to read ends nothing is left', async () => {
  const db = drafts(), store = memoryStore(), jo = await person(db.as('Jo'), store), kit = await person(db.as('Kit'));
  jo.type(`${text} Mine.`); db.limits.set('Jo', { locked: ['summary'] }); await jo.tick(); await jo.settle();
  kit.type(`New. ${text}`); await kit.tick(); await jo.session.refresh(); await kit.session.refresh();
  assert.deepEqual([jo.now().body.summary, jo.now().saved.summary], [`${text} Mine.`, `New. ${text}`], 'mine is still mine, to copy');
  assert.equal(jo.now().arrivals.summary!.how, 'apart');
  assert.deepEqual([kit.now().body.summary, db.edits.get('tides')!.length], [`New. ${text}`, 1]);
  db.limits.set('Jo', { hidden: ['summary'] }); await jo.session.refresh();
  assert.doesNotMatch(JSON.stringify(jo.now()) + store.value, /Pencil|Mine|New/); assert.deepEqual([jo.now().withdrawn, jo.now().arrivals], [['summary'], {}]);
});

test('a refused text isn’t sent again just because someone else’s words joined it', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  db.validate = b => /Mine/.test(String(b.summary)) ? { summary: 'Not that word.' } : null;
  jo.type(`${text} Mine.`); await jo.tick(); kit.type(`New. ${text}`); await kit.tick(); await jo.session.refresh();
  assert.deepEqual([jo.now().phase, jo.now().body.summary, jo.timers.size], ['rejected', `New. ${text} Mine.`, 0]);
  jo.type(`New. ${text} Ours.`); await jo.tick(); assert.equal(db.current('tides').body.summary, `New. ${text} Ours.`);
});

test('an operation ID that belongs to something else is settled by asking', async () => {
  const db = drafts(), server = db.as('Jo'); let odd = true;
  const jo = await person({ read: id => server.read(id), save: async r => odd ? { status: 'mismatch' } : server.save(r) }), kit = await person(db.as('Kit'));
  jo.type(`${text} Mine.`); kit.type(`New. ${text}`); await kit.tick(); await jo.tick(); odd = false;
  assert.deepEqual(jo.now().conflicts.summary, { mine: `${text} Mine.`, theirs: `New. ${text}`, by: 'Kit' });
});

test('nothing arrives in a text while a character is being composed in it, but a hidden field still goes at once', async () => {
  const db = drafts(), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  jo.session.compose('summary'); jo.type(`${text} Mi`);
  kit.type(`New. ${text}`); await kit.tick(); await jo.session.refresh(); await jo.tick(); await jo.tick();
  assert.deepEqual([jo.now().body.summary, jo.now().phase, jo.now().arrivals], [`${text} Mi`, 'waiting', {}], 'nor when a save finds it');
  jo.type(`${text} Mine.`); jo.session.compose(null); await jo.settle();
  assert.equal(jo.now().body.summary, `New. ${text} Mine.`); await jo.tick(); assert.equal(db.current('tides').body.summary, `New. ${text} Mine.`);
  jo.session.compose('summary'); await kit.session.refresh(); kit.type('Other.'); await kit.tick(); db.limits.set('Jo', { hidden: ['title'] }); await jo.session.refresh();
  assert.deepEqual(['title' in jo.now().body, jo.now().body.summary], [false, 'Other.']);
});

test('a long text added while the draft is open is put together too, once the session is told', async () => {
  const db = new MemoryDrafts({ tides: { ...start, notes: text } }), jo = await person(db.as('Jo')), kit = await person(db.as('Kit'));
  jo.session.merge(['notes']);
  kit.session.edit('notes', `New. ${text}`); await kit.tick();
  jo.session.edit('notes', `${text} More.`); await jo.session.refresh();
  assert.deepEqual([jo.now().body.notes, jo.now().conflicts], [`New. ${text} More.`, {}]);
});
