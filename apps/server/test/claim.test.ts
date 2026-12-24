import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftsPool, identityPool, setUp } from '../src/database.ts';
import { establish, freshInstallation, nameOf, newClaimCode, type Installation } from '../src/installation.ts';
import { freePort } from '../src/local.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'Ada@Example.test', password: 'synthetic password 1' };

let state: Installation, on: Running;
before(async () => { state = await bare(); on = await run(state, entry); });
after(async () => { await on?.stop(); stopDatabase(); });
/** Every test but the last leaves it unclaimed. */
const claim = (code: string, more: object = {}, headers: object = {}) => on.http('POST', '/api/claim', { body: { code, ...ada, ...more }, ...headers });
const people = async () => (await on.admin.query('SELECT count(*)::int AS n FROM identity."user"')).rows[0].n;
const said = (r: { status: number; json: any }) => [r.status, r.json.error ?? r.json.status];

test('a new installation has nobody and nothing in it, and says how to claim it', async () => {
  assert.deepEqual((await on.http('GET', '/api/setup')).json, { claimed: false, command: 'pnpm wiblet claim', installation: nameOf(state) });
  assert.ok(nameOf(state).length === 8 && state.id.startsWith(nameOf(state)));
  for (const table of ['identity."user"', 'drafts.drafts', 'drafts.site_owners', 'drafts.link_targets', 'installation.claim_code']) {
    assert.equal((await on.admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0, table);
  }
  assert.deepEqual(said(await on.http('POST', '/api/auth/sign-up/email', { body: ada })), [404, 'not-found']);
  assert.equal((await on.http('GET', '/api/exhibitions')).status, 401);
});

test('commands that all set up a new installation at once take turns', async () => {
  const fresh = await bare();
  await Promise.all(Array.from({ length: 6 }, () => establish(fresh)));
  assert.match(await newClaimCode(fresh.database), /^[0-9A-Z]{4}-/);
});

test('without a code from this computer nobody can claim it', async () => {
  assert.deepEqual(said(await claim('AAAA-AAAA-AAAA')), [403, 'code']);
  assert.deepEqual(said(await claim('')), [403, 'code']);
  assert.deepEqual(said(await on.http('POST', '/api/claim', { body: [] })), [422, 'name']);
  const code = await newClaimCode(state.database);
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){2}[0-9A-HJKMNP-TV-Z]{4}$/);
  const kept = JSON.stringify((await on.admin.query('SELECT * FROM installation.claim_code')).rows);
  assert.ok(!kept.includes(code) && !kept.includes(code.replaceAll('-', '')), 'only its hash is stored');
  for (const headers of [{ origin: 'http://elsewhere.test' }, { origin: null }, { host: 'localhost' }]) assert.equal((await claim(code, {}, headers)).status, 403);
  assert.equal(await people(), 0);
});

test('a slip in the details costs no try and changes nothing', async () => {
  const code = await newClaimCode(state.database);
  for (const [more, field] of [[{ name: ' ' }, 'name'], [{ name: 'A\nB' }, 'name'], [{ email: 'ada' }, 'email'], [{ email: 'a..b@example.test' }, 'email'], [{ password: 'too short' }, 'password'], [{ password: 'x'.repeat(129) }, 'password']] as const) {
    assert.deepEqual(said(await claim(code, more)), [422, field]);
  }
  assert.equal((await on.admin.query('SELECT wrong FROM installation.claim_code')).rows[0].wrong, 0);
  assert.equal(await people(), 0);
});

test('an old, replaced or much guessed code does not work', async () => {
  const first = await newClaimCode(state.database), second = await newClaimCode(state.database);
  assert.deepEqual(said(await claim(first)), [403, 'code'], 'a new code replaces the old one');
  await on.admin.query("UPDATE installation.claim_code SET expires_at = clock_timestamp() - interval '1 second'");
  assert.deepEqual(said(await claim(second)), [403, 'code'], 'it has expired');
  await newClaimCode(state.database);
  const minutes = Number((await on.admin.query('SELECT extract(epoch FROM expires_at - clock_timestamp()) / 60 AS m FROM installation.claim_code')).rows[0].m);
  assert.ok(minutes > 14.9 && minutes <= 15);
  const guessed = await newClaimCode(state.database);
  for (let n = 0; n < 5; n++) assert.deepEqual(said(await claim('AAAA-AAAA-AAAA')), [403, 'code']);
  assert.deepEqual(said(await claim(guessed)), [403, 'code'], 'five wrong tries end it');
  assert.equal(await people(), 0);
});

test('the server’s own logins can neither read the code nor name an owner without one', async () => {
  const code = await newClaimCode(state.database), accounts = identityPool(state.database), drafts = draftsPool(state.database);
  try {
    for (const pool of [accounts, drafts]) for (const statement of ['SELECT * FROM installation.claim_code', "UPDATE installation.installation SET owner = 'x', claimed_at = now()", 'DELETE FROM installation.claim_code']) {
      await assert.rejects(pool.query(statement), /permission denied/);
    }
    await assert.rejects(accounts.query("SELECT installation.finish_claim(repeat('0', 64), 'x')"), /cannot be finished/);
    await assert.rejects(drafts.query("SELECT installation.try_claim('x')"), /permission denied/);
  } finally { await accounts.end(); await drafts.end(); }
  assert.ok(code);
});

