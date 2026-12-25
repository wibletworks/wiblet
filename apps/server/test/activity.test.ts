import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { activityOf, lastChangesOf, personDrafts } from '../src/activity.ts';
import { agentDrafts } from '../src/agents.ts';
import { adminPool, draftsHost, draftsPool, forServing, identityPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';
import { serve } from '../src/serve.ts';

// The record of who did what, through the server's limited login, then over HTTP. People other than Jo and Sam are only names.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir), database = { ...state.database, database: `activity_${Date.now()}` };
const login = fixtureLogin(dir), sam = { name: 'Sam Example', email: 'sam@example.test', password: login.password };
let running: Awaited<ReturnType<typeof serve>>, admin: Pool, pool: Pool, jo: string;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database); await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret); await addFixture(database, state.secret, login);
  admin = adminPool(database); pool = draftsPool(database);
  jo = (await admin.query('SELECT id FROM identity."user"')).rows[0].id;
  const accounts = identityPool(database); await addPerson(accounts, state.secret, sam); await accounts.end();
  const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts'); writeFileSync(entry, '');
  running = await serve({ port: 0, secret: state.secret, database: forServing(database), site: SITE, draft: DRAFT, entry });
});
after(async () => { await running?.stop(); await pool?.end(); await admin?.end(); compose(state, 'stop', 'db'); });

const as = (who: string) => personDrafts(draftsHost(pool, async () => {}), who, SITE);
const seen = (who: string, draft = DRAFT, before: string | null = null) => activityOf(draftsHost(pool, async () => {}), who, SITE)(draft, before) as Promise<any>;
const lent = async (who: string) => JSON.parse((await pool.query({ text: 'SELECT lent_agents($1, $2)', values: [SITE, who], rowMode: 'array' })).rows[0]![0]) as any;
const grant = (actor: string, fields: string[], draft = DRAFT) => admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest($4::text[]) field", [SITE, draft, actor, fields]);
const issue = async (who: string, fields: string[], links = {}, draft = DRAFT) => (await pool.query({ text: 'SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, 24, $7)', rowMode: 'array',
  values: [SITE, who, 'Example agent', draft, JSON.stringify(fields), JSON.stringify(links), createHash('sha256').update(randomBytes(32)).digest('hex')] })).rows[0]![0] as string;
const change = async (who: string, operationId: string, body: object, base?: number) => {
  const now = await as(who).read(DRAFT); assert.ok(now.status === 'ok');
  return as(who).save({ draftId: DRAFT, operationId, baseRevision: base ?? now.draft.revision, body: { ...now.draft.body, ...body } });
};
const short = (list: any[]) => list.map(a => [a.agent ? 'agent' : a.person.id === jo ? 'jo' : a.person.id, a.what, a.revision ?? a.reason ?? null, a.operation ?? null]);

test('an owner sees who changed or was refused what, and when, but never a value or a field', async () => {
  await grant('ed', ['title']);
  assert.equal((await change(jo, 'jo-1', { title: 'Private words' })).status, 'saved');
  assert.equal((await change('ed', 'ed-1', { title: 'Old' }, 0)).status, 'stale');
  assert.equal((await as('stranger').save({ draftId: DRAFT, operationId: 'let-me-in', baseRevision: 1, body: { title: 'x' } })).status, 'denied');
  assert.equal((await change(jo, 'jo-2', { artist: 'nobody' })).status, 'invalid');
  assert.equal((await as(jo).save({ draftId: DRAFT, operationId: '', baseRevision: 1, body: {} })).status, 'invalid', 'settled before the database is asked, and still recorded');
  const agent = await issue(jo, ['title', 'artist'], { artist: ['sam-ray'] }), act = agentDrafts(pool, agent, SITE);
  const set = (operationId: string, field: string, value: string, baseRevision = 1) => act.setField({ draftId: DRAFT, operationId, baseRevision, field, value });
  assert.equal((await set('a', 'title', 'Agent words')).status, 'saved');
  assert.equal((await set('a', 'title', 'Agent words')).status, 'saved');
  assert.deepEqual(await set('b', 'artist', 'alex-lee', 2), { status: 'invalid', issues: { artist: 'This isn’t available to you. Choose another.' } });
  assert.equal((await set('Agent words, again', 'title', 'x', 2)).status, 'saved');

  const { activity, more } = await seen(jo);
  assert.equal(more, false);
  assert.deepEqual(short(activity).reverse(), [
    ['jo', 'saved', 1, 'jo-1'], ['ed', 'refused', 'stale', 'ed-1'], ['stranger', 'refused', 'denied', 'let-me-in'], ['jo', 'refused', 'invalid', 'jo-2'], ['jo', 'refused', 'invalid', null],
    ['agent', 'issued', null, null], ['agent', 'saved', 2, 'a'], ['agent', 'repeated', 2, 'a'], ['agent', 'refused', 'invalid', 'b'], ['agent', 'saved', 3, null]]);
  const saved = activity.find((a: any) => a.agent && a.what === 'saved');
  assert.deepEqual([saved.person, saved.agent], [{ id: jo, name: 'Jo Example' }, { id: agent, client: 'Example agent' }], 'an agent’s work names its sponsor');
  for (const { at } of activity) assert.ok(Math.abs(Date.parse(at) - Date.now()) < 60_000, at);
  // Not a value, not the field a refused link was for, and not words an agent put where its ID goes.
  assert.doesNotMatch(JSON.stringify(activity), /words|artist|nobody|alex-lee|title/i);
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM refused_saves r WHERE r::text ~ 'Private|nobody'")).rows[0].n, 0);
});

