import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { resourceInventory, type ResourceScope } from '../../../internal/operations/registration.mts';
import { adminPool, draftsHost, draftsPool, identityPool, SignedOut } from '../src/database.ts';
import { draftThreads, holdDraft, holdField, setUpThreads, type Listed } from '../src/draft-threads.ts';
import { fieldThread, threadResource, threadsResource, type Action } from '../src/field-threads.ts';
import { addPerson, type Session } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { compose, localState } from '../src/local.ts';
import { composeOperations, type AuthenticatedPrincipal } from '../src/mcp/dispatch.ts';
import { threadDiscovery, threadOperations } from '../src/mcp/field-threads.ts';
import { threadQuery } from '../src/session-threads.ts';
import { threadRetention, type Order } from '../src/thread-retention.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Real PostgreSQL, the server's limited login, real accounts and sessions, and two connections where it says so. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-threads-')), entry = join(work, 'main.ts'), SITE = 'quarry-steps';
writeFileSync(entry, '');
const local = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
const PLACE = { installation: 'example', stage: 'test', destination: 'test' } as const, word = 'synthetic password 1';
type Threads = ReturnType<typeof draftThreads>;
type Who = 'ada' | 'kit' | 'rea' | 'sam';
let state: Installation, on: Running, pool: Pool, other: Pool, threads: Threads, beside: Threads, owner: string;
const who = {} as Record<Who, Session>;

const admin = (sql: string, ...values: unknown[]) => on.admin.query({ text: sql, values, rowMode: 'array' }).then(r => r.rows as unknown[][]);
const one = async (sql: string, ...values: unknown[]) => (await admin(sql, ...values))[0]?.[0];
const jobs = (them: Who, ...wanted: string[]) => admin('SELECT drafts.give_jobs($1, $2, $3::text[], $4)', SITE, who[them].actor, wanted, who.ada.actor);
const stored = () => one('SELECT count(*)::int FROM drafts.field_thread_events');
/** Somebody signs in, and this is the session that the server then finds. */
async function signedIn(name: string): Promise<Session> {
  const email = `${name.toLowerCase()}@example.test`; await on.signIn({ email, password: word });
  const [id, actor, called] = (await admin('SELECT s.id, u.id, u.name FROM identity.session s JOIN identity."user" u ON u.id = s."userId" WHERE u.email = $1 ORDER BY s."createdAt" DESC LIMIT 1', email))[0]! as string[];
  return { id: id!, actor: actor!, name: called! };
}
async function made(title: string): Promise<string> {
  const r = await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title, operationId: randomUUID() } });
  assert.equal(r.status, 201, r.text); return r.json.id;
}
const read = async (id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
async function save(id: string, change: object) {
  const d = await read(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: d.revision, body: { ...d.body, ...change } } });
  assert.equal(r.json.status, 'saved', r.text);
}
const list = async (them: Who, draftId: string, from = threads) => { const said = await from.answer(who[them], { action: 'list', draftId }) as any; assert.equal(said.status, 'ok', JSON.stringify(said)); return said as { context: string; revision: number; fields: Record<string, { epoch: string; people: { id: string; name: string }[] }>; discussions: Listed[]; more: boolean }; };
/** What names a new discussion on a field, from what the list says. */
async function anchor(draftId: string, fieldId: string, them: Who = 'ada') {
  const { context, revision, fields } = await list(them, draftId);
  return { context, draftId, fieldId, epoch: fields[fieldId]!.epoch, revision, threadId: randomUUID() };
}
const ask = (them: Who, action: Action, input: object, from = threads) => from.answer(who[them], { action, input }) as Promise<any>;
const open = async (them: Who, draftId: string, fieldId: string, text: string) => { const a = await anchor(draftId, fieldId, them); assert.deepEqual(await ask(them, 'open', { ...a, operationId: randomUUID(), version: 0, text }), { status: 'saved', version: 1 }); return a; };
const next = (a: object, version: number, more: object = {}) => ({ ...a, version, operationId: randomUUID(), ...more });
/** Holds what `sql` locks until it is ended, and says when someone waits for a lock. */
async function holding(sql: string, ...values: unknown[]) {
  const client = await on.admin.connect(); await client.query('BEGIN'); await client.query(sql, values);
  return { client, end: async (how: 'COMMIT' | 'ROLLBACK' = 'COMMIT') => { await client.query(how); client.release(); } };
}
async function waiting(n: number) {
  for (let i = 0; i < 300; i++) { if (await one("SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'") as number >= n) return; await new Promise(done => setTimeout(done, 10)); }
  throw new Error('nobody waited');
}
const LOCK = 'SELECT d.id FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id WHERE m.site = $1 AND m.name = $2 FOR UPDATE OF d';

