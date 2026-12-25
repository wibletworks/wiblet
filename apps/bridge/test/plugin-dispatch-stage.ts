// Explicit disposable database only. No real dispatch worker, credential, network transport or launcher.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type { PoolClient } from 'pg';
import { intake } from './plugin-admission-kit.ts';
import { combinedPins } from './plugin-dispatch-pins.ts';
import { withStage } from './plugin-operations-stage.ts';

export type DispatchSource = {
  pins: Awaited<ReturnType<typeof combinedPins>>;
  key: string; receipt: string; job: string; generation: number;
};
export type InspectDispatch = (turn: <T>(body: (db: PoolClient) => Promise<T>) => Promise<T>,
  source: DispatchSource) => Promise<void>;
export async function checkDispatch(t: TestContext, mode: 'historical' | 'versioned', inspect?: InspectDispatch) {
  const pins = await combinedPins(mode);
  const { setup, scope, source, api, selection, choices, mockProvider } = pins;
  const { site, stage, name, epoch } = scope;
  const { adapter, visitor, send } = setup;
  await withStage(t, setup, pins, async ({ ns, pool, approve, inTurn }) => {
    await pool.query(pins.policies);
    await pool.query('INSERT INTO provider_trial.policy(site,stage,name,epoch) VALUES ($1,$2,$3,$4)',
      [site, stage, name, epoch]);
    await inTurn(async db => {
      await db.query(`CREATE SCHEMA dispatch_trial;
        REVOKE ALL ON SCHEMA dispatch_trial FROM PUBLIC;
        SET LOCAL search_path=dispatch_trial,pg_catalog,pg_temp`);
      await db.query(pins.tickets);
      // A second scheduler cannot advance this payload. Only notice_dispatch owns attempts.
      await db.query(`CREATE FUNCTION dispatch_trial.payload_only() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Payload only'; END $$;
        CREATE TRIGGER block_claim BEFORE UPDATE OR DELETE ON job_trial.jobs
          FOR EACH ROW EXECUTE FUNCTION dispatch_trial.payload_only()`);
    });
    const turn = <T>(work: (db: PoolClient) => Promise<T>) => inTurn(async db => {
      await db.query('SET LOCAL search_path=pg_catalog,dispatch_trial,pg_temp');
      return work(db);
    });

    let generation = 0;
    async function change(choice: ReturnType<typeof selection> | null, enabled = !!choice, fail = false) {
      const expected = generation;
      choices.set(expected + 1, choice);
      generation = await turn(async db => {
        const next = await api.changeIn(db, expected, choice);
        assert.equal(next, expected + 1);
        const result = expected === 0
          ? await db.query('INSERT INTO notice_trial.policy(site,generation,external) VALUES ($1,$2,$3)', [site, next, enabled])
          : await db.query('UPDATE notice_trial.policy SET generation=$2,external=$3 WHERE site=$1 AND generation=$4',
            [site, next, enabled, expected]);
        assert.equal(result.rowCount, 1);
        if (fail) throw Error('paired rollback');
        return next;
      });
    }
    await change(null);
    await assert.rejects(change(selection(), true, true), /paired rollback/);
    assert.deepEqual((await pool.query(`SELECT p.generation,p.choice,n.external,a.actor FROM provider_trial.policy p
      JOIN notice_trial.policy n USING(site,generation) JOIN provider_trial.audit a USING(generation)`)).rows,
      [{ generation: '1', choice: null, external: false, actor: pins.actor }]);
    await change(selection());
    await approve(visitor);
    const take = (key: string, fault = '') => intake(adapter, { ...visitor, key }, send, pins.wrap, turn,
      moment => { if (moment === fault) throw Error('interrupted'); });
    const key = randomUUID();
    await assert.rejects(take(key, 'kept'), /interrupted/);
    for (const table of ['live.attempts', 'plugin_ops.attempts', 'plugin_ops.records', 'plugin_ops.journal',
      'notice_trial.decisions', 'job_trial.jobs', ns + '.enquiry', 'dispatch_trial.notice_dispatch'])
      assert.equal((await pool.query('SELECT count(*) FROM ' + table)).rows[0].count, '0');
    const [first, second] = await Promise.all([take(key), take(key)]);
    assert.equal(first.is, 'received');
    assert.deepEqual(second, first);
    let now = Date.now();
    async function queued(receipt: string) {
      const { rows } = await pool.query(`SELECT n.job,q.scheduled FROM live.attempts a
        JOIN plugin_ops.attempts p USING(receipt) JOIN plugin_ops.journal j USING(receipt)
        JOIN notice_trial.decisions n USING(receipt) JOIN job_trial.jobs q ON q.key=j.job AND q.key=n.job
        JOIN dispatch_trial.notice_dispatch d ON d.job=q.key AND d.receipt=a.receipt::text
        WHERE a.receipt=$1 AND j.actor='visitor' AND j.notice_generation=$2 AND q.state='waiting' AND d.state='ready'`,
      [receipt, generation]);
      assert.equal(rows.length, 1);
      now = Math.max(now, Number(rows[0].scheduled) + 1);
      return rows[0].job as string;
    }
    if (mode === 'versioned') {
      assert.ok(pins.previous);
      const conflict = await intake(adapter, { ...visitor, key }, { ...send, digest: pins.previous.digest }, pins.wrap, turn);
      assert.equal(conflict.is, 'other');
      assert.equal(conflict.receipt, first.receipt);
      assert.deepEqual(await take(key), first);
      assert.deepEqual((await pool.query(`SELECT r.digest,c.package,c.candidate FROM plugin_ops.records r
        JOIN plugin_ops.current_release c USING(plugin)`)).rows,
        [{ digest: setup.digest, package: setup.scope.pin.digest, candidate: setup.scope.candidate }]);
    }
    const winning = await queued(first.receipt);
    if (inspect) {
      assert.equal(mode, 'versioned');
      await inspect(turn, { pins, key, receipt: first.receipt, job: winning, generation });
    }
    assert.equal((await pool.query('SELECT count(*) FROM ' + ns + '.enquiry')).rows[0].count, '1');
    await assert.rejects(pool.query(`UPDATE job_trial.jobs SET state='claimed',revision=revision+1 WHERE key=$1`,
      [winning]), /Payload only/);

    async function fresh(db: PoolClient, job: string) {
      const { rows: [row] } = await db.query(`SELECT n.receipt,n.decision,q.request,q.scheduled
        FROM notice_trial.decisions n JOIN job_trial.jobs q ON q.key=n.job
        JOIN plugin_ops.journal j ON j.receipt=n.receipt AND j.job=q.key
        WHERE n.job=$1 AND n.status='queued' AND q.state='waiting' AND q.kind='external'
          AND j.notice_generation=(n.decision->>'generation')::bigint`, [job]);
      if (!row) return;
      const event = { site, stage, consumer: { ...setup.scope.pin, contract: 1 }, event: row.receipt, job };
      // Lock the registry before the notice policy, just as in change() and admission.
      const selected = await api.recheckIn(db, event, true, row.decision);
      if (!selected || !(await db.query(`SELECT FROM notice_trial.policy
        WHERE site=$1 AND generation=$2 AND external FOR SHARE`, [site, selected.generation])).rowCount) return;
      return {
        outbox: { source, event, decision: row.decision, created: Number(row.scheduled), payload: row.request },
        approval: { source, registry: pins.evidence(selected.generation), external: true,
          sender: 'sender@example.invalid', office: 'desk@example.invalid', files: pins.provider },
      };
    }

    const calls: string[] = [];
    let blocked = false, expiredInsideGate = false;
    type Fault = 'claim-revoke' | 'final-revoke' | 'crash' | 'lost' | 'probe' | 'expire' | 'rollback-gate' | 'lost-gate' | 'superseded';
    function run(job: string, fault?: Fault) {
      let sending = 0;
      let finish: (() => void) | undefined;
      async function one(sql: string, args: (number | string)[]) {
        const row = await turn(async db => (await db.query(sql, args)).rows[0]);
        if (row && sql.startsWith('UPDATE notice_dispatch')) {
          if (row.state === 'claimed' && fault === 'claim-revoke') await change(null);
          if (row.state === 'sending') {
            if (++sending === 1 && fault === 'crash') throw Error('worker stopped');
            if (sending === 2) {
              if (fault === 'superseded') {
                now = Number(row.lease);
                assert.equal(await run(job), 'unknown');
              }
              if (fault === 'final-revoke') await change(null);
            }
          }
        }
        return row;
      }
      return pins.dispatch(one, job, {
        source, adapter: mockProvider, clock: () => now, read: (id: string) => turn(db => fresh(db, id)),
        async resolve() {
          return () => {
            // Start immediately. The mock reply is deliberately unavailable until after COMMIT.
            calls.push(job);
            return new Promise((resolve, reject) => {
              finish = () => fault === 'lost' ? reject(Error('uncertain reply')) :
                resolve({ status: 200, body: { id: randomUUID() } });
            });
          };
        },
        async handoff(id: string, initiate: (ticket: unknown, current: unknown) => boolean) {
          await turn(async db => {
            const current = await fresh(db, id);
            if (!current) return;
            const { rows: [ticket] } = await db.query('SELECT * FROM notice_dispatch WHERE job=$1 FOR UPDATE', [id]);
            if (!ticket) return;
            if (fault === 'probe') {
              // A concurrent owner cannot commit a revoke while this initiation owns the share lock.
              await assert.rejects(turn(async other => {
                await other.query("SET LOCAL lock_timeout='150ms'");
                await api.changeIn(other, generation, null);
                throw Error('revoke did not block');
              }), { code: '55P03' });
              for (const table of ['notice_trial.policy', 'job_trial.binding', 'live.bridge', 'notice_dispatch']) {
                await assert.rejects(turn(other => other.query('SELECT FROM ' + table + ' FOR UPDATE NOWAIT')),
                  { code: '55P03' });
              }
              blocked = true;
            }
            if (fault === 'expire') {
              now = Number(ticket.lease);
              expiredInsideGate = true;
            }
            assert.equal(initiate(ticket, current), !!finish);
            if (fault === 'rollback-gate') throw Error('rollback after mock initiation');
          }).finally(() => finish?.());
          if (fault === 'lost-gate') throw Error('lost gate acknowledgement');
        },
      });
    }
    const results = await Promise.all([run(winning, 'probe'), run(winning, 'probe')]);
    assert.ok(results.includes('accepted') && blocked);
    assert.equal(await run(winning), 'accepted');
    assert.deepEqual(calls, [winning]);
    await change(null, true);
    const absentKey = randomUUID();
    const absent = await take(absentKey);
    assert.equal(absent.is, 'received');
    await change(selection());
    assert.deepEqual(await take(absentKey), absent);
    assert.deepEqual((await pool.query('SELECT status,job FROM notice_trial.decisions WHERE receipt=$1',
      [absent.receipt])).rows, [{ status: 'unavailable', job: null }]);
    for (const table of ['job_trial.jobs', 'dispatch_trial.notice_dispatch'])
      assert.equal((await pool.query('SELECT count(*) FROM ' + table)).rows[0].count, '1');

    async function nextJob() {
      const result = await take(randomUUID());
      assert.equal(result.is, 'received');
      return queued(result.receipt);
    }
    const rotated = await nextJob();
    await change(selection());
    assert.equal(await run(rotated), 'held');
    assert.equal(await run(await nextJob(), 'claim-revoke'), 'held');
    await change(selection());
    const revoked = await nextJob();
    assert.equal(await run(revoked, 'final-revoke'), 'held');
    await change(selection());
    assert.equal(await run(revoked), 'held');
    const crashed = await nextJob();
    await assert.rejects(run(crashed, 'crash'), /worker stopped/);
    assert.equal(await run(crashed), 'pending');
    now += 30_001;
    assert.equal(await run(crashed), 'unknown');
    assert.equal(await run(crashed), 'unknown');
    assert.equal(await run(await nextJob(), 'expire'), 'unknown');
    assert.ok(expiredInsideGate);
    const stale = await nextJob();
    assert.equal(await run(stale, 'superseded'), 'stale');
    assert.equal(await run(stale), 'unknown');
    assert.deepEqual(calls, [winning]);
    const lost = await nextJob();
    assert.equal(await run(lost, 'lost'), 'unknown');
    assert.equal(await run(lost), 'unknown');
    const uncertain = await nextJob();
    assert.equal(await run(uncertain, 'lost-gate'), 'unknown');
    assert.equal(await run(uncertain), 'unknown');
    const rolledBack = await nextJob();
    assert.equal(await run(rolledBack, 'rollback-gate'), 'unknown');
    assert.equal(await run(rolledBack), 'unknown');
    assert.deepEqual(calls, [winning, lost, uncertain, rolledBack]);
    assert.equal((await pool.query('SELECT count(*) FROM provider_trial.audit WHERE actor=$1',
      [pins.actor])).rows[0].count, String(generation));
  });
}
