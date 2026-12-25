// Exact pinned lease and provider adapters. Only SQL responses are scripted.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { postgresOperations } from '../src/plugin-operations.ts';
import { bindOperation, type BoundOperation } from '../src/plugin-operation-scope.ts';
import { transactions } from './plugin-admission-script.ts';
import { combinedPins, pinnedBlob, snapshot } from './plugin-dispatch-pins.ts';
import { wire } from './plugin-operations-kit.ts';

async function stageCode() {
  const root = mkdtempSync(fileURLToPath(new URL('./.scope-', import.meta.url)));
  try {
    const revision = '74311898143ca10f16a39b556d39c304d8997921';
    for (const path of ['apps/bridge/src/operation-lease.ts', 'apps/bridge/src/keeper-tables.ts',
      'apps/bridge/src/control-access.ts', 'apps/bridge/src/table-approval.ts', 'apps/bridge/src/folder.ts',
      'internal/plugin/table-review.mts', 'internal/plugin/store.mts', 'internal/plugin/declarations.mts',
      'internal/plugin/validate.mts', 'internal/bridge/private.ts', 'internal/bridge/link.ts',
      'internal/bridge/post.ts', 'internal/publishing/delivery.ts']) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, pinnedBlob(path, revision), { flag: 'wx' });
    }
    return await import(pathToFileURL(join(root, 'apps/bridge/src/operation-lease.ts')).href);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

const stage = await stageCode();
const pins = await combinedPins('versioned');
const { setup, wrap } = pins;
const { manifest, form, send, scope: { pin, schema, database, site, generation, candidate } } = setup;
const layout = sha256('layout');
const adapter = postgresOperations({ ...setup.scope, layout }, randomBytes(32), [snapshot('forms-1.1.0')], [form]);
const prepared = { review: { ...pin, schema, requirements: sha256(manifest), format: 1 }, manifest, layout };
const number = '9007199254740993', ref = randomUUID();
const visitor = { ...setup.visitor, key: randomUUID() };
const attempt = { ...send, key: visitor.key, from: null };
const reader = { ...setup.person, rows: new Set([ref]), columns: ['message'], projection: ['message'], rights: ['read'] as const };
const request = wire(reader, { columns: ['message'], limit: 10, offset: 0 });
function bind(approved: BoundOperation['approved']) {
  const add = approved.kind === 'add', d = add ? visitor : reader;
  const grant = { site, stage: 'test', database, plugin: pin.id, digest: pin.digest, layout, generation, candidate,
    operation: d.operation, authority: adapter.authority(d), columns: add ? ['form','state','from','message'] : ['message'],
    numbers: add ? [] : [number], metadata: { binding: adapter.binding, policy: 1 } };
  const scope = stage.operationScope(prepared, grant, sha256('nonce'), Date.now() + 60000);
  const lease = { scope, fingerprint: sha256('views') };
  const bound: BoundOperation = { login: scope.login, epoch: pins.scope.epoch, grant, approved,
    async fence(db) {
      await stage.enterOperation(db, lease, grant);
      await stage.leaveOperation(db, lease, grant);
    },
    rows: (db, plan) => stage.scopedRows(db, lease, plan, async () => grant),
  };
  return bound;
}

function script(bound: BoundOperation) {
  const choice = pins.selection();
  pins.choices.set(7, choice);
  const log: string[] = [];
  const control = { writer: '457', linked: true, ready: true, valid: true, login: true, grant: true, row: { _number: number, _version: '3', message: 'When?' } };
  function handle(sql: string, args: unknown[]) {
    log.push(sql);
    if (sql.startsWith('SELECT 1 AS linked')) {
      assert.deepEqual(args.slice(1, 4), [attempt.key, form.id, visitor.operation]);
      assert.match(sql, /j.writer=pg_current_xact_id/);
      return control.linked ? [{}] : [];
    }
    if (sql.startsWith('SELECT 1 AS ready')) {
      assert.deepEqual(args.slice(2, 6), [site, 'test', database, 1]);
      assert.match(sql, /d.xmin=n.xmin AND q.xmin=n.xmin/);
      return control.ready ? [{}] : [];
    }
    if (sql.startsWith('SELECT pg_current_xact_id()::text AS writer'))
      return control.login && args[0] === bound.login ? [{ writer: control.writer }] : [];
    if (sql.includes('AS safe')) return [{ safe: true, snapshot: 'views' }];
    if (sql.startsWith('SELECT valid')) return [{ valid: control.valid }];
    if (sql.includes('AS bad_acl')) return [{ snapshot: 'layout' }];
    if (sql.startsWith('SELECT number,ref')) return [{ number, ref, digest: form.digest }];
    if (sql.startsWith('SELECT _number')) return [control.row];
    if (sql.includes('FOR UPDATE OF r')) return control.grant ? [{ now_ms: String(Date.now()), high_water: '0' }] : [];
    if (sql.includes('RETURNING _number')) return [{ _number: number }];
    return undefined;
  }
  const tx = transactions(choice, handle);
  const scoped = adapter.restricted(bound);
  const host = { inTurn: tx.inTurn, secret: 'fixture-only-'.repeat(4),
    policyIn: async () => ({ number: 1, open: { question: { to: visitor.operation } }, age: () => 0, seconds: 30 }) };
  const client = {
    async query(sql: string, args: unknown[] = []) {
      const rows = handle(sql, args) ?? [{}];
      return { rows, rowCount: rows.length, command: sql };
    },
    release(discard: boolean) { assert.ok(discard); },
  };
  const pool = { connect: async () => client } as unknown as Pool;
  return { scoped, host, tx, control, log, invoke: () => scoped.invoke(pool, async () => reader, request) };
}