before(async () => {
  state = await bare(); on = await run(state, entry);
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: word };
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada); await importSite(state.database, fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)));
  const accounts = identityPool(state.database);
  for (const name of ['Kit', 'Rea', 'Sam']) await addPerson(accounts, state.secret, { name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: word });
  await accounts.end();
  for (const them of ['ada', 'kit', 'rea', 'sam'] as const) who[them] = await signedIn(them);
  await jobs('kit', 'editor'); await jobs('rea', 'reviewer'); // Sam has an account and nothing here.
  await setUpThreads(on.admin); await setUpThreads(on.admin); // As an update runs it again.
  pool = draftsPool(state.database); other = draftsPool(state.database);
  threads = draftThreads(pool, PLACE); beside = draftThreads(other, PLACE);
});
after(async () => { await pool?.end(); await other?.end(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('someone opens a discussion, a reviewer answers, and it is given to a person who finds it', async () => {
  const id = await made('Tides'), a = await open('ada', id, 'summary', 'Shorter, please. @Kit is only a mention.');
  assert.deepEqual(await ask('rea', 'reply', next(a, 1, { text: '<b>Two</b> sentences?' })), { status: 'saved', version: 2 });
  assert.deepEqual(await ask('ada', 'assign', next(a, 2, { assignee: who.kit.actor })), { status: 'saved', version: 3 });
  const said = await ask('kit', 'read', a);
  assert.deepEqual({ ...said, written: said.written.map(({ at, ...w }: any) => { assert.match(at, /^\d{4}-.*Z$/); return w; }) }, { status: 'ok', version: 3, resolved: false, detached: false, assigned: true, assignedToMe: true,
    events: [{ action: 'open', mine: false, text: 'Shorter, please. @Kit is only a mention.' }, { action: 'reply', mine: false, text: '<b>Two</b> sentences?' }, { action: 'assign', mine: false, text: null }],
    written: [{ by: 'Ada Example', agent: false, to: null }, { by: 'Rea Example', agent: false, to: null }, { by: 'Ada Example', agent: false, to: 'Kit Example' }] });
  const { discussions: [found, ...more] } = await list('kit', id);
  assert.equal(more.length, 0); assert.deepEqual({ ...found, at: '' }, { ...(({ context: _, draftId: __, ...rest }) => rest)(a), version: 3, text: 'Shorter, please. @Kit is only a mention.', at: '', resolved: false, detached: false, changed: false, assignee: { id: who.kit.actor, name: 'Kit Example' } });
  assert.deepEqual(await ask('kit', 'resolve', next(a, 3)), { status: 'saved', version: 4 });
  assert.equal((await list('ada', id)).discussions[0]!.resolved, true); assert.equal((await read(id)).revision, 1, 'the draft is as it was');
});

test('of two people who write at once on two connections one is stored, and the other is told', async () => {
  const id = await made('Racks'), a = await open('ada', id, 'title', 'Is this the name?');
  for (let round = 0, version = 1; round < 8; round++, version++) {
    const said = await Promise.all([ask('ada', 'reply', next(a, version, { text: `Yes ${round}` })), ask('kit', 'reply', next(a, version, { text: `No ${round}` }), beside)]);
    assert.deepEqual(said.map(s => s.status).sort(), ['saved', 'stale'], JSON.stringify(said));
  }
  const { version, events } = await ask('ada', 'read', a); assert.equal(version, 9); assert.equal(events.length, 9);
});

test('the same request sent twice at once is stored once, and both get its receipt', async () => {
  const id = await made('Kiln'), a = await open('kit', id, 'title', 'First'), was = await stored() as number, same = next(a, 1, { text: 'Only once' });
  assert.deepEqual(await Promise.all([ask('kit', 'reply', same), ask('kit', 'reply', same, beside)]), [{ status: 'saved', version: 2 }, { status: 'saved', version: 2 }]);
  assert.equal(await stored(), was + 1);
  assert.equal((await ask('kit', 'reply', { ...same, text: 'Something else' })).status, 'mismatch');
  // The server started again: another pool, the same answer.
  const later = draftsPool(state.database);
  try { assert.deepEqual(await draftThreads(later, PLACE).answer(who.kit, { action: 'reply', input: same }), { status: 'saved', version: 2 }); } finally { await later.end(); }
});

/** The six MCP operations over the real tables, for a real agent. ONLY THE ISSUER IS A DOUBLE: a grant that has all six on this one field. */
function connected(agent: string, a: { draftId: string; fieldId: string; epoch: string }, from: Pool) {
  const p: AuthenticatedPrincipal = { installation: PLACE.installation, stage: PLACE.stage, workspace: 'main', site: SITE, sponsor: who.ada.actor, agent, grant: 'grant', client: 'client' }, core = 'b'.repeat(64);
  const scope: ResourceScope = { ...p, destination: PLACE.destination, restrictions: 'c'.repeat(64), resource: threadResource(a), source: { kind: 'core', revision: core } };
  const modules = threadOperations(core, { hold: (_, descriptor, __, use) => draftsHost(from, async () => {}).transact(async value => {
    const held = await holdField(value, PLACE, agent, a);
    if (!held) throw new Error('no field');
    return use({ scope, grant: p.grant, client: p.client, saved, now: () => 1, allowed: async d => d.fingerprint === descriptor.fingerprint,
      transaction: { ...held, owner: { kind: 'agent', actor: agent, sponsor: p.sponsor, client: p.client, grant: p.grant }, schema: 'drafts', query: threadQuery(value) } });
  }) }), saved = resourceInventory(modules.map(m => m.binding)).review(scope, 'full', modules.map(m => m.operation.descriptor), 20);
  return composeOperations(modules.map(m => m.operation), [])(p);
}
/** Only the finding of discussions on one draft, as an MCP host would hold it. The grant is a double. */
function finding(agent: string, draftId: string, from: Pool, stage: 'test' | 'production' = 'test', chosen = draftId) {
  const p: AuthenticatedPrincipal = { installation: PLACE.installation, stage, workspace: 'main', site: SITE, sponsor: who.ada.actor, agent, grant: 'grant', client: 'client' }, core = 'b'.repeat(64);
  const scope: ResourceScope = { ...p, destination: PLACE.destination, restrictions: 'c'.repeat(64), resource: threadsResource(chosen), source: { kind: 'core', revision: core } };
  const found = threadDiscovery(core, { hold: (_, descriptor, __, use) => draftsHost(from, async () => {}).transact(async value => {
    const held = await holdDraft(value, PLACE, agent, draftId); if (!held) throw new Error('no draft');
    return use({ scope, grant: p.grant, client: p.client, saved, now: () => 1, allowed: async d => d.fingerprint === descriptor.fingerprint, transaction: held });
  }) }), saved = resourceInventory([found.binding]).review(scope, 'granular', [found.operation.descriptor], 20);
  return composeOperations([found.operation], [])(p);
}
async function agentOn(draftId: string, ...fields: string[]) {
  const r = await on.http('POST', '/api/agents', { cookie: owner, body: { client: 'Example agent', draftId, fields } }); assert.equal(r.status, 201, r.text);
  return await one("SELECT actor FROM drafts.delegations WHERE client = 'Example agent' ORDER BY created_at DESC LIMIT 1") as string;
}

test('an agent has the same discussion as people, without names, and it ends with its access', async () => {
  const id = await made('Bricks'), a = await open('ada', id, 'title', 'Better name?'), agent = await agentOn(id, 'title'), api = connected(agent, a, other);
  assert.equal((await api.list()).length, 6);
  assert.deepEqual(await api.call('core_thread_reply_v1', next(a, 1, { text: 'Brickyard' })), { status: 'ok', output: { status: 'saved', version: 2 } });
  assert.deepEqual(await api.call('core_thread_assign_v1', next(a, 2, { assignee: who.kit.actor })), { status: 'ok', output: { status: 'saved', version: 3 } });
  for (const assignee of [agent, who.sam.actor]) assert.deepEqual((await api.call('core_thread_assign_v1', next(a, 3, { assignee })) as any).output, { status: 'denied' }, 'never an agent, or someone who can’t read it');
  const { output } = await api.call('core_thread_read_v1', a) as any, { written, ...person } = await ask('kit', 'read', a);
  assert.deepEqual({ ...output, assignedToMe: true, events: output.events.map((e: object) => ({ ...e, mine: false })) }, person); assert.doesNotMatch(JSON.stringify(output), /Example/);
  assert.deepEqual(output.events.map((e: any) => e.mine), [false, true, true]); assert.deepEqual([written[1].by, written[1].agent], ['Example agent', true]);
  // Ending it waits for a call under way, and what comes after gets nothing.
  const held = await holding(LOCK, SITE, id), late = api.call('core_thread_reply_v1', next(a, 3, { text: 'Last word' })); await waiting(1);
  const ending = on.http('POST', `/api/agents/${agent}/end`, { cookie: owner, body: {} }); await waiting(2); await held.end();
  assert.equal((await late as any).output.status, 'saved'); assert.equal((await ending).status, 200);
  assert.deepEqual(await api.list().catch(() => []), []); assert.notEqual((await api.call('core_thread_read_v1', a).catch(() => ({ status: 'denied' }))).status, 'ok'); assert.equal((await ask('ada', 'read', a)).version, 4);
});

test('the lock on the draft is enough by itself: two that share no other turn can’t both be next', async () => {
  const id = await made('Yard'), a = await open('ada', id, 'title', 'Start'), held = await holding(LOCK, SITE, id);
  const direct = (from: Pool, them: Who) => draftsHost(from, async () => {}).transact(async value => fieldThread({ ...(await holdField(value, PLACE, who[them].actor, a))!, owner: { kind: 'human', actor: who[them].actor }, schema: 'drafts', query: threadQuery(value) }, 'reply', next(a, 1, { text: them })));
  const both = Promise.all([direct(pool, 'ada'), direct(other, 'kit')]); await waiting(2); await held.end();
  assert.deepEqual((await both).map(s => s.status).sort(), ['saved', 'stale']);
});

test('two people who open one discussion under one ID get one discussion', async () => {
  const id = await made('Slabs'), a = await anchor(id, 'title');
  const said = await Promise.all([ask('ada', 'open', next(a, 0, { text: 'Mine' })), ask('kit', 'open', next(a, 0, { text: 'No, mine' }), beside)]);
  assert.deepEqual(said.map(s => s.status).sort(), ['saved', 'stale']); assert.equal((await list('ada', id)).discussions.length, 1);
});

test('a save that was first wins, and a discussion that waited for it sees the new revision', async () => {
  const id = await made('Pool'), a = await anchor(id, 'title'), held = await holding(LOCK, SITE, id);
  const opening = ask('ada', 'open', next(a, 0, { text: 'About the name' })); await waiting(1);
  await held.client.query('SELECT drafts.save_edit(m.draft, $3, $4, $5, $6::jsonb) FROM drafts.site_drafts m WHERE m.site = $1 AND m.name = $2', [SITE, id, who.kit.actor, randomUUID(), a.revision, JSON.stringify({ ...(await read(id)).body, title: 'Another name' })]);
  await held.end();
  assert.deepEqual(await opening, { status: 'stale' }); assert.equal((await list('ada', id)).discussions.length, 0);
});

test('whoever was asked changes the field, then says so and resolves it, and the discussion stays where it began', async () => {
  const id = await made('Racks again'), a = await open('ada', id, 'summary', 'Shorter, please');
  await save(id, { title: 'Another field' }); let [d] = (await list('kit', id)).discussions; assert.deepEqual([d!.detached, d!.changed], [true, false]);
  assert.deepEqual(await ask('ada', 'assign', next(a, 1, { assignee: who.kit.actor })), { status: 'saved', version: 2 });
  await save(id, { summary: 'Short.' }); [d] = (await list('kit', id)).discussions; assert.deepEqual([d!.detached, d!.changed, d!.revision], [true, true, a.revision]);
  assert.deepEqual(await ask('kit', 'reply', next(a, 2, { text: 'Done' })), { status: 'saved', version: 3 }); assert.deepEqual(await ask('kit', 'resolve', next(a, 3)), { status: 'saved', version: 4 });
  assert.deepEqual(await ask('ada', 'reopen', next(a, 3)), { status: 'stale' }); assert.deepEqual(await ask('ada', 'reopen', next(a, 4)), { status: 'saved', version: 5 });
  for (const action of ['reply', 'open'] as const) assert.equal((await ask('ada', action, { ...next(a, action === 'open' ? 0 : 5, { text: 'x' }), revision: a.revision + 2 })).status, 'stale', 'not moved to what is there now');
  assert.equal((await ask('ada', 'open', next({ ...a, threadId: randomUUID() }, 0, { text: 'x' }))).status, 'stale', 'opening is about the draft as it is');
});

test('nobody without the field finds, reads or writes anything, and is told the same as for no such draft', async () => {
  const id = await made('Workshop'), a = await open('ada', id, 'summary', 'A private word');
  for (const [action, input] of [['read', a], ['reply', next(a, 1, { text: 'x' })], ['resolve', next(a, 1)]] as const) assert.deepEqual(await ask('sam', action, input), { status: 'denied' });
  for (const draftId of [id, 'nothing-here']) assert.deepEqual(await threads.answer(who.sam, { action: 'list', draftId }), { status: 'denied' });
  // Kit loses this one field. The others stay.
  await admin("DELETE FROM drafts.draft_grants WHERE name = $1 AND actor = $2 AND field = 'summary'", id, who.kit.actor);
  assert.deepEqual(await ask('kit', 'read', a), { status: 'denied' });
  const seen = await list('kit', id); assert.deepEqual(seen.discussions, []); assert.ok(!('summary' in seen.fields) && 'title' in seen.fields);
  assert.ok(!(await list('ada', id)).fields.summary!.people.some(p => p.id === who.kit.actor));
  for (const assignee of [who.kit.actor, who.sam.actor, 'nobody']) assert.deepEqual(await ask('ada', 'assign', next(a, 1, { assignee })), { status: 'denied' }, assignee);
  assert.equal((await ask('ada', 'read', a)).version, 1);
});

test('access that is taken away while someone writes: whichever was first counts, and nothing is half done', async () => {
  const id = await made('Shelves'), a = await open('ada', id, 'title', 'Start'), was = await stored();
  // Taking someone's job waits for the same turn. It has it here, so the reply waits and is then refused.
  const held = await holding("SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0))");
  const late = ask('rea', 'reply', next(a, 1, { text: 'Too late' })); await waiting(1);
  await held.client.query('SELECT drafts.give_jobs($1, $2, $3::text[], $4)', [SITE, who.rea.actor, [], who.ada.actor]); await held.end();
  assert.deepEqual(await late, { status: 'denied' }); assert.equal(await stored(), was);
  await jobs('rea', 'reviewer');
  // The reviewer is given it, then loses access. The discussion stays and says who had it, but no longer offers them.
  await ask('ada', 'assign', next(a, 1, { assignee: who.rea.actor })); await jobs('rea');
  assert.deepEqual((await list('ada', id)).discussions[0]!.assignee, { id: who.rea.actor, name: null }); assert.equal((await ask('ada', 'read', a)).written[1].to, 'Rea Example');
  assert.deepEqual(await ask('ada', 'assign', next(a, 2, { assignee: who.rea.actor })), { status: 'denied' }); await jobs('rea', 'reviewer');
});

test('a session that ended writes nothing, also while its request waits', async () => {
  const id = await made('Stairs'), a = await open('ada', id, 'title', 'Start'), was = await stored(), brief = await signedIn('kit');
  const held = await holding("SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0))");
  const late = threads.answer(brief, { action: 'reply', input: next(a, 1, { text: 'x' }) }); late.catch(() => {}); await waiting(1);
  await held.client.query('DELETE FROM identity.session WHERE id = $1', [brief.id]); await held.end();
  await assert.rejects(late, SignedOut); await assert.rejects(threads.answer(brief, { action: 'list', draftId: id }), SignedOut); assert.equal(await stored(), was);
});

test('a field that is put away takes its discussions with it, and brings them back', async () => {
  const change = async (asked: object) => { const r = (await on.http('POST', '/api/schema', { cookie: owner, body: { operationId: randomUUID(), change: asked } })).json; assert.equal(r.status, 'saved', JSON.stringify(r)); return r; };
  const { field, revision, collection } = await change({ make: 'field', collection: 'exhibition', base: 1, label: 'Entrance', type: 'text', shared: true });
  const id = await made('Gate'), a = await open('kit', id, field, 'Which gate?');
  const gone = await change({ make: 'away', collection, base: revision, field });
  assert.deepEqual(await ask('kit', 'read', a), { status: 'denied' }); const less = await list('ada', id); assert.deepEqual(less.discussions, []); assert.ok(!(field in less.fields));
  await change({ make: 'back', collection, base: gone.revision, field });
  assert.equal((await ask('kit', 'read', a)).version, 1); assert.equal((await list('ada', id)).discussions.length, 1);
});

test('another stage or destination has other discussions, and an anchor from here opens none there', async () => {
  const id = await made('Doors'), a = await open('ada', id, 'title', 'Here'), live = draftThreads(pool, { ...PLACE, stage: 'production', destination: 'production' });
  assert.deepEqual((await list('ada', id, live)).discussions, []); for (const [action, input] of [['read', a], ['open', next(a, 0, { text: 'x' })]] as const) assert.deepEqual(await ask('ada', action, input, live), { status: 'denied' });
});

test('the server’s own login can add to a discussion and never change, remove or read past its rights', async () => {
  for (const sql of ["UPDATE drafts.field_thread_events SET payload = ''", 'DELETE FROM drafts.field_thread_events', 'TRUNCATE drafts.field_thread_events', 'SELECT name FROM identity."user"'])
    await assert.rejects(pool.query(sql), { code: '42501' }, sql);
  const id = await made('Names'), names = async (them: Who) => JSON.parse((await pool.query({ text: "SELECT drafts.thread_names($1, $2, 'title', $3, $4)", values: [SITE, id, who[them].actor, [who.kit.actor]], rowMode: 'array' })).rows[0]![0]);
  assert.deepEqual(await names('ada'), { [who.kit.actor]: 'Kit Example' }); assert.deepEqual(await names('sam'), {});
});

test('a malformed request asks the database for nothing', async () => {
  const id = await made('Odd'), a = await anchor(id, 'title'), nothing = draftThreads({ connect: () => { throw new Error('asked'); } } as unknown as Pool, PLACE);
  for (const sent of [null, [], 'list', {}, { action: 'list' }, { action: 'list', draftId: '../x' }, { action: 'list', draftId: id, input: {} }, { action: 'erase', input: a }, { action: 'read', input: a, actor: who.kit.actor }, { action: 'read', draftId: id, input: a },
    { action: 'open', input: next(a, 0, { text: ' ' }) }, { action: 'open', input: next(a, 0, { text: 'x'.repeat(4001) }) }, { action: 'open', input: next(a, 0, { text: 'a\0b' }) }])
    assert.deepEqual(await nothing.answer(who.ada, sent), { status: 'invalid' }, JSON.stringify(sent)?.slice(0, 80));
});

test('after a dump and a restore the discussions are there, a repeated request still has its receipt, and access is asked again', async () => {
  const id = await made('Kept'), a = await open('ada', id, 'summary', 'Still here?'), reply = next(a, 1, { text: 'Yes' }); assert.deepEqual(await ask('kit', 'reply', reply), { status: 'saved', version: 2 });
  const from = state.database.database, to = `${from}_back`, box = (...args: string[]) => compose(local, 'exec', '-T', 'db', ...args), was = await list('ada', id), n = await stored();
  box('pg_dump', '-U', 'postgres', '-Fc', '-f', '/tmp/kept.dump', from); box('createdb', '-U', 'postgres', to); box('pg_restore', '-U', 'postgres', '-e', '-d', to, '/tmp/kept.dump'); box('rm', '/tmp/kept.dump');
  const back = { ...state.database, database: to }, limited = draftsPool(back), root = adminPool(back), restored = draftThreads(limited, PLACE);
  try {
    await setUpThreads(root); assert.deepEqual(await list('ada', id, restored), was); assert.equal((await root.query('SELECT count(*)::int AS n FROM drafts.field_thread_events')).rows[0].n, n);
    assert.deepEqual(await ask('kit', 'reply', reply, restored), { status: 'saved', version: 2 }); assert.deepEqual(await ask('kit', 'resolve', next(a, 2), restored), { status: 'saved', version: 3 });
    assert.equal((await ask('ada', 'read', a)).version, 2, 'the first database is as it was');
    await root.query('SELECT drafts.give_jobs($1, $2, $3::text[], $4)', [SITE, who.kit.actor, [], who.ada.actor]); assert.deepEqual(await ask('kit', 'read', a, restored), { status: 'denied' });
    await assert.rejects(limited.query('DELETE FROM drafts.field_thread_events'), /permission denied/); await assert.rejects(limited.query('UPDATE drafts.field_thread_events SET version = 9'), /permission denied/);
  } finally { await limited.end(); await root.end(); }
});

test('an agent finds what a person with the same field finds, without a thread ID and without names, and goes on from there', async () => {
  const id = await made('Finding'), a = await open('ada', id, 'title', `Better name? ${'x'.repeat(400)}`); await open('ada', id, 'summary', 'Not for the agent'); await ask('ada', 'assign', next(a, 1, { assignee: who.kit.actor }));
  const agent = await agentOn(id, 'title'), api = finding(agent, id, other), tool = 'core_thread_list_v1', { output } = await api.call(tool, { draftId: id }) as any, person = await list('kit', id);
  assert.deepEqual((await api.list()).map(t => [t.name, t.annotations.readOnlyHint]), [[tool, true]]);
  assert.deepEqual([output.context, output.revision, output.more, output.fields], [person.context, person.revision, false, { title: { epoch: a.epoch } }]);
  const { text, assignee, ...same } = person.discussions.find(d => d.fieldId === 'title')!; assert.equal(assignee!.id, who.kit.actor);
  assert.deepEqual(output.discussions, [{ ...same, beginning: text!.slice(0, 280), assigned: true }]); assert.doesNotMatch(JSON.stringify(output), /Example|Not for the agent|summary/); assert.ok(!JSON.stringify(output).includes(who.kit.actor));
  // What it found is all it needs to read and to answer.
  const [d] = output.discussions, at = { context: output.context, draftId: id, fieldId: d.fieldId, threadId: d.threadId, epoch: d.epoch, revision: d.revision };
  assert.equal(((await connected(agent, at, other).call('core_thread_reply_v1', next(at, d.version, { text: 'Brickyard' }))) as any).output.status, 'saved'); assert.equal((await list('ada', id)).discussions.find(x => x.threadId === a.threadId)!.version, 3);
  for (const input of [{}, { draftId: id, fieldId: 'summary' }, { draftId: 7 }, { draftId: 'a/b' }]) assert.equal((await api.call(tool, input)).status, 'invalid');
  assert.equal((await api.call(tool, { draftId: 'another' })).status, 'denied', 'only the draft that was chosen for it');
  assert.deepEqual([await finding(agent, id, other, 'production').list(), await finding(agent, id, other, 'test', 'another').list()], [[], []], 'another stage, or a choice of another draft');
});

test('finding ends with the field, the field’s collection and the agent, also while the agent asks', async () => {
  const id = await made('Losing'); await open('ada', id, 'title', 'One'); await open('ada', id, 'summary', 'Two');
  const agent = await agentOn(id, 'title', 'summary'), api = finding(agent, id, other), ask = async () => (await api.call('core_thread_list_v1', { draftId: id }).catch(() => ({ status: 'denied' }))) as any;
  assert.equal((await ask()).output.discussions.length, 2);
  await admin("DELETE FROM drafts.draft_grants WHERE name = $1 AND actor = $2 AND field = 'summary'", id, agent); assert.deepEqual((await ask()).output.discussions.map((d: any) => d.fieldId), ['title']);
  const elsewhere = await made('Elsewhere'); assert.notEqual((await finding(agent, elsewhere, other).call('core_thread_list_v1', { draftId: elsewhere }).catch(() => ({ status: 'denied' }))).status, 'ok');
  // The agent is being ended first: finding waits for that, and then there is nothing.
  const ending = await holding('SELECT drafts.end_agent($1, $2, $3)', SITE, who.ada.actor, agent), late = ask(); await waiting(1); await ending.end();
  assert.notEqual((await late).status, 'ok');
  assert.notEqual((await ask()).status, 'ok');
});

const WHERE = { ...PLACE, site: SITE }, soon = () => new Date().toISOString();
const events = (a: { threadId: string }) => one("SELECT count(*)::int FROM drafts.field_thread_events WHERE payload::jsonb #>> '{input,threadId}' = $1", a.threadId);

test('nothing is removed without an exact order, and never by the server', async () => {
  const id = await made('Orders'), a = await open('ada', id, 'title', 'Kept'), kept = threadRetention(on.admin, WHERE), n = await stored(); await ask('ada', 'resolve', next(a, 1));
  for (const order of [{}, { remove: 'resolved' }, { remove: 'resolved', before: '' }, { remove: 'resolved', before: '90 days' }, { remove: 'resolved', before: '2027-02-30' }, { remove: 'resolved', before: '2999-01-01T00:00:00Z' }, { remove: 'all' },
    { remove: 'words' }, { remove: 'words', actor: ' ' }, { remove: 'words', actor: who.ada.actor, before: soon() }] as unknown as Order[]) { await assert.rejects(kept.preview(order), /^Error: Say /); await assert.rejects(kept.remove(order, ''), /^Error: Say /); }
  await assert.rejects(threadRetention(on.admin, { ...WHERE, destination: '' }).preview({ remove: 'words', actor: who.ada.actor }), /Say which/);
  const order: Order = { remove: 'resolved', before: soon() }; assert.deepEqual(await kept.remove(order, ''), { status: 'changed' }, 'a preview comes first');
  const { proof } = await kept.preview(order); assert.deepEqual(await kept.remove({ remove: 'resolved', before: soon() }, proof), { status: 'changed' }, 'and it is for one order');
  await assert.rejects(threadRetention(pool, WHERE).remove(order, proof), /permission denied/); assert.equal(await stored(), Number(n) + 1);
});

test('resolved discussions older than a moment go whole, and open, newer and other stages’ ones stay', async () => {
  const id = await made('Old'), done = await open('ada', id, 'title', 'Done'), still = await open('ada', id, 'title', 'Still open'), again = await open('ada', id, 'title', 'Open again');
  await ask('ada', 'resolve', next(done, 1)); await ask('ada', 'resolve', next(again, 1)); await ask('ada', 'reopen', next(again, 2)); await new Promise(ok => setTimeout(ok, 20));
  const before = soon(), late = await open('ada', id, 'title', 'Later'); await ask('ada', 'resolve', next(late, 1));
  const elsewhere = threadRetention(on.admin, { ...WHERE, stage: 'production' }), kept = threadRetention(on.admin, WHERE), order: Order = { remove: 'resolved', before }, found = await kept.preview(order);
  assert.equal((await elsewhere.preview(order)).discussions, 0); assert.ok(found.discussions >= 1); assert.equal(await events(done), 2, 'a preview changes nothing');
  assert.deepEqual(await kept.remove(order, found.proof), { status: 'done', discussions: found.discussions, comments: found.comments });
  assert.deepEqual([await events(done), await events(still), await events(again), await events(late)], [0, 1, 3, 2]); assert.deepEqual(await ask('ada', 'read', done), { status: 'missing' });
  assert.equal((await ask('ada', 'reopen', next(done, 2))).status, 'stale'); assert.equal((await list('ada', id)).discussions.length, 3); assert.equal((await kept.preview(order)).discussions, 0);
});

test('one person’s words are erased everywhere, the rest of each discussion stays whole, and a repeated request doesn’t bring them back', async () => {
  const id = await made('Words'), a = await open('kit', id, 'title', 'Kit’s private words'), reply = next(a, 1, { text: 'Ada’s answer' }); await ask('ada', 'reply', reply); const mine = next(a, 2, { text: 'Kit once more' }); await ask('kit', 'reply', mine);
  const agent = await agentOn(id, 'title'), kept = threadRetention(on.admin, WHERE), order: Order = { remove: 'words', actor: who.kit.actor }, found = await kept.preview(order); assert.ok(found.comments >= 2);
  assert.equal((await kept.remove(order, found.proof)).status, 'done'); assert.equal((await kept.preview(order)).comments, 0);
  assert.equal(await one("SELECT count(*)::int FROM drafts.field_thread_events WHERE payload LIKE '%private words%' OR payload LIKE '%Kit once more%'"), 0);
  const seen = await ask('ada', 'read', a); assert.deepEqual(seen.events.map((e: any) => [e.action, e.text]), [['open', null], ['reply', 'Ada’s answer'], ['reply', null]]); assert.equal(seen.written[0].by, 'Kit Example');
  assert.equal((await list('ada', id)).discussions[0]!.text, null); assert.equal((await finding(agent, id, other).call('core_thread_list_v1', { draftId: id }) as any).output.discussions[0].beginning, null);
  assert.deepEqual(await ask('kit', 'reply', mine), { status: 'mismatch' }); assert.deepEqual(await ask('ada', 'reply', reply), { status: 'saved', version: 2 }, 'another’s receipt is as it was');
  assert.deepEqual(await ask('kit', 'reply', next(a, 3, { text: 'New words' })), { status: 'saved', version: 4 });
});

test('removing waits for someone who is adding to a discussion, and then leaves it alone', async () => {
  const id = await made('Meanwhile'), a = await open('ada', id, 'title', 'Settled'); await ask('ada', 'resolve', next(a, 1)); await new Promise(ok => setTimeout(ok, 20));
  const kept = threadRetention(on.admin, WHERE), order: Order = { remove: 'resolved', before: soon() }, found = await kept.preview(order);
  // The one who opens it again has read the discussion, and stands before writing.
  let write = () => {}, reached = () => {}; const gate = new Promise<void>(ok => { write = ok; }), there = new Promise<void>(ok => { reached = ok; });
  const again = draftsHost(pool, async () => {}).transact(async value => {
    const ask = threadQuery(value);
    return fieldThread({ ...(await holdField(value, PLACE, who.ada.actor, a))!, owner: { kind: 'human', actor: who.ada.actor }, schema: 'drafts',
      query: async (sql, values) => { if (sql.startsWith('INSERT')) { reached(); await gate; } return ask(sql, values); } }, 'reopen', next(a, 2));
  });
  await there; const removing = kept.remove(order, found.proof); await waiting(1); write();
  assert.deepEqual([await again, await removing], [{ status: 'saved', version: 3 }, { status: 'changed' }]); assert.equal((await ask('ada', 'read', a)).version, 3);
  // The other way round: whoever comes during the removal finds nothing left to add to.
  await ask('ada', 'resolve', next(a, 3)); await new Promise(ok => setTimeout(ok, 20)); const now: Order = { remove: 'resolved', before: soon() }, { proof } = await kept.preview(now);
  const first = await holding('SELECT 1 FROM drafts.field_thread_events LIMIT 1'), gone = kept.remove(now, proof); await waiting(1); const late = ask('ada', 'reopen', next(a, 4)); await waiting(2); await first.end();
  assert.equal((await gone).status, 'done'); assert.equal((await late).status, 'stale'); assert.equal(await events(a), 0);
});