test('an account that could not be finished leaves neither a person nor a spent code', async () => {
  const code = await newClaimCode(state.database);
  await on.admin.query('ALTER TABLE installation.installation ADD CONSTRAINT stop_here CHECK (owner IS NULL)');
  assert.deepEqual(said(await claim(code)), [503, 'unavailable']);
  await on.admin.query('ALTER TABLE installation.installation DROP CONSTRAINT stop_here');
  assert.equal(await people(), 0);
  assert.equal((await on.http('GET', '/api/setup')).json.claimed, false);
});

test('two claims at once make one owner, the code is spent, and it stays closed after a restart', async t => {
  const printed: string[] = [];
  t.mock.method(console, 'error', (...said: unknown[]) => { printed.push(said.join(' ')); });
  const code = await newClaimCode(state.database), typed = ` ${code.toLowerCase().replaceAll('-', ' ')}`;
  const both = await Promise.all([claim(typed), claim(code, { name: 'Bo Example', email: 'bo@example.test' })]);
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  const winner = both[0]!.status === 201 ? ada : { ...ada, email: 'bo@example.test' };
  assert.equal(await people(), 1);
  const [row] = (await on.admin.query('SELECT i.owner = u.id AS same, u.email FROM installation.installation i, identity."user" u')).rows;
  assert.deepEqual(row, { same: true, email: winner.email.toLowerCase() });
  assert.equal((await on.admin.query('SELECT count(*)::int AS n FROM installation.claim_code')).rows[0].n, 0);

  assert.deepEqual(said(await claim(code)), [409, 'closed']);
  await assert.rejects(newClaimCode(state.database), /has an owner already/);
  for (const statement of ['UPDATE installation.installation SET owner = NULL, claimed_at = NULL', 'DELETE FROM installation.installation', 'TRUNCATE installation.installation']) {
    await assert.rejects(on.admin.query(statement), /claimed once/);
  }
  await on.stop();
  state = { ...state, established: true };
  on = await run(state, entry);
  assert.deepEqual((await on.http('GET', '/api/setup')).json, { claimed: true, installation: nameOf(state) }, 'still says which one it is');
  assert.deepEqual(said(await claim(code)), [409, 'closed']);
  assert.ok(await on.signIn(winner));
  assert.ok(!printed.join('\n').includes(ada.password) && !printed.join('\n').includes(code), 'neither is logged');
});

test('a database that is missing or belongs to another installation is refused', async () => {
  await assert.rejects(establish({ ...state, id: freshInstallation({ port: 1 }).id }), /belongs to another installation/);
  await assert.rejects(establish({ ...await bare(), established: true }), /missing or empty/);
});

test('an interrupted first start carries on', async () => {
  const half = await bare();
  await setUp(half.database, half.secret); // Stopped before it had an identity.
  const later = await run(half, entry);
  try { assert.equal((await later.http('GET', '/api/setup')).json.claimed, false); } finally { await later.stop(); }
});

test('one browser can be signed in to two copies on this computer', async () => {
  const more = await bare(), beside = await run(more, entry);
  try {
    const bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic password 2' };
    assert.equal((await beside.http('POST', '/api/claim', { body: { code: await newClaimCode(more.database), ...bo } })).status, 201);
    const owner = (await on.admin.query('SELECT email FROM identity."user"')).rows[0].email, jar = [await on.signIn({ ...ada, email: owner }), await beside.signIn(bo)];
    assert.equal(new Set(jar.map(c => c.split('=')[0])).size, 2, 'so the second doesn’t take the place of the first');
    // Both go to both, because a browser ignores the port.
    for (const [copy, email] of [[on, owner], [beside, bo.email]] as const) assert.equal((await copy.http('GET', '/api/auth/get-session', { cookie: jar.join('; ') })).json.user.email, email);
  } finally { await beside.stop(); }
});

test('behind a published port it answers only to the address people use', async () => {
  const port = await freePort(), behind = await run(state, entry, { port, listen: '0.0.0.0', publicPort: 4999 });
  try {
    assert.equal(behind.origin, 'http://127.0.0.1:4999');
    assert.equal((await behind.http('GET', '/api/setup', { port })).status, 200);
    for (const host of [`127.0.0.1:${port}`, 'localhost:4999', 'wiblet:4320']) assert.deepEqual(said(await behind.http('GET', '/api/setup', { port, host })), [403, 'wrong-host'], host);
    assert.deepEqual(said(await behind.http('POST', '/api/claim', { port, body: {}, origin: `http://127.0.0.1:${port}` })), [403, 'wrong-origin']);
  } finally { await behind.stop(); }
});
