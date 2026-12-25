import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, draftsPool, forServing, identityPool, setUp } from '../src/database.ts';
import { schema } from '../../admin/example/fixture.ts';
import { addFixture, allowCreating, DRAFT, makeOwner, offerChoices, SITE } from '../src/fixture.ts';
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
const settings: ServerSettings = { port: 0, secret: state.secret, database: forServing(database), site: SITE, draft: DRAFT, entry };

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
  assert.match(r.headers['set-cookie'][0], /^wiblet-[0-9a-f]{8}\.session_token=[^;]+;.*HttpOnly.*SameSite=Strict/i);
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
  for (const cookie of [undefined, `${good.split('=')[0]}=made.up`, good.slice(0, -6) + 'AAAAAA', `better-auth.session_token=${good.split('=')[1]}`]) {
    for (const r of [await read(cookie), await save(cookie, 'x', 0, blank)]) assert.deepEqual([r.status, r.json], [401, { error: 'signed-out' }]);
  }
  assert.equal((await edits()).length, 0);
  await admin.query('UPDATE identity.session SET "expiresAt" = now() - interval \'1 second\' WHERE "userId" = $1', [jo]);
  assert.equal((await read(good)).status, 401, 'an expired session has ended');
});

test('a person saves and reads one draft, as themselves only', async () => {
  const cookie = await cookieFor(login);
  assert.deepEqual((await read(cookie)).json, { status: 'ok', draft: { draftId: DRAFT, revision: 0, body: blank, readOnly: [] } });
  const next = { ...blank, title: 'Tides', opens: '2027-02-05', summary: '“ü” <b>' };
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

test('lists synthetic exhibitions visible to the signed-in editor', async () => {
  const cookie = await cookieFor(login);
  assert.deepEqual((await http('GET', '/api/exhibitions', { cookie })).json, { entries: [{ id: DRAFT, title: 'Tides' }] });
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
    assert.match(left.headers['set-cookie'].join(), /wiblet-[0-9a-f]{8}\.session_token=;.*Max-Age=0/i);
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
      "UPDATE edits SET actor = 'x'", 'DELETE FROM edits', "SELECT create_draft('a','b')", 'SELECT * FROM draft_creators', 'SELECT * FROM create_requests', 'DELETE FROM create_requests', "INSERT INTO create_requests VALUES ('a','b','c','d')", "INSERT INTO draft_creators VALUES ('a','b','{c}','{c}')", "INSERT INTO link_grants VALUES ('a','asset','b','c')", 'UPDATE link_grants SET expires_at = NULL', 'DELETE FROM link_grants', "INSERT INTO link_targets VALUES ('a','b','c','d')", "INSERT INTO link_fields VALUES ('a','b','c')",
      "INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ('a','b','c',now())", 'UPDATE delegations SET expires_at = now()', 'DELETE FROM delegations', 'SELECT * FROM delegated_saves', 'DELETE FROM delegated_saves', 'SELECT * FROM pictures', "INSERT INTO picture_words VALUES ('a','asset','b',1,'c','','','d')", "SELECT share_target('a','asset','b')", "UPDATE delegated_saves SET outcome = '1'", 'CREATE TABLE drafts.t ()', 'CREATE TABLE public.t ()', "COPY edits TO PROGRAM 'true'"]) {
      await assert.rejects(drafts.query(sql), { code: '42501' }, sql);
    }
  } finally { await drafts.end(); }
});

const create = (cookie: string | undefined, title: unknown, more: object = {}, operationId: unknown = randomUUID()) => http('POST', '/api/exhibitions', { cookie, body: { title, operationId }, ...more });
const at = (id: string) => `/api/exhibitions/${id}/draft`;
const list = async (cookie: string) => (await http('GET', '/api/exhibitions', { cookie })).json.entries as { id: string; title: string }[];
const drafts = async () => (await admin.query('SELECT count(*)::int AS n FROM drafts')).rows[0].n as number;
const store = (cookie: string, id: string, operationId: string, baseRevision: number, body: object, path = at(id)) =>
  http('POST', path, { cookie, body: { draftId: id, operationId, baseRevision, body } });

