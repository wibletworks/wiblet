import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { codeFor, makeStrict, nextStep, wrongCode } from './strict-kit.ts';

// Joining by link, and a new password, where every sign-in needs an authenticator, over HTTP on the real server and PostgreSQL. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-strict-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` });
type Who = ReturnType<typeof who>;
const ada = who('Ada'), bo = who('Bo'), cy = who('Cy'), di = who('Di'), eli = who('Eli'), NEXT = 'other synthetic words';
let state: Installation, on: Running, owner: string, keys: { [email: string]: string }, visitor = 1;
const printed: string[] = [];
const post = (path: string, body: unknown, cookie?: string) => on.http('POST', path, { body, cookie });
const said = (r: { status: number; json: any }) => [r.status, r.json.error ?? r.json.status];
const ask = async (change: object) => { const r = await post('/api/people', { operationId: randomUUID(), change }, owner); assert.equal(r.json.status, 'saved', r.text); return r.json; };
const invite = async (p: Who): Promise<string> => (await ask({ do: 'invite', name: p.name, email: p.email, jobs: ['editor'] })).link.code;
const idOf = async (p: Who): Promise<string> => (await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', [p.email])).rows[0]?.id;
const wayIn = async (p: Who): Promise<string> => (await ask({ do: 'link', person: await idOf(p) })).link.code;
const read = async (code: string) => (await post('/api/join/read', { code })).json;
const use = async (code: string, password: string, more: object = {}) => said(await post('/api/join', { code, password, ...more }));
const signIn = (p: Who, authenticator?: string) => on.http('POST', '/api/auth/sign-in/email', { body: { email: p.email, password: p.password, ...(authenticator === undefined ? {} : { authenticator }) }, from: `127.0.7.${++visitor}` });
const factor = async (p: Who) => (await on.admin.query('SELECT u.wiblet_totp, a.sealed FROM identity."user" u LEFT JOIN identity.wiblet_authenticator a ON a.actor = u.id WHERE u.email = $1', [p.email])).rows[0];
/** Joins with a new authenticator, and keeps its key as their app would. */
const joins = async (p: Who, code: string) => { const { authenticator: { key, setup } } = await read(code); assert.deepEqual(await use(code, p.password, { setup, authenticator: await codeFor(key) }), [201, 'joined']); keys[p.email] = key; };

before(async () => {
  const error = console.error; console.error = (...words: unknown[]) => { printed.push(words.join(' ')); error(...words); };
  state = await bare(); on = await run(state, entry);
  assert.equal((await post('/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  await on.stop(); keys = await makeStrict(state); on = await run(state, entry);
  await nextStep(on, ada.email);
  const r = await signIn(ada, await codeFor(keys[ada.email]!)); assert.equal(r.status, 200, r.text);
  owner = String(r.headers['set-cookie'][0]).split(';')[0]!;
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('someone new sets up an authenticator, and is stored with it or not at all', async () => {
  const code = await invite(bo), other = await invite(cy), first = await read(code), again = await read(code), theirs = await read(other);
  assert.match(first.authenticator.key, /^[A-Z2-7]{32}$/);
  assert.notEqual(first.authenticator.key, again.authenticator.key, 'whoever looked before hasn’t seen it');
  const { key, setup } = again.authenticator, right = await codeFor(key);
  for (const more of [{}, { setup }, { authenticator: right }, { setup, authenticator: await wrongCode(key) }, { setup: first.authenticator.setup, authenticator: right },
    { setup: theirs.authenticator.setup, authenticator: await codeFor(theirs.authenticator.key) }, { setup: key, authenticator: right }, { setup: 'x'.repeat(5000), authenticator: right }, { setup, authenticator: Number(right) }])
    assert.deepEqual(await use(code, bo.password, more), [422, 'authenticator'], Object.keys(more).join());
  assert.equal(await factor(bo), undefined, 'nobody was made');
  assert.deepEqual(await use(code, 'too short', { setup, authenticator: right }), [422, 'password']);
  const used = await codeFor(key), both = await Promise.all([1, 2].map(() => use(code, bo.password, { setup, authenticator: used })));
  assert.deepEqual(both.sort(), [[201, 'joined'], [403, 'code']], 'one of two at once');
  const kept = await factor(bo); assert.equal(kept.wiblet_totp, true); assert.ok(kept.sealed && !kept.sealed.includes(key));
  assert.deepEqual([(await signIn(bo)).status, (await signIn(bo, used)).status], [401, 401], 'a password alone, or the code that set it up');
  await nextStep(on, bo.email); keys[bo.email] = key;
  const r = await signIn(bo, await codeFor(key)); assert.equal(r.status, 200, r.text);
  assert.equal((await on.http('GET', '/api/account', { cookie: String(r.headers['set-cookie'][0]).split(';')[0] })).status, 200);
  await joins(cy, other);
});

test('a link gives someone a new password, never a new authenticator', async () => {
  const before = await factor(bo), code = await wayIn(bo), shown = await read(code);
  assert.deepEqual([shown.kind, shown.authenticator], ['link', 'yours'], 'and no key');
  await nextStep(on, bo.email);
  const { authenticator: made } = await read(await invite(eli)), right = await codeFor(keys[bo.email]!);
  for (const more of [{}, { setup: made.setup, authenticator: await codeFor(made.key) }, { authenticator: await wrongCode(keys[bo.email]!) }]) assert.deepEqual(await use(code, NEXT, more), [422, 'authenticator']);
  assert.equal((await signIn(bo, right)).status, 200, 'the password they had still counts');
  assert.deepEqual(await use(code, NEXT, { authenticator: right }), [422, 'authenticator'], 'a code that was used');
  await nextStep(on, bo.email);
  assert.deepEqual(await use(code, NEXT, { authenticator: await codeFor(keys[bo.email]!) }), [201, 'joined']);
  assert.deepEqual(await factor(bo), before);
  await nextStep(on, bo.email); assert.equal((await signIn({ ...bo, password: NEXT }, await codeFor(keys[bo.email]!))).status, 200);
});

test('guesses at the code of someone who has one run out, also over several links', async () => {
  await nextStep(on, cy.email);
  const wrong = await wrongCode(keys[cy.email]!), first = await wayIn(cy);
  for (let n = 0; n < 3; n++) assert.deepEqual(await use(first, NEXT, { authenticator: wrong }), [422, 'authenticator']);
  const second = await wayIn(cy);
  for (let n = 0; n < 2; n++) assert.deepEqual(await use(second, NEXT, { authenticator: wrong }), [422, 'authenticator']);
  assert.deepEqual(await use(second, NEXT, { authenticator: await codeFor(keys[cy.email]!) }), [429, 'wait']);
  assert.equal((await signIn(cy, await codeFor(keys[cy.email]!))).status, 200, 'their own way in is as it was');
});

test('someone who was taken out and invited again keeps theirs', async () => {
  await ask({ do: 'remove', person: await idOf(bo) });
  const code = await invite(bo); assert.equal((await read(code)).authenticator, 'yours');
  await nextStep(on, bo.email); assert.deepEqual(await use(code, bo.password, { authenticator: await codeFor(keys[bo.email]!) }), [201, 'joined']);
});

test('an account without any can set one up, and half a record can’t', async () => {
  const accounts = identityPool(state.database); try { await addPerson(accounts, state.secret, di); } finally { await accounts.end(); }
  assert.equal((await signIn(di, '123456')).status, 401);
  await on.admin.query('UPDATE identity."user" SET wiblet_totp = true WHERE email = $1', [di.email]);
  const code = await invite(di); assert.equal((await read(code)).authenticator, 'yours');
  assert.deepEqual(await use(code, di.password, { authenticator: '123456' }), [422, 'authenticator']);
  await on.admin.query('UPDATE identity."user" SET wiblet_totp = false WHERE email = $1', [di.email]);
  await joins(di, code);
  await nextStep(on, di.email); assert.equal((await signIn(di, await codeFor(keys[di.email]!))).status, 200);
});

test('a new password needs the current one and a code, and ends the other sessions', async () => {
  const p = { ...bo }, key = keys[p.email]!, cookies: string[] = []; let used = '';
  for (let n = 0; n < 2; n++) { await nextStep(on, p.email); const r = await signIn(p, used = await codeFor(key)); assert.equal(r.status, 200, r.text); cookies.push(String(r.headers['set-cookie'][0]).split(';')[0]!); }
  const [here, there] = cookies as [string, string], status = async (cookie: string) => (await on.http('GET', '/api/account', { cookie })).status;
  const change = async (current: string, password: string, authenticator?: unknown) => said(await post('/api/account/password', { current, password, authenticator }, here));
  assert.equal((await on.http('GET', '/api/account', { cookie: here })).json.authenticator, true);
  assert.deepEqual(await change(p.password, NEXT, used), [409, 'authenticator'], 'the code that let them in');
  await nextStep(on, p.email);
  assert.deepEqual(await change('not it at all, no', NEXT, await codeFor(key)), [403, 'current']);
  for (const code of [undefined, await wrongCode(key)]) assert.deepEqual(await change(p.password, NEXT, code), [409, 'authenticator']);
  assert.deepEqual([await status(here), await status(there)], [200, 200]);
  assert.deepEqual(await change(p.password, NEXT, await codeFor(key)), [200, 'saved'], 'and a wrong password didn’t use it up');
  assert.deepEqual([await status(here), await status(there)], [200, 401]);
  await nextStep(on, p.email); assert.equal((await signIn(p, await codeFor(key))).status, 401, 'the old one');
  assert.equal((await signIn({ ...p, password: NEXT }, await codeFor(key))).status, 200);
  await nextStep(on, p.email);
  for (let n = 0; n < 5; n++) assert.deepEqual(await change(NEXT, p.password, await wrongCode(key)), [409, 'authenticator']);
  assert.deepEqual(await change(NEXT, p.password, await codeFor(key)), [429, 'wait']);
});

test('no key or code is printed', () => { for (const key of Object.values(keys)) assert.ok(!printed.join('\n').includes(key)); });