test('nobody else reads it, and an exhibition an owner can’t open looks like none', async () => {
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own'), ('elsewhere', 'far')", [SITE]);
  await admin.query("SELECT create_draft($1, 'hidden', '{title}'::text[])", [SITE]); await grant('ed', ['title'], 'hidden');
  for (const [who, draft] of [['ed', DRAFT], ['far', DRAFT], ['stranger', DRAFT], ['own', DRAFT], [jo, 'hidden'], [jo, 'nowhere']] as const) assert.equal(await seen(who, draft), null, `${who} ${draft}`);
  await grant('own', ['summary']);
  assert.ok((await seen('own')).activity.length, 'an owner who can open it');
  // Being refused at a name that has no draft is recorded too, so that it takes the same work as one that has.
  await as('stranger').save({ draftId: 'nowhere', operationId: 'x', baseRevision: 0, body: {} });
  assert.deepEqual((await admin.query("SELECT outcome FROM refused_saves WHERE name = 'nowhere'")).rows, [{ outcome: 'denied' }]);
  assert.equal(await seen(jo, 'nowhere'), null);
});

test('it comes a hundred at a time, newest first, with nothing missed or repeated', async () => {
  const before = (await seen(jo)).activity.length;
  await admin.query("INSERT INTO refused_saves (actor, site, name, operation, outcome, at) SELECT 'flood', $1, $2, 'f-' || n, 'denied', '2027-01-01' FROM generate_series(1, 230) n", [SITE, DRAFT]); // All at one moment.
  const pages = [];
  for (let next: string | null = null; ;) { const page: any = await seen(jo, DRAFT, next); pages.push(page.activity); if (!page.more) break; next = page.activity.at(-1).id; }
  assert.deepEqual(pages.map(p => p.length), [100, 100, 30 + before]);
  assert.equal(new Set(pages.flat().map(a => a.id)).size, 230 + before);
  assert.ok(pages.flat().every((a, i, all) => !i || a.id < all[i - 1].id));
});

test('an edit from before the record was kept is listed without a time', async () => {
  await admin.query('ALTER TABLE edit_times DISABLE TRIGGER keep_activity; DELETE FROM edit_times WHERE revision = 1; ALTER TABLE edit_times ENABLE TRIGGER keep_activity');
  await setUp(database, state.secret); // Setting up again keeps all of it.
  const all = []; for (let next: string | null = null; ;) { const page: any = await seen(jo, DRAFT, next); all.push(...page.activity); if (!page.more) break; next = page.activity.at(-1).id; }
  assert.deepEqual([all.at(-1).what, all.at(-1).revision, all.at(-1).at], ['saved', 1, undefined]);
});

test('the list of agents says who lent what, of what this person may see', async () => {
  const agent = await issue(jo, ['title', 'artist'], { artist: ['sam-ray'] });
  const mine = await lent(jo), one = mine.agents.find((a: any) => a.id === agent);
  assert.equal(mine.owner, true);
  assert.deepEqual([one.client, one.yours, one.by, one.lent, one.choices], ['Example agent', true, 'Jo Example', [{ draftId: DRAFT, fields: ['artist', 'title'] }], ['Sam Ray']]);
  // Another owner, who may see only the description, and an owner of nothing here.
  const other = (await lent('own')).agents.find((a: any) => a.id === agent);
  assert.deepEqual([other.yours, other.by, other.lent, other.choices], [false, 'Jo Example', [], []]);
  assert.deepEqual(await lent('ed'), { owner: false, agents: [] });
});

test('the server’s login can add a refusal, and neither read nor change the record', async () => {
  for (const sql of ['SELECT * FROM refused_saves', 'SELECT * FROM edit_times', "INSERT INTO edit_times VALUES ('a', 1)", 'DELETE FROM edit_times', 'DELETE FROM refused_saves', "UPDATE refused_saves SET actor = 'x'", 'SELECT * FROM issue_requests', 'DELETE FROM issue_requests']) await assert.rejects(pool.query(sql), { code: '42501' }, sql);
  for (const sql of ['DELETE FROM refused_saves', "UPDATE refused_saves SET actor = 'x'", 'TRUNCATE refused_saves', 'DELETE FROM edit_times', 'UPDATE edit_times SET at = now()']) await assert.rejects(admin.query(sql), /cannot change/, sql);
});

