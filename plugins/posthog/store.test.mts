import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { declaration } from './reference.mts';
import { store, sqliteWriter, sourceOnly, type Acceptance } from '../../tools/analytics-fixture/store.mts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const scope = { installation: id(1), site: id(2), instance: id(3), stage: 'test' } as const;
const page = { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) };
const forms = { publisher: 'wiblet-works', id: 'forms', version: '1.0.4', contract: 1,
  digest: 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd' } as const;
const revision = 'a'.repeat(64);
const fact: Acceptance = { ...scope, event: id(8), record: 'record', revision: 'one',
  kind: 'forms.submission.accepted', major: 1, consumer: forms };
const inspect = { operation: 'inspect' } as const;
const enable = { operation: 'configure', change: { mode: 'capture', expected: 1 } } as const;
const rights = ['inspect', 'plan', 'configure'] as const;
function setup(t: TestContext, clock = () => 1) {
  const dir = mkdtempSync(join(tmpdir(), 'analytics-stage-'));
  const file = join(dir, 'test.db');
  let db = new DatabaseSync(file);
  const mount = () => store(db, declaration, scope, page, forms, revision, clock);
  const stage = mount();
  const actor = stage.grant(id(9), rights, 100);
  const service = stage.grant(id(10), ['collect'], 100);
  const epoch = stage.consent();
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return { stage, actor, service, epoch, file, get db() { return db; },
    reopen() { db.close(); db = new DatabaseSync(file); return mount(); } };
}

test('persist exact source identity, scope, history and grants across reopen', t => {
  const h = setup(t);
  const { stage, actor, service, epoch } = h;
  const c = stage.session(actor);
  assert.equal(stage.deliver(stage.navigation(id(11), epoch, service), service), 'off');
  assert.equal(c.api(enable).status, 'ok');
  let writes = 0;
  const writer = { record(input: Acceptance) {
    assert.equal(h.db.isTransaction, true);
    assert.deepEqual(input, fact);
    return { ref: id(12), fresh: ++writes === 1 };
  } };
  const ref = stage.acceptance(writer, Object.assign({}, fact, { body: 'private' }), epoch, service);
  assert.equal(stage.deliver(ref, service), 'captured');
  const next = h.reopen();
  assert.equal(next.deliver(next.acceptance(writer, fact, epoch, service), service), 'duplicate');
  assert.equal(next.deliver(next.navigation(id(11), epoch, service), service), 'off');
  assert.throws(() => next.acceptance({ record: () => ({ ref, fresh: false }) }, { ...fact, revision: 'two' }, epoch, service));
  assert.throws(() => next.acceptance({ record: () => ({ ref: id(99), fresh: false }) }, fact, epoch, service));
  assert.throws(() => next.acceptance(writer, { ...fact, consumer: { ...forms, digest: revision } }, epoch, service));
  assert.throws(() => next.acceptance(writer, { ...fact, stage: 'dev' }, epoch, service));
  for (const other of [{ stage: 'dev' as const }, { instance: id(15) }, { site: id(90) }]) {
    assert.throws(() => store(h.db, declaration, { ...scope, ...other }, page, forms, revision));
  }
  assert.throws(() => store(h.db, declaration, scope, page, forms, 'b'.repeat(64)));
  const resumed = next.session(actor);
  const snapshot = resumed.api(inspect);
  assert.equal(snapshot.status, 'ok');
  assert.equal(snapshot.data.captures.length, 1);
  assert.equal(snapshot.data.captures[0]?.name, 'conversion');
  assert.deepEqual(snapshot.data.changes, [enable.change]);
  assert.deepEqual(resumed.admin(inspect).result, snapshot);
  assert.deepEqual(JSON.parse(resumed.cli(JSON.stringify(inspect))), snapshot);
  const call = (op: string, args: unknown) => JSON.parse(resumed.mcp(JSON.stringify({ jsonrpc: '2.0', id: 1,
    method: 'tools/call', params: { name: 'plugin_posthog_' + op + '_v1', arguments: args } }))!);
  assert.deepEqual(call('inspect', {}).result.structuredContent, snapshot);
  const pending = next.navigation(id(27), epoch, service);
  assert.equal(call('configure', { mode: 'off', expected: 2 }).result.structuredContent.data.mode, 'off');
  assert.equal(call('configure', { mode: 'capture', expected: 3 }).result.structuredContent.data.mode, 'capture');
  assert.equal(next.deliver(pending, service), 'off');
  next.grant(actor.actor, rights, 100);
  assert.equal(call('inspect', {}).error.code, -32602);
  assert.equal(resumed.api(inspect).status, 'denied');
});

test('rolled back acceptance, withdrawn epoch and replaced collection permission cannot deliver', t => {
  const { db, stage, service, epoch, actor } = setup(t);
  stage.session(actor).api(enable);
  db.exec('CREATE TABLE synthetic_acceptance(id TEXT)');
  assert.throws(() => stage.acceptance({ record() {
    db.exec("INSERT INTO synthetic_acceptance VALUES('one')");
    throw Error('rollback');
  } }, fact, epoch, service));
  assert.equal(db.prepare('SELECT * FROM synthetic_acceptance').get(), undefined);
  const ref = stage.navigation(id(12), epoch, service);
  stage.withdraw(epoch);
  assert.equal(stage.deliver(stage.navigation(id(12), stage.consent(), service), service), 'off');
  assert.equal(stage.deliver(ref, service), 'off');
  const later = stage.navigation(id(13), stage.consent(), service);
  const replacement = stage.grant(service.actor, ['collect'], 100);
  assert.equal(stage.deliver(later, service), 'off');
  assert.equal(stage.deliver(later, replacement), 'off');
  assert.equal(stage.session(replacement).api(inspect).status, 'denied');
  stage.revoke(actor);
  assert.equal(stage.session(actor).api(inspect).status, 'denied');
});

test('expiry inside final authority check rolls back the change and capture', t => {
  let calls = Infinity;
  const h = setup(t, () => --calls > 0 ? 1 : 100);
  const c = h.stage.session(h.actor);
  calls = 9;
  assert.equal(c.api(enable).status, 'denied');
  calls = Infinity;
  assert.equal(c.api(enable).status, 'ok');
  const ref = h.stage.navigation(id(30), h.epoch, h.service);
  calls = 2;
  assert.equal(h.stage.deliver(ref, h.service), 'unavailable');
  assert.equal(h.db.prepare('SELECT captured FROM analytics_sources').get()?.captured, 0);
});

test('other processes serialize delivery, contention and withdrawal', async t => {
  const h = setup(t);
  h.stage.session(h.actor).api(enable);
  const first = h.stage.navigation(id(20), h.epoch, h.service);
  const second = h.stage.navigation(id(21), h.epoch, h.service);
  async function child() {
    const proc = fork(new URL('./worker.mts', import.meta.url), [h.file], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    t.after(() => { if (proc.connected) proc.kill(); });
    assert.deepEqual(await once(proc, 'message'), ['ready', undefined]);
    return async (ref: string) => {
      const reply = once(proc, 'message');
      proc.send({ ref, service: h.service });
      return (await reply)[0];
    };
  }
  const [a, b] = await Promise.all([child(), child()]);
  assert.deepEqual((await Promise.all([a(first), b(first)])).sort(), ['captured', 'duplicate']);
  h.db.exec('BEGIN IMMEDIATE');
  try { assert.equal(await a(second), 'unavailable'); } finally { h.db.exec('ROLLBACK'); }
  h.stage.withdraw(h.epoch);
  assert.equal(await b(second), 'off');
});

test('a receipt committed without the hook cannot acquire later consent or capture on retry', t => {
  const h = setup(t);
  const source = receipts(h);
  h.db.exec('BEGIN IMMEDIATE');
  const original = source.record(fact);
  h.db.exec('COMMIT');
  const stage = h.reopen();
  const writer = sqliteWriter(h.db, source);
  const editor = stage.session(h.actor);
  assert.equal(editor.api(enable).status, 'ok');
  assert.throws(() => stage.acceptance(source as never, fact, stage.consent(), h.service));
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = stage.acceptance(writer, fact, stage.consent(), h.service);
    assert.equal(retry, original);
    assert.equal(stage.deliver(retry, h.service), 'off');
  }
  assert.equal(h.db.prepare('SELECT * FROM analytics_sources').get(), undefined);
  const fresh = { ...fact, event: id(40) };
  const epoch = stage.consent();
  const ref = stage.acceptance(writer, fresh, epoch, h.service);
  stage.withdraw(epoch);
  assert.equal(stage.acceptance(writer, fresh, stage.consent(), h.service), ref);
  assert.equal(stage.deliver(ref, h.service), 'off');
  assert.equal(h.db.prepare('SELECT epoch FROM analytics_sources WHERE ref=?').get(ref)?.epoch, epoch);
  const suppressed = { ...fact, event: id(41) };
  const off = stage.acceptance(writer, suppressed, epoch, h.service);
  assert.equal(stage.acceptance(writer, suppressed, stage.consent(), h.service), off);
  assert.equal(stage.deliver(off, h.service), 'off');
  const ok = { ...fact, event: id(42) };
  const accepted = stage.acceptance(writer, ok, stage.consent(), h.service);
  assert.equal(stage.deliver(accepted, h.service), 'captured');
  assert.equal(stage.deliver(stage.acceptance(writer, ok, stage.consent(), h.service), h.service), 'duplicate');
  const result = editor.api(inspect);
  assert.equal(result.status, 'ok');
  assert.equal(result.data.captures.length, 1);
});

function receipts(h: { db: DatabaseSync }) {
  h.db.exec('CREATE TABLE IF NOT EXISTS source_facts(source_key TEXT PRIMARY KEY, ref TEXT UNIQUE, identity TEXT) STRICT');
  const source = { record(f: Acceptance) {
    const key = JSON.stringify([f.installation, f.site, f.stage, f.instance, f.event]);
    const identity = JSON.stringify([f.record, f.revision]);
    h.db.prepare('INSERT INTO source_facts VALUES(?,?,?) ON CONFLICT(source_key) DO NOTHING')
      .run(key, f.event, identity);
    const row = h.db.prepare('SELECT ref FROM source_facts WHERE source_key=? AND identity=?').get(key, identity);
    if (!row) throw Error('conflict');
    return String(row.ref);
  } };
  return source;
}

function intake(h: ReturnType<typeof setup>, event: string, epoch = h.epoch, service = h.service) {
  const writer = sqliteWriter(h.db, receipts(h));
  h.db.exec('BEGIN IMMEDIATE');
  try {
    const result = h.stage.intake(writer, { ...fact, event }, epoch, service);
    h.db.exec('COMMIT');
    return result;
  } catch (error) {
    if (h.db.isTransaction) h.db.exec('ROLLBACK');
    throw error;
  }
}

test('source-owned intake preserves the receipt when optional queue storage fails, with no later backfill', t => {
  const h = setup(t);
  const { stage, actor, service, epoch, db } = h;
  assert.throws(() => stage.intake(sqliteWriter(db, receipts(h)), fact, epoch, service));
  assert.equal(intake(h, id(50)).queue, 'off');
  stage.session(actor).api(enable);
  db.exec("CREATE TEMP TRIGGER fail_queue AFTER INSERT ON analytics_sources BEGIN SELECT RAISE(ABORT, 'offline'); END");
  assert.deepEqual(intake(h, id(51)), { ref: id(51), queue: 'unavailable' });
  assert.equal(db.prepare('SELECT count(*) AS n FROM source_facts').get()?.n, 2);
  assert.equal(db.prepare('SELECT * FROM analytics_sources WHERE ref=?').get(id(51)), undefined);
  db.exec('DROP TRIGGER fail_queue');
  assert.equal(intake(h, id(51), stage.consent()).queue, 'replay');
  assert.equal(intake(h, id(50), stage.consent()).queue, 'replay');
  assert.equal(stage.next(service), 'idle');
  assert.equal(stage.deliver(id(51), service), 'off');
  db.exec('BEGIN IMMEDIATE');
  assert.equal(stage.intake(sqliteWriter(db, receipts(h)), fact, epoch, service).queue, 'queued');
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT count(*) AS n FROM source_facts').get()?.n, 2);
  assert.equal(stage.next(service), 'idle');
});

test('queue recovery skips retired consent, grants and generations and returns only authorised projections', t => {
  const h = setup(t);
  const { stage, actor, service } = h;
  const editor = stage.session(actor);
  editor.api(enable);
  assert.equal(intake(h, id(60)).queue, 'queued');
  const replacement = stage.grant(service.actor, ['collect'], 100);
  assert.equal(stage.next(service), 'off');
  assert.equal(intake(h, id(61), h.epoch, replacement).queue, 'queued');
  editor.api({ operation: 'configure', change: { expected: 2, mode: 'off' } });
  editor.api({ operation: 'configure', change: { expected: 3, mode: 'capture' } });
  const expired = stage.consent();
  assert.equal(intake(h, id(62), expired, replacement).queue, 'queued');
  stage.withdraw(expired);
  assert.equal(intake(h, id(62), h.epoch, replacement).queue, 'replay');
  assert.equal(intake(h, id(63), h.epoch, replacement).queue, 'queued');
  assert.equal(stage.next(replacement), 'captured');
  assert.equal(stage.next(replacement), 'idle');
  const reader = stage.session(stage.grant(id(64), ['inspect'], 100));
  const view = reader.admin(inspect);
  assert.deepEqual(view.model?.metrics, { pageviews: 0, conversions: 1, asOf: 1 });
  assert.deepEqual(view.model?.controls, []);
  const list = JSON.parse(reader.mcp(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))!);
  assert.deepEqual(list.result.tools.map((tool: { name: string }) => tool.name), ['plugin_posthog_inspect_v1']);
  const query = () => JSON.parse(reader.mcp(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'plugin_posthog_inspect_v1', arguments: {} } }))!);
  assert.deepEqual(query().result.structuredContent, view.result);
  assert.equal(view.result.status, 'ok');
  assert.deepEqual(view.result.data.captures, [{ ...scope, ...page, name: 'conversion', major: 1, event: id(63) }]);
  assert.ok(!JSON.stringify(query()).includes(h.epoch));
  assert.ok(!JSON.stringify(query()).includes(replacement.grant));
  stage.grant(id(64), ['inspect'], 100);
  assert.equal(query().error.code, -32602);
  assert.equal(reader.admin(inspect).model, null);
});

