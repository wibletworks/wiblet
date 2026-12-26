import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { PEOPLE_TURN, SignedOut } from '../../src/database.ts';
import { sessionThreads } from '../../src/session-threads.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resourceInventory, type ResourceScope } from '../../../../internal/operations/registration.mts';
import { fieldThread, threadContext, threadResource, threadTable, type Action, type ThreadLease } from '../../src/field-threads.ts';
import { threadOperations } from '../../src/mcp/field-threads.ts';
import { composeOperations, type AuthenticatedPrincipal } from '../../src/mcp/dispatch.ts';

const route = { installation: 'one', site: 'gallery', stage: 'test', destination: 'preview', workspace: 'main' } as const;
const anchor = { context: threadContext(route), threadId: 'discussion', draftId: 'tides', fieldId: 'description', revision: 7, epoch: 'schema-4' };
const begin = { ...anchor, version: 0, operationId: 'first', text: 'Please review. @Kit is only a mention.' };
const reply = { ...anchor, version: 1, operationId: 'reply', text: 'Keep the artwork visible.' };
const p: AuthenticatedPrincipal = { ...route, sponsor: 'jo', agent: 'helper', grant: 'grant', client: 'client' };
const core = 'b'.repeat(64);

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'thread-')), file = join(dir, 'records.db');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec(threadTable('main'));
  const state = { revision: 7, live: true, eligible: true, allowed: true, expire: false, hidden: '', time: 1, queries: 0, move: false, revoke: false };
  const tx: ThreadLease = { ...route, ...anchor, schema: 'main', owner: { kind: 'human', actor: 'jo' },
    async permitted(action, recipient) {
      return state.live && (action !== 'assign' || state.eligible && (recipient === undefined || recipient === 'kit'));
    },
    // Only the two existing PostgreSQL draft dependencies are simulated. Execute actual event SQL.
    async query(sql, values) {
      state.queries++;
      if (sql.includes('FOR UPDATE OF d')) {
        assert.deepEqual(values, ['gallery', 'tides']);
        return { rows: [{ id: 'internal' }] };
      }
      if (sql.includes('.load_draft(')) {
        assert.deepEqual(values, ['gallery', 'tides', values[2], 'description']);
        return { rows: state.hidden === values[2] ? [] : [{ revision: String(state.revision) }] };
      }
      const params = Object.fromEntries(values.map((value, index) => ['$' + (index + 1), value]));
      const rows = db.prepare(sql).all(params);
      if (sql.startsWith('INSERT') && state.expire) state.live = false;
      if (sql.startsWith('INSERT') && state.move) tx.stage = 'production';
      if (sql.startsWith('INSERT') && state.revoke) state.allowed = false;
      return { rows };
    },
  };
  async function transaction<T>(run: () => Promise<T>) {
    db.exec('BEGIN');
    try { const out = await run(); db.exec('COMMIT'); return out; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const call = (action: Action, input: unknown) => transaction(() => fieldThread(tx, action, input));
  const scope: ResourceScope = { ...p, destination: route.destination, restrictions: 'c'.repeat(64),
    resource: threadResource(anchor), source: { kind: 'core', revision: core } };
  const modules = threadOperations(core, {
    hold: (_p, descriptor, _target, run) => transaction(() => run({
      scope, transaction: tx, grant: p.grant, client: p.client, saved: snapshot,
      now: () => state.time, allowed: async d => state.allowed && d.fingerprint === descriptor.fingerprint,
    })),
  });
  const registry = resourceInventory(modules.map(m => m.binding));
  let snapshot = registry.review(scope, 'granular', modules.map(m => m.operation.descriptor).filter(d => d.id === 'core.thread.read'), 20);
  const api = composeOperations(modules.map(m => m.operation), [])(p);
  return { tx, state, api, call,
    enable() { snapshot = registry.review(scope, 'full', modules.map(m => m.operation.descriptor), 20); },
    reopen() { db.close(); db = new DatabaseSync(file); },
    rows: () => db.prepare('SELECT * FROM field_thread_events ORDER BY version').all(),
  };
}

test('reopen a durable discussion, assign a human, resolve and reopen without changing the source', async t => {
  const f = fixture(t);
  assert.deepEqual(await f.call('open', begin), { status: 'saved', version: 1 });
  f.reopen();
  assert.deepEqual(await f.call('reply', reply), { status: 'saved', version: 2 });
  assert.deepEqual(await f.call('assign', { ...anchor, version: 2, operationId: 'task', assignee: 'kit' }), { status: 'saved', version: 3 });
  f.tx.owner = { kind: 'human', actor: 'kit' };
  assert.deepEqual(await f.call('read', anchor), { status: 'ok', version: 3, resolved: false, detached: false,
    assigned: true, assignedToMe: true, events: [
      { action: 'open', mine: false, text: begin.text }, { action: 'reply', mine: false, text: reply.text },
      { action: 'assign', mine: false, text: null },
    ] });
  assert.deepEqual(await f.call('resolve', { ...anchor, version: 3, operationId: 'done' }), { status: 'saved', version: 4 });
  assert.equal((await f.call('reply', { ...reply, version: 4 })).status, 'conflict');
  assert.deepEqual(await f.call('reopen', { ...anchor, version: 4, operationId: 'again' }), { status: 'saved', version: 5 });
  assert.equal(f.state.revision, 7);
  assert.deepEqual(f.rows().map(r => JSON.parse(String(r.payload)).owner.actor), ['jo','jo','jo','kit','kit']);
});

test('an exact retry uses its original receipt and concurrent versions cannot both win', async t => {
  const f = fixture(t);
  await f.call('open', begin); await f.call('reply', reply);
  f.reopen();
  assert.deepEqual(await f.call('open', begin), { status: 'saved', version: 1 });
  assert.equal((await f.call('reply', { ...reply, text: 'other' })).status, 'mismatch');
  assert.equal((await f.call('reply', { ...reply, operationId: 'second' })).status, 'stale');
  assert.equal(f.rows().length, 2);
});

test('a changed draft detaches the conversation, which goes on at its first revision and moves nowhere', async t => {
  const f = fixture(t); await f.call('open', begin); f.state.revision++;
  const view = await f.call('read', anchor);
  assert.ok(view.status === 'ok' && view.detached);
  assert.deepEqual(await f.call('reply', reply), { status: 'saved', version: 2 });
  assert.equal((await f.call('reply', { ...reply, operationId: 'moved', version: 2, revision: 8 })).status, 'stale');
  assert.equal((await f.call('open', { ...begin, threadId: 'late' })).status, 'stale');
  assert.equal(f.rows().length, 2); assert.equal(f.state.revision, 8);
  assert.equal((await f.call('read', { ...anchor, revision: 8 })).status, 'stale');
  assert.equal((await f.call('read', { ...anchor, epoch: 'other' })).status, 'denied');
  f.tx.stage = 'production';
  assert.equal((await f.call('read', anchor)).status, 'denied');
  assert.equal((await f.call('open', { ...begin, revision: 8 })).status, 'denied');
  assert.equal((await f.call('read', { ...anchor, context: threadContext(f.tx) })).status, 'missing');
  f.tx.stage = 'test'; f.tx.destination = 'new-preview';
  assert.equal((await f.call('read', anchor)).status, 'denied');
  assert.equal((await f.call('open', { ...begin, revision: 8 })).status, 'denied');
  assert.equal((await f.call('read', { ...anchor, context: threadContext(f.tx) })).status, 'missing');
});

test('hidden fields, ineligible people, arbitrary effects and loss of authority fail closed', async t => {
  const f = fixture(t); await f.call('open', begin);
  const task = { ...anchor, version: 1, operationId: 'task', assignee: 'kit' };
  for (const extra of [{ mode: 'Edit' }, { stage: 'test' }, { approve: true }, { actor: 'kit' }])
    assert.equal((await f.call('assign', { ...task, ...extra })).status, 'invalid');
  f.state.hidden = 'jo'; assert.equal((await f.call('read', anchor)).status, 'denied');
  f.state.hidden = 'kit'; assert.equal((await f.call('assign', task)).status, 'denied');
  f.state.hidden = ''; f.state.eligible = false; assert.equal((await f.call('assign', task)).status, 'denied');
  f.state.expire = true;
  await assert.rejects(f.call('reply', reply), /authority changed/);
  f.reopen(); assert.equal(f.rows().length, 1);
});

test('ordinary MCP dispatch binds explicit selections, the exact resource and the issuer identity', async t => {
  const f = fixture(t), open = 'core_thread_open_v1', read = 'core_thread_read_v1';
  assert.deepEqual(await f.api.list(), [], 'no human impersonation');
  f.tx.owner = { kind: 'agent', actor: p.agent, sponsor: p.sponsor, client: p.client, grant: p.grant };
  assert.deepEqual((await f.api.list()).map(d => d.name), [read]);
  assert.equal((await f.api.call(open, begin)).status, 'denied');
  f.enable();
  assert.equal((await f.api.call(open, { ...begin, fieldId: 'secret' })).status, 'denied');
  assert.equal((await f.api.call(open, { ...begin, stage: 'production' })).status, 'invalid');
  assert.equal(f.rows().length, 0);
  f.state.hidden = 'helper'; assert.deepEqual(await f.api.list(), []);
  assert.equal((await f.api.call(open, begin)).status, 'denied');
  f.state.hidden = '';
  assert.deepEqual(await f.api.call(open, begin), { status: 'ok', output: { status: 'saved', version: 1 } });
  const visible = await f.api.call(read, anchor);
  assert.equal(visible.status, 'ok');
  assert.doesNotMatch(JSON.stringify(visible), /helper|sponsor|client|grant|receipt/);
  f.tx.stage = 'production'; assert.equal((await f.api.call(read, anchor)).status, 'denied');
  f.tx.stage = 'test'; f.state.allowed = false; assert.deepEqual(await f.api.list(), []);
  f.state.allowed = true; f.state.time = 20; assert.equal((await f.api.call(read, anchor)).status, 'denied');
  assert.equal(f.rows().length, 1);
});

test('the session host checks the signed-in actor before choosing a target and commits before returning', async t => {
  const f = fixture(t), calls: string[] = [];
  let active = true;
  const pool = { connect: async () => ({
    on() {}, off() {}, release() {},
    async query(request: string | { text: string; values: string[] }) {
      if (typeof request === 'string') { calls.push(request); return { command: request }; }
      const { text, values } = request;
      calls.push(text);
      if (text.includes('identity.hold_session')) {
        assert.deepEqual(values, ['session', 'jo']);
        return { rows: [[active ? 't' : 'f']] };
      }
      if (text === PEOPLE_TURN || text.startsWith('SELECT set_config')) return { rows: [] };
      const sql = text.replace(/^SELECT coalesce\(json_agg\(item\), json_build_array\(\)\) FROM \(/, '').replace(/\) item$/, '');
      const { rows } = await f.tx.query(sql.replaceAll('"drafts".', '"main".'), values);
      return { rows: [[JSON.stringify(rows)]] };
    },
  }) } as unknown as Pool;
  const ask = sessionThreads(pool, { id: 'session', actor: 'jo', name: 'Jo' }, {
    async hold(_v, actor, target) {
      assert.equal(actor, 'jo'); assert.deepEqual(target, anchor); calls.push('policy');
      return f.tx;
    },
  });
  assert.equal((await ask('open', { ...begin, actor: 'kit' })).status, 'invalid');
  assert.equal(calls.length, 0);
  assert.equal((await ask('open', begin)).status, 'saved');
  assert.equal(calls.at(-1), 'COMMIT');
  assert.ok(calls.indexOf(PEOPLE_TURN) < calls.indexOf('policy'));
  f.reopen();
  assert.equal((await ask('read', anchor)).status, 'ok');
  active = false;
  await assert.rejects(ask('reply', reply), SignedOut);
  assert.equal(calls.filter(c => c === 'policy').length, 2);
  assert.equal(f.rows().length, 1);
});

test('withdrawal of the creator or moving the stage during a write rolls the event back', async t => {
  for (const change of ['move', 'revoke'] as const) {
    const f = fixture(t);
    f.tx.owner = { kind: 'agent', actor: p.agent, sponsor: p.sponsor, client: p.client, grant: p.grant };
    f.enable(); f.state[change] = true;
    const sent = await f.api.call('core_thread_open_v1', begin);
    assert.equal(sent.status, change === 'move' ? 'unknown' : 'denied');
    f.reopen(); assert.equal(f.rows().length, 0);
  }
});