test('over HTTP only a signed-in owner reads it, and a refusal there is on it', async () => {
  const ask = (path: string, cookie?: string, more: object = {}, body?: object) => fetch(running.origin + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { ...(body ? { origin: running.origin, 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...more } }).then(async r => [r.status, await r.json()] as [number, any]);
  const cookieFor = async (who: { email: string; password: string }) => { const r = await fetch(`${running.origin}/api/auth/sign-in/email`, { method: 'POST', headers: { origin: running.origin, 'content-type': 'application/json' }, body: JSON.stringify(who) }); assert.equal(r.status, 200); return r.headers.getSetCookie()[0]!.split(';')[0]!; };
  const owner = await cookieFor(login), other = await cookieFor({ email: sam.email, password: sam.password }), at = `/api/exhibitions/${DRAFT}/activity`;
  assert.deepEqual(await ask(`/api/exhibitions/${DRAFT}/draft`, other, {}, { draftId: DRAFT, operationId: 'sam-1', baseRevision: 0, body: { title: 'Private words' } }), [200, { status: 'denied' }]);
  const [status, said] = await ask(at, owner);
  assert.deepEqual([status, said.status, said.more, said.activity.length], [200, 'ok', true, 100]);
  const found = (await admin.query("SELECT u.name, r.outcome FROM refused_saves r JOIN identity.\"user\" u ON u.id = r.actor WHERE operation = 'sam-1'")).rows;
  assert.deepEqual(found, [{ name: 'Sam Example', outcome: 'denied' }]);
  const next = await ask(`${at}?before=${said.activity.at(-1).id}`, owner);
  assert.ok(next[1].activity.length && next[1].activity.every((a: any) => a.id < said.activity.at(-1).id));
  assert.deepEqual([await ask(at, other), await ask('/api/exhibitions/nowhere/activity', other), await ask('/api/exhibitions/nowhere/activity', owner)], Array(3).fill([200, { status: 'denied' }]));
  assert.deepEqual([await ask(at), await ask(at, undefined, { authorization: `Bearer wiblet_agent_${'A'.repeat(43)}` })], Array(2).fill([401, { error: 'signed-out' }]));
  assert.deepEqual([(await ask(at, owner, { 'sec-fetch-site': 'cross-site' }))[0], (await ask(`${at}?before=%00`, owner))[0], (await ask(at, owner, {}, {}))[0]], [403, 400, 404]);
});

test('a list says when each entry last changed in what someone may read, and who did it only to an owner or to themselves', async () => {
  const kind = (await admin.query('SELECT collection FROM entry_collections WHERE site = $1 AND name = $2', [SITE, DRAFT])).rows[0].collection, last = async (who: string) => (await lastChangesOf(draftsHost(pool, async () => {}), who, SITE)(kind) as any)[DRAFT];
  await grant('ann', ['title', 'summary']); await grant('tim', ['title']);
  assert.equal((await change('ann', 'ann-title', { title: 'A new title' })).status, 'saved');
  const first = (await admin.query('SELECT max(at) AS at FROM edit_times')).rows[0].at.toISOString().replace(/\.\d+/, '');
  assert.deepEqual([await last(jo), await last('ann'), await last('tim')], [{ at: first }, { at: first, mine: true }, { at: first }], 'ann is only an ID here, so there is no name to give');
  // Nobody hears of a change to a field that they can’t see, not even that there was one.
  await new Promise(r => setTimeout(r, 1100));
  assert.equal((await change(jo, 'jo-summary', { summary: 'Words that Tim can’t read' })).status, 'saved');
  const [mine, anns, tims] = [await last(jo), await last('ann'), await last('tim')], name = (await admin.query('SELECT name FROM identity."user" WHERE id = $1', [jo])).rows[0].name;
  assert.deepEqual([mine.by, mine.mine, anns.by, anns.mine], [name, true, undefined, undefined]); assert.equal(mine.at, anns.at); assert.ok(mine.at > first);
  assert.deepEqual(tims, { at: first });
  // An agent’s work is its sponsor’s, and says which agent it was.
  const agent = await issue(jo, ['summary']), now = await agentDrafts(pool, agent, SITE).read(DRAFT);
  assert.ok(now.status === 'ok');
  assert.equal((await agentDrafts(pool, agent, SITE).setField({ draftId: DRAFT, operationId: 'agent-summary', baseRevision: now.draft.revision, field: 'summary', value: 'From an agent' })).status, 'saved');
  assert.deepEqual([(await last(jo)).agent, (await last(jo)).by, (await last('ann')).agent, await last('tim')], ['Example agent', name, undefined, { at: first }]);
  assert.deepEqual([await last('stranger'), await last(agent)].map(x => x?.by), [undefined, undefined]);
  assert.deepEqual(await lastChangesOf(draftsHost(pool, async () => {}), jo, SITE)('nothing'), {});
});

test('a transaction that PostgreSQL ends while nothing is asked still says why', async () => {
  const late = draftsHost(pool, async () => {}).transact(async value => {
    await value("SELECT set_config('transaction_timeout', '100ms', true)", []); await new Promise(ok => setTimeout(ok, 400));
    return value('SELECT 1', []);
  });
  await assert.rejects(late, { code: '25P04' }); assert.equal(await draftsHost(pool, async () => {}).transact(value => value('SELECT 1', [])), '1');
});