test('a new exhibition is its own draft, even with the same title', async () => {
  const cookie = await cookieFor(login), tides = (await read(cookie)).json.draft;
  const [one, two] = [await create(cookie, '  Low “water” <b> '), await create(cookie, 'Low “water” <b>')];
  assert.deepEqual([one.status, two.status], [201, 201]);
  assert.deepEqual(one.json, { id: one.json.id, title: 'Low “water” <b>' });
  assert.match(one.json.id, /^[\w-]{1,100}$/); assert.notEqual(one.json.id, two.json.id);
  assert.deepEqual((await list(cookie)).map(e => e.id).sort(), [DRAFT, one.json.id, two.json.id].sort());

  const a = one.json.id, b = two.json.id, first = { ...blank, title: 'Low “water” <b>' };
  assert.deepEqual((await http('GET', at(a), { cookie })).json, { status: 'ok', draft: { draftId: a, revision: 1, body: first, readOnly: [] } });
  // The same operation ID on each is separate work.
  assert.deepEqual((await store(cookie, a, 'same', 1, { ...first, title: 'High water' })).json, { status: 'saved', revision: 2 });
  assert.deepEqual((await store(cookie, a, 'same', 1, { ...first, title: 'High water' })).json, { status: 'saved', revision: 2 });
  assert.deepEqual((await http('GET', at(b), { cookie })).json.draft, { draftId: b, revision: 1, body: first, readOnly: [] });
  assert.deepEqual((await store(cookie, b, 'same', 1, { ...first, opens: '2027-03-01' })).json, { status: 'saved', revision: 2 });
  assert.deepEqual((await read(cookie)).json.draft, tides);
  assert.deepEqual((await http('GET', at(DRAFT), { cookie })).json, (await read(cookie)).json, 'the original address still names the first one');
  // A save must name the draft at its own address, or a mix-up would land in the wrong exhibition.
  for (const path of [at(b), at(DRAFT), '/api/draft']) assert.deepEqual((await store(cookie, a, 'crossed', 2, first, path)).json, { status: 'denied' });
  assert.equal((await http('GET', at(a), { cookie })).json.draft.body.title, 'High water');
  assert.deepEqual((await list(cookie)).find(e => e.id === a), { id: a, title: 'High water' });
  assert.deepEqual((await admin.query('SELECT DISTINCT actor FROM edits')).rows, [{ actor: jo }]);
});

test('the list and addresses tell nobody what they may not see', async () => {
  const cookie = await cookieFor(login), other = await cookieFor(sam), { id } = (await create(cookie, 'Private title')).json;
  assert.deepEqual(await list(other), []);
  // Hidden and absent look alike, for reading and saving.
  for (const x of [id, DRAFT, 'absent', '00000000-0000-4000-8000-000000000000']) {
    assert.deepEqual([(await http('GET', at(x), { cookie: other })).json, (await store(other, x, 'x', 1, { title: 'x' })).json], [{ status: 'denied' }, { status: 'denied' }], x);
  }
  // Someone who may open it but not see its title is told only that it is there.
  const who = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [sam.email])).rows[0].id;
  const allow = (action: string, field: string, expires: string | null = null) => admin.query('INSERT INTO draft_grants VALUES ($1, $2, $3, $4, $5, $6)', [SITE, id, who, action, field, expires]);
  await allow('save', 'title');
  assert.deepEqual(await list(other), []);
  await allow('read', 'title', '2020-01-01');
  assert.deepEqual(await list(other), [], 'an expired grant shows nothing');
  await allow('read', 'opens');
  const seen = await http('GET', '/api/exhibitions', { cookie: other });
  assert.deepEqual(seen.json, { entries: [{ id, title: '' }] });
  assert.doesNotMatch(seen.text + (await http('GET', at(id), { cookie: other })).text, /Private|title":"P/);
  await admin.query("UPDATE draft_grants SET expires_at = NULL WHERE actor = $1 AND field = 'title' AND action = 'read'", [who]);
  assert.deepEqual(await list(other), [{ id, title: 'Private title' }]);
  // A draft made some other way, whose name has no address here, is left out. One such entry would make a client refuse the list.
  await admin.query("SELECT create_draft($1, 'no address', '{title}'::text[])", [SITE]);
  await admin.query("INSERT INTO draft_grants VALUES ($1, 'no address', $2, 'read', 'title')", [SITE, who]);
  assert.deepEqual(await list(other), [{ id, title: 'Private title' }]);
  await admin.query('DELETE FROM draft_grants WHERE actor = $1', [who]);
  assert.deepEqual(await list(other), []);

  for (const r of [await http('GET', '/api/exhibitions'), await create(undefined, 'x'), await http('GET', at(id)), await http('POST', at(id), { body: {} })]) assert.deepEqual([r.status, r.json], [401, { error: 'signed-out' }]);
  assert.equal((await create(cookie, 'x', { origin: 'http://127.0.0.1:1' })).status, 403);
  assert.equal((await http('GET', '/api/exhibitions', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const path of ['/api/exhibitions/', `/api/exhibitions/${id}`, '/api/exhibitions//draft', '/api/exhibitions/%74ides/draft', `/api/exhibitions/${'x'.repeat(101)}/draft`]) assert.equal((await http('GET', path, { cookie })).status, 404, path);
});

