// No Docker. Use the real visitor and admission drivers with a scripted transaction client.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { transactions } from './plugin-admission-script.ts';
import { admissionFixture, intake } from './plugin-admission-kit.ts';
import { visits } from '../src/visits.ts';
import { fixture } from './plugin-operations-kit.ts';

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
