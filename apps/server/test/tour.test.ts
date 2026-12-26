import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { forServing, draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { establish, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// How far each person is with the first look round, on the real server and a new database.
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` });
const ada = who('Ada'), bo = who('Bo'), cy = who('Cy');
let here: Installation, on: Running, first: string, second: string;
const get = async (cookie?: string) => { const r = await on.http('GET', '/api/tour', { cookie }); return [r.status, r.json]; };
const post = async (cookie: string | undefined, body: unknown, more = {}) => { const r = await on.http('POST', '/api/tour', { cookie, body, ...more }); return [r.status, r.json]; };
const add = async (...people: typeof ada[]) => { const pool = identityPool(here.database); try { for (const p of people) await addPerson(pool, here.secret, p); } finally { await pool.end(); } };
before(async () => {
  here = await bare(); on = await run(here, fileURLToPath(new URL('../../admin/connected/installed.tsx', import.meta.url)));
  await add(ada, bo); first = await on.signIn(ada); second = await on.signIn(bo);
});
after(async () => { await on?.stop(); stopDatabase(); });

test('a new person was never asked, and what they do is kept for them alone', async () => {
  assert.deepEqual(await get(first), [200, { tour: null }]);
  for (const now of [{ state: 'going', step: 'media' }, { state: 'left', step: 'media' }, { state: 'left', step: null }, { state: 'done', step: null }]) {
    assert.deepEqual(await post(first, now), [200, { status: 'saved' }]); assert.deepEqual(await post(first, now), [200, { status: 'saved' }], 'the same again');
    assert.deepEqual(await get(first), [200, { tour: now }]);
  }
  assert.deepEqual(await get(second), [200, { tour: null }], 'nobody else’s');
  assert.deepEqual(await get(await on.signIn(ada)), [200, { tour: { state: 'done', step: null } }], 'and in another browser');
});

test('nothing but a state and a known step is taken, and no request can name a person', async () => {
  const mine = await get(first);
  for (const body of [{}, null, [], { state: 'begun' }, { state: 'going' }, { state: 'going', step: null }, { state: 'going', step: 'people' }, { state: 'left', step: 7 }, { state: 'done', step: null, person: 'someone' }, { state: 'done', at: 'now' }])
    assert.deepEqual(await post(first, body), [422, { error: 'invalid' }], JSON.stringify(body));
  assert.deepEqual(await get(first), mine);
  const { rows } = await on.admin.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'installation' AND table_name = 'tours' ORDER BY ordinal_position`);
  assert.deepEqual(rows.map(r => r.column_name), ['person', 'state', 'step'], 'not when, and not where they went');
});

test('it takes a session of this very page: not nobody, an agent’s token, another site or one that has ended', async () => {
  assert.deepEqual([(await get())[0], (await post(undefined, { state: 'done' }))[0]], [401, 401]);
  assert.equal((await on.http('GET', '/api/tour', { authorization: 'Bearer wbl_something' })).status, 401);
  assert.deepEqual([(await post(second, { state: 'done' }, { origin: 'http://elsewhere.test' }))[0], (await post(second, { state: 'done' }, { 'sec-fetch-site': 'cross-site' }))[0]], [403, 403]);
  await add(cy); const third = await on.signIn(cy); await on.http('POST', '/api/auth/sign-out', { cookie: third, body: {} });
  assert.equal((await post(third, { state: 'done' }))[0], 401); assert.deepEqual(await get(second), [200, { tour: null }]);
});

test('the server’s own logins can’t read the table, and the one for drafts can’t ask either', async () => {
  const all = [identityPool(here.database), draftsPool(forServing(here.database))];
  try {
    for (const pool of all) await assert.rejects(pool.query('SELECT * FROM installation.tours'), { code: '42501' });
    await assert.rejects(all[1]!.query(`SELECT installation.read_tour('x')`), { code: '42501' });
  } finally { await Promise.all(all.map(p => p.end())); }
});

test('whoever was here before there was a tour isn’t asked, someone new is, and starting again changes nothing', async () => {
  await on.admin.query('DROP TABLE installation.tours'); // As an earlier version left it.
  const again = () => establish({ ...here, established: true }); await again();
  for (const cookie of [first, second]) assert.deepEqual(await get(cookie), [200, { tour: { state: 'left', step: null } }]);
  const di = who('Di'); await add(di); const new_ = await on.signIn(di); assert.deepEqual(await get(new_), [200, { tour: null }]);
  await post(first, { state: 'going', step: 'content' }); await again();
  assert.deepEqual([await get(first), await get(new_)], [[200, { tour: { state: 'going', step: 'content' } }], [200, { tour: null }]]);
});