test('worker interruption before commit and after commit loses neither a receipt nor deduplication', async t => {
  const h = setup(t);
  h.stage.session(h.actor).api(enable);
  const event = id(70);
  assert.equal(intake(h, event).queue, 'queued');
  async function interrupt(stop: string, code: number) {
    const proc = fork(new URL('./worker.mts', import.meta.url), [h.file], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    t.after(() => { if (proc.connected) proc.kill(); });
    const exit = once(proc, 'exit');
    assert.deepEqual(await once(proc, 'message'), ['ready', undefined]);
    proc.send({ service: h.service, stop });
    assert.deepEqual(await exit, [code, null]);
  }
  await interrupt('uncommitted', 77);
  h.stage = h.reopen();
  assert.equal(h.db.prepare('SELECT captured FROM analytics_sources WHERE ref=?').get(event)?.captured, 0);
  assert.equal(intake(h, event).queue, 'replay');
  await interrupt('committed', 78);
  h.stage = h.reopen();
  assert.equal(h.stage.next(h.service), 'idle');
  assert.equal(h.stage.deliver(event, h.service), 'duplicate');
  assert.equal(h.db.prepare('SELECT count(*) AS n FROM source_facts').get()?.n, 1);
  const result = h.stage.session(h.actor).api(inspect);
  assert.equal(result.status, 'ok');
  assert.equal(result.data.captures.length, 1);
});

test('owner-reviewed selection constrains discovery, query and changes through the final transaction check', t => {
  const { stage, db, actor } = setup(t);
  const descriptors = Object.values(declaration.operations).map(({ id, major }, i) => ({
    id, major, owner: 'wiblet-works/posthog', revision, fingerprint: String(i).repeat(64),
  }));
  const approved = { grantId: id(80), descriptors };
  let active = approved;
  let duringCommit = false;
  const c = stage.registeredSession(actor, approved, context => {
    assert.ok(db.isTransaction);
    assert.deepEqual(context, { ...scope, ...page, actor: actor.actor, now: 1 });
    if (duringCommit && db.prepare('SELECT generation FROM analytics_changes').get()) return null;
    return active;
  });
  const list = () => JSON.parse(c.mcp(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))!).result.tools;
  assert.equal(list().length, 3);
  const read = { ...approved, descriptors: descriptors.slice(0, 1) };
  active = read;
  assert.deepEqual(list(), []);
  const reader = stage.registeredSession(actor, read, () => active);
  assert.deepEqual(reader.admin(inspect).model?.controls, []);
  assert.equal(reader.api(enable).status, 'denied');
  active = { ...approved, grantId: id(81) };
  assert.equal(c.api(inspect).status, 'denied');
  active = { ...approved, descriptors: descriptors.map(d => ({ ...d, fingerprint: 'f'.repeat(64) })) };
  assert.deepEqual(list(), []);
  active = approved;
  duringCommit = true;
  assert.equal(c.api(enable).status, 'denied');
  assert.equal(db.prepare('SELECT generation FROM analytics_changes').get(), undefined);
  duringCommit = false;
  let checks = 0;
  const transient = stage.registeredSession(actor, approved, () => ++checks === 6 ? null : approved);
  assert.equal(transient.api(enable).status, 'denied');
  assert.equal(db.prepare('SELECT generation FROM analytics_changes').get(), undefined);
  assert.equal(c.api(enable).status, 'ok');
  stage.revoke(actor);
  assert.equal(c.admin(inspect).model, null);
});

