import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { KEEP_DAYS } from '../src/contact-ledger.ts';
import { world } from './contact-authority-kit.ts';
import { stopDatabase } from './installation-kit.ts';

let w: Awaited<ReturnType<typeof world>>, made = 0;
before(async () => { w = await world(); });
after(async () => { await w?.stop(); stopDatabase(); });
beforeEach(async () => { await w.grant('operator'); await w.grant('reviewer', { purpose: 'review', operations: [] }); delete w.bookings.erase; });

const from = (source: 'bookings' | 'shop', record: string) => ({ source, instance: source === 'shop' ? 'prints' : 'tours', record, slot: 'guest' });
type Participant = ReturnType<typeof from>;
const add = async (name: string, request = `add-${++made}`): Promise<string> => (await w.call('operator', 'create', { request, name })).ref;
async function change(action: 'link' | 'detach', ref: string, participant: Participant) {
  const id = await w.control.ask(w.sessions.operator, { action, ref, participant, evidence: 'proof' });
  await w.control.decide(w.sessions.reviewer, id, true, 1);
  assert.equal((await w.call('operator', action, { request: `do-${++made}`, ref, review: id })).status, 'saved');
}
const links = async (ref: string) => ((await w.call('operator', 'read', { ref })).person.history ?? []).map((h: { record: string }) => h.record);
const age = (ref: string, days: number) => w.db.prepare('UPDATE contacts_touched SET at=at-? WHERE ref=?').run(days * 86400, ref);

test('erasing removes the person from the store and asks only the plugins their records are linked to', async () => {
  const ref = await add('Unmistakable Name', 'lost'), asked: Participant[] = [];
  await w.call('operator', 'tags', { request: 'tags', ref, revision: 1, tags: 'telltale' });
  await change('link', ref, from('bookings', 'theirs'));
  await change('link', ref, from('shop', 'print'));
  await change('link', ref, from('bookings', 'mistake')); await change('detach', ref, from('bookings', 'mistake'));
  w.bookings.erase = async p => { asked.push(p as Participant); return 'erased'; };
  assert.match(w.bytes.toString('latin1'), /Unmistakable Name/);
  await assert.rejects(w.control.erase(w.sessions.operator, ref), /Unavailable/, 'only an owner');

  const erasure = await w.control.erase(w.sessions.owner, ref);
  assert.deepEqual(asked, [from('bookings', 'theirs')], 'a detached record was somebody else’s');
  assert.deepEqual(erasure.parts, [{ participant: from('bookings', 'theirs'), state: 'erased', reason: null }, { participant: from('shop', 'print'), state: 'outstanding', reason: null }]);
  assert.equal(erasure.answered, false, 'the shop has no way to erase yet');
  assert.doesNotMatch(w.bytes.toString('latin1'), /Unmistakable|telltale/);
  assert.deepEqual(await w.call('operator', 'read', { ref }), { status: 'unavailable' });
  assert.deepEqual(await w.call('operator', 'create', { request: 'lost', name: 'Unmistakable Name' }), { status: 'mismatch' }, 'a late retry doesn’t add them again');
  assert.equal((await w.control.erase(w.sessions.owner, ref)).id, erasure.id, 'asking again is the same erasure');
  const { rows } = await w.admin.query('SELECT * FROM installation.contact_erasures, installation.contact_erasure_parts, installation.contact_ledger');
  assert.doesNotMatch(JSON.stringify(rows), /Unmistakable|telltale/);
  await assert.rejects(w.control.erase(w.sessions.owner, '00000000-0000-4000-8000-000000000000'), /Unavailable/, 'nobody has this reference');
});

test('a plugin that fails stays outstanding, and one that has to keep its part says why', async () => {
  const ref = await add('Blake'); await change('link', ref, from('bookings', 'paid'));
  w.bookings.erase = async () => { throw Error('busy'); };
  const { id, answered } = await w.control.erase(w.sessions.owner, ref);
  assert.equal(answered, false);
  w.bookings.erase = async () => ({ kept: 'a sentence with their name' });
  assert.equal((await w.control.erasure(w.sessions.owner, id)).answered, false, 'only a code is an answer');
  w.bookings.erase = async () => ({ kept: 'invoice-7-years' });
  const kept = await w.control.erasure(w.sessions.owner, id);
  assert.deepEqual([kept.answered, kept.parts[0]!.state, kept.parts[0]!.reason], [true, 'kept', 'invoice-7-years']);
  w.bookings.erase = async () => 'erased';
  assert.equal((await w.control.erasure(w.sessions.owner, id)).parts[0]!.state, 'erased');
  await assert.rejects(w.control.erasure(w.sessions.operator, id), Error);
});

test('someone who withdrew consent isn’t linked again, by a review, a restore or another person', async () => {
  const ref = await add('Casey'), other = await add('Drew'), theirs = from('bookings', 'withdrawn');
  await change('link', ref, theirs); await change('link', ref, from('bookings', 'agreed'));
  const restore = w.backUp();
  await assert.rejects(w.control.withdraw(w.sessions.operator, theirs), /Unavailable/);
  await w.control.withdraw(w.sessions.owner, theirs);
  await w.control.withdraw(w.sessions.owner, theirs);
  assert.deepEqual(await links(ref), ['agreed']);
  for (const who of [ref, other]) await assert.rejects(change('link', who, theirs), /Unavailable/);
  restore();
  await w.control.reopen(w.sessions.owner);
  assert.deepEqual(await links(ref), ['agreed']);
  await assert.rejects(change('link', other, theirs), /Unavailable/);
});