test('one scoped visitor transaction retains one receipt, one ticket and one lease insert across a lost reply', async () => {
  const f = script(bind({ kind: 'add', attempt }));
  let client: PoolClient | undefined;
  const take = (fault = '') => {
    client = undefined;
    return f.scoped.take({ ...f.host, at(moment) { if (moment === fault) throw Error('interrupted'); } },
      visitor, async db => {
        client ??= db;
        assert.equal(client, db);
        return visitor;
      }, attempt, wrap);
  };
  await assert.rejects(take('kept'), /interrupted/);
  assert.equal(f.tx.all('live.attempts').length, 0);
  f.log.length = 0;
  await assert.rejects(take('committed'), /interrupted/);
  const retry = await take();
  assert.equal(retry.is, 'received');
  assert.equal(f.tx.all('live.attempts')[0]![2], retry.receipt);
  assert.equal(f.tx.all('plugin_ops.journal')[0]![0], retry.receipt);
  assert.equal(f.tx.all('notice_dispatch')[0]![1], retry.receipt);
  for (const table of ['plugin_ops.attempts','plugin_ops.records','plugin_ops.journal','notice_trial.decisions',
    'job_trial.jobs','notice_dispatch']) assert.equal(f.tx.all(table).length, 1);
  assert.equal(f.log.filter(s => s.startsWith('INSERT INTO "lease_')).length, 1);
  assert.ok(!f.log.some(s => /_write"|_read"|^DELETE/.test(s)));
  f.control.valid = false;
  await assert.rejects(take(), /credential unavailable/);
});

test('wrong key, changed answers, stale policy, missing grant and unexpected login all close before writing', async () => {
  const f = script(bind({ kind: 'add', attempt }));
  const review = async () => visitor;
  for (const altered of [{ ...attempt, key: randomUUID() }, { ...attempt, fields: { ...send.fields, message: 'Other' } }])
    await assert.rejects(f.scoped.take(f.host, visitor, review, altered, wrap));
  await assert.rejects(f.scoped.take({ ...f.host, policyIn: async () => null }, visitor, review, attempt, wrap));
  f.control.grant = false;
  await assert.rejects(f.scoped.take(f.host, visitor, review, attempt, wrap));
  f.control.login = false;
  await assert.rejects(f.scoped.take(f.host, visitor, review, attempt, wrap));
  assert.equal(f.tx.all('live.attempts').length, 0);
  assert.equal(f.tx.all('job_trial.jobs').length, 0);
});

test('projected scoped list checks the exact reference, version, fields and grant', async () => {
  const f = script(bind({ kind: 'page', rows: [{ ref, number, version: '3' }] }));
  assert.deepEqual(await f.invoke(), { result: 'page', rows: [{ ref, version: 3, values: { message: 'When?' } }] });
  for (const patch of [{ _version: '4' }, { _number: '1' }, { note: 'hidden' }]) {
    f.control.row = { _number: number, _version: '3', message: 'When?', ...patch };
    assert.equal((await f.invoke()).result, 'refused');
  }
  f.control.grant = false;
  assert.equal((await f.invoke()).result, 'refused');
  assert.ok(!f.log.some(s => /_write"|_read"|^DELETE/.test(s)));
});

test('missing writer linkage or a missing fresh outbox ticket rolls back the receipt and physical mapping', async () => {
  for (const missing of ['linked','ready'] as const) {
    const f = script(bind({ kind: 'add', attempt }));
    f.control[missing] = false;
    await assert.rejects(f.scoped.take(f.host, visitor, async () => visitor, attempt, wrap), /Scoped plugin/);
    assert.ok(f.log.some(sql => sql.startsWith('INSERT INTO notice_dispatch')));
    for (const table of ['live.attempts','plugin_ops.records','plugin_ops.journal','job_trial.jobs','notice_dispatch'])
      assert.equal(f.tx.all(table).length, 0);
  }
});

test('a different transaction after the scoped insert invalidates the entire attempt', async () => {
  const original = bind({ kind: 'add', attempt });
  const f = script({ ...original, async rows(db, plan) {
    const result = await original.rows(db, plan);
    f.control.writer = '458';
    return result;
  } });
  await assert.rejects(f.scoped.take(f.host, visitor, async () => visitor, attempt, wrap), /Scoped plugin/);
  assert.equal(f.tx.all('live.attempts').length, 0);
  assert.equal(f.tx.all('plugin_ops.records').length, 0);
});

test('verify rejects a changed transaction or lost login inside the fence itself', async () => {
  for (const expected of ['457', undefined]) {
    for (const change of ['writer', 'login']) {
      const original = bind({ kind: 'add', attempt });
      const f = script(original);
      let fenced = false;
      const lease = bindOperation({ ...original, async fence(db) {
        await original.fence(db);
        fenced = true;
        if (change === 'writer') f.control.writer = '458';
        else f.control.login = false;
      } }, adapter.binding, layout);
      await assert.rejects(f.host.inTurn(db => lease.verify(db, '456')), /Scoped plugin/);
      assert.equal(fenced, false);
      await assert.rejects(f.host.inTurn(db => lease.verify(db, expected)), /Scoped plugin/);
      assert.equal(fenced, true);
    }
  }
});
