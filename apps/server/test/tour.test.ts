import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { forServing, draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { establish, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// How far each person is with the first look round, on the real server and a new database.
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` });
const ada = who('Ada'), bo = who('Bo'), cy = who('Cy');
let here: Installation, on: Running, first: string, second: string;
/** Without the mark, which is another one every time. */
const plain = ({ status, json }: { status: number; json: any }) => { if (!json?.tour) return [status, json]; const { mark, ...tour } = json.tour; assert.match(mark, /^[0-9a-f-]{36}$/); return [status, { tour }]; };
const get = async (cookie?: string) => plain(await on.http('GET', '/api/tour', { cookie })), last = async (cookie: string) => (await on.http('GET', '/api/tour', { cookie })).json.tour?.mark ?? null;
/** What someone presses on what is stored now. */
const go = async (cookie: string, now: object) => { const wish = { ...now, mark: randomUUID(), after: await last(cookie) }; return [wish, plain(await on.http('POST', '/api/tour', { cookie, body: wish }))] as const; };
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
    const [wish, said] = await go(first, now); assert.deepEqual(said, [200, { tour: now }]); assert.deepEqual(await post(first, wish), [200, { tour: { ...now, mark: wish.mark } }], 'the same again');
    assert.deepEqual(await get(first), [200, { tour: now }]);
  }
  assert.deepEqual(await get(second), [200, { tour: null }], 'nobody else’s');
  assert.deepEqual(await get(await on.signIn(ada)), [200, { tour: { state: 'done', step: null } }], 'and in another browser');
});

test('only what was pressed on what is stored now is taken, also when many come at once', async () => {
  await on.admin.query('DELETE FROM installation.tours'); const tabs = [first, await on.signIn(ada)], on_ = (state: string, step: string | null, after: string | null) => ({ state, step, mark: randomUUID(), after });
  // Two tabs that both know nobody was asked: the first press counts, and the other one hears of it.
  const a = on_('done', null, null), late = on_('going', 'home', null); await post(first, a); assert.deepEqual(await post(first, late), [200, { tour: { state: 'done', step: null, mark: a.mark } }]); assert.deepEqual(await get(first), [200, { tour: { state: 'done', step: null } }]);
  const again = on_('going', 'home', a.mark); assert.deepEqual(await post(first, again), [200, { tour: { state: 'going', step: 'home', mark: again.mark } }], 'on purpose, knowing it was done');
  assert.deepEqual((await post(first, on_('left', 'home', a.mark)))[1], { tour: { state: 'going', step: 'home', mark: again.mark } }, 'on what was before');
  for (const after of [again.mark, null]) {
    if (!after) await on.admin.query('DELETE FROM installation.tours');
    const all = ['home', 'content', 'media', 'changes', 'help', 'home', 'media', 'help'].map(step => on_('going', step, after)), said = await Promise.all(all.map((w, n) => post(tabs[n % 2]!, w))), kept = await last(first);
    assert.equal(all.filter(w => w.mark === kept).length, 1); assert.deepEqual(new Set(said.map(([, json]) => json.tour.mark)), new Set([kept]), 'one was taken, and all heard which');
  }
  assert.deepEqual(await post(second, on_('going', 'home', randomUUID())), [200, { tour: null }], 'on something that isn’t there');
});

test('nothing but a state and a known step is taken, and no request can name a person', async () => {
  const mine = await get(first);
  const mark = randomUUID();
  for (const body of [{ state: 'done' }, { state: 'done', mark: 7 }, { state: 'done', mark: 'x' }, { state: 'done', mark, after: 'x' }, { state: 'done', mark, after: 7 }, { state: 'left', step: 7, mark }, { state: 'going', mark }, { state: 'going', step: 'people', mark }, { state: 'begun', mark }, { state: 'done', mark, person: 'someone' }, {}, null, [], { state: 'begun' }, { state: 'going' }, { state: 'going', step: null }, { state: 'going', step: 'people' }, { state: 'left', step: 7 }, { state: 'done', step: null, person: 'someone' }, { state: 'done', at: 'now' }])
    assert.deepEqual(await post(first, body), [422, { error: 'invalid' }], JSON.stringify(body));
  assert.deepEqual(await get(first), mine);
  const { rows } = await on.admin.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'installation' AND table_name = 'tours' ORDER BY ordinal_position`);
  assert.deepEqual(rows.map(r => r.column_name), ['person', 'state', 'step', 'mark'], 'not when, and not where they went');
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
  await go(first, { state: 'going', step: 'content' }); const mark = await last(first); await again(); assert.equal(await last(first), mark);
  assert.deepEqual([await get(first), await get(new_)], [[200, { tour: { state: 'going', step: 'content' } }], [200, { tour: null }]]);
});
