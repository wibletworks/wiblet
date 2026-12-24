import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identityPool, PEOPLE_TURN } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// One's own account, on an installation without a site: it needs none. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-account-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic words for bo' }, NEXT = 'other synthetic words';
let state: Installation, on: Running, here: string, there: string, his: string;
const printed: string[] = [];
const get = async (cookie: string | undefined, path = '/api/account') => on.http('GET', path, { cookie }), post = (cookie: string | undefined, what: string, body: unknown, more = {}) => on.http('POST', `/api/account/${what}`, { cookie, body, ...more });
const said = (r: { status: number; json: any }) => [r.status, r.json.error ?? r.json.status];
const change = (cookie: string, current: unknown, password: unknown) => post(cookie, 'password', { current, password });
before(async () => {
  const error = console.error; console.error = (...words: unknown[]) => { printed.push(words.join(' ')); error(...words); };
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const accounts = identityPool(state.database); try { await addPerson(accounts, state.secret, bo); } finally { await accounts.end(); }
  here = await on.signIn(ada); there = await on.signIn(ada); his = await on.signIn(bo);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('only someone signed in has one, and it is only theirs', async () => {
  for (const cookie of [undefined, 'wiblet.session_token=made.up']) {
    assert.equal((await get(cookie)).status, 401);
    for (const what of ['name', 'password', 'sign-out-others']) assert.deepEqual(said(await post(cookie, what, {})), [401, 'signed-out'], what);
  }
  assert.deepEqual(said(await post(here, 'name', { name: 'X' }, { origin: 'http://elsewhere.test' })), [403, 'wrong-origin']);
  const mine = (await get(here)).json.sessions;
  assert.deepEqual([mine.map((s: any) => s.current).sort(), (await get(his)).json.sessions.length], [[false, true], 1]);
  assert.ok(mine.every((s: any) => Math.abs(Date.parse(s.until) - Date.parse(s.at) - 12 * 3_600_000) <= 1000), 'both are told to the second');
  assert.deepEqual([Object.keys(mine[0]).sort(), (await on.http('GET', '/api/account', { cookie: here })).text.includes(here.split('=')[1]!)], [['agent', 'at', 'current', 'until'], false], 'nothing that proves one');
  const browser = await on.http('POST', '/api/auth/sign-in/email', { body: { email: bo.email, password: bo.password }, from: '127.0.3.1', 'user-agent': 'Example/1.0' });
  assert.equal((await get(String(browser.headers['set-cookie'][0]).split(';')[0])).json.sessions[0].agent, 'Example/1.0');
});

test('a name changes for everyone who reads it', async () => {
  for (const name of ['', ' ', 'A\nB', 'x'.repeat(101), 7, undefined, '\u200b']) assert.deepEqual(said(await post(here, 'name', { name })), [422, 'name'], String(name));
  assert.deepEqual((await post(here, 'name', { name: ' Ada B. Example ', id: 'someone else' })).json, { status: 'saved', name: 'Ada B. Example' });
  assert.equal((await get(here, '/api/auth/get-session')).json.user.name, 'Ada B. Example');
  assert.deepEqual((await on.admin.query('SELECT name FROM identity."user" ORDER BY name')).rows.map(r => r.name), ['Ada B. Example', 'Bo Example']);
});

test('a password changes only with the current one, and ends the other sessions', async () => {
  for (const password of ['too short', 'x'.repeat(129), undefined]) assert.deepEqual(said(await change(here, ada.password, password)), [422, 'password']);
  for (const current of ['not it at all, no', undefined]) assert.deepEqual(said(await change(here, current, NEXT)), [403, 'current']);
  assert.equal((await get(there)).status, 200);
  assert.deepEqual((await change(here, ada.password, NEXT)).json, { status: 'saved', ended: 1 });
  assert.deepEqual([(await get(here)).status, (await get(there)).status, (await get(his)).status], [200, 401, 200]);
  await assert.rejects(on.signIn(ada), /401/); there = await on.signIn({ ...ada, password: NEXT });
  // Two at once with the same current one: the second finds it isn't any more.
  const both = await Promise.all([change(here, NEXT, `${NEXT} a`), change(there, NEXT, `${NEXT} b`)]);
  assert.deepEqual(both.map(r => r.status).filter(s => s === 200).length, 1, both.map(r => r.text).join());
  const won = both[0]!.status === 200 ? 'a' : 'b'; await on.signIn({ ...ada, password: `${NEXT} ${won}` });
  here = await on.signIn({ ...ada, password: `${NEXT} ${won}` });
});

test('someone let in with a password that is changed or taken away meanwhile isn’t in', { timeout: 60_000 }, async () => {
  const live = async () => (await on.admin.query(`SELECT count(*)::int AS n FROM identity.session s JOIN identity."user" u ON u.id = s."userId" WHERE u.email = $1`, [bo.email])).rows[0].n, before = await live();
  const waits = async () => { while (!(await on.admin.query("SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).rowCount) await new Promise(r => setTimeout(r, 20)); };
  const kept = (await on.admin.query(`SELECT a.* FROM identity.account a JOIN identity."user" u ON u.id = a."userId" WHERE u.email = $1`, [bo.email])).rows[0];
  for (const change of [`UPDATE identity.account SET password = 'another' WHERE id = $1`, 'DELETE FROM identity.account WHERE id = $1']) {
    const client = await on.admin.connect();
    try {
      await client.query('BEGIN'); await client.query(PEOPLE_TURN); // As changing a password, a new way in and taking access away all do.
      const coming = on.http('POST', '/api/auth/sign-in/email', { body: { email: 'BO@example.test', password: bo.password }, from: `127.0.4.${change.length}` });
      await waits(); assert.equal(await live(), before + 1, 'their password was right when it was checked');
      await client.query(change, [kept.id]); await client.query('COMMIT');
      const r = await coming; assert.deepEqual([said(r), r.headers['set-cookie']], [[401, 'password'], undefined]);
      assert.equal(await live(), before);
    } finally { client.release(); }
    if (change.startsWith('UPDATE')) await on.admin.query('UPDATE identity.account SET password = $2 WHERE id = $1', [kept.id, kept.password]);
  }
  const names = Object.keys(kept); await on.admin.query(`INSERT INTO identity.account (${names.map(n => `"${n}"`)}) VALUES (${names.map((_, i) => `$${i + 1}`)})`, Object.values(kept));
  his = await on.signIn(bo);
});

test('a session that was left open can’t be used to guess it, and nobody else is held up', async () => {
  for (let n = 0; n < 5; n++) assert.deepEqual(said(await change(his, `guess number ${n}`, NEXT)), [403, 'current']);
  assert.deepEqual(said(await change(his, bo.password, NEXT)), [429, 'wait'], 'even the right one waits');
  assert.deepEqual(said(await change(here, 'wrong', NEXT)), [403, 'current']);
  await on.signIn(bo);
});

test('signing out everywhere else keeps this one, is on record, and is safe to repeat', async () => {
  const other = await on.signIn(bo), live = (await get(his)).json.sessions.length;
  assert.deepEqual((await post(his, 'sign-out-others', {})).json, { status: 'saved', ended: live - 1 });
  assert.deepEqual([(await get(other)).status, (await get(his)).json.sessions.length, (await post(his, 'sign-out-others', {})).json.ended], [401, 1, 0]);
  assert.deepEqual([...new Set((await get(here, '/api/sign-ins')).json.signIns.slice(0, live - 1).map((s: any) => `${s.person.name} ${s.what}`))], ['Bo Example signed-out']);
  // One of their own saves elsewhere is waited for, and it doesn't wait for this in turn.
  const elsewhere = await on.signIn(bo), [saved, ended] = await Promise.all([post(elsewhere, 'name', { name: 'Bo Saved' }), post(his, 'sign-out-others', {})]);
  assert.equal(ended.status, 200); assert.ok(saved.status === 200 || saved.status === 401, saved.text); assert.equal((await get(elsewhere)).status, 401);
  assert.doesNotMatch(printed.join('\n'), /synthetic|guess|example\.test/);
});
