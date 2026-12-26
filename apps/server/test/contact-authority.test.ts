import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { contactTool as op } from '../../../internal/plugin/contact-contract.mts';
import { binding } from '../src/contact-authority.ts';
import { world, type Someone } from './contact-authority-kit.ts';
import { stopDatabase } from './installation-kit.ts';

let w: Awaited<ReturnType<typeof world>>;
before(async () => { w = await world(); });
after(async () => { await w?.stop(); stopDatabase(); });
beforeEach(async () => { await w.grant('operator'); });

const refused = async (who: Someone, why: string) => assert.rejects(w.call(who, 'create', { request: 'refused', name: 'Nobody' }), /Unavailable/, why);
const people = () => w.db.prepare('SELECT count(*) n FROM contacts_directory').get()!.n;

test('an owner gives one person the directory, and each answer is on record without what it said', async () => {
  const answers = async () => (await w.admin.query('SELECT a.* FROM installation.contact_answers a ORDER BY id')).rows;
  const earlier = (await answers()).length;
  await refused('reviewer', 'nobody gave them anything');
  assert.equal((await w.call('operator', 'create', { request: 'one', name: 'Alex' })).status, 'saved');
  assert.deepEqual(await w.names('operator'), ['Alex']);
  const kept = (await answers()).slice(earlier);
  assert.deepEqual(kept.map(a => a.actor), ['operator', 'operator']);
  assert.doesNotMatch(JSON.stringify(kept), /Alex|directory_/);
  assert.equal(JSON.stringify(kept).includes(w.sessions.operator.id), false, 'the session ID isn’t kept either');
});

test('a grant covers its own operations, people and time, and a new one replaces it', async () => {
  const { ref } = await w.call('operator', 'create', { request: 'two', name: 'Blake' });
  await w.grant('operator', { operations: [op('list'), op('create')], contacts: [ref] });
  assert.deepEqual(await w.send(w.sessions.operator, { tools: true }), { status: 'ok', operations: [op('list'), op('create')] });
  assert.deepEqual(await w.names('operator'), ['Blake'], 'only who is on the list');
  assert.deepEqual(await w.call('operator', 'create', { request: 'three', name: 'Casey' }), { status: 'unavailable' });
  assert.deepEqual(await w.call('operator', 'archive', { request: 'four', ref, revision: 1 }), { status: 'unavailable' });
  const live = (await w.control.grants(w.sessions.owner)).filter(g => g.actor === 'operator');
  assert.deepEqual([live.length, live[0]!.works, live[0]!.contacts], [1, true, [ref]]);
  // PostgreSQL's own clock decides, so an ended time is made here as an administrator could not by accident.
  await w.admin.query('ALTER TABLE installation.contact_grants DISABLE TRIGGER keep_grant');
  await w.admin.query("UPDATE installation.contact_grants SET created=now()-interval '2 hours', expires=now()-interval '1 second' WHERE id=$1", [live[0]!.id]);
  await w.admin.query('ALTER TABLE installation.contact_grants ENABLE TRIGGER keep_grant');
  await refused('operator', 'its time is over');
});

test('only an owner who passed the authenticator can give or end a grant, and only to someone on the site', async () => {
  const asked = { actor: 'reviewer', purpose: 'use' as const, operations: [op('list')], contacts: null, sources: [], hours: 1 };
  await assert.rejects(w.control.grant(w.sessions.operator, asked), /Unavailable/, 'not an owner');
  await assert.rejects(w.signIn('owner', false).then(s => w.control.grant(s, asked)), /Unavailable/, 'a session without the authenticator');
  await assert.rejects(w.control.grant({ ...w.sessions.owner, id: 'ended' }, asked), { name: 'Error' }, 'signed out');
  await assert.rejects(w.grant('visitor'), /Unavailable/, 'no access to the site');
  await assert.rejects(w.grant('reviewer', { operations: ['contacts_directory_everything_v1'] }), /Unavailable/);
  await assert.rejects(w.grant('reviewer', { operations: [] }), /contact_grants/);
  await assert.rejects(w.grant('reviewer', { hours: 721 }), /Unavailable/);
  for (const contacts of [undefined, 'all', {}]) await assert.rejects(w.grant('reviewer', { contacts } as never), /Unavailable/, 'the whole directory only when it says null');
  const [mine] = (await w.control.grants(w.sessions.owner)).filter(g => g.actor === 'operator');
  await assert.rejects(w.control.end(w.sessions.operator, mine!.id), /Unavailable/);
  await assert.rejects(w.control.grants(w.sessions.operator), /Unavailable/);
  assert.equal((await w.control.grants(w.sessions.owner)).some(g => g.actor !== 'operator'), false, 'nothing was given');
});

test('a grant stops with the person’s access and with the owner who gave it', async () => {
  await w.admin.query("DELETE FROM drafts.members WHERE actor='operator'");
  await refused('operator', 'no longer on the site');
  await w.admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ('studio','operator','{editor}')");
  assert.ok(await w.names('operator'));
  await w.admin.query("UPDATE drafts.site_owners SET credentials_epoch=credentials_epoch+1 WHERE actor='owner'");
  await refused('operator', 'the owner’s sign-in changed since');
  assert.equal((await w.control.grants(w.sessions.owner)).find(g => g.actor === 'operator')!.works, false);
});

