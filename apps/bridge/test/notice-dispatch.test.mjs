import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { decide, request } from '../../../internal/plugin/providers.mts';
import { mockProvider, provider, submission } from '../../../tools/email-check/fixtures.mjs';
import { withNotice } from '../src/notices.ts';
import { admitDispatch, dispatch, reserveMockIn } from '../src/notice-dispatch.ts';

const accepted = { status: 200, body: { id: '11111111-aaaa-4222-8000-000000000000' } };
const rate = { status: 429, body: { name: 'rate_limit_exceeded' }, retryAfter: '7' };
const source = { site: 'example', stage: 'test', database: '22222222-aaaa-4222-8000-000000000000', epoch: 1 };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'notice-worker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'worker.db');
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('../recovery/dispatch.sql', import.meta.url), 'utf8'));
  db.close();

  // Each statement returns only after closing its own connection. Model pg bigint strings.
  const one = async (sql, args) => {
    const conn = new DatabaseSync(path);
    try {
      const row = conn.prepare(sql).get(Object.fromEntries(args.map((v, i) => ['$' + (i + 1), v])));
      if (row) for (const key of ['created', 'updated', 'due', 'lease']) row[key] = String(row[key]);
      return row;
    } finally { conn.close(); }
  };
  const data = submission('Q');
  const { event, registry, input } = data;
  const { decision } = decide(registry, event, true, input, 'new');
  const selected = request(registry, event, true, decision);
  const outbox = { source, event, decision, created: 100, payload: data.render(selected) };
  const approval = { source, registry, external: true, sender: 'sender@example.invalid',
    office: 'desk@example.invalid', files: new Map(provider) };
  const calls = [], referrals = [];
  const f = { path, one, evidence: () => ({ outbox, approval }), outbox, approval, calls, referrals, now: 100, response: () => accepted };
  const host = {
    source, clock: () => f.now, adapter: mockProvider, read: async () => f.evidence(),
    // Synchronous critical section with a write reservation on the ticket database.
    async handoff(job, initiate) {
      const conn = new DatabaseSync(path);
      try {
        conn.exec('BEGIN IMMEDIATE');
        const locked = conn.prepare('SELECT * FROM notice_dispatch WHERE job=?').get(job);
        if (locked) initiate(locked, f.evidence());
        conn.exec('COMMIT');
      } finally { conn.close(); }
    },
    resolve: async ref => {
      referrals.push(ref);
      return async payload => { calls.push(payload); return f.response(); };
    },
  };
  return Object.assign(f, { host, run: () => dispatch(one, event.job, host),
    admit: () => admitDispatch(one, outbox), row: () => one('SELECT * FROM notice_dispatch WHERE job=$1', [event.job]) });
}

test('a neutral job has one committed winner across concurrent calls, no raw credential and no duplicate', async t => {
  const f = fixture(t);
  assert.equal(await f.run(), 'absent');
  assert.equal(await f.admit(), true);
  const results = await Promise.all(Array.from({ length: 12 }, f.run));
  assert.equal(results.filter(r => r === 'accepted').length, 1);
  assert.equal(await f.run(), 'accepted');
  assert.deepEqual(f.calls, [f.outbox.payload]);
  const { job } = f.outbox.event;
  assert.deepEqual(f.referrals, [{ ...source, job, generation: 1, provider: mockProvider.pin,
    secret: 'mail-key', method: 'POST', url: 'https://api.resend.com/emails' }]);
  assert.equal(JSON.parse(f.calls[0]).headers['Idempotency-Key'], 'wiblet/test/' + job);
  assert.doesNotMatch(JSON.stringify(await f.row()), /example.invalid|mail-key|api.resend/);
  await assert.rejects(f.admit(), /UNIQUE/);
});

test('suppressed events never gain tickets and a different stage cannot touch the original', async t => {
  const f = fixture(t);
  for (const status of ['off', 'unavailable']) {
    assert.equal(await admitDispatch(f.one, { ...f.outbox, decision: { ...f.outbox.decision, status } }), false);
    assert.equal(await f.run(), 'absent');
  }
  assert.equal(await f.row(), undefined);
  const other = fixture(t);
  await other.admit();
  for (const change of [{ site: 'other' }, { stage: 'production' }, { epoch: 2 }, { database: 'other' }])
    assert.equal(await dispatch(other.one, other.outbox.event.job, { ...other.host, source: { ...source, ...change } }), 'absent');
  assert.equal(other.calls.length, 0);
  assert.equal((await other.row()).revision, 1);
});