test('valid Forms intake survives stale analytics pins and missing bindings without later capture', t => {
  const h = setup(t);
  const { db, stage, actor, epoch, service } = h;
  stage.session(actor).api(enable);
  const source = receipts(h);
  const seen: Acceptance[] = [];
  const writer = sqliteWriter(db, { record(f) { seen.push(f); return source.record(f); } });
  function commit(input: Acceptance, withCollector = true) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = withCollector ? stage.intake(writer, input, epoch, service) : stage.intake(writer, input);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  const current = { ...fact, consumer: { ...forms, version: '1.1.0', digest: 'c'.repeat(64) } };
  assert.deepEqual(commit(Object.assign({}, current, { body: 'private' })), { ref: current.event, queue: 'off' });
  assert.deepEqual(seen, [current]);
  assert.equal(commit(current).queue, 'replay');
  assert.throws(() => commit({ ...current, revision: 'conflict' }), /conflict/);
  const absent = { ...fact, event: id(81) };
  assert.equal(commit(absent, false).queue, 'off');
  assert.equal(commit(absent).queue, 'replay');
  const binding = db.prepare('SELECT binding FROM analytics_target').get()!.binding;
  assert.ok(typeof binding === 'string');
  db.exec('DELETE FROM analytics_target');
  const missing = { ...fact, event: id(82) };
  assert.equal(commit(missing).queue, 'off');
  db.prepare('INSERT INTO analytics_target VALUES(1,?)').run(binding);
  assert.equal(commit(missing).queue, 'replay');
  const otherFormat = { ...fact, event: 'accepted_123' };
  assert.equal(commit(otherFormat).queue, 'off');
  assert.equal(db.prepare('SELECT count(*) AS n FROM source_facts').get()?.n, 4);
  assert.equal(db.prepare('SELECT * FROM analytics_sources').get(), undefined);
  assert.equal(stage.next(service), 'idle');
  const before = seen.length;
  for (const bad of [{ stage: 'dev' }, { event: 'invalid?' }, { kind: 'page.served' }, { major: 2 },
    { consumer: { ...forms, digest: 'invalid' } }, { consumer: { ...forms, version: 'invalid' } }]) {
    assert.throws(() => commit({ ...fact, ...bad } as Acceptance), /Invalid Forms source/);
  }
  assert.equal(seen.length, before);
  assert.equal(commit({ ...fact, event: id(83) }).queue, 'queued');
  assert.equal(stage.next(service), 'captured');
  assert.equal(stage.next(service), 'idle');
});

