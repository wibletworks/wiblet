import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { draftsPool, identityPool, PEOPLE_TURN } from '../src/database.ts';
import { beginRecovery, readRecovery, unhurried, useRecovery, type Terminal } from '../src/authenticator-recovery.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { codeFor, makeStrict, nextStep, wrongCode } from './strict-kit.ts';

// Getting back in after losing an authenticator, on PostgreSQL. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-recovery-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name.toLowerCase()}` }), ada = who('Ada'), bo = who('Bo');
type Who = typeof ada;
let state: Installation, on: Running, accounts: Pool, drafts: Pool, keys: { [email: string]: string }, visitor = 1;
const secrets: string[] = [], printed: string[] = [];
const post = (path: string, body: unknown, cookie?: string) => on.http('POST', path, { body, cookie });
const signIn = (p: Who, authenticator: string) => on.http('POST', '/api/auth/sign-in/email', { body: { email: p.email, password: p.password, authenticator }, from: `127.0.9.${++visitor}` });
const enters = async (p: Who) => { await nextStep(on, p.email); const r = await signIn(p, await codeFor(keys[p.email]!)); assert.equal(r.status, 200, r.text); return String(r.headers['set-cookie'][0]).split(';')[0]!; };
const status = async (cookie: string) => (await on.http('GET', '/api/account', { cookie })).status;
const idOf = async (p: Who): Promise<string> => (await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', [p.email])).rows[0].id;
/** Everything recovery could change about how someone signs in. */
const kept = async (p: Who) => (await on.admin.query('SELECT a.sealed, c.password, u.wiblet_totp FROM identity."user" u JOIN identity.wiblet_authenticator a ON a.actor = u.id JOIN identity.account c ON c."userId" = u.id WHERE u.email = $1', [p.email])).rows[0];
const rows = async () => (await on.admin.query('SELECT person, wrong, outcome FROM installation.authenticator_recoveries ORDER BY id')).rows;
const terminal = (answer: string, interactive = true): Terminal & { said: string[] } => { const said: string[] = []; return { said, interactive, ask: async () => answer, say: text => { said.push(text); } }; };
/** What the operator does, and the code that it prints. */
const begin = async (p: Who, how = p.email): Promise<string> => { const t = terminal(p.email); await beginRecovery(state.database, how, t); const code = /^(?:[A-Z2-7]{4}-){5}[A-Z2-7]{4}$/m.exec(t.said.join('\n'))![0]; secrets.push(code, code.replaceAll('-', '')); return code; };
const read = async (p: Who, code: unknown, more = {}) => { const said = await readRecovery(accounts, state.secret, { email: p.email, password: p.password, code, ...more }); if (said !== 'refused') secrets.push(said.key); return said; };
const fresh = async (p: Who, code: string) => { const said = await read(p, code); assert.ok(said !== 'refused'); return said; };
const use = async (p: Who, code: unknown, more: object) => useRecovery(accounts, state.secret, { email: p.email, password: p.password, code, ...more });

before(async () => {
  const error = console.error; console.error = (...words: unknown[]) => { printed.push(words.join(' ')); error(...words); };
  state = await bare(); on = await run(state, entry);
  assert.equal((await post('/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  const owner = await on.signIn(ada), asked = await post('/api/people', { operationId: randomUUID(), change: { do: 'invite', name: bo.name, email: bo.email, jobs: ['owner'] } }, owner);
  assert.equal((await post('/api/join', { code: asked.json.link.code, password: bo.password })).status, 201);
  await assert.rejects(beginRecovery(state.database, bo.email, terminal(bo.email)), /Nobody with access/, 'without strict sign-in there is nothing to recover');
  for (const path of ['/api/recover/read', '/api/recover']) assert.equal((await post(path, {})).status, 404, 'and no request for it');
  await on.stop(); keys = await makeStrict(state); on = await run(state, entry);
  accounts = identityPool(state.database); drafts = draftsPool(state.database);
});
after(async () => { await accounts?.end(); await drafts?.end(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('only the operator can begin, by hand, for someone with access', async () => {
  for (const pool of [accounts, drafts]) for (const call of [`installation.begin_recovery('${bo.email}', '${'0'.repeat(64)}')`, `installation.who_recovers('${bo.email}')`, `installation.authenticator_now('${await idOf(bo)}')`, `installation.open_recovery('${'0'.repeat(64)}')`])
    await assert.rejects(pool.query(`SELECT ${call}`), /permission denied/, call);
  for (const pool of [accounts, drafts]) await assert.rejects(pool.query('SELECT * FROM installation.authenticator_recoveries'), /permission denied/);
  await assert.rejects(drafts.query(`SELECT installation.hold_recovery('${'0'.repeat(64)}')`), /permission denied/);
  await assert.rejects(beginRecovery(state.database, bo.email, terminal(bo.email, false)), /yourself in a terminal/);
  await assert.rejects(beginRecovery(state.database, 'nobody@example.test', terminal('nobody@example.test')), /Nobody with access/);
  await assert.rejects(beginRecovery(state.database, bo.email, terminal(ada.email)), /isn’t the address/);
  assert.deepEqual(await rows(), []);
  // An owner's own request for it is no change that there is.
  const said = await post('/api/people', { operationId: randomUUID(), change: { do: 'recover', person: await idOf(bo) } }, await enters(ada)); assert.equal(said.json.status, 'invalid', said.text);
  assert.deepEqual(await rows(), []);
});

test('a code alone, or a password alone, is worth nothing, and every refusal is the same', async () => {
  const before = await kept(bo), here = await enters(bo), code = await begin(bo);
  assert.equal(await status(here), 200, 'a code by itself changes nothing');
  for (const wrong of ['', undefined, 7, 'x'.repeat(5000), 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA']) assert.equal(await read(bo, wrong), 'refused');
  assert.equal((await rows()).at(-1).wrong, 0, 'who doesn’t have the code can’t spoil it');
  assert.equal(await read(ada, code), 'refused', 'someone else’s'); assert.equal(await read(bo, code, { password: 'not it at all, no' }), 'refused'); assert.equal(await read(bo, code, { email: ada.email }), 'refused');
  assert.deepEqual((await rows()).at(-1), { person: await idOf(bo), wrong: 3, outcome: null });
  const { key, setup } = await fresh(bo, ` ${code.toLowerCase().replaceAll('-', ' ')} `);
  assert.equal(await use(bo, code, { setup, authenticator: await wrongCode(key) }), 'authenticator'); // the fourth
  assert.equal(await use(bo, code, { setup: 'made up', authenticator: await codeFor(key) }), 'authenticator'); // the fifth ends it
  assert.equal(await use(bo, code, { setup, authenticator: await codeFor(key) }), 'refused', 'also with everything right');
  assert.deepEqual((await rows()).at(-1), { person: await idOf(bo), wrong: 5, outcome: 'wrong' });
  assert.deepEqual(await kept(bo), before); assert.equal(await status(here), 200); await enters(bo);
});

test('tries at the same moment all count, and don’t pass five', async () => {
  const code = await begin(bo); await Promise.all(Array.from({ length: 9 }, () => read(bo, code, { password: 'not it at all, no' })));
  assert.deepEqual((await rows()).at(-1), { person: await idOf(bo), wrong: 5, outcome: 'wrong' }); assert.equal(await read(bo, code), 'refused');
});

test('a code that is too old, replaced, or for an authenticator they no longer have is refused', async () => {
  const before = await kept(bo), first = await begin(bo), second = await begin(bo, bo.email.toUpperCase());
  assert.equal(await read(bo, first), 'refused'); assert.equal((await rows()).at(-2).outcome, 'replaced');
  const { key, setup } = await fresh(bo, second);
  // As one more code by the operator would find it. The table itself refuses such an update.
  const change = async (what: string, back: string) => { await on.admin.query(what); assert.equal(await use(bo, second, { setup, authenticator: await codeFor(key) }), 'refused', what); await on.admin.query(back); };
  await assert.rejects(on.admin.query("UPDATE installation.authenticator_recoveries SET expires_at = clock_timestamp()"), /ends once/);
  await assert.rejects(on.admin.query('DELETE FROM installation.authenticator_recoveries'), /ends once/);
  await on.admin.query('ALTER TABLE installation.authenticator_recoveries DISABLE TRIGGER keep_recovery');
  try {
    await change("UPDATE installation.authenticator_recoveries SET expires_at = expires_at - interval '15 minutes' WHERE ended_at IS NULL", "UPDATE installation.authenticator_recoveries SET expires_at = expires_at + interval '15 minutes' WHERE ended_at IS NULL");
    await change(`UPDATE installation.authenticator_recoveries SET installation = '${randomUUID()}' WHERE ended_at IS NULL`, 'UPDATE installation.authenticator_recoveries SET installation = (SELECT id FROM installation.installation) WHERE ended_at IS NULL');
    await change(`UPDATE installation.authenticator_recoveries SET replaces = '${'0'.repeat(64)}' WHERE ended_at IS NULL`, `UPDATE installation.authenticator_recoveries SET replaces = encode(sha256(convert_to((SELECT sealed FROM identity.wiblet_authenticator a WHERE a.actor = person), 'UTF8')), 'hex') WHERE ended_at IS NULL`);
    await change('DELETE FROM identity.wiblet_strict_sessions', 'INSERT INTO identity.wiblet_strict_sessions VALUES (true)');
  } finally { await on.admin.query('ALTER TABLE installation.authenticator_recoveries ENABLE TRIGGER keep_recovery'); }
  assert.equal((await rows()).at(-1).wrong, 0); assert.deepEqual(await kept(bo), before);
  // A key that was shown for one code isn't taken with another.
  const third = await begin(bo); assert.equal(await use(bo, third, { setup, authenticator: await codeFor(key) }), 'authenticator'); assert.deepEqual(await kept(bo), before);
});

test('a failure halfway leaves the old one working and the code unspent', async () => {
  const before = await kept(bo), here = await enters(bo), code = await begin(bo), { key, setup } = await fresh(bo, code);
  for (const [name, on_, when] of [['identity.wiblet_authenticator', 'INSERT', 'the last thing stored'], ['drafts.access_events', 'INSERT', 'the record of it']] as const) {
    await on.admin.query(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''synthetic failure''; END'; CREATE TRIGGER fail BEFORE ${on_} ON ${name} FOR EACH ROW EXECUTE FUNCTION public.fail()`);
    try { await assert.rejects(use(bo, code, { setup, authenticator: await codeFor(key) }), /synthetic failure/, when); } finally { await on.admin.query(`DROP TRIGGER fail ON ${name}; DROP FUNCTION public.fail()`); }
    assert.deepEqual(await kept(bo), before); assert.deepEqual([await status(here), (await rows()).at(-1).outcome], [200, null]);
  }
});

test('with both, a new one replaces it once, and everything from before ends', async () => {
  const before = await kept(bo), here = await enters(bo), hers = await enters(ada), code = await begin(bo), { key, setup } = await fresh(bo, code), other = await fresh(bo, code);
  const site = (await on.admin.query('SELECT id FROM installation.sites')).rows[0].id, person = await idOf(bo), epoch = async () => (await on.admin.query('SELECT credentials_epoch AS e FROM drafts.site_owners WHERE site = $1 AND actor = $2', [site, person])).rows[0].e, old = await epoch();
  const link = await post('/api/people', { operationId: randomUUID(), change: { do: 'link', person } }, hers); assert.equal(link.json.status, 'saved', link.text);
  const right = await codeFor(key), others = await codeFor(other.key);
  const both = await Promise.all([use(bo, code, { setup, authenticator: right }), use(bo, code, { setup: other.setup, authenticator: others })]);
  assert.deepEqual([...both].sort(), ['recovered', 'refused'], 'one of two at once');
  const won = both[0] === 'recovered' ? key : other.key, used = both[0] === 'recovered' ? right : others, now = await kept(bo);
  assert.notEqual(now.sealed, before.sealed); assert.equal(now.wiblet_totp, true); assert.ok(!now.sealed.includes(won));
  assert.deepEqual([await status(here), await status(hers)], [401, 200], 'theirs ended, and nobody else’s');
  assert.equal((await post('/api/join/read', { code: link.json.link.code })).status, 403, 'and the open new way in');
  assert.notEqual(await epoch(), old, 'and the keys bound to them as an owner');
  await nextStep(on, bo.email); assert.equal((await signIn(bo, await codeFor(keys[bo.email]!))).status, 401, 'the old one');
  await on.admin.query('UPDATE identity.wiblet_authenticator SET spent = floor(extract(epoch FROM clock_timestamp()) / 30) WHERE actor = $1', [person]);
  assert.equal((await signIn(bo, used)).status, 401, 'the code that set it up');
  keys[bo.email] = won; await enters(bo); assert.equal(await read(bo, code), 'refused');
  const seen = (await on.http('GET', '/api/people/events', { cookie: hers })).json.events.filter((e: any) => /^recover/.test(e.what));
  assert.deepEqual([seen[0].what, seen[0].by, seen[0].about, seen[1].what, seen[1].by, seen[1].about], ['recovered', bo.name, bo.name, 'recovery-made', undefined, bo.name]);
});

test('a sign-in under way with the old authenticator doesn’t outlast it', { timeout: 60_000 }, async () => {
  const code = await begin(bo), { key, setup } = await fresh(bo, code), old = keys[bo.email]!, client = await on.admin.connect(), person = await idOf(bo);
  const live = async () => (await on.admin.query('SELECT count(*)::int AS n FROM identity.session WHERE "userId" = $1', [person])).rows[0].n;
  await on.admin.query('DELETE FROM identity.session WHERE "userId" = $1', [person]); await nextStep(on, bo.email);
  const waiting = async (n: number) => { while ((await on.admin.query("SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).rowCount! < n) await new Promise(r => setTimeout(r, 20)); };
  try {
    await client.query('BEGIN'); await client.query(PEOPLE_TURN);
    const recovering = use(bo, code, { setup, authenticator: await codeFor(key) }); await waiting(1);
    const coming = signIn(bo, await codeFor(old)); await waiting(2); assert.equal(await live(), 1, 'the old code was right when it was checked');
    await client.query('COMMIT');
    assert.equal(await recovering, 'recovered'); const r = await coming; assert.deepEqual([r.status, r.headers['set-cookie'], await live()], [401, undefined, 0]);
  } finally { client.release(); }
  keys[bo.email] = key; await enters(bo);
});

test('the requests answer the same way, and tell nobody more', async () => {
  const code = await begin(bo), given = { email: bo.email, password: bo.password, code };
  const none = await post('/api/recover/read', { ...given, code: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA' }), wrong = await post('/api/recover/read', { ...given, password: 'not it at all, no' }), empty = await post('/api/recover', null);
  for (const r of [none, wrong, empty]) assert.deepEqual([r.status, r.json], [403, { error: 'refused' }]);
  assert.notEqual((await on.http('POST', '/api/recover/read', { body: given, 'content-type': 'text/plain' })).status, 200);
  const { key, setup } = (await post('/api/recover/read', given)).json; secrets.push(key);
  const off = await post('/api/recover', { ...given, setup, authenticator: await wrongCode(key) }); assert.deepEqual([off.status, off.json], [422, { error: 'authenticator' }]);
  const done = await post('/api/recover', { ...given, setup, authenticator: await codeFor(key) }); assert.deepEqual([done.status, done.json, done.headers['set-cookie']], [201, { status: 'recovered' }, undefined], 'and signs nobody in');
  keys[bo.email] = key; await enters(bo);
});

test('one address can’t flood it, whatever it sends, and holds up no other', async () => {
  const code = await begin(bo), given = { email: bo.email, password: bo.password, code }, ask = (from: string, body: unknown, path = '/api/recover/read') => on.http('POST', path, { body, from });
  const all = await Promise.all(Array.from({ length: 30 }, (_, n) => ask('127.0.10.1', n % 2 ? given : {}, n % 3 ? '/api/recover/read' : '/api/recover')));
  // A window can end between them, so up to twice ten go on.
  const held = all.filter(r => r.status === 429); assert.ok(held.length >= 10 && held.length <= 20, String(held.length)); assert.deepEqual(held[0]!.json, { error: 'wait' });
  assert.equal((await ask('127.0.10.2', given)).status, 200, 'also with that person’s own code');
  assert.ok((await ask('127.0.10.2', 'x'.repeat(100_000))).status >= 400);
  const calm = unhurried(2, 50); assert.deepEqual([calm('a'), calm('a'), calm('a'), calm('b')], [true, true, false, true]); await new Promise(r => setTimeout(r, 60)); assert.equal(calm('a'), true, 'it opens by itself');
});

test('whoever claimed the installation can be recovered too, and nobody whose access was taken away', async () => {
  const code = await begin(ada), { key, setup } = await fresh(ada, code);
  assert.equal(await use(ada, code, { setup, authenticator: await codeFor(key) }), 'recovered'); keys[ada.email] = key;
  const open = await begin(bo), his = await fresh(bo, open), hers = await enters(ada);
  assert.equal((await post('/api/people', { operationId: randomUUID(), change: { do: 'remove', person: await idOf(bo) } }, hers)).json.status, 'saved');
  assert.equal(await use(bo, open, { setup: his.setup, authenticator: await codeFor(his.key) }), 'refused');
  await assert.rejects(beginRecovery(state.database, bo.email, terminal(bo.email)), /Nobody with access/);
});

test('no code or key is printed or kept as it is', async () => {
  const all = JSON.stringify((await on.admin.query('SELECT * FROM installation.authenticator_recoveries')).rows) + JSON.stringify((await on.admin.query('SELECT * FROM drafts.access_events')).rows) + printed.join('\n');
  assert.ok(secrets.length > 20); for (const s of secrets) assert.ok(!all.includes(s));
});
