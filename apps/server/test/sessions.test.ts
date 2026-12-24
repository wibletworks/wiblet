import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { establish, keepInstallation, newClaimCode, type Installation } from '../src/installation.ts';
import { endSessions } from '../src/sessions.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Who signed in and out, and ending someone's sessions from the terminal. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-sessions-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, bo = { ...ada, name: 'Bo Example', email: 'bo@example.test' };
let state: Installation, on: Running, owner: string;
before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const accounts = identityPool(state.database);
  try { await addPerson(accounts, state.secret, bo); } finally { await accounts.end(); }
  owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const page = async (cookie: string | undefined, more = '') => (await on.http('GET', `/api/sign-ins${more}`, { cookie })).json;
/** Newest first, as the owner reads it. */
const told = async (n: number) => (await page(owner)).signIns.slice(0, n).map((s: any) => `${s.person.name} ${s.what}`);
const status = async (cookie: string) => (await on.http('GET', '/api/installation', { cookie })).status;
const wiblet = (...args: string[]) => new Promise<{ code: number; said: string }>(done => { // Against this database, as in the container.
  execFile('node', [fileURLToPath(new URL('../src/wiblet.ts', import.meta.url)), ...args], { env: { ...process.env, WIBLET_PRIVATE: work } }, (error, out, err) => done({ code: Number(error?.code ?? 0), said: out + err }));
});

test('an owner sees who signed in and out, before there is a site, and nobody else does', async () => {
  const cookie = await on.signIn(bo);
  assert.equal((await on.http('POST', '/api/auth/sign-in/email', { body: { email: bo.email, password: 'not the password at all' }, from: '127.0.1.200' })).status, 401);
  assert.equal((await on.http('POST', '/api/auth/sign-out', { cookie, body: {} })).status, 200);
  assert.equal((await on.http('POST', '/api/auth/sign-out', { cookie, body: {} })).status, 200);
  const said = await page(owner);
  assert.deepEqual([said.status, said.more], ['ok', false]);
  assert.deepEqual(await told(9), ['Bo Example signed-out', 'Bo Example signed-in', 'Ada Example signed-in'], 'once each, and a wrong password is not a sign-in');
  for (const { id, at, person, ...rest } of said.signIns) { assert.ok(Math.abs(Date.parse(at) - Date.now()) < 60_000 && Number.isInteger(id) && person.id); assert.deepEqual(Object.keys(rest), ['what']); }
  // Nothing in the answer or the table could be used to sign in, or says where from.
  const kept = JSON.stringify([said, (await on.admin.query('SELECT * FROM sign_ins')).rows]), secrets = (await on.admin.query('SELECT id, token FROM identity.session')).rows.flatMap(r => [r.id, r.token]);
  for (const x of [...secrets, ada.email, bo.email, ada.password, '127.0']) assert.ok(!kept.includes(x));

  const other = await on.signIn(bo);
  assert.deepEqual(await page(other), { status: 'denied' });
  assert.deepEqual(await page(undefined), { error: 'signed-out' });
  assert.deepEqual([(await on.http('GET', '/api/sign-ins', { cookie: owner, 'sec-fetch-site': 'cross-site' })).status, (await on.http('GET', '/api/sign-ins?before=x', { cookie: owner })).status, (await on.http('POST', '/api/sign-ins', { cookie: owner, body: {} })).status], [403, 400, 404]);
});

test('it comes a hundred at a time, newest first, with nothing missed or repeated', async () => {
  await on.admin.query("INSERT INTO sign_ins (actor, what) SELECT 'gone', 'signed-in' FROM generate_series(1, 205)");
  const all = (await on.admin.query('SELECT id::int FROM sign_ins ORDER BY id DESC')).rows.map(r => r.id), seen: any[] = [];
  for (let more = '', left = true; left; more = `?before=${seen.at(-1).id}`) { const p = await page(owner, more); assert.ok(p.signIns.length <= 100); seen.push(...p.signIns); left = p.more; }
  assert.deepEqual(seen.map(s => s.id), all);
  assert.deepEqual(seen[0].person, { id: 'gone' }, 'someone who isn’t here any more has no name');
});

test('the operator ends all of one person’s sessions, once, and open ones stop at their next request', { timeout: 60_000 }, async () => {
  keepInstallation(work, { ...state, established: true });
  const [one, two, other] = [await on.signIn(bo), await on.signIn(bo), await on.signIn(ada)];
  const live = (await on.admin.query('SELECT count(*)::int AS n FROM identity.session s JOIN identity."user" u ON u.id = s."userId" WHERE u.email = $1', [bo.email])).rows[0].n;
  assert.deepEqual([await status(one), await status(two)], [200, 200]);
  assert.deepEqual(await wiblet('end-sessions', 'BO@example.test'), { code: 0, said: `Ended all ${live} live sessions of Bo Example. An open Workbench stops at its next request. They can sign in again.\n` });
  assert.deepEqual([await status(one), await status(two), await status(other), await status(owner)], [401, 401, 200, 200]);
  assert.deepEqual(await told(live + 1), [...Array(live).fill('Bo Example ended'), 'Ada Example signed-in']);
  // Again changes nothing and records nothing.
  assert.deepEqual(await wiblet('end-sessions', bo.email), { code: 0, said: 'Bo Example has no live session. Nothing was changed.\n' });
  assert.deepEqual(await wiblet('end-sessions', 'nobody@example.test'), { code: 1, said: 'Nobody here signs in with that email address. Nothing was changed.\n' });
  assert.match((await wiblet('end-sessions')).said, /Use one of:[\s\S]*wiblet end-sessions <email>/);
  assert.equal((await told(live + 1)).at(-1), 'Ada Example signed-in');
  assert.equal(await status(await on.signIn(bo)), 200, 'they can sign in again');
  assert.deepEqual(await told(1), ['Bo Example signed-in']);
});