test('source-only receipt before installation stays outside analytics after registration', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = sqliteWriter(db, receipts({ db }));
  db.exec('BEGIN IMMEDIATE');
  const original = sourceOnly(db, scope, writer, fact);
  db.exec('COMMIT');
  assert.equal(original.queue, 'off');
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'analytics_%'").get(), undefined);
  const stage = store(db, declaration, scope, page, forms, revision, () => 1);
  stage.session(stage.grant(id(90), rights, 100)).api(enable);
  const service = stage.grant(id(91), ['collect'], 100);
  const epoch = stage.consent();
  db.exec('BEGIN IMMEDIATE');
  const retry = stage.intake(writer, fact, epoch, service);
  db.exec('COMMIT');
  assert.deepEqual(retry, { ref: original.ref, queue: 'replay' });
  assert.equal(stage.deliver(original.ref, service), 'off');
  assert.equal(db.prepare('SELECT * FROM analytics_sources').get(), undefined);
});

test('public visit decisions survive withdrawal, unstable consent and restart without backfill', t => {
  const h = setup(t);
  const { stage, actor, service, epoch } = h;
  assert.equal(stage.session(actor).api(enable).status, 'ok');
  let reads = 0;
  assert.equal(stage.servedOnce(id(31), service, () => ++reads === 1 ? epoch : null), 'off');
  assert.equal(stage.servedOnce(id(32), service, () => { throw Error('No consent record'); }), 'off');
  assert.equal(stage.servedOnce(id(33), service, () => epoch), 'queued');
  stage.withdraw(epoch);
  const fresh = stage.consent();
  assert.equal(stage.servedOnce(id(34), service, () => fresh), 'queued');
  const reopened = h.reopen();
  let lookups = 0;
  for (const n of [31, 32, 33, 34]) {
    assert.equal(reopened.servedOnce(id(n), service, () => { lookups++; return fresh; }), 'replay');
  }
  assert.equal(lookups, 0);
  assert.equal(reopened.next(service, () => true, (event, period, kind) =>
    event === id(34) && period === fresh && kind === 'pageview'), 'captured');
  assert.equal(reopened.next(service), 'idle');
  const result = h.reopen().session(actor).api(inspect);
  assert.equal(result.status, 'ok');
  if (result.status === 'ok') assert.deepEqual(result.data.captures, [
    { ...scope, ...page, name: 'pageview', major: 1, event: id(34) },
  ]);
});