test('ending a grant waits for an answer under way, and nothing follows it', async () => {
  const id = await w.grant('operator');
  let ending: Promise<void> | undefined, ended = false;
  const saved = await w.call('operator', 'create', { request: 'five', name: 'Drew' }, async () => {
    ending = w.control.end(w.sessions.owner, id).then(() => { ended = true; });
    await delay(300);
    assert.equal(ended, false);
  });
  assert.equal(saved.status, 'saved');
  await ending;
  await refused('operator', 'ended');
  await w.control.end(w.sessions.owner, id); // Asking again changes nothing.
  const { rows } = await w.admin.query("SELECT count(*)::int n FROM installation.contact_ledger WHERE subject=$1", [id]);
  assert.equal(rows[0].n, 1);
});

test('the server’s own login can’t reach the tables or change what was recorded', async () => {
  for (const sql of ['SELECT * FROM installation.contact_grants', 'UPDATE installation.contact_directories SET turn=0', 'DELETE FROM installation.contact_ledger',
    "SELECT installation.note_contacts(1,'ended','x')", "SELECT installation.live_contact_grant(1,'x','operator','use')"]) await assert.rejects(w.pool.query(sql), { code: '42501' }, sql);
  for (const sql of ['UPDATE installation.contact_ledger SET subject=subject', 'DELETE FROM installation.contact_answers', 'TRUNCATE installation.contact_ledger'])
    await assert.rejects(w.admin.query(sql), /contact records are kept/, sql);
  await assert.rejects(w.admin.query("UPDATE installation.contact_grants SET expires=expires+interval '1 day'"), /can only be ended/);
});

test('a restored store stays closed until an owner reopens it', async () => {
  const restore = w.backUp();
  await w.call('operator', 'create', { request: 'six', name: 'Ellis' });
  const later = people();
  restore();
  await assert.rejects(w.names('operator'), /back in time/);
  await assert.rejects(w.control.reopen(w.sessions.operator), /Unavailable/, 'not for an operator');
  await assert.rejects(w.names('operator'), /back in time/);
  await w.control.reopen(w.sessions.owner);
  assert.equal((await w.names('operator')).includes('Ellis'), false);
  assert.equal(Number(people()), Number(later) - 1);
});

/** What an older management backup would hold: this grant is live and the ledger ends before its entry. */
async function asBefore(id: string) {
  await w.admin.query('ALTER TABLE installation.contact_grants DISABLE TRIGGER keep_grant; ALTER TABLE installation.contact_ledger DISABLE TRIGGER keep_ledger');
  await w.admin.query('ALTER TABLE installation.contact_answers DISABLE TRIGGER keep_answers');
  await w.admin.query('DELETE FROM installation.contact_answers a USING installation.contact_grants g, installation.contact_grants old WHERE a.grant_id=g.id AND old.id=$1 AND g.created>old.created', [id]);
  await w.admin.query('DELETE FROM installation.contact_grants g USING installation.contact_grants old WHERE old.id=$1 AND g.created>old.created', [id]);
  await w.admin.query('UPDATE installation.contact_grants SET ended=NULL, ended_by=NULL WHERE id=$1', [id]);
  await w.admin.query('DELETE FROM installation.contact_ledger WHERE seq>=(SELECT seq FROM installation.contact_ledger WHERE subject=$1)', [id]);
  await w.admin.query('UPDATE installation.contact_directories d SET head=l.seq, digest=l.digest FROM (SELECT * FROM installation.contact_ledger ORDER BY seq DESC LIMIT 1) l');
}

test('no store can push the count out of reach', async () => {
  const hold = async (turn: string) => (await w.pool.query('SELECT installation.hold_contacts($1,$2,$3,$4,$5)::text AS got',
    [JSON.stringify(w.scope), 'operator', binding(w.sessions.operator), 'use', `{"turn":${turn},"seq":0,"digest":""}`])).rows[0].got;
  for (const turn of ['9000000000000000000', '4503599627370496', '-1']) assert.deepEqual(JSON.parse(await hold(turn)), { paused: true }, turn);
  assert.ok(await w.names('operator'));
  // A management database that went back a long way, without missing anything that matters, opens again.
  w.db.exec('UPDATE contacts_mark SET turn=turn+2000000');
  await assert.rejects(w.names('operator'), /back in time/);
  await w.control.reopen(w.sessions.owner);
  assert.ok(await w.names('operator'));
});

test('a management database from before a grant ended can’t bring it back', async () => {
  const other = await w.grant('reviewer'), id = await w.grant('operator');
  await w.names('operator');
  await w.control.end(w.sessions.owner, id);
  await asBefore(id);
  await assert.rejects(w.names('operator'), /back in time/);
  await assert.rejects(w.control.reopen(w.sessions.owner), /back in time/, 'nothing left says what was ended');
  await assert.rejects(w.control.end(w.sessions.owner, other), /back in time/);
  await assert.rejects(w.names('operator'), /back in time/, 'another entry in the same place doesn’t pass for the lost one');
  await w.stop(); w = await world(); // This one stays paused.
});

test('nor can it bring back a grant that a narrower one replaced', async () => {
  await w.grant('operator'); // So that the ledger has an earlier entry to go back to.
  const wide = await w.grant('operator');
  await w.names('operator');
  await w.grant('operator', { operations: [op('list')] });
  await asBefore(wide);
  await assert.rejects(w.names('operator'), /back in time/);
});
