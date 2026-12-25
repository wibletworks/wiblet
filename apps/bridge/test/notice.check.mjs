// One disposable PostgreSQL, no network interface beyond loopback, TCP disabled, no host mounts.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Duplex } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { cases, submission } from '../../../tools/email-check/fixtures.mjs';
import { visits } from '../src/visits.ts';
import { withNotice } from '../src/notices.ts';

const endpoint = process.env.DOCKER_HOST || execFileSync('docker',
  ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
assert.match(endpoint, /^unix:\/\/\//);
const docker = (...args) => execFileSync('docker', ['--host', endpoint, ...args],
  { encoding: 'utf8', timeout: 30000 }).trim();
const sql = file => readFileSync(new URL(file, import.meta.url), 'utf8');

// Carry pg's binary stream over docker exec to the container's Unix socket.
// Both directions stay inside this test. No published port or second image.
function stream(id) {
  const script = `
    use Socket;
    socket(my $db, AF_UNIX, SOCK_STREAM, 0) or die $!;
    connect($db, sockaddr_un('/var/run/postgresql/.s.PGSQL.5432')) or die $!;
    sub copy {
      my ($in, $out) = @_;
      while (my $n = sysread($in, my $bytes, 65536)) {
        my $offset = 0;
        while ($offset < $n) { $offset += syswrite($out, $bytes, $n-$offset, $offset) or die $!; }
      }
    }
    my $child = fork(); die unless defined $child;
    if (!$child) { copy(*STDIN, $db); shutdown($db, 1); exit; }
    copy($db, *STDOUT); kill 'TERM', $child; wait;
  `;
  const child = spawn('docker', ['--host', endpoint, 'exec', '-i', '--user', 'postgres', id, 'perl', '-e', script],
    { stdio: ['pipe', 'pipe', 'inherit'] });
  const socket = Duplex.from({ readable: child.stdout, writable: child.stdin });
  child.on('error', error => socket.destroy(error));
  socket.setNoDelay = () => socket;
  socket.ref = () => child.ref();
  socket.unref = () => child.unref();
  socket.connect = () => queueMicrotask(() => socket.emit('connect'));
  return socket;
}

test('Forms commits its original notification decision with each accepted PostgreSQL receipt', async t => {
  const scope = { site: 'example', stage: 'test', name: randomUUID(), epoch: 1 };
  const id = docker('run', '--detach', '--rm', '--pull=never', '--network=none', '--name', 'notice-check-' + scope.name,
    '--env', 'POSTGRES_PASSWORD=' + randomUUID(), 'postgres:17.11', '-c', 'listen_addresses=');
  assert.match(id, /^[0-9a-f]{64}$/);
  t.after(() => docker('stop', '--timeout', '3', id));
  for (let i = 0; i < 100; i++) {
    try {
      docker('exec', id, 'sh', '-c', 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres');
      break;
    } catch (error) { if (i === 99) throw error; await delay(200); }
  }
  const pool = () => new Pool({ user: 'postgres', database: 'postgres', host: '/var/run/postgresql',
    ssl: false, password: 'unused', stream: () => stream(id), max: 6, connectionTimeoutMillis: 10000,
    options: '-c statement_timeout=8s -c idle_in_transaction_session_timeout=12s' });
  let db = pool();
  async function inTurn(run) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await run(client);
      assert.equal((await client.query('COMMIT')).command, 'COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  const one = async (query, values) => (await db.query(query, values)).rows[0];
  const attempt = letter => ({ form: 'contact', key: letter.repeat(20), digest: 'a'.repeat(64),
    from: null, fields: { message: 'Synthetic question ' + letter } });
  const act = {
    check: () => ({ fine: true }),
    run: (client, { fields }, { receipt }) => client.query(
      'INSERT INTO example_entries(receipt, message) VALUES ($1, $2)', [receipt, fields.message]),
  };
  let generation = 1, renders = 0;
  const setup = async (enabled, ready = true, change = {}, at) => {
    const model = submission('A', scope.stage, ready, ++generation);
    await db.query('UPDATE notice_trial.policy SET external=$1, generation=$2', [enabled, generation]);
    const context = { ...scope, consumer: model.event.consumer, registry: model.registry,
      render(selected) { renders++; return model.render(selected); }, ...change };
    return visits({ acts: { 'forms.send': withNotice(act, context) }, inTurn, secret: 'synthetic-test-only', at,
      policyIn: async () => ({ open: { contact: { to: 'forms.send' } }, age: () => 0, seconds: 30 }) });
  };
  try {
    assert.equal((await one('SHOW listen_addresses')).listen_addresses, '');
    await db.query(sql('../src/live.sql'));
    await db.query('INSERT INTO live.bridge(stage,name) VALUES ($1,$2)', [scope.stage, scope.name]);
    await db.query(sql('../recovery/jobs.sql'));
    await db.query('INSERT INTO job_trial.binding(stage,name,epoch) VALUES ($1,$2,1)', [scope.stage, scope.name]);
    await db.query(sql('../recovery/notices.sql'));
    await db.query("INSERT INTO notice_trial.policy(site,generation) VALUES ('example',1)");
    await db.query('CREATE TABLE example_entries(receipt uuid PRIMARY KEY, message text NOT NULL)');
    const result = receipt => one(`SELECT d.status, d.decision, j.request, j.state FROM notice_trial.decisions d
      JOIN example_entries e USING(receipt) LEFT JOIN job_trial.jobs j ON j.key=d.job WHERE receipt=$1`, [receipt]);
    const count = async () => (await one('SELECT count(*)::integer AS n FROM job_trial.jobs')).n;
    const receipts = new Map();
    for (const row of cases) {
      const api = await setup(row.approvedFor === row.stage, row.ready);
      const before = await count();
      const taken = await api.take(attempt(row.event));
      assert.equal(taken.is, 'received');
      assert.equal(taken.receipt, receipts.get(row.event) ?? taken.receipt);
      receipts.set(row.event, taken.receipt);
      const saved = await result(taken.receipt);
      assert.equal({ off: 'Alerts off', unavailable: 'Alerts unavailable', queued: 'Alert requested' }[saved.status], row.status);
      assert.equal((await count()) - before, Number(row.intent));
      if (saved.status !== 'queued') {
        assert.deepEqual(saved.decision, { event: taken.receipt, status: saved.status });
        assert.equal(saved.request, null);
      } else {
        assert.equal(saved.state, 'waiting');
        const frozen = JSON.parse(saved.request);
        assert.equal(frozen.headers['Idempotency-Key'], 'wiblet/test/' + saved.decision.job);
        assert.ok(!saved.request.includes('Synthetic question'));
      }
      await db.end();
      db = pool();
    }
    assert.equal(renders, 1);
    await assert.rejects(db.query('UPDATE notice_trial.policy SET generation=1'), /must advance/);
    // Force the first six clients past their initial read before anyone can win the unique insert.
    const barrier = Promise.withResolvers();
    const limit = setTimeout(() => barrier.reject(Error('Six concurrent clients did not arrive')), 7000);
    limit.unref();
    let waiting = 0;
    const race = await setup(true, true, {}, async moment => {
      if (moment !== 'before') return;
      if (++waiting === 6) { clearTimeout(limit); barrier.resolve(); }
      await barrier.promise;
    });
    const batch = await Promise.all(Array.from({ length: 12 }, () => race.take(attempt('E'))));
    assert.ok(batch.every(value => value.is === 'received' && value.receipt === batch[0].receipt));
    assert.equal(renders, 2);
    assert.equal(await count(), 2);
    assert.equal((await race.take({ ...attempt('E'), fields: { message: 'Changed' } })).is, 'other');

    const failing = await setup(true, true, {}, moment => { if (moment === 'kept') throw Error('before commit'); });
    await assert.rejects(failing.take(attempt('F')), /before commit/);
    assert.equal(await count(), 2);
    for (const table of ['live.attempts', 'example_entries', 'notice_trial.decisions'])
      assert.equal((await one('SELECT count(*)::integer n FROM ' + table)).n, 5);

    const missing = await setup(true, true, { render: () => undefined });
    const noAddress = await missing.take(attempt('G'));
    assert.equal((await result(noAddress.receipt)).status, 'unavailable');
    const repaired = await setup(true);
    assert.equal((await repaired.take(attempt('G'))).receipt, noAddress.receipt);
    assert.equal(await count(), 2);
    // A formerly approved renderer with a stale generation must not run.
    const stale = await setup(true);
    const broken = await setup(true, true, { render: () => { throw Error('unavailable'); } });
    const beforeStale = renders;
    assert.equal((await result((await stale.take(attempt('H'))).receipt)).status, 'unavailable');
    assert.equal(renders, beforeStale);
    const unavailable = await broken.take(attempt('K'));
    assert.equal((await result(unavailable.receipt)).status, 'unavailable');
    const after = await setup(true, true, {}, moment => { if (moment === 'committed') throw Error('lost reply'); });
    await assert.rejects(after.take(attempt('I')), /lost reply/);
    const disconnected = await setup(false);
    assert.equal((await result((await disconnected.take(attempt('I'))).receipt)).status, 'queued');
    assert.equal(await count(), 3);
    const next = await setup(true);
    assert.equal((await next.take(attempt('K'))).receipt, unavailable.receipt);
    assert.equal(await count(), 3);

    for (const change of [{ epoch: 2 }, { name: randomUUID() }, { site: 'wrong' }, { stage: 'production' }]) {
      const wrong = await setup(true, true, change);
      await assert.rejects(wrong.take(attempt('J')), /scope mismatch/);
    }
    await assert.rejects(db.query("UPDATE notice_trial.decisions SET status='unavailable' WHERE status='off'"), /Immutable/);
    await assert.rejects(db.query('DELETE FROM notice_trial.decisions'), /Immutable/);
    await db.query('DELETE FROM example_entries');
    // Keep the original deduplication key even after removing the enquiry answers.
    await assert.rejects(db.query('DELETE FROM live.attempts WHERE receipt=$1', [receipts.get('A')]),
      error => error.code === '23503');
    const reopened = await setup(true);
    assert.equal((await reopened.take(attempt('A'))).receipt, receipts.get('A'));
    assert.equal(await count(), 3);
    assert.equal((await one('SELECT count(*)::integer n FROM job_trial.intents')).n, 0);
  } finally { await db.end(); }
});