test('fresh authority after resolution blocks changes and never reroutes old work', async t => {
  for (const change of [
    f => { f.approval.external = false; },
    f => { f.approval.source = { ...source, stage: 'production' }; },
    f => { f.approval.registry.ownerGrants = []; },
    f => { f.approval.registry.ownerGrants[0].template = 'different'; },
    f => { f.approval.registry.ownerGrants[0].secret = 'other'; },
    f => { f.approval.registry.registrations[1].enabled = false; },
    f => { f.approval.registry = submission('Q', 'test', true, 2).registry; },
    f => { f.approval.office = 'changed@example.invalid'; },
    f => { f.approval.sender = 'changed@example.invalid'; },
    f => { f.approval.files.set('plugin.json', Buffer.from(provider.get('plugin.json') + ' ')); },
    f => { f.host.adapter = { ...mockProvider, pin: { ...mockProvider.pin, id: 'other' } }; },
    f => { f.outbox.payload += ' '; },
    f => { f.outbox.decision = { ...f.outbox.decision, notice: { ...f.outbox.decision.notice, to: 'other' } }; },
  ]) {
    const f = fixture(t);
    await f.admit();
    const resolve = f.host.resolve;
    f.host.resolve = async ref => { change(f); return resolve(ref); };
    assert.equal(await f.run(), 'held');
    assert.equal(await f.run(), 'held');
    assert.equal(f.calls.length, 0);
  }
});

test('lost claim can be fenced before sending, late resolver cannot act', async t => {
  const f = fixture(t);
  await f.admit();
  const arrived = Promise.withResolvers(), release = Promise.withResolvers();
  const resolve = f.host.resolve;
  f.host.resolve = async ref => { arrived.resolve(); await release.promise; return resolve(ref); };
  const late = f.run();
  await arrived.promise;
  assert.equal(await f.run(), 'pending');
  f.now += 30000;
  f.host.resolve = resolve;
  assert.equal(await f.run(), 'accepted');
  release.resolve();
  assert.equal(await late, 'stale');
  assert.equal(f.calls.length, 1);
});

test('expired sending lease holds Unknown across a late acceptance and subsequent replays', async t => {
  const f = fixture(t);
  await f.admit();
  const arrived = Promise.withResolvers(), release = Promise.withResolvers();
  f.response = () => { arrived.resolve(); return release.promise; };
  const pending = f.run();
  await arrived.promise;
  f.now += 30000;
  assert.equal(await f.run(), 'unknown');
  release.resolve(accepted);
  assert.equal(await pending, 'stale');
  assert.equal(await f.run(), 'unknown');
  assert.equal(f.calls.length, 1);
});

test('rate delay uses identical bytes and key, with at most three attempts', async t => {
  const f = fixture(t);
  await f.admit();
  f.response = () => rate;
  assert.equal(await f.run(), 'ready');
  f.now += 6999;
  assert.equal(await f.run(), 'waiting');
  f.now++;
  assert.equal(await f.run(), 'ready');
  f.now += 7000;
  assert.equal(await f.run(), 'exhausted');
  assert.equal(await f.run(), 'exhausted');
  assert.deepEqual(f.calls, Array(3).fill(f.outbox.payload));
});

test('reject missing credential, lost reservation acknowledgement and ambiguous responses', async t => {
  const missing = fixture(t);
  await missing.admit();
  missing.host.resolve = async () => undefined;
  assert.equal(await missing.run(), 'held');
  assert.equal(missing.calls.length, 0);
  const lost = fixture(t);
  await lost.admit();
  await assert.rejects(dispatch(async (sql, params) => {
    const row = await lost.one(sql, params);
    if (row.state === 'sending') throw Error('lost acknowledgement');
    return row;
  }, lost.outbox.event.job, lost.host), /lost acknowledgement/);
  lost.now += 30000;
  assert.equal(await lost.run(), 'unknown');
  assert.equal(lost.calls.length, 0);
  for (const [response, status] of [
    [() => { throw Error('timeout'); }, 'unknown'],
    [() => ({ status: 503 }), 'unknown'],
    [() => ({ status: 409, body: { name: 'invalid_idempotent_request' } }), 'conflict'],
    [() => ({ status: 403 }), 'failed'],
  ]) {
    const f = fixture(t);
    await f.admit();
    f.response = response;
    assert.equal(await f.run(), status);
    assert.equal(await f.run(), status);
    assert.equal(f.calls.length, 1);
  }
});

