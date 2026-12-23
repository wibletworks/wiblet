import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, draftsPool, identityPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';
import { serve, type ServerSettings } from '../src/serve.ts';

// Its own Compose project and a new database per run. Never the one `start` uses.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir);
const database = { ...state.database, database: `run_${Date.now()}` };
const login = fixtureLogin(dir);
const sam = { name: 'Sam Example', email: 'sam@example.test', password: login.password };
const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const settings: ServerSettings = { port: 0, secret: state.secret, database, site: SITE, draft: DRAFT, entry };

let running: Awaited<ReturnType<typeof serve>>, admin: Pool, jo: string;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database);
  await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret);
  await addFixture(database, state.secret, login);
  const accounts = identityPool(database);
  await addPerson(accounts, state.secret, sam);
  await accounts.end();
  admin = adminPool(database);
  jo = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [login.email])).rows[0].id;
  running = await serve(settings);
});
after(async () => { await running?.stop(); await admin?.end(); compose(state, 'stop', 'db'); });

interface Reply { status: number; headers: Record<string, any>; text: string; json: any }
let visitor = 1; // Each sign-in comes from its own loopback address, because attempts are limited per address.
function http(method: string, path: string, { body, cookie, from = '127.0.0.1', ...headers }: { body?: unknown; cookie?: string | undefined; from?: string; [header: string]: any } = {}): Promise<Reply> {
  const { host, port } = new URL(running.origin);
  const text = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const all: Record<string, any> = { host, ...(method === 'POST' ? { origin: running.origin, 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers };
  for (const [k, v] of Object.entries(all)) if (v === null) delete all[k];
  return new Promise((ok, no) => {
    const req = request({ host: '127.0.0.1', port, localAddress: from, method, path, headers: all, agent: false }, res => {
      let got = ''; res.setEncoding('utf8').on('data', c => { got += c; }).on('end', () => {
        let json; try { json = JSON.parse(got); } catch {}
        ok({ status: res.statusCode!, headers: res.headers, text: got, json });
      });
    }).on('error', no);
    req.end(text);
  });
}
const signIn = (who: { email: string; password: string }) =>
  http('POST', '/api/auth/sign-in/email', { body: { email: who.email, password: who.password }, from: `127.0.0.${++visitor}` });
async function cookieFor(who: { email: string; password: string }) {
  const r = await signIn(who);
  assert.equal(r.status, 200, r.text);
  return String(r.headers['set-cookie'][0]).split(';')[0]!;
}
const read = (cookie?: string) => http('GET', '/api/draft', { cookie });
const save = (cookie: string | undefined, operationId: string, baseRevision: number, body: object, more: object = {}) =>
  http('POST', '/api/draft', { cookie, body: { draftId: DRAFT, operationId, baseRevision, body, ...more } });
const edits = async () => (await admin.query('SELECT actor, revision, body FROM edits ORDER BY draft, revision')).rows;
const blank = { title: null, opens: null, closes: null, artist: null, cover: null, summary: null };
async function untilWaiting(count = 1) {
  for (let i = 0; i < 200; i++) {
    if ((await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [database.database])).rows[0].n >= count) return;
    await delay(20);
  }
  assert.fail('nothing waited for the lock');
}

test('signing in gives a private cookie and nothing a script could reuse', async () => {
  const r = await signIn(login);
  assert.equal(r.status, 200);
  assert.equal(r.headers['set-cookie'].length, 1);
  assert.match(r.headers['set-cookie'][0], /^wiblet\.session_token=[^;]+;.*HttpOnly.*SameSite=Strict/i);
  const token = decodeURIComponent(r.headers['set-cookie'][0].split(/[=;]/)[1]).split('.')[0]!;
  const cookie = r.headers['set-cookie'][0].split(';')[0];
  const who = await http('GET', '/api/auth/get-session', { cookie });
  assert.equal(who.json.user.name, 'Jo Example');
  assert.ok(!(r.text + who.text).includes(token), 'the session token must stay in the cookie');
  assert.equal((await http('GET', '/api/auth/get-session')).json, null);
  // The same answer for a wrong password and an unknown person.
  const wrong = await signIn({ ...login, password: 'x'.repeat(20) }), nobody = await signIn({ email: 'nobody@example.test', password: 'x'.repeat(20) });
  assert.deepEqual([wrong.status, wrong.text], [401, nobody.text]);
  assert.equal(nobody.status, 401);
  assert.equal(wrong.headers['set-cookie'], undefined);
});

test('guessing is limited per address, whatever address the client claims', async () => {
  const guess = (n: number) => http('POST', '/api/auth/sign-in/email', { from: '127.0.0.250', 'x-forwarded-for': `10.0.0.${n}`, 'x-wiblet-client-address': `10.0.0.${n}`, body: { email: login.email, password: 'x'.repeat(20) } });
  const answers = [];
  for (let n = 0; n < 4; n++) answers.push((await guess(n)).status);
  assert.deepEqual(answers, [401, 401, 401, 429]);
});

test('only the three sign-in routes exist, and nobody can create an account', async () => {
  const body = { name: 'New', email: 'new@example.test', password: 'x'.repeat(20) };
  for (const path of ['/api/auth/sign-up/email', '/api/auth/update-user', '/api/auth/sign-in/email/', '/api/auth/%73ign-up/email', '/api/draft/save']) {
    assert.equal((await http('POST', path, { body, from: `127.0.0.${++visitor}` })).status, 404, path);
  }
  assert.equal((await http('GET', '/api/auth/list-sessions')).status, 404);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM identity."user"')).rows[0].n, 2);
});

test('without a session there is no draft and no save', async () => {
  const good = await cookieFor(login);
  for (const cookie of [undefined, 'wiblet.session_token=made.up', good.slice(0, -6) + 'AAAAAA', `better-auth.session_token=${good.split('=')[1]}`]) {
    for (const r of [await read(cookie), await save(cookie, 'x', 0, blank)]) assert.deepEqual([r.status, r.json], [401, { error: 'signed-out' }]);
  }
  assert.equal((await edits()).length, 0);
  await admin.query('UPDATE identity.session SET "expiresAt" = now() - interval \'1 second\' WHERE "userId" = $1', [jo]);
  assert.equal((await read(good)).status, 401, 'an expired session has ended');
});

test('a person saves and reads one draft, as themselves only', async () => {
  const cookie = await cookieFor(login);
  assert.deepEqual((await read(cookie)).json, { status: 'ok', draft: { draftId: DRAFT, revision: 0, body: blank, readOnly: [] } });
  const next = { ...blank, title: 'Tides “ü” <b>', opens: '2027-02-05' };
  // Names inside the request change nothing.
  assert.deepEqual((await save(cookie, 'first', 0, next, { actor: 'sam', site: 'elsewhere' })).json, { status: 'saved', revision: 1 });
  assert.deepEqual((await save(cookie, 'first', 0, next)).json, { status: 'saved', revision: 1 });
  assert.deepEqual((await save(cookie, 'first', 0, blank)).json, { status: 'mismatch' });
  assert.deepEqual((await save(cookie, 'late', 0, next)).json, { status: 'stale' });
  assert.deepEqual((await save(cookie, 'other', 1, next, { draftId: 'banks' })).json, { status: 'denied' });
  assert.deepEqual((await read(cookie)).json.draft, { draftId: DRAFT, revision: 1, body: next, readOnly: [] });
  assert.deepEqual(await edits(), [{ actor: jo, revision: '1', body: next }]);

  // Signed in is not the same as allowed. Sam has no grant and learns nothing.
  const other = await cookieFor(sam);
  assert.deepEqual([(await read(other)).status, (await read(other)).json], [200, { status: 'denied' }]);
  assert.deepEqual((await save(other, 'sam', 1, next)).json, { status: 'denied' });
});

test('what can never be saved gets a final answer, not one to repeat', async () => {
  const cookie = await cookieFor(login);
  for (const body of ['{', 'null', '[]', '"x"', '{}', JSON.stringify({ draftId: DRAFT, operationId: 'big', baseRevision: 1, body: { title: 'x'.repeat(250_000) } })]) {
    const r = await http('POST', '/api/draft', { cookie, body });
    assert.equal(r.status, 200); assert.match(r.json.status, /^(invalid|missing)$/);
  }
  assert.equal((await http('POST', '/api/draft', { cookie, body: '{}', 'content-type': 'text/plain' })).status, 415);
});

test('a sign-in the database cannot finish is unavailable, and the log names only the failure', async t => {
  await admin.query(`CREATE FUNCTION identity.break() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''PRIVATE %'', NEW.token; END';
    CREATE TRIGGER break BEFORE INSERT ON identity.session FOR EACH ROW EXECUTE FUNCTION identity.break()`);
  const logged: unknown[] = [];
  t.mock.method(console, 'error', (...parts: unknown[]) => { logged.push(...parts.map(p => p instanceof Error ? `${p.message} ${p.stack}` : p)); });
  try {
    const r = await signIn(login);
    assert.deepEqual([r.status, r.json, r.headers['set-cookie']], [503, { error: 'unavailable' }, undefined]);
    assert.ok(logged.length);
    assert.doesNotMatch(logged.join('\n'), /PRIVATE/);
  } finally { await admin.query('DROP FUNCTION identity.break CASCADE'); }
});

test('the fixture command refuses to promise a login that does not work', async () => {
  await addFixture(database, state.secret, login);
  await assert.rejects(addFixture(database, state.secret, { ...login, password: 'y'.repeat(32) }), /another password/);
  assert.equal((await signIn(login)).status, 200);
});

test('another site or host name cannot use the session', async () => {
  const cookie = await cookieFor(login), body = { draftId: DRAFT, operationId: 'csrf', baseRevision: 1, body: blank };
  for (const headers of [{ origin: 'http://127.0.0.1:1' }, { origin: 'null' }, { origin: null }, { host: 'evil.test' }, { host: 'localhost' }, { 'sec-fetch-site': 'same-site' }] as object[]) {
    assert.equal((await http('POST', '/api/draft', { cookie, body, ...headers })).status, 403, JSON.stringify(headers));
    assert.equal((await http('POST', '/api/auth/sign-out', { cookie, body: {}, ...headers })).status, 403);
  }
  assert.equal((await http('GET', '/api/draft', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403);
  const ok = await read(cookie);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['access-control-allow-origin'], undefined);
  assert.equal(ok.headers['cache-control'], 'no-store');
});

test('taking away access applies to a session that is already open', async () => {
  const cookie = await cookieFor(login), { body } = (await read(cookie)).json.draft;
  await admin.query("DELETE FROM draft_grants WHERE actor = $1 AND field = 'opens' AND action = 'save'", [jo]);
  assert.deepEqual((await read(cookie)).json.draft.readOnly, ['opens']);
  assert.deepEqual((await save(cookie, 'locked', 1, { ...body, opens: '2027-03-01' })).json, { status: 'denied' });
  await admin.query("DELETE FROM draft_grants WHERE actor = $1 AND field = 'opens'", [jo]);
  const now = (await read(cookie)).text;
  assert.ok(!now.includes('opens') && !now.includes('2027-02-05'));
  // The fixture command must not quietly give it back.
  await addFixture(database, state.secret, login);
  assert.equal((await read(cookie)).text, now);
  await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, unnest('{read,save}'::text[]), 'opens'", [SITE, DRAFT, jo]);
});

test('signing out ends the session for good, even against a save in progress', { timeout: 30_000 }, async () => {
  const cookie = await cookieFor(login), { body, revision } = (await read(cookie)).json.draft;
  const holder = await admin.connect();
  try {
    // A save already under way finishes first. Signing out waits for it.
    await holder.query('BEGIN; SELECT FROM drafts FOR UPDATE');
    const saving = save(cookie, 'under-way', revision, { ...body, title: 'Under way' });
    await untilWaiting();
    let out = false;
    const leaving = http('POST', '/api/auth/sign-out', { cookie, body: {} }).then(r => { out = true; return r; });
    await untilWaiting(2);
    assert.equal(out, false);
    await holder.query('COMMIT');
    assert.deepEqual((await saving).json, { status: 'saved', revision: revision + 1 });
    const left = await leaving;
    assert.equal(left.status, 200);
    assert.match(left.headers['set-cookie'].join(), /wiblet\.session_token=;.*Max-Age=0/i);
    assert.equal((await read(cookie)).status, 401, 'a kept copy of the cookie is useless');
    assert.equal((await save(cookie, 'after', revision + 1, body)).status, 401);

    // A save that arrives while the session is ending waits, then finds it gone.
    const second = await cookieFor(login);
    await holder.query('BEGIN'); await holder.query('DELETE FROM identity.session WHERE "userId" = $1', [jo]);
    const late = save(second, 'too-late', revision + 1, { ...body, title: 'Too late' });
    await untilWaiting();
    await holder.query('COMMIT');
    assert.equal((await late).status, 401);
    assert.equal((await edits()).at(-1)!.body.title, 'Under way');
  } finally { await holder.query('ROLLBACK'); holder.release(); }
});

test('the running server’s database login cannot reach accounts, grants or history', async () => {
  const drafts = draftsPool(database);
  try {
    for (const sql of ['SELECT * FROM identity.account', 'SELECT token FROM identity.session', "INSERT INTO draft_grants VALUES ('a','b','c','read','d')", 'DELETE FROM draft_grants',
      "UPDATE edits SET actor = 'x'", 'DELETE FROM edits', "SELECT create_draft('a','b')", 'CREATE TABLE drafts.t ()', 'CREATE TABLE public.t ()', "COPY edits TO PROGRAM 'true'"]) {
      await assert.rejects(drafts.query(sql), { code: '42501' }, sql);
    }
  } finally { await drafts.end(); }
});

test('an outage is never mistaken for signing out, and work is there afterwards', { timeout: 120_000 }, async () => {
  const cookie = await cookieFor(login), before = (await read(cookie)).json;
  compose(state, 'stop', 'db');
  // A 401 or a null session here would clear someone's unsent work. A cheerful sign-out would leave a live session.
  for (const r of [await read(cookie), await save(cookie, 'lost', 0, blank), await http('GET', '/api/auth/get-session', { cookie }), await http('POST', '/api/auth/sign-out', { cookie, body: {} })]) {
    assert.deepEqual([r.status, r.json, r.headers['set-cookie']], [503, { error: 'unavailable' }, undefined]);
  }
  startDatabase(state);
  assert.deepEqual((await read(cookie)).json, before, 'the same server recovers');
  await running.stop();
  await setUp(database, state.secret);
  running = await serve(settings);
  assert.deepEqual((await read(cookie)).json, before, 'a new server and repeated setup keep the session and draft');
  assert.deepEqual((await save(cookie, 'reopened', before.draft.revision, { ...before.draft.body, summary: 'Reopened' })).json, { status: 'saved', revision: before.draft.revision + 1 });
});

test('the Workbench is served from the same origin under a strict policy', async () => {
  const page = await http('GET', '/workbench/');
  assert.equal(page.status, 200);
  assert.match(page.text, /<div id="root"><\/div><script type="module" src="\/workbench\/app\.js">/);
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/);
  assert.match((await http('GET', '/workbench/app.js')).text, /entry ran/);
  assert.equal((await http('GET', '/')).headers.location, '/workbench/');
  for (const path of ['/workbench/../package.json', '/.wiblet-local/state.json', '/workbench/state.json']) assert.equal((await http('GET', path)).status, 404);
  const bare = await serve({ ...settings, entry: entry + '.absent' });
  try { assert.equal((await fetch(`${bare.origin}/workbench/`)).status, 503); assert.equal((await fetch(`${bare.origin}/api/draft`)).status, 401); } finally { await bare.stop(); }
});

test('local secrets are readable by this account only', () => {
  for (const file of ['state.json', 'fixture-login.json']) assert.equal(statSync(join(dir, file)).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.match(readFileSync(new URL('../../../.gitignore', import.meta.url), 'utf8'), /^\.wiblet-local\/$/m);
});
