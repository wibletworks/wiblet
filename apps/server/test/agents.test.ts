import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { agentDrafts, NotAnAgent } from '../src/agents.ts';
import { adminPool, draftsPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';

// The running server's own limited login, against a new database. Nothing here proves who is calling.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir);
const database = { ...state.database, database: `agents_${Date.now()}` };
let admin: Pool, pool: Pool, jo: string;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database);
  await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret);
  await addFixture(database, state.secret, fixtureLogin(dir));
  admin = adminPool(database); pool = draftsPool(database);
  jo = (await admin.query('SELECT id FROM identity."user"')).rows[0].id;
});
after(async () => { await pool?.end(); await admin?.end(); compose(state, 'stop', 'db'); });

async function lend(fields: string[]): Promise<string> {
  const { actor } = (await admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, $2, 'Example agent', now() + interval '1 hour') RETURNING actor", [SITE, jo])).rows[0];
  await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest($4::text[]) field", [SITE, DRAFT, actor, fields]);
  return actor;
}
const end = (agent: string) => admin.query('UPDATE delegations SET expires_at = now() WHERE actor = $1', [agent]);
const head = async () => Number((await admin.query('SELECT coalesce(max(revision), 0) AS n FROM edits')).rows[0].n);
const outcomes = async (agent: string) => (await admin.query('SELECT outcome FROM delegated_saves WHERE actor = $1 ORDER BY id', [agent])).rows.map(r => r.outcome);
const title = (operationId: string, baseRevision: number, value: string) => ({ draftId: DRAFT, operationId, baseRevision, field: 'title', value });
async function untilWaiting() {
  for (let i = 0; i < 200; i++) {
    if ((await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [database.database])).rows[0].n) return;
    await delay(20);
  }
  assert.fail('nothing waited for the lock');
}

test('an agent reads and sets only what it was lent, as itself', async () => {
  const agent = await lend(['title']), bot = agentDrafts(pool, agent, SITE), base = await head();
  // No whole-body save. What is for an agent let in to more than single fields refuses this one.
  assert.deepEqual(Object.keys(bot).sort(), ['choices', 'create', 'find', 'read', 'readEntry', 'readPages', 'readSchema', 'readSite', 'saveFields', 'setField']);
  for (const said of [await bot.readSite({}), await bot.find({}), await bot.readEntry({ draftId: DRAFT })]) assert.equal(said.status, 'fields-only');
  assert.deepEqual(await bot.setField(title('a', base, 'From an agent')), { status: 'saved', revision: base + 1 });
  assert.deepEqual(await bot.read(DRAFT), { status: 'ok', draft: { draftId: DRAFT, revision: base + 1, body: { title: 'From an agent' }, readOnly: [] } });
  assert.deepEqual((await admin.query('SELECT actor FROM edits WHERE revision = $1', [base + 1])).rows, [{ actor: agent }]);
  assert.deepEqual(await bot.setField({ ...title('b', base + 1, 'x'), field: 'summary' }), { status: 'denied' });
  assert.deepEqual(await bot.setField({ ...title('c', 0, 'x'), draftId: 'nowhere' }), { status: 'denied' });
  assert.deepEqual(await bot.choices(DRAFT, 'cover'), { status: 'denied' });
  assert.deepEqual(await outcomes(agent), [String(base + 1), 'denied', 'denied']);
});

test('an agent sends exactly five things, and every refusal is on record without what it sent', async () => {
  const agent = await lend(['title']), bot = agentDrafts(pool, agent, SITE), base = await head(), good = title('a', base, 'Private words');
  const { value, ...four } = good;
  for (const wrong of [{ ...good, actor: jo }, { ...good, site: SITE }, { ...good, sponsor: jo }, { ...good, permissions: ['title'] }, four, { ...good, value: undefined }, { ...good, value: { a: 'Private words' } },
    { ...good, baseRevision: -1 }, { ...good, operationId: 'Private words'.repeat(40) }, { ...good, operationId: { a: 'Private words' } }, null, [], 'Private words', 7, [good]]) {
    assert.deepEqual(await bot.setField(wrong), { status: 'invalid' }, JSON.stringify(wrong));
  }
  assert.deepEqual(await bot.setField({ ...good, draftId: '' }), { status: 'missing' });
  assert.equal(await head(), base);
  assert.deepEqual(await outcomes(agent), [...Array(15).fill('invalid'), 'missing']);
  const kept = (await admin.query('SELECT json_agg(s)::text AS all FROM delegated_saves s WHERE actor = $1', [agent])).rows[0].all;
  assert.doesNotMatch(kept, /Private words/);
  assert.match(kept, /"operation":"a"/);
  // Refused by the database, it is recorded there and only once.
  await bot.setField({ ...good, field: 'summary' });
  assert.equal((await outcomes(agent)).length, 17);
});

test('a person, an unknown name or another site never passes as an agent', async () => {
  const agent = await lend(['title']), base = await head();
  // Jo has every grant here. Without this check a mix-up would act as Jo, off the record.
  for (const [who, site] of [[jo, SITE], ['nobody', SITE], [agent, 'elsewhere'], [agent.toUpperCase(), SITE]] as const) {
    const bot = agentDrafts(pool, who, site);
    for (const call of [() => bot.read(DRAFT), () => bot.choices(DRAFT, 'cover'), () => bot.setField(title('x', base, 'x'))]) await assert.rejects(call, NotAnAgent);
  }
  assert.throws(() => agentDrafts(pool, '', SITE));
  assert.deepEqual((await admin.query('SELECT actor FROM delegated_saves WHERE operation = $1', ['x'])).rows, []);
  assert.equal(await head(), base);
});

test('ending the delegation stops an agent that is already connected, even mid-save', { timeout: 30_000 }, async () => {
  const agent = await lend(['title']), bot = agentDrafts(pool, agent, SITE), base = await head();
  const holder = await admin.connect();
  try {
    await holder.query('BEGIN; SELECT FROM drafts FOR UPDATE');
    const saving = bot.setField(title('late', base, 'Too late'));
    await untilWaiting();
    await end(agent);
    await holder.query('COMMIT');
    assert.deepEqual(await saving, { status: 'denied' });
  } finally { await holder.query('ROLLBACK'); holder.release(); }
  assert.deepEqual(await bot.read(DRAFT), { status: 'denied' });
  assert.equal(await head(), base);
  assert.deepEqual(await outcomes(agent), ['denied']);
});

test('the sponsor losing access stops the agent, even mid-save', { timeout: 30_000 }, async () => {
  const agent = await lend(['title', 'summary']), bot = agentDrafts(pool, agent, SITE), base = await head();
  const revoker = await admin.connect();
  try {
    await revoker.query('BEGIN'); await revoker.query("DELETE FROM draft_grants WHERE actor = $1 AND field = 'title' AND action = 'save'", [jo]);
    const saving = bot.setField(title('late', base, 'Too late'));
    await untilWaiting();
    await revoker.query('COMMIT');
    assert.deepEqual(await saving, { status: 'denied' });
  } finally { await revoker.query('ROLLBACK'); revoker.release(); }
  const seen = await bot.read(DRAFT);
  assert.deepEqual(seen.status === 'ok' && seen.draft.readOnly, ['title']);
  assert.equal((await bot.setField({ ...title('other', base, 'Still allowed'), field: 'summary' })).status, 'saved');
  await admin.query("INSERT INTO draft_grants VALUES ($1, $2, $3, 'save', 'title')", [SITE, DRAFT, jo]);
});