test('a refused or failed creation leaves nothing behind', { timeout: 30_000 }, async () => {
  const cookie = await cookieFor(login), other = await cookieFor(sam), count = await drafts();
  for (const title of ['', '   ', null, 7, ['x'], 'x'.repeat(201), 'two\nlines', 'nul\0', 'two\u2028lines', '\u200b', '😀'.repeat(201), '\ud800', 'x'.repeat(250_000)]) assert.equal((await create(cookie, title)).status, 422, JSON.stringify(title)?.slice(0, 20));
  assert.equal((await http('POST', '/api/exhibitions', { cookie, body: '{' })).status, 400);
  assert.equal(await drafts(), count);
  assert.deepEqual([(await create(other, 'Mine')).status, (await create(other, 'Mine')).json], [403, { error: 'denied' }]);

  const permit = (await admin.query('SELECT * FROM draft_creators WHERE actor = $1', [jo])).rows[0];
  const holder = await admin.connect();
  try {
    // The database fails after the draft exists but before its title does.
    await admin.query(`CREATE FUNCTION drafts.break() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''broken''; END'; CREATE TRIGGER break BEFORE INSERT ON edits FOR EACH ROW EXECUTE FUNCTION drafts.break()`);
    try { assert.equal((await create(cookie, 'Half made', {}, 'half')).status, 503); } finally { await admin.query('DROP FUNCTION drafts.break CASCADE'); }
    assert.equal((await admin.query("SELECT FROM create_requests WHERE operation = 'half'")).rowCount, 0, 'so the same request can still make it');
    // A creator who may not set the title cannot create an unnamed one.
    await admin.query("UPDATE draft_creators SET granted = '{opens}' WHERE actor = $1", [jo]);
    assert.equal((await create(cookie, 'No title')).status, 403);
    // The right goes while a request waits for it.
    await holder.query('BEGIN'); await holder.query('DELETE FROM draft_creators WHERE actor = $1', [jo]);
    const late = create(cookie, 'Too late');
    await untilWaiting();
    await holder.query('COMMIT');
    assert.equal((await late).status, 403);
    assert.equal(await drafts(), count);
    // The fixture command does not give it back. The command for that does.
    await addFixture(database, state.secret, login);
    assert.equal((await create(cookie, 'Still not')).status, 403);
    await allowCreating(database, login.email);
    assert.equal((await create(cookie, '😀'.repeat(200))).status, 201);
  } finally {
    await holder.query('ROLLBACK'); holder.release();
    await admin.query('DELETE FROM draft_creators'); await admin.query('INSERT INTO draft_creators VALUES ($1, $2, $3, $4, $5)', [permit.site, permit.actor, permit.declared, permit.granted, permit.expires_at]);
  }
});

