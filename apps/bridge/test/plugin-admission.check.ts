// No Docker. Use the real visitor and admission drivers with a scripted transaction client.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { admissionFixture, intake } from './plugin-admission-kit.ts';
import { visits } from '../src/visits.ts';
import { fixture } from './plugin-operations-kit.ts';

function transactions() {
  let committed: { sql: string; args: unknown[] }[] = [];
  async function inTurn<T>(body: (db: PoolClient) => Promise<T>) {
    const pending = [...committed];
    const db = {
      async query(sql: string, args: unknown[] = []) {
        const rows = (...data: unknown[]) => ({ rows: data, rowCount: data.length });
        const inserted = (table: string) => pending.findLast(q => q.sql.startsWith('INSERT INTO ' + table))?.args;
        if (sql.startsWith('SELECT receipt, at')) {
          const record = pending.find(q => q.sql.startsWith('INSERT INTO live.attempts') && q.args[1] === args[1]);
          return record ? rows({ receipt: record.args[2], at: new Date(0), seal: record.args[3], sealed_by: record.args[4] }) : rows();
        }
        if (sql.startsWith('SELECT count')) return rows({ count: '0', total: '0' });
        if (sql.startsWith('SELECT receipt FROM live.attempts')) {
          assert.match(sql, /xmin=pg_current_xact_id/);
          assert.equal(inserted('live.attempts')![2], args[2]);
          return rows({ receipt: args[2] });
        }
        if (sql.includes('FOR UPDATE OF r')) return rows({ now_ms: String(Date.now()), high_water: '0' });
        if (sql.startsWith('SELECT proof') || sql.startsWith('SELECT number FROM')) return rows();
        if (sql.startsWith('SELECT p.generation')) return rows({ generation: '7', external: true });
        if (sql.startsWith('SELECT restored_from')) return rows({ restored_from: null });
        if (sql.startsWith('SELECT n.status')) {
          const marker = inserted('notice_trial.decisions')!;
          assert.equal(marker[0], args[0]);
          return rows({ status: marker[1], job: marker[2], generation: (marker[3] as { generation?: number }).generation });
        }
        if (sql.startsWith('INSERT INTO')) pending.push({ sql, args });
        if (sql.startsWith('INSERT INTO live.attempts')) return rows({ at: new Date(0) });
        if (sql.includes('RETURNING _number')) return rows({ _number: '1' });
        return rows({});
      },
    };
    const result = await body(db as unknown as PoolClient);
    committed = pending;
    return result;
  }
  return { inTurn, all: (table: string) => committed.filter(q => q.sql.startsWith('INSERT INTO ' + table)).map(q => q.args) };
}

test('one visitor receipt across the real registry, waiting job, audit and retry, with rollback', async () => {
  const { wrap } = await admissionFixture();
  const { adapter, visitor, send, scope } = fixture(true);
  const tx = transactions();
  const submit = (available: boolean, fault = '') => intake(adapter, visitor, send, wrap(available), tx.inTurn,
    moment => { if (moment === fault) throw Error('interrupted'); });
  await assert.rejects(submit(true, 'kept'), /interrupted/);
  for (const table of ['live.attempts', 'plugin_ops.attempts', 'plugin_ops.records', 'plugin_ops.journal',
    'job_trial.jobs', 'notice_trial.decisions']) assert.equal(tx.all(table).length, 0);
  await assert.rejects(submit(true, 'committed'), /interrupted/);
  const retry = await submit(false);
  assert.equal(retry.is, 'received');
  const journal = tx.all('plugin_ops.journal');
  assert.equal(journal.length, 1);
  const row = journal[0]!;
  assert.equal(row[0], retry.receipt);
  assert.equal(row[1], retry.receipt);
  assert.equal(tx.all('plugin_ops.attempts')[0]![4], retry.receipt);
  assert.equal(row[4], scope.generation);
  assert.equal(row[7], 'visitor');
  assert.equal(row[11], 'queued');
  assert.equal(row[13], 7);
  const jobs = tx.all('job_trial.jobs');
  assert.equal(jobs.length, 1);
  assert.equal(row[12], jobs[0]![0]);
  assert.equal(jobs[0]![6], 'waiting');
  assert.equal(jobs[0]![2], JSON.stringify({ event: retry.receipt, purpose: 'submission.notice' }));
  assert.doesNotMatch(JSON.stringify(journal), /Hidden|next|credential|@/);
});

test('missing provider, no declared capability and trap all preserve the row without later backlog', async () => {
  const { wrap } = await admissionFixture();
  for (const [consumer, trapped, status] of [[true, false, 'unavailable'], [false, false, 'off'], [true, true, 'off']] as const) {
    const { adapter, visitor, send } = fixture(consumer);
    const tx = transactions();
    const first = await intake(adapter, { ...visitor, trapped }, send, wrap(false), tx.inTurn);
    assert.equal(first.is, 'received');
    assert.deepEqual(await intake(adapter, visitor, send, wrap(true), tx.inTurn), first);
    assert.equal(tx.all('plugin_ops.records').length, 1);
    assert.equal(tx.all('plugin_ops.journal')[0]![11], status);
    assert.equal(tx.all('job_trial.jobs').length, 0);
  }
});

test('missing admission, mismatched client and a revoked final decision cannot create jobs', async () => {
  const { adapter, visitor, send } = fixture(true);
  const tx = transactions();
  const { wrap } = await admissionFixture();
  await assert.rejects(intake(adapter, visitor, send, store => ({
    ...store, run: (_, input, taken) => store.run({} as PoolClient, input, taken),
  }), tx.inTurn));
  let reviews = 0;
  const act = adapter.visitorAct(visitor, async () => ++reviews === 1 ? visitor : { ...visitor, enabled: false }, wrap(true));
  assert.equal(visitor.kind, 'visitor');
  const host = visits({
    acts: { [visitor.operation]: act }, secret: 'synthetic-attempt-key', inTurn: tx.inTurn,
    policyIn: async () => ({ open: { [send.form]: { to: visitor.operation } }, age: () => 0, seconds: 30 }),
  });
  await assert.rejects(host.take({ ...send, key: visitor.key, from: null }), /Plugin operation closed/);
  assert.equal(reviews, 2);
  assert.equal(tx.all('plugin_ops.journal').length, 0);
  assert.equal(tx.all('job_trial.jobs').length, 0);
  const result = await intake(adapter, visitor, send, undefined, tx.inTurn);
  assert.equal(result.is, 'received');
  assert.equal(tx.all('plugin_ops.journal')[0]![11], 'unavailable');
});