test('clock rollback and 24-hour expiry forbid replay after an explicit rate refusal', async t => {
  for (const next of [99, 100 + 86400000]) {
    const f = fixture(t);
    await f.admit();
    f.response = () => rate;
    assert.equal(await f.run(), 'ready');
    f.now = next;
    assert.equal(await f.run(), 'unknown');
    assert.equal(f.calls.length, 1);
  }
});

test('pause after the sending reservation rechecks the exact approval and the lease', async t => {
  for (const expiry of [false, true]) {
    const f = fixture(t);
    await f.admit();
    const one = async (sql, args) => {
      const row = await f.one(sql, args);
      if (row.state === 'sending') {
        if (expiry) f.now += 30000;
        else f.approval.external = false;
      }
      return row;
    };
    assert.equal(await dispatch(one, f.outbox.event.job, f.host), expiry ? 'unknown' : 'held');
    assert.equal(f.calls.length, 0);
  }
});

test('a repaired grant cannot resurrect a held ticket, even after rate limiting', async t => {
  const f = fixture(t);
  await f.admit();
  f.response = () => rate;
  assert.equal(await f.run(), 'ready');
  f.now += 7000;
  f.approval.external = false;
  assert.equal(await f.run(), 'held');
  f.approval.external = true;
  assert.equal(await f.run(), 'held');
  assert.equal(f.calls.length, 1);
});

test('an observed rollback fences a paused authority read even after the clock recovers', async t => {
  const f = fixture(t);
  await f.admit();
  const arrived = Promise.withResolvers(), release = Promise.withResolvers();
  const read = f.host.read;
  f.host.read = async job => {
    if (f.referrals.length) { arrived.resolve(); await release.promise; }
    return read(job);
  };
  const paused = f.run();
  await arrived.promise;
  f.now = 99;
  assert.equal(await f.run(), 'unknown');
  f.now = 101;
  release.resolve();
  assert.equal(await paused, 'stale');
  assert.equal(await f.run(), 'unknown');
  assert.equal(f.calls.length, 0);
});

test('authority failures after lease expiry are Unknown on either read and during resolution', async t => {
  for (const where of ['first', 'last', 'resolver']) {
    const f = fixture(t);
    await f.admit();
    const read = f.host.read;
    const fail = async () => { f.now += 30000; throw Error('expired'); };
    if (where === 'resolver') f.host.resolve = fail;
    else f.host.read = job => (f.referrals.length ? 'last' : 'first') === where ? fail() : read(job);
    assert.equal(await f.run(), 'unknown');
    assert.equal(f.calls.length, 0);
  }
});

test('only a fresh queued admission reserves in the winning transaction', async t => {
  for (const mode of ['off', 'unavailable', 'abort', 'commit']) {
    const f = fixture(t);
    const model = submission('Q');
    const db = new DatabaseSync(f.path);
    let marker, job, stored = false;
    // Script only the existing PostgreSQL policy and outbox calls. Execute the ticket SQL verbatim.
    const client = { async query(sql, args) {
      if (sql.startsWith('SELECT p.generation')) return { rows: [{ generation: 1, external: mode !== 'off' }] };
      assert.ok(stored);
      if (sql.startsWith('SELECT restored_from')) return { rowCount: 1, rows: [{ restored_from: null }] };
      if (sql.startsWith('INSERT INTO job_trial.jobs')) { job = args; return { rowCount: 1 }; }
      if (sql.startsWith('INSERT INTO notice_trial.decisions')) { marker = args; return { rowCount: 1 }; }
      assert.match(sql, /^INSERT INTO notice_dispatch/);
      assert.equal(marker[1], 'queued');
      assert.equal(job[0], marker[2]);
      return { rows: [db.prepare(sql).get(Object.fromEntries(args.map((v, i) => ['$' + (i + 1), v])))] };
    } };
    const wrapped = withNotice({ run: async c => { assert.equal(c, client); stored = true; } }, {
      ...source, name: source.database, consumer: model.event.consumer, registry: model.registry,
      render: mode === 'unavailable' ? () => undefined : model.render, reserve: reserveMockIn,
    });
    try {
      db.exec('BEGIN');
      await wrapped.run(client, {}, { receipt: 'Q', at: new Date(100).toISOString(), rush: false });
      assert.equal(await f.one('SELECT * FROM notice_dispatch', []), undefined);
      db.exec(mode === 'abort' ? 'ROLLBACK' : 'COMMIT');
    } finally { db.close(); }
    assert.ok(stored);
    if (mode !== 'commit') {
      assert.equal(marker[1], mode === 'abort' ? 'queued' : mode);
      assert.equal(await f.one('SELECT * FROM notice_dispatch', []), undefined);
      assert.equal(f.calls.length, 0);
      continue;
    }
    const [key, , payload, created] = job;
    const outbox = { source, event: { ...model.event, job: key }, decision: marker[3], created, payload };
    f.evidence = () => ({ outbox, approval: f.approval });
    assert.equal(await dispatch(f.one, key, f.host), 'accepted');
    assert.deepEqual(f.calls, [payload]);
  }
});