test('the same creation asked for again makes nothing new', { timeout: 30_000 }, async () => {
  const cookie = await cookieFor(login), other = await cookieFor(sam), count = await drafts();
  // The server stores it and answers, and the answer never arrives. Then the browser or the person asks again.
  let stored = 0;
  const relay = createServer((req, res) => { req.pipe(request(running.origin + req.url, { method: 'POST', headers: { ...req.headers, host: new URL(running.origin).host }, agent: false }, from => { stored = from.statusCode!; res.destroy(); })); });
  await new Promise<void>(ok => relay.listen(0, '127.0.0.1', ok));
  const lossy = `http://127.0.0.1:${(relay.address() as { port: number }).port}/api/exhibitions`;
  try { await assert.rejects(fetch(lossy, { method: 'POST', headers: { cookie, origin: running.origin, 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Low water', operationId: 'lost' }) })); } finally { relay.close(); }
  assert.deepEqual([stored, await drafts()], [201, count + 1]);
  const first = await create(cookie, ' Low water ', {}, 'lost'), { id } = first.json;
  assert.deepEqual([first.status, first.json, await drafts()], [201, { id, title: 'Low water' }, count + 1]);

  // It answers what that request made, not what became of it.
  assert.equal((await store(cookie, id, 'later', 1, { ...blank, title: 'High water' })).json.status, 'saved');
  assert.deepEqual((await create(cookie, 'Low water', {}, 'lost')).json, { id, title: 'Low water' });
  assert.deepEqual((await list(cookie)).find(e => e.id === id), { id, title: 'High water' });
  for (const title of ['High water', 'Another']) assert.deepEqual([(await create(cookie, title, {}, 'lost')).status, (await create(cookie, title, {}, 'lost')).json], [409, { error: 'mismatch' }]);
  for (const wrong of [undefined, null, '', 7, 'a\0', 'x'.repeat(201)]) assert.deepEqual((await http('POST', '/api/exhibitions', { cookie, body: { title: 'x', operationId: wrong } })).json, { error: 'operation' });
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM edits JOIN site_drafts USING (draft) WHERE name = $1', [id])).rows[0].n, 2);

  // As for a save, a repeat needs today’s rights and says nothing without them, and the ID belongs to one person.
  assert.deepEqual((await create(other, 'Low water', {}, 'lost')).json, { error: 'denied' });
  const permit = (await admin.query('DELETE FROM draft_creators WHERE actor = $1 RETURNING declared, granted', [jo])).rows[0];
  for (const title of ['Low water', 'Another']) assert.deepEqual((await create(cookie, title, {}, 'lost')).json, { error: 'denied' });
  await admin.query('INSERT INTO draft_creators VALUES ($1, $2, $3, $4)', [SITE, jo, permit.declared, permit.granted]);
  await admin.query("DELETE FROM draft_grants WHERE name = $1 AND field = 'title' AND action = 'save'", [id]);
  assert.deepEqual((await create(cookie, 'Low water', {}, 'lost')).json, { error: 'denied' });
  await admin.query("INSERT INTO draft_grants VALUES ($1, $2, $3, 'save', 'title')", [SITE, id, jo]);
  assert.deepEqual((await create(cookie, 'Low water', {}, 'lost')).json, { id, title: 'Low water' });
  assert.equal(await drafts(), count + 1);
});

test('the same creation twice at once makes one, and different ones don’t wait for each other', { timeout: 30_000 }, async () => {
  const cookie = await cookieFor(login), count = await drafts(), holder = await admin.connect();
  try {
    await holder.query('BEGIN; SELECT FROM draft_creators FOR UPDATE');
    const both = [create(cookie, 'Both', {}, 'both'), create(cookie, 'Both', {}, 'both')];
    await untilWaiting(2);
    await holder.query('COMMIT');
    const [one, two] = await Promise.all(both);
    assert.deepEqual([one!.status, two!.json], [201, one!.json]);
    assert.equal(await drafts(), count + 1);
    // One under way holds its own ID and nothing else.
    await holder.query("BEGIN; SELECT create_once('" + SITE + "', '" + jo + "', 'slow')");
    assert.equal((await create(cookie, 'Quick')).status, 201);
    const waits = create(cookie, 'Slow', {}, 'slow'); await untilWaiting();
    await holder.query('ROLLBACK');
    assert.equal((await waits).status, 201, 'the first was undone, so this is the first');
  } finally { await holder.query('ROLLBACK'); holder.release(); }
  assert.equal(await drafts(), count + 3);
});

test('a copy from before creations had receipts gets them by being set up again', async () => {
  const cookie = await cookieFor(login), entries = await list(cookie);
  await admin.query('DROP TABLE create_requests; DROP FUNCTION create_once');
  await setUp(database, state.secret);
  assert.deepEqual(await list(cookie), entries);
  const made = await create(cookie, 'After the upgrade', {}, 'upgraded');
  assert.deepEqual((await create(cookie, 'After the upgrade', {}, 'upgraded')).json, made.json);
  assert.equal((await list(cookie)).length, entries.length + 1);
});

test('the fixture\'s person owns the site, and only the command for that gives it back', async () => {
  const owners = async () => (await admin.query('SELECT o.site, u.email FROM site_owners o JOIN identity."user" u ON u.id = o.actor')).rows;
  const own = [{ site: SITE, email: login.email }];
  assert.deepEqual(await owners(), own);
  await admin.query('DELETE FROM site_owners');
  await addFixture(database, state.secret, login);
  assert.deepEqual(await owners(), []);
  await makeOwner(database, login.email); await makeOwner(database, login.email);
  assert.deepEqual(await owners(), own);
});

const options = (id: string) => (schema.fields.find(f => f.id === id) as { options: { value: string }[] }).options;
const byValue = (list: { value: string }[]) => [...list].sort((x, y) => x.value < y.value ? -1 : 1);
const pick = (cookie: string | undefined, id: string, field = 'cover') => http('GET', `/api/exhibitions/${id}/choices/${field}`, { cookie });
const refused = (field: string) => ({ status: 'invalid', issues: { [field]: 'This isn’t available to you. Choose another.' } });
const open = async (cookie: string, id: string) => (await http('GET', at(id), { cookie })).json.draft;

test('each exhibition keeps its own cover, chosen from what this person may use', { timeout: 120_000 }, async () => {
  const cookie = await cookieFor(login), other = await cookieFor(sam);
  const [a, b] = [(await create(cookie, 'Tides')).json.id, (await create(cookie, 'Banks')).json.id];
  const offered = await pick(cookie, a);
  assert.deepEqual([offered.status, offered.json.status], [200, 'ok']);
  const all = options('cover') as { value: string; label: string; src?: string }[];
  assert.deepEqual(byValue(offered.json.choices), byValue(all.map(({ value, label }) => ({ value, label }))), 'the names without the bytes');
  for (const { value, label, src } of all) assert.deepEqual((await http('GET', `/api/pictures/${value}`, { cookie })).json, { id: value, label, src });
  for (const id of ['private', 'theirs', 'nowhere']) assert.deepEqual([(await http('GET', `/api/pictures/${id}`, { cookie })).status, (await http('GET', `/api/pictures/${all[0]!.value}`)).status], [404, 401]);
  const [red, green] = [{ asset: 'tide-lines-red', alt: 'Two dark lines above a red sea.' }, { asset: 'river-banks', alt: 'Two dark lines above a green bank.' }];
  const [one, two] = [{ ...blank, title: 'Tides', cover: red }, { ...blank, title: 'Banks', cover: green }];
  assert.deepEqual((await store(cookie, a, 'cover', 1, one)).json, { status: 'saved', revision: 2 });
  assert.deepEqual((await store(cookie, b, 'cover', 1, two)).json, { status: 'saved', revision: 2 });
  // The same picture on both, described differently, is two separate uses of it.
  const shared = { ...two, cover: { ...red, alt: 'Red water beside the clay.' } };
  assert.deepEqual((await store(cookie, b, 'same picture', 2, shared)).json, { status: 'saved', revision: 3 });
  assert.deepEqual([(await open(cookie, a)).body, (await open(cookie, b)).body], [one, shared]);

  // Two replacements of one cover: the second is told, and the first stays.
  assert.deepEqual((await store(cookie, b, 'late', 2, two)).json, { status: 'stale' });
  assert.deepEqual((await store(cookie, b, 'cover', 1, two)).json, { status: 'saved', revision: 2 }, 'a lost reply is still answered');

  // Present here but not theirs, on another site, and nowhere: one answer, for choosing and for listing.
  await admin.query("INSERT INTO link_targets VALUES ($1, 'asset', 'private', 'Private picture', 'data:image/svg+xml,private'), ('elsewhere', 'asset', 'theirs', 'theirs', 'data:image/svg+xml,theirs')", [SITE]);
  await admin.query("INSERT INTO link_grants VALUES ('elsewhere', 'asset', 'theirs', $1)", [jo]);
  for (const asset of ['private', 'theirs', 'nowhere']) assert.deepEqual((await store(cookie, a, asset, 2, { ...one, title: 'Not this', cover: { asset, alt: '' } })).json, refused('cover'), asset);
  assert.deepEqual((await store(cookie, a, 'remote', 2, { ...one, cover: { asset: 'river-banks', src: 'https://example.test/x.png' } })).json, { status: 'invalid' });
  assert.doesNotMatch((await pick(cookie, a)).text, /private|theirs/i);
  assert.deepEqual([(await pick(other, a)).json, (await pick(other, 'absent')).json], [{ status: 'denied' }, { status: 'denied' }]);
  assert.deepEqual([(await pick(undefined, a)).status, (await http('POST', `/api/exhibitions/${a}/choices/cover`, { cookie, body: {} })).status], [401, 404]);
  // Only a field that has no list is 404, and only to someone who may open the exhibition.
  assert.deepEqual([(await pick(cookie, a, 'title')).status, (await pick(cookie, a, 'none')).status, (await pick(other, a, 'title')).json], [404, 404, { status: 'denied' }]);
  assert.equal((await open(cookie, a)).revision, 2);

  await running.stop(); compose(state, 'stop', 'db'); startDatabase(state); await setUp(database, state.secret);
  running = await serve(settings);
  assert.deepEqual([(await open(cookie, a)).body, (await open(cookie, b)).body], [one, shared]);
  assert.deepEqual((await pick(cookie, a)).json, offered.json);

  // Taking a picture away leaves the exhibition usable, and hides the cover that used it.
  await admin.query("DELETE FROM link_grants WHERE site = $1 AND id = 'tide-lines-red'", [SITE]);
  const { cover: _, ...rest } = one;
  assert.deepEqual((await open(cookie, a)).body, rest);
  assert.deepEqual((await store(cookie, a, 'words', 2, { ...rest, summary: 'Still mine to write.' })).json, { status: 'saved', revision: 3 });
  assert.deepEqual((await store(cookie, a, 'cover', 1, one)).json, { status: 'denied' });
  await addFixture(database, state.secret, login);
  assert.deepEqual((await open(cookie, a)).body.cover, undefined, 'the fixture command does not give it back');
  await offerChoices(database, login.email);
  assert.deepEqual((await open(cookie, a)).body, { ...one, summary: 'Still mine to write.' }, 'and nothing was lost');
});

test('exhibitions link to an artist this person may use, and can share one', async () => {
  const cookie = await cookieFor(login);
  const [a, b] = [(await create(cookie, 'Tides')).json.id, (await create(cookie, 'Banks')).json.id];
  assert.deepEqual(byValue((await pick(cookie, a, 'artist')).json.choices), byValue(options('artist')));
  const [one, two] = [{ ...blank, title: 'Tides', artist: 'alex-lee' }, { ...blank, title: 'Banks', artist: 'alex-lee' }];
  assert.deepEqual([(await store(cookie, a, 'x', 1, one)).json, (await store(cookie, b, 'x', 1, two)).json], [{ status: 'saved', revision: 2 }, { status: 'saved', revision: 2 }]);
  assert.deepEqual((await store(cookie, b, 'y', 2, { ...two, artist: 'sam-ray' })).json, { status: 'saved', revision: 3 });
  assert.deepEqual([(await open(cookie, a)).body.artist, (await open(cookie, b)).body.artist], ['alex-lee', 'sam-ray']);

  await admin.query("INSERT INTO link_targets VALUES ($1, 'artist', 'private', 'Private name'), ('elsewhere', 'artist', 'theirs', 'Their name')", [SITE]);
  // An image’s ID is no artist, even one this person may use.
  for (const artist of ['private', 'theirs', 'nowhere', 'tide-lines']) assert.deepEqual((await store(cookie, a, artist, 2, { ...one, artist })).json, refused('artist'), artist);
  assert.deepEqual((await store(cookie, a, 'name', 2, { ...one, artist: { name: 'Alex Lee' } })).json, { status: 'invalid' });
  assert.doesNotMatch((await pick(cookie, a, 'artist')).text, /Private name|Their name/);
  // Editing exhibitions is not editing artists: the name here is not the client’s to send.
  assert.deepEqual((await pick(cookie, a, 'artist')).json.choices.find((x: { value: string }) => x.value === 'alex-lee'), { value: 'alex-lee', label: 'Alex Lee' });
  assert.equal((await open(cookie, a)).revision, 2);
});

test('an outage is never mistaken for signing out, and work is there afterwards', { timeout: 120_000 }, async () => {
  const cookie = await cookieFor(login), before = (await read(cookie)).json;
  const made = (await create(cookie, 'Before the restart')).json, entries = await list(cookie);
  compose(state, 'stop', 'db');
  // A 401 or a null session here would clear someone's unsent work. A cheerful sign-out would leave a live session.
  for (const r of [await read(cookie), await save(cookie, 'lost', 0, blank), await http('GET', '/api/auth/get-session', { cookie }), await http('POST', '/api/auth/sign-out', { cookie, body: {} }), await http('GET', '/api/exhibitions', { cookie }), await create(cookie, 'Lost'), await http('GET', at(made.id), { cookie }), await pick(cookie, made.id)]) {
    assert.deepEqual([r.status, r.json, r.headers['set-cookie']], [503, { error: 'unavailable' }, undefined]);
  }
  startDatabase(state);
  assert.deepEqual((await read(cookie)).json, before, 'the same server recovers');
  await running.stop();
  await setUp(database, state.secret);
  running = await serve(settings);
  assert.deepEqual((await read(cookie)).json, before, 'a new server and repeated setup keep the session and draft');
  assert.deepEqual(await list(cookie), entries);
  assert.equal((await http('GET', at(made.id), { cookie })).json.draft.body.title, 'Before the restart');
  assert.deepEqual((await save(cookie, 'reopened', before.draft.revision, { ...before.draft.body, summary: 'Reopened' })).json, { status: 'saved', revision: before.draft.revision + 1 });
});

test('the Workbench is served from the same origin under a strict policy', async () => {
  const page = await http('GET', '/workbench/');
  assert.equal(page.status, 200);
  assert.match(page.text, /<div id="root"><\/div><script type="module" src="\/workbench\/app\.js">/);
  assert.match(page.text, /<meta name="wiblet-source" content="https:\/\/github\.com\/wibletworks\/wiblet" data-is="unknown" data-version="">/);
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/);
  assert.match((await http('GET', '/workbench/app.js')).text, /entry ran/);
  // Its icons come from here too, for someone who isn’t signed in, and it may read the list of them. Nothing else of that folder is given out.
  const mark = await http('GET', '/workbench/brand/marks/wiblet-small.svg'), apps = await http('GET', '/workbench/brand/site.webmanifest');
  assert.deepEqual([mark.status, mark.headers['content-type'], apps.status, apps.json.start_url], [200, 'image/svg+xml', 200, '/workbench/']);
  assert.match(page.headers['content-security-policy'], /; manifest-src 'self'$/); assert.doesNotMatch(mark.headers['content-security-policy'], /manifest/);
  for (const path of ['', 'NOTICE.md', 'icons.ts', 'files.ts', 'marks', 'marks/../icons.ts', 'marks/%2e%2e/icons.ts']) assert.equal((await http('GET', `/workbench/brand/${path}`)).status, 404, path);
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