test('ending waits for a save already under way, and nothing is saved after it', { timeout: 60_000 }, async () => {
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  const { id } = (await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Salt paper', operationId: 'a' } })).json, at = `/api/exhibitions/${id}/draft`;
  const { body } = (await on.http('GET', at, { cookie: owner })).json.draft;
  const save = (operationId: string, baseRevision: number, title: string) => on.http('POST', at, { cookie: owner, body: { draftId: id, operationId, baseRevision, body: { ...body, title } } });
  const waiting = async (n: number) => {
    for (let i = 0; i < 200; i++) { if ((await on.admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows[0].n >= n) return; await delay(20); }
    assert.fail('nothing waited for the lock');
  };
  const holder = await on.admin.connect();
  try {
    await holder.query('BEGIN; SELECT FROM drafts FOR UPDATE');
    const saving = save('under-way', 1, 'Under way'); await waiting(1);
    let done = false;
    const ending = endSessions(state.database, ada.email).then(r => { done = true; return r; }); await waiting(2);
    assert.equal(done, false);
    await holder.query('COMMIT');
    assert.deepEqual((await saving).json, { status: 'saved', revision: 2 });
    assert.ok((await ending).ended >= 1);
  } finally { await holder.query('ROLLBACK'); holder.release(); }
  assert.deepEqual([(await save('after', 2, 'After')).status, (await save('under-way', 1, 'Under way')).status], [401, 401]);
  owner = await on.signIn(ada);
  const { draft } = (await on.http('GET', at, { cookie: owner })).json;
  assert.deepEqual([draft.revision, draft.body.title], [2, 'Under way']);
  assert.deepEqual(await told(2), ['Ada Example signed-in', 'Ada Example ended']);
});

test('a session that something holds for too long is not half ended', { timeout: 60_000 }, async () => {
  const cookies = [await on.signIn(bo), await on.signIn(bo)], holder = await on.admin.connect();
  try {
    await holder.query('SET idle_in_transaction_session_timeout = 0; BEGIN'); await holder.query('SELECT FROM identity.session ORDER BY "createdAt" DESC LIMIT 1 FOR SHARE');
    await assert.rejects(endSessions(state.database, bo.email), /so none was ended. Run it again/);
  } finally { await holder.query('ROLLBACK'); holder.release(true); }
  assert.deepEqual(await Promise.all(cookies.map(status)), [200, 200]);
  assert.deepEqual(await told(1), ['Bo Example signed-in']);
});

test('one taken out of the table by hand is told apart, and one past its time was over already', async () => {
  await endSessions(state.database, bo.email);
  await on.signIn(bo);
  const theirs = `"userId" = (SELECT id FROM identity."user" WHERE email = '${bo.email}')`;
  await on.admin.query(`DELETE FROM identity.session WHERE ${theirs}`);
  assert.deepEqual(await told(1), ['Bo Example removed']);
  const cookie = await on.signIn(bo);
  await on.admin.query(`UPDATE identity.session SET "expiresAt" = clock_timestamp() - interval '1 second' WHERE ${theirs}`);
  assert.deepEqual(await told(2), ['Bo Example removed', 'Bo Example signed-in']);
  assert.equal(await status(cookie), 401); // Which clears it away.
  assert.deepEqual([await endSessions(state.database, bo.email), await told(2)], [{ name: 'Bo Example', ended: 0 }, ['Bo Example removed', 'Bo Example signed-in']]);
});

test('a sign-in that can’t be recorded doesn’t happen', async () => {
  const count = async () => (await on.admin.query('SELECT count(*)::int AS n FROM identity.session')).rows[0].n, before = await count(), print = console.error;
  await on.admin.query("ALTER TABLE sign_ins ADD CONSTRAINT full_up CHECK (actor = '') NOT VALID");
  console.error = () => {}; // The server names the failure there.
  try { await assert.rejects(on.signIn(bo), /answered 503/); } finally { console.error = print; await on.admin.query('ALTER TABLE sign_ins DROP CONSTRAINT full_up'); }
  assert.equal(await count(), before);
});

test('neither login can read or change the record, and nobody can rewrite it', async () => {
  const drafts = draftsPool(state.database), accounts = identityPool(state.database);
  try {
    for (const pool of [drafts, accounts]) for (const sql of ['SELECT * FROM drafts.sign_ins', "INSERT INTO drafts.sign_ins (actor, what) VALUES ('x', 'signed-in')", 'DELETE FROM drafts.sign_ins', 'SELECT drafts.sign_in_page(NULL)']) await assert.rejects(pool.query(sql), { code: '42501' }, sql);
    await assert.rejects(accounts.query("SELECT installation.read_sign_ins('x', NULL)"), { code: '42501' });
  } finally { await Promise.all([drafts.end(), accounts.end()]); }
  for (const sql of ['DELETE FROM sign_ins', "UPDATE sign_ins SET actor = 'x'", 'TRUNCATE sign_ins']) await assert.rejects(on.admin.query(sql), /cannot change/, sql);
});

test('an installation from before the record starts one when it is set up again', async () => {
  await on.admin.query('DROP TABLE sign_ins; DROP FUNCTION record_session CASCADE; DROP FUNCTION sign_in_page CASCADE; DROP FUNCTION read_sign_ins; DROP FUNCTION installation.read_sign_ins');
  const cookie = await on.signIn(bo);
  await establish({ ...state, established: true }); await establish({ ...state, established: true });
  assert.deepEqual((await page(owner)).signIns, []);
  await on.http('POST', '/api/auth/sign-out', { cookie, body: {} });
  assert.deepEqual(await told(2), ['Bo Example signed-out'], 'only how it ended, since when it began isn’t known');
});
