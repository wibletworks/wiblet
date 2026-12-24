import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { keepInstallation, newClaimCode, type Installation } from '../src/installation.ts';
import { endSessions } from '../src/sessions.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Ending someone's sessions from the terminal. Everyone is invented.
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

const status = async (cookie: string) => (await on.http('GET', '/api/installation', { cookie })).status;
const wiblet = (...args: string[]) => new Promise<{ code: number; said: string }>(done => { // Against this database, as in the container.
  execFile('node', [fileURLToPath(new URL('../src/wiblet.ts', import.meta.url)), ...args], { env: { ...process.env, WIBLET_PRIVATE: work } }, (error, out, err) => done({ code: Number(error?.code ?? 0), said: out + err }));
});

test('the operator ends all of one person’s sessions, once, and open ones stop at their next request', { timeout: 60_000 }, async () => {
  keepInstallation(work, { ...state, established: true });
  const [one, two, other] = [await on.signIn(bo), await on.signIn(bo), await on.signIn(ada)];
  const live = (await on.admin.query('SELECT count(*)::int AS n FROM identity.session s JOIN identity."user" u ON u.id = s."userId" WHERE u.email = $1', [bo.email])).rows[0].n;
  assert.deepEqual([await status(one), await status(two)], [200, 200]);
  assert.deepEqual(await wiblet('end-sessions', 'BO@example.test'), { code: 0, said: `Ended all ${live} live sessions of Bo Example. An open Workbench stops at its next request. They can sign in again.\n` });
  assert.deepEqual([await status(one), await status(two), await status(other), await status(owner)], [401, 401, 200, 200]);
  // Again changes nothing.
  assert.deepEqual(await wiblet('end-sessions', bo.email), { code: 0, said: 'Bo Example has no live session. Nothing was changed.\n' });
  assert.deepEqual(await wiblet('end-sessions', 'nobody@example.test'), { code: 1, said: 'Nobody here signs in with that email address. Nothing was changed.\n' });
  assert.match((await wiblet('end-sessions')).said, /Use one of:[\s\S]*wiblet end-sessions <email>/);
  assert.equal(await status(await on.signIn(bo)), 200, 'they can sign in again');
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
});

test('a session that something holds for too long is not half ended', { timeout: 60_000 }, async () => {
  const cookies = [await on.signIn(bo), await on.signIn(bo)], holder = await on.admin.connect();
  try {
    await holder.query('SET idle_in_transaction_session_timeout = 0; BEGIN'); await holder.query('SELECT FROM identity.session ORDER BY "createdAt" DESC LIMIT 1 FOR SHARE');
    await assert.rejects(endSessions(state.database, bo.email), /so none was ended. Run it again/);
  } finally { await holder.query('ROLLBACK'); holder.release(true); }
  assert.deepEqual(await Promise.all(cookies.map(status)), [200, 200]);
});