test('a withdrawal while Contacts is paused is kept, and counts before it opens again', async () => {
  const ref = await add('Ellis'), theirs = from('bookings', 'paused');
  await change('link', ref, theirs);
  const restore = w.backUp(); await links(ref); restore();
  await assert.rejects(w.control.withdraw(w.sessions.owner, theirs), /back in time/);
  await assert.rejects(w.control.erase(w.sessions.owner, ref), /back in time/, 'erasing waits: this copy may miss a link');
  await w.control.reopen(w.sessions.owner);
  assert.deepEqual(await links(ref), []);
});

test('a restored store loses the people who were erased since, from its write-ahead log too', async () => {
  w.db.exec('PRAGMA journal_mode=WAL');
  const ref = await add('Frankie'), stays = await add('Glenn');
  const restore = w.backUp();
  await w.control.erase(w.sessions.owner, ref);
  restore();
  w.db.exec('PRAGMA journal_mode=WAL');
  assert.match(w.bytes.toString('latin1'), /Frankie/);
  await w.control.reopen(w.sessions.owner);
  assert.doesNotMatch(w.bytes.toString('latin1'), /Frankie/);
  assert.equal((await w.call('operator', 'read', { ref: stays })).status, 'ok');
});

test('an erasure that the store had not heard of is carried out before the next answer', async () => {
  const ref = await add('Harper');
  // Saved in the management database, and then the process stopped.
  await w.admin.query("SELECT installation.note_contacts(id,'erased',$1) FROM installation.contact_directories", [ref]);
  assert.deepEqual(await w.call('operator', 'read', { ref }), { status: 'unavailable' });
  assert.doesNotMatch(w.bytes.toString('latin1'), /Harper/);
});

test('people go when the declared time after their last change is over, whether or not anyone looks', async () => {
  const declared = JSON.parse(readFileSync(new URL('../../../plugins/contacts/plugin.json', import.meta.url), 'utf8')).tables.contact;
  assert.deepEqual(declared.keep, [{ in: declared.columns.state, days: KEEP_DAYS }]);
  const [quiet, changed, archived] = [await add('Quiet'), await add('Changed'), await add('Archived')];
  await w.call('operator', 'archive', { request: 'put-away', ref: archived, revision: 1 });
  for (const ref of [quiet, changed, archived]) age(ref, KEEP_DAYS - 1);
  assert.equal(w.control.expire(), 0);
  await w.call('operator', 'tags', { request: 'touch', ref: changed, revision: 1, tags: 'new' });
  for (const ref of [quiet, changed, archived]) age(ref, 1);
  const restore = w.backUp();
  assert.equal(w.control.expire(), 2);
  assert.equal(w.control.expire(), 0);
  assert.equal((await w.call('operator', 'read', { ref: changed })).status, 'ok');
  assert.deepEqual(await w.call('operator', 'read', { ref: quiet }), { status: 'unavailable' });
  restore();
  await w.control.reopen(w.sessions.owner);
  assert.deepEqual(await w.call('operator', 'read', { ref: archived }), { status: 'unavailable' });
  assert.doesNotMatch(w.bytes.toString('latin1'), /Quiet|Archived/);
});

test('nobody goes by age until the host has been told how long to keep people', async () => {
  const ref = await add('Unhurried');
  age(ref, KEEP_DAYS * 10);
  w.keep(null);
  try {
    assert.equal(w.control.expire(), 0);
    assert.equal((await w.call('operator', 'read', { ref })).status, 'ok');
    for (const wrong of [0, -1, 1.5, NaN, undefined]) assert.throws(() => w.keep(wrong as number), /how many days/);
  } finally { w.keep(KEEP_DAYS); }
  assert.deepEqual(await w.call('operator', 'read', { ref }), { status: 'unavailable' }, 'and then it does');
});

test('someone kept under an earlier version of the package can be erased too, with the plugins they were linked to there', async () => {
  const ref = await add('Indigo'), asked: string[] = [];
  await change('link', ref, from('bookings', 'earlier'));
  await change('link', ref, from('bookings', 'corrected')); await change('detach', ref, from('bookings', 'corrected'));
  // As a new version of the package finds them: everything is still there, under the digest of the old one.
  for (const table of ['contacts_directory', 'contacts_history', 'contacts_requests'])
    w.db.prepare(`UPDATE ${table} SET tenant=replace(tenant,?,?)`).run(w.scope.digest, 'b'.repeat(64));
  assert.deepEqual(await w.names('operator'), []);
  w.bookings.erase = async p => { asked.push(p.record); return 'erased'; };
  assert.equal((await w.control.erase(w.sessions.owner, ref)).answered, true);
  assert.deepEqual(asked, ['earlier']);
  assert.doesNotMatch(w.bytes.toString('latin1'), /Indigo/);
});
