import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, forServing, identityPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';
import { serve } from '../src/serve.ts';

// Real HTTP to a real server. Jo owns the site. Sam and Ana sign in but don't.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir), database = { ...state.database, database: `access_${Date.now()}` };
const login = fixtureLogin(dir), sam = { name: 'Sam Example', email: 'sam@example.test', password: login.password };
const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts'); writeFileSync(entry, '');
let running: Awaited<ReturnType<typeof serve>>, admin: Pool, jo: string, samId: string, owner: string, other: string;
const printed: string[] = [], real = { error: console.error, log: console.log };
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database); await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret); await addFixture(database, state.secret, login);
  const accounts = identityPool(database); samId = await addPerson(accounts, state.secret, sam); await accounts.end();
  admin = adminPool(database);
  jo = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [login.email])).rows[0].id;
  console.error = (...a) => { printed.push(a.join(' ')); }; console.log = (...a) => { printed.push(a.join(' ')); };
  running = await serve({ port: 0, secret: state.secret, database: forServing(database), site: SITE, draft: DRAFT, entry });
  owner = await cookieFor(login); other = await cookieFor(sam);
});
after(async () => { Object.assign(console, real); await running?.stop(); await admin?.end(); compose(state, 'stop', 'db'); });

interface Reply { status: number; headers: Record<string, any>; text: string; json: any }
let visitor = 100;
function http(method: string, path: string, { body, from = '127.0.0.1', ...headers }: { body?: unknown; from?: string; [header: string]: any } = {}): Promise<Reply> {
  const { host, port } = new URL(running.origin), text = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const all: Record<string, any> = { host, ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...headers };
  for (const [k, v] of Object.entries(all)) if (v == null) delete all[k];
  return new Promise((ok, no) => {
    const req = request({ host: '127.0.0.1', port, localAddress: from, method, path, headers: all, agent: false }, res => {
      let got = ''; res.setEncoding('utf8').on('data', c => { got += c; }).on('end', () => { let json; try { json = JSON.parse(got); } catch {} ok({ status: res.statusCode!, headers: res.headers, text: got, json }); });
    }).on('error', no);
    req.end(text);
  });
}
async function cookieFor(who: { email: string; password: string }) {
  const r = await http('POST', '/api/auth/sign-in/email', { origin: running.origin, body: { email: who.email, password: who.password }, from: `127.0.0.${++visitor}` });
  assert.equal(r.status, 200); return String(r.headers['set-cookie'][0]).split(';')[0]!;
}
const wish = (more: object = {}) => ({ client: 'Example agent', draftId: DRAFT, fields: ['title'], ...more });
const issue = (cookie: string | undefined, body: unknown = wish(), more: object = {}) => http('POST', '/api/agents', { cookie, body, origin: running.origin, ...more });
const end = (cookie: string | undefined, id: string, more: object = {}) => http('POST', `/api/agents/${id}/end`, { cookie, body: {}, origin: running.origin, ...more });
const list = async (cookie: string) => (await http('GET', '/api/agents', { cookie })).json.agents as any[];
const title = (operationId: string, baseRevision: number, value: unknown) => ({ draftId: DRAFT, operationId, baseRevision, field: 'title', value });
const SET = '/api/agent/draft/set-field';
const set = (token: string | undefined, body: unknown, more: object = {}) => http('POST', SET, { ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), body, ...more });
const head = async () => Number((await admin.query('SELECT coalesce(max(revision), 0) AS n FROM edits')).rows[0].n);
const outcomes = async (id: string) => (await admin.query('SELECT outcome FROM delegated_saves WHERE actor = $1 ORDER BY id', [id])).rows.map(r => r.outcome);
const unproven = async () => Number((await admin.query('SELECT coalesce(sum(tries), 0) AS n FROM unproven_agents')).rows[0].n);
async function agent(more: object = {}) { const r = await issue(owner, wish(more)); assert.equal(r.status, 201, r.text); return r.json as { id: string; token: string; expiresAt: string }; }
async function untilWaiting() {
  for (let i = 0; i < 200; i++) { if ((await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [database.database])).rows[0].n) return; await delay(20); }
  assert.fail('nothing waited for the lock');
}

