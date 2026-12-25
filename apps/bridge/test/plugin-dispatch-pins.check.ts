import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { transactions } from './plugin-admission-script.ts';
import { intake } from './plugin-admission-kit.ts';
import { combinedPins } from './plugin-dispatch-pins.ts';

for (const mode of ['historical', 'versioned'] as const)
test(mode + ' visitor, selection, renderer and ticket agree on a single immutable job', async t => {
  const pins = await combinedPins(mode);
  const { adapter, visitor, send } = pins.setup;
  const choice = pins.selection();
  pins.choices.set(7, choice);
  const tx = transactions(choice);
  const take = () => intake(adapter, visitor, send, pins.wrap, tx.inTurn);
  const first = await take();
  assert.equal(first.is, 'received');
  assert.deepEqual(await take(), first);
  if (mode === 'versioned') {
    assert.ok(pins.previous);
    const old = pins.previous;
    const history = transactions(choice);
    const earlier = await intake(old.adapter, old.visitor, old.send, undefined, history.inTurn);
    assert.equal(earlier.is, 'received');
    const replay = await intake(adapter, visitor, old.send, pins.wrap, history.inTurn);
    assert.deepEqual(replay, earlier);
    const conflict = await intake(adapter, visitor, send, pins.wrap, history.inTurn);
    assert.equal(conflict.is, 'other');
    assert.equal(conflict.receipt, earlier.receipt);
    assert.equal(history.all('plugin_ops.attempts').length, 1);
    assert.equal(history.all('job_trial.jobs').length, 0);
    assert.equal(history.all('notice_dispatch').length, 0);

    const mismatch = await intake(adapter, visitor, { ...send, digest: pins.previous.digest }, pins.wrap, tx.inTurn);
    assert.equal(mismatch.is, 'other');
    assert.equal(mismatch.receipt, first.receipt);
    assert.deepEqual(await take(), first);
    assert.equal(tx.all('plugin_ops.attempts').length, 1);
    assert.equal(choice.consumerManifest, '29b08e3157f23c18b835f8c9bf6a82fdfd17e7a7239dfc407417fe7cad385e36');
  }
  const jobs = tx.all('job_trial.jobs'), tickets = tx.all('notice_dispatch');
  assert.equal(jobs.length, 1);
  assert.equal(tickets.length, 1);
  const [job, receipt] = tickets[0]!;
  assert.equal(receipt, first.receipt);
  assert.equal(job, jobs[0]![0]);
  const decision = tx.all('notice_trial.decisions')[0]![3];
  const event = { site: pins.scope.site, stage: pins.scope.stage, consumer: choice.consumer, event: receipt, job };
  const review = () => tx.inTurn((db: PoolClient) => pins.api.recheckIn(db, event, true, decision));
  const selected = await review();
  assert.ok(selected);
  assert.equal(jobs[0]![2], pins.mockProvider.prepare(selected, 'sender@example.invalid', 'desk@example.invalid'));
  // Replay the actual reservation SQL into an isolated ticket table to check the worker ABI.
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(pins.tickets);
  const one = async (sql: string, args: (string | number)[]) =>
    db.prepare(sql).get(Object.fromEntries(args.map((v, i) => ['$' + (i + 1), v])));
  await one(tx.reservation()!, tickets[0] as (string | number)[]);
  const evidence = {
    outbox: { source: pins.source, event, decision, created: jobs[0]![3], payload: jobs[0]![2] },
    approval: { source: pins.source, registry: pins.evidence(7), external: true, files: pins.provider,
      sender: 'sender@example.invalid', office: 'desk@example.invalid' },
  };
  const calls: string[] = [];
  const run = () => pins.dispatch(one, job, {
    source: pins.source, adapter: pins.mockProvider, clock: () => 1, read: async () => evidence,
    async handoff(id: string, initiate: (row: unknown, current: unknown) => boolean) {
      db.exec('BEGIN IMMEDIATE');
      initiate(db.prepare('SELECT * FROM notice_dispatch WHERE job=?').get(id), evidence);
      db.exec('COMMIT');
    },
    resolve: async () => async (payload: string) => {
      calls.push(payload);
      return { status: 200, body: { id: randomUUID() } };
    },
  });
  assert.equal(await run(), 'accepted');
  assert.equal(await run(), 'accepted');
  assert.deepEqual(calls, [jobs[0]![2]]);
  if (mode === 'versioned') {
    // A selection with the same version but the historical digest cannot reauthorise this decision.
    const conflicting = { ...choice, consumer: { ...choice.consumer,
      digest: '8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755' } };
    pins.choices.set(7, conflicting);
    assert.equal(await review(), undefined);
  }
  pins.choices.delete(7);
  assert.equal(await review(), undefined);
});
