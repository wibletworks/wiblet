import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { binding } from '../src/contact-authority.ts';
import { world, type Someone } from './contact-authority-kit.ts';
import { stopDatabase } from './installation-kit.ts';

let w: Awaited<ReturnType<typeof world>>, made = 0;
before(async () => { w = await world(); });
after(async () => { await w?.stop(); stopDatabase(); });
beforeEach(async () => { await w.grant('operator'); await reviewer(); });

const reviewer = (who: Someone = 'reviewer', more = {}) => w.grant(who, { purpose: 'review', operations: [], ...more });
const guest = (record: string) => ({ source: 'bookings', instance: 'tours', record, slot: 'guest' });
const add = async (name: string): Promise<string> => (await w.call('operator', 'create', { request: `add-${++made}`, name })).ref;
const ask = (ref: string, record: string, action: 'link' | 'detach' = 'link', who: Someone = 'operator') =>
  w.control.ask(w.sessions[who], { action, ref, participant: guest(record), evidence: 'proof-' + record });
const decide = (id: string, yes = true, revision = 1, who: Someone = 'reviewer') => w.control.decide(w.sessions[who], id, yes, revision);
const carryOut = (ref: string, review: string, action: 'link' | 'detach' = 'link') => w.call('operator', action, { request: `do-${++made}`, ref, review });
const links = async (ref: string) => ((await w.call('operator', 'read', { ref })).person.history ?? []).map((h: { record: string; action: string }) => `${h.record} ${h.action}`);

test('a link needs a second person, who sees whom it is about, and counts once', async () => {
  const ref = await add('Alex'), id = await ask(ref, 'one');
  assert.equal(await ask(ref, 'one'), id, 'asking again is the same request');
  assert.deepEqual(await carryOut(ref, id), { status: 'not-applied' }, 'not decided yet');
  const [open] = await w.control.reviews(w.sessions.reviewer);
  assert.deepEqual({ ...open, expires: '' }, { id, action: 'link', ref, participant: guest('one'), evidence: 'proof-one', actor: 'operator', expires: '',
    person: { ref, name: 'Alex', state: 'active', revision: 1 } });
  await decide(id);
  await assert.rejects(decide(id, false), /Unavailable/, 'decided once');
  assert.equal((await carryOut(ref, id)).status, 'saved');
  assert.deepEqual(await carryOut(ref, id), { status: 'not-applied' }, 'used');
  const off = await ask(ref, 'one', 'detach');
  await decide(off);
  assert.equal((await carryOut(ref, off, 'detach')).status, 'saved');
  assert.deepEqual(await links(ref), ['one link', 'one detach']);
  const { rows } = await w.admin.query('SELECT * FROM installation.contact_reviews');
  assert.doesNotMatch(JSON.stringify(rows), /Alex/);
});

test('nobody decides their own request, or one from somebody they gave the grant to', async () => {
  const ref = await add('Blake'), id = await ask(ref, 'two');
  await reviewer('operator'); await reviewer('owner');
  for (const who of ['operator', 'owner'] as const) {
    assert.deepEqual(await w.control.reviews(w.sessions[who]), []);
    await assert.rejects(decide(id, true, 1, who), /Unavailable/, who);
  }
  await assert.rejects(ask(ref, 'two', 'link', 'reviewer'), /Unavailable/, 'deciding isn’t asking');
  await assert.rejects(w.call('reviewer', 'list', { query: '', state: 'active', offset: 0 }), /Unavailable/, 'or reading the directory');
});

test('nobody chooses who reviews their own request', async () => {
  await w.grant('owner');
  const ref = await add('Quinn'), id = await ask(ref, 'chosen', 'link', 'owner');
  assert.deepEqual(await w.control.reviews(w.sessions.reviewer), [], 'the owner who asks gave this reviewer their grant');
  await assert.rejects(decide(id), /Unavailable/);
  const theirs = await ask(ref, 'chosen');
  assert.deepEqual((await w.control.reviews(w.sessions.reviewer)).map(r => r.id), [theirs], 'somebody else’s is fine');
});