test('an owner gets a new random token once, and only its hash is kept', async () => {
  const r = await issue(owner), { id, token, expiresAt } = r.json;
  assert.equal(r.status, 201); assert.equal(r.headers['cache-control'], 'no-store');
  assert.deepEqual(Object.keys(r.json).sort(), ['expiresAt', 'id', 'token']);
  assert.match(token, /^wiblet_agent_[\w-]{43}$/);
  assert.ok(Math.abs(Date.parse(expiresAt) - Date.now() - 24 * 3600_000) < 60_000, 'a day unless told otherwise');
  assert.notEqual((await agent()).token, token);
  assert.equal((await admin.query('SELECT hash FROM agent_tokens WHERE actor = $1', [id])).rows[0].hash, createHash('sha256').update(token).digest('hex'));
  const listed = (await list(owner)).find(a => a.id === id);
  assert.deepEqual(listed, { id, client: 'Example agent', yours: true, by: 'Jo Example', lent: [{ draftId: DRAFT, fields: ['title'] }], choices: [], expiresAt, ended: false });
  // Nowhere in the database, in any table.
  const tables = (await admin.query("SELECT format('%I.%I', schemaname, tablename) AS t FROM pg_tables WHERE schemaname IN ('drafts', 'identity')")).rows;
  assert.ok(tables.length > 10);
  for (const { t } of tables) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ${t} x WHERE x::text LIKE '%' || $1 || '%'`, [token.slice(13)])).rows[0].n, 0, t);
  const month = await agent({ hours: 720 });
  assert.ok(Math.abs(Date.parse(month.expiresAt) - Date.now() - 720 * 3600_000) < 60_000);
});

test('only a signed-in owner issues, from this site’s own page', async () => {
  const before = (await list(owner)).length;
  assert.deepEqual([(await issue(undefined)).status, (await issue(`${owner.split('=')[0]}=made.up`)).status], [401, 401]);
  assert.deepEqual([(await issue(other)).status, (await issue(other)).json], [403, { error: 'denied' }]);
  for (const more of [{ origin: null }, { origin: 'http://example.test' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { host: 'localhost' }]) assert.equal((await issue(owner, wish(), more)).status, 403, JSON.stringify(more));
  assert.equal((await issue(owner, JSON.stringify(wish()), { 'content-type': 'text/plain' })).status, 415);
  // An agent’s own token opens nothing here.
  const { token, id } = await agent();
  for (const r of [await issue(undefined, wish(), { authorization: `Bearer ${token}` }), await end(undefined, id, { authorization: `Bearer ${token}` }), await http('GET', '/api/agents', { authorization: `Bearer ${token}` })]) assert.equal(r.status, 401);
  // Hidden and absent are one answer.
  const no = [await issue(owner, wish({ draftId: 'nowhere' })), await issue(owner, wish({ fields: ['nothing'] })), await issue(owner, wish({ fields: ['artist'], links: { artist: ['nobody'] } }))];
  assert.deepEqual(no.map(r => [r.status, r.text]), Array(3).fill([403, '{"error":"denied"}']));
  for (const wrong of [{ hours: 0 }, { hours: 721 }, { hours: 1.5 }, { hours: '24' }, { hours: null }, { client: '' }, { client: 'a\nb' }, { client: 'a\u2028b' }, { client: '\u200b' }, { client: 'x'.repeat(101) }, { client: 7 }, { fields: [] }, { fields: 'title' }, { fields: [7] }, { fields: ['a\0b'] },
    { links: [] }, { links: { artist: 'alex-lee' } }, { draftId: 7 }, { site: 'elsewhere' }, { sponsor: samId }, { permissions: ['publish'] }, { token: 'mine' }]) assert.equal((await issue(owner, wish(wrong))).status, 422, JSON.stringify(wrong));
  for (const wrong of ['null', '[]', '7']) assert.equal((await issue(owner, wrong)).status, 422, wrong);
  assert.deepEqual([(await issue(owner, 'not json')).status, (await issue(owner, wish({ client: 'x'.repeat(200_001) }))).status], [400, 413]);
  assert.equal((await list(owner)).length, before + 1);
  assert.deepEqual(await list(other), []);
});

test('one request lets in one agent, however often it is sent', async () => {
  const before = (await list(owner)).length, body = wish({ operationId: 'issue-1' });
  const both = await Promise.all([issue(owner, body), issue(owner, body)]); // As a browser does when a connection drops.
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  const again = await issue(owner, body);
  assert.deepEqual([again.status, again.json], [409, { error: 'repeated' }], 'its token can’t be shown again');
  assert.equal((await list(owner)).length, before + 1);
  // A refused one made nothing, so it can be corrected under the same ID. Someone else's ID is their own.
  assert.equal((await issue(owner, wish({ operationId: 'issue-2', fields: ['nothing'] }))).status, 403);
  assert.equal((await issue(owner, wish({ operationId: 'issue-2' }))).status, 201);
  assert.equal((await issue(other, body)).status, 403);
  for (const operationId of ['', 7, null, 'a\0b', 'x'.repeat(201)]) assert.equal((await issue(owner, wish({ operationId }))).status, 422, JSON.stringify(operationId));
});

test('an agent sets a field it was lent, as itself, and a lost reply can be repeated', async () => {
  const { id, token } = await agent({ fields: ['title', 'artist'], links: { artist: ['sam-ray'] } }), base = await head();
  const first = await set(token, title('a', base, 'From an agent'));
  assert.deepEqual([first.status, first.json], [200, { status: 'saved', revision: base + 1 }]);
  assert.deepEqual((await admin.query('SELECT actor, body ->> $2 AS title FROM edits WHERE revision = $1', [base + 1, 'title'])).rows, [{ actor: id, title: 'From an agent' }]);
  // Someone edits, then the agent repeats the request whose reply it lost.
  const now = (await http('GET', '/api/draft', { cookie: owner })).json.draft;
  await http('POST', '/api/draft', { cookie: owner, origin: running.origin, body: { draftId: DRAFT, operationId: `jo-${base}`, baseRevision: now.revision, body: { ...now.body, summary: 'Later' } } });
  assert.deepEqual((await set(token, title('a', base, 'From an agent'))).json, { status: 'saved', revision: base + 1 });
  assert.deepEqual((await set(token, title('a', base, 'Changed its mind'))).json, { status: 'mismatch' });
  assert.deepEqual((await set(token, title('b', base, 'Old'))).json, { status: 'stale' });
  assert.deepEqual((await set(token, { ...title('c', base + 2, 'sam-ray'), field: 'artist' })).json, { status: 'saved', revision: base + 3 });
  const refused = (await set(token, { ...title('d', base + 3, 'alex-lee'), field: 'artist' })).json;
  assert.equal(refused.status, 'invalid'); assert.deepEqual(Object.keys(refused.issues), ['artist']);
  assert.deepEqual((await set(token, { ...title('e', base + 3, 'x'), field: 'summary' })).json, { status: 'denied' });
  assert.deepEqual((await set(token, { ...title('f', 0, 'x'), draftId: 'nowhere' })).json, { status: 'denied' });
  // Who it is and what it may do are never its to say.
  assert.deepEqual((await set(token, { ...title('g', base + 3, 'x'), site: SITE })).json, { status: 'invalid' });
  assert.deepEqual((await set(token, 'not json')).json, { status: 'invalid' });
  assert.deepEqual((await set(token, title('h', base + 3, 'x'.repeat(200_001)))).json, { status: 'invalid' });
  // However big it is, it gets that answer on a whole connection. A broken one is an unknown outcome, to be repeated forever.
  const { port } = new URL(running.origin), errors: unknown[] = [];
  const huge = await new Promise<string>(done => {
    let got = '';
    request({ host: '127.0.0.1', port, method: 'POST', path: SET, agent: false, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, res => { res.setEncoding('utf8').on('data', c => { got += c; }); })
      .on('error', e => errors.push(e)).on('close', () => done(got)).end(JSON.stringify(title('i', base + 3, 'x'.repeat(12_000_000))));
  });
  assert.deepEqual([huge, errors], ['{"status":"invalid"}', []]);
  assert.equal(await head(), base + 3);
  assert.deepEqual(await outcomes(id), [base + 1, base + 1, 'mismatch', 'stale', base + 3, 'link artist', 'denied', 'denied', 'invalid', 'invalid', 'invalid', 'invalid'].map(String));
});

test('without exactly one good token there is one answer, whatever else is sent', async () => {
  const { token } = await agent(), base = await head(), tried = await unproven();
  const bad: [string, object][] = [
    ['none', {}], ['a person’s cookie', { cookie: owner }], ['basic', { authorization: `Basic ${Buffer.from(`x:${token}`).toString('base64')}` }], ['no scheme', { authorization: token }],
    ['made up', { authorization: `Bearer wiblet_agent_${'A'.repeat(43)}` }], ['cut short', { authorization: `Bearer ${token.slice(0, -1)}` }], ['with more', { authorization: `Bearer ${token}A` }], ['two', { authorization: `Bearer ${token}, Bearer ${token}` }],
    ['its hash', { authorization: `Bearer ${createHash('sha256').update(token).digest('hex')}` }], ['another header', { 'x-api-key': token }],
  ];
  for (const [what, more] of bad) {
    const r = await set(undefined, title('x', base, 'x'), more);
    assert.deepEqual([r.status, r.text], [401, '{"error":"invalid-proof"}'], what);
    assert.deepEqual([r.headers['set-cookie'], r.headers.location], [undefined, undefined]);
  }
  for (const path of [`${SET}?token=${token}`, `${SET}?access_token=${token}`]) assert.equal((await http('POST', path, { body: title('x', base, 'x') })).status, 401);
  assert.equal(await unproven(), tried + bad.length + 2);
  // A good token in a browser page is not an agent. Nothing invites one: no preflight, no cross-origin answer.
  for (const more of [{ origin: running.origin }, { origin: 'http://example.test' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-origin' }, { host: 'localhost' }]) assert.equal((await set(token, title('x', base, 'x'), more)).status, 403, JSON.stringify(more));
  const preflight = await http('OPTIONS', SET, { origin: 'http://example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' });
  assert.equal(preflight.status, 403); assert.equal(preflight.headers['access-control-allow-origin'], undefined);
  assert.equal((await set(token, JSON.stringify(title('x', base, 'x')), { 'content-type': 'text/plain' })).status, 415);
  // It opens nothing a person uses, so there is no way to create, review or publish with it.
  for (const [method, path] of [['GET', '/api/draft'], ['POST', '/api/draft'], ['GET', '/api/exhibitions'], ['POST', '/api/exhibitions'], ['GET', `/api/exhibitions/${DRAFT}/draft`], ['GET', '/api/auth/get-session']] as const) {
    const r = await http(method, path, { authorization: `Bearer ${token}`, ...(method === 'POST' ? { origin: running.origin, body: {} } : {}) });
    assert.ok(r.status === 401 || r.json === null, `${method} ${path}`);
  }
  assert.equal((await http('GET', SET, { authorization: `Bearer ${token}` })).status, 404);
  // Its cookie, if it sends one, is not looked at.
  assert.equal((await set(token, title('y', base, 'Cookie ignored'), { cookie: other })).json.status, 'saved');
  assert.equal(await head(), base + 1);
});

test('ending it stops a connected agent at once, even mid-save, and says no more than a wrong token', { timeout: 30_000 }, async () => {
  const { id, token } = await agent(), base = await head();
  // Someone else can’t, and can’t tell it from one that isn’t there. Nor can another site’s page.
  assert.deepEqual([(await end(other, id)).status, (await end(other, id)).text], [403, (await end(other, 'nothing')).text]);
  for (const more of [{ origin: null }, { origin: 'http://example.test' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await end(owner, id, more)).status, 403);
  assert.equal((await end(undefined, id)).status, 401);
  assert.equal((await set(token, title('a', base, 'Still here'))).json.status, 'saved');

  // The save was proven and is waiting when it is ended.
  const holder = await admin.connect();
  try {
    await holder.query('BEGIN; SELECT FROM drafts FOR UPDATE');
    const saving = set(token, title('late', base + 1, 'Too late'));
    await untilWaiting();
    const ended = await end(owner, id);
    assert.deepEqual([ended.status, ended.json], [200, { status: 'ended' }]);
    await holder.query('COMMIT');
    const r = await saving;
    assert.deepEqual([r.status, r.json], [200, { status: 'denied' }]);
  } finally { await holder.query('ROLLBACK'); holder.release(); }
  // From now on, a repeat of what was stored too.
  for (const body of [title('a', base, 'Still here'), title('b', base + 1, 'x'), 'not json']) { const r = await set(token, body); assert.deepEqual([r.status, r.text], [401, '{"error":"invalid-proof"}']); }
  assert.equal(await head(), base + 1);
  assert.deepEqual(await outcomes(id), [String(base + 1), 'denied', 'denied', 'denied', 'invalid']);
  assert.deepEqual((await end(owner, id)).json, { status: 'ended' });
  assert.equal((await list(owner)).find(a => a.id === id).ended, true);
});

test('the delegator ends their own, and time and lost access do too', async () => {
  // Sam owned the site for a while and lent some of Sam’s own access.
  await admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, samId]);
  assert.equal((await issue(other)).status, 403, 'owning is not editing');
  await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, unnest('{read,save}'::text[]), 'title'", [SITE, DRAFT, samId]);
  const [one, two, three] = [(await issue(other)).json, (await issue(other)).json, (await issue(other)).json];
  await admin.query('DELETE FROM site_owners WHERE actor = $1', [samId]);
  assert.equal((await issue(other)).status, 403);
  assert.deepEqual((await list(other)).map(a => a.yours), [true, true, true]);
  assert.deepEqual((await end(other, one.id)).json, { status: 'ended' });
  assert.deepEqual((await end(owner, two.id)).json, { status: 'ended' }); // Any owner may.
  for (const { token } of [one, two]) assert.equal((await set(token, title('x', await head(), 'x'))).status, 401);
  // Signing out isn’t ending it. Losing the field is, for that field.
  await http('POST', '/api/auth/sign-out', { cookie: other, origin: running.origin, body: {} });
  assert.equal((await set(three.token, title('a', await head(), 'Signed out'))).json.status, 'saved');
  await admin.query("DELETE FROM draft_grants WHERE actor = $1", [samId]);
  assert.deepEqual((await set(three.token, title('b', await head(), 'x'))).json, { status: 'denied' });
  const short = await agent();
  await admin.query("UPDATE delegations SET expires_at = clock_timestamp() + interval '300 milliseconds' WHERE actor = $1", [short.id]);
  await delay(350);
  assert.equal((await set(short.token, title('x', await head(), 'x'))).status, 401);
});

test('an outage is never an invalid proof, and nothing prints a token or what was written', { timeout: 60_000 }, async () => {
  const { id, token } = await agent(), base = await head();
  compose(state, 'stop', 'db');
  try {
    for (const r of [await set(token, title('a', base, 'Private words')), await set(`wiblet_agent_${'A'.repeat(43)}`, title('a', base, 'x')), await issue(owner), await end(owner, id)]) assert.deepEqual([r.status, r.json], [503, { error: 'unavailable' }]);
  } finally { startDatabase(state); }
  assert.deepEqual((await set(token, title('a', base, 'Private words'))).json, { status: 'saved', revision: base + 1 });
  const said = printed.join('\n');
  assert.match(said, /POST \/api\/agent\/draft\/set-field failed/);
  assert.doesNotMatch(said, /wiblet_agent_|Private words|Bearer/);
});