test('restart reconciles a lost claim or acceptance write from the durable ticket only', async t => {
  for (const [target, committed, persisted, calls, final] of [
    ['claimed', true, 'claimed', 0, 'accepted'],
    ['accepted', false, 'sending', 1, 'unknown'],
    ['accepted', true, 'accepted', 1, 'accepted'],
  ]) {
    const f = fixture(t);
    await f.admit();
    const interrupt = async (sql, args) => {
      if (!sql.startsWith('UPDATE') || args[0] !== target) return f.one(sql, args);
      if (committed) await f.one(sql, args);
      throw Error('worker interrupted');
    };
    await assert.rejects(dispatch(interrupt, f.outbox.event.job, f.host), /worker interrupted/);
    assert.equal((await f.row()).state, persisted);
    assert.equal(f.calls.length, calls);
    f.now += 29999;
    assert.equal(await f.run(), persisted === 'accepted' ? 'accepted' : 'pending');
    assert.equal(f.calls.length, calls);
    f.now++;
    assert.equal(await f.run(), final);
    const settled = await f.row();
    assert.equal(settled.state, final);
    assert.equal(settled.attempts, 1);
    f.now += 86400000;
    assert.equal(await f.run(), final);
    assert.deepEqual(await f.row(), settled);
    assert.deepEqual(f.calls, [f.outbox.payload]);
  }
});

test('revocation after the final reservation wins before handoff and cannot be undone by re-enabling', async t => {
  for (const change of ['external', 'generation', 'lease', 'unknown']) {
    const f = fixture(t);
    await f.admit();
    let writes = 0;
    const one = async (sql, args) => {
      const row = await f.one(sql, args);
      if (sql.startsWith('UPDATE') && args[0] === 'sending' && ++writes === 2) {
        if (change === 'external') f.approval.external = false;
        if (change === 'generation') f.approval.registry = submission('Q', 'test', true, 2).registry;
        if (change === 'lease') f.now += 30000;
        if (change === 'unknown') {
          f.now--;
          assert.equal(await f.run(), 'unknown');
          f.now++;
        }
      }
      return row;
    };
    const result = await dispatch(one, f.outbox.event.job, f.host);
    assert.equal(result, change === 'unknown' ? 'stale' : change === 'lease' ? 'unknown' : 'held');
    f.approval.external = true;
    f.approval.registry = submission('Q').registry;
    assert.equal(await f.run(), ['lease', 'unknown'].includes(change) ? 'unknown' : 'held');
    assert.equal(f.calls.length, 0);
  }
});

test('handoff is one-shot, closes on return and treats an uncertain commit as Unknown', async t => {
  for (const mode of ['refuse', 'lost', 'accepted']) {
    const f = fixture(t);
    await f.admit();
    const gate = f.host.handoff;
    let late;
    f.host.handoff = async (job, initiate) => {
      await gate(job, (row, fresh) => {
        late = () => initiate(row, fresh);
        if (mode === 'refuse') return;
        assert.equal(late(), true);
        assert.equal(late(), false);
        f.approval.external = false;
      });
      if (mode === 'lost') throw Error('uncertain gate commit');
    };
    const expected = mode === 'refuse' ? 'held' : mode === 'lost' ? 'unknown' : 'accepted';
    assert.equal(await f.run(), expected);
    assert.equal(late(), false);
    assert.equal(await f.run(), expected);
    assert.equal(f.calls.length, mode === 'refuse' ? 0 : 1);
  }
});

test('rollback or clock failure inside the locked handoff remains Unknown after time recovers', async t => {
  for (const reading of [150, 99, undefined]) {
    const f = fixture(t);
    await f.admit();
    const times = [100, 100, 100, 200, reading, 201];
    f.host.clock = () => {
      const now = times.shift();
      if (now === undefined) throw Error('clock unavailable');
      return now;
    };
    assert.equal(await f.run(), 'unknown');
    f.host.clock = () => 202;
    assert.equal(await f.run(), 'unknown');
    assert.equal(f.calls.length, 0);
  }
});