test('a refusal, a change since, and an ended grant on either side leave nothing linked', async () => {
  const ref = await add('Casey');
  const no = await ask(ref, 'refused'); await decide(no, false);
  assert.deepEqual(await carryOut(ref, no), { status: 'not-applied' });

  const renamed = await ask(ref, 'renamed');
  await w.call('operator', 'edit', { request: `edit-${++made}`, ref, revision: 1, name: 'Casey B' });
  assert.deepEqual(await w.control.reviews(w.sessions.reviewer), [], 'no longer the person it was about');
  await assert.rejects(decide(renamed, true, 2), /Unavailable/);

  const late = await ask(ref, 'late'); await decide(late, true, 2);
  await w.call('operator', 'edit', { request: `edit-${++made}`, ref, revision: 2, name: 'Casey C' });
  assert.deepEqual(await carryOut(ref, late), { status: 'not-applied' }, 'changed after the approval');

  const seen = await ask(ref, 'seen');
  await assert.rejects(decide(seen, true, 2), /Unavailable/, 'the reviewer looked at an older name');
  await decide(seen, true, 3);
  await reviewer();
  assert.deepEqual(await carryOut(ref, seen), { status: 'not-applied' }, 'the grant the reviewer decided with has ended');

  const mine = await ask(ref, 'mine'); await decide(mine, true, 3);
  await w.grant('operator');
  assert.deepEqual(await carryOut(ref, mine), { status: 'not-applied' }, 'and so has the one it was asked with');
  assert.deepEqual(await links(ref), []);
});

test('a record that either person may not see can’t be asked for, decided or shown', async () => {
  const ref = await add('Drew');
  await assert.rejects(w.control.ask(w.sessions.operator, { action: 'link', ref, participant: { ...guest('x'), source: 'orders' }, evidence: 'proof' }), /Unavailable/);
  const id = await ask(ref, 'hidden');
  w.bookings.hidden.add('hidden');
  assert.deepEqual(await w.control.reviews(w.sessions.reviewer), []);
  await assert.rejects(decide(id), /Unavailable/);
  await assert.rejects(ask(ref, 'hidden'), /Unavailable/);
  w.bookings.hidden.clear();
  await reviewer('reviewer', { sources: [] });
  assert.deepEqual(await w.control.reviews(w.sessions.reviewer), []);
  await reviewer('reviewer', { contacts: [await add('Someone else')] });
  assert.deepEqual(await w.control.reviews(w.sessions.reviewer), []);
});

test('a restore can’t bring back a detached link or use an older approval', async () => {
  const ref = await add('Ellis');
  const id = await ask(ref, 'mistake'); await decide(id); await carryOut(ref, id);
  const waiting = await ask(ref, 'waiting'); await decide(waiting);
  const restore = w.backUp();
  const off = await ask(ref, 'mistake', 'detach'); await decide(off); await carryOut(ref, off, 'detach');
  assert.deepEqual(await links(ref), ['mistake link', 'mistake detach']);
  restore();
  await assert.rejects(links(ref), /back in time/);
  await w.control.reopen(w.sessions.owner);
  assert.deepEqual(await links(ref), ['mistake link', 'mistake detach']);
  assert.deepEqual(await carryOut(ref, waiting), { status: 'not-applied' });
  // A link made after that, with its own review, isn't undone by the next restore.
  const again = await ask(ref, 'mistake'); await decide(again); await carryOut(ref, again);
  const second = w.backUp(); await links(ref); second();
  await w.control.reopen(w.sessions.owner);
  assert.deepEqual(await links(ref), ['mistake link', 'mistake detach', 'mistake link']);
});

test('one person’s open requests are limited, and a decision can’t be rewritten', async () => {
  const ref = await add('Frankie');
  for (let i = 0; i < 50; i++) await ask(ref, 'many-' + i);
  await assert.rejects(ask(ref, 'many-50'), /Unavailable/);
  await assert.rejects(w.admin.query("UPDATE installation.contact_reviews SET expires=now()+interval '1 year'"), /decided once/);
  await assert.rejects(w.admin.query('DELETE FROM installation.contact_reviews'), /decided once/);
  await assert.rejects(w.pool.query('SELECT * FROM installation.contact_reviews'), { code: '42501' });
});

test('the server’s login can’t act for somebody without a session of theirs that passed the authenticator', async () => {
  const ref = await add('Gale'), id = await ask(ref, 'forged'), place = JSON.stringify(w.scope);
  const weak = await w.signIn('reviewer', false);
  for (const session of ['', 'guessed', binding(w.sessions.operator), binding(weak)]) {
    const { rows } = await w.pool.query('SELECT installation.decide_contact_review($1,$2,$3,$4,true) AS yes', [place, 'reviewer', session, id]);
    assert.notEqual(rows[0].yes, 't', session);
    for (const sql of ["installation.contact_reviews_for($1,'reviewer',$2)", "installation.approved_contact_reviews($1,'operator',$2)",
      `installation.hold_contacts($1,'reviewer',$2,'review','{"turn":0,"seq":0,"digest":""}')`, "installation.ask_contact_review($1,'reviewer',$2,'{}')"]) {
      if (session === binding(w.sessions.operator) && sql.includes('operator')) continue;
      assert.equal((await w.pool.query(`SELECT ${sql} AS got`, [place, session])).rows[0].got, null, sql);
    }
  }
  assert.deepEqual(await carryOut(ref, id), { status: 'not-applied' });
});
