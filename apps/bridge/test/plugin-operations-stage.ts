import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, Pool, escapeIdentifier as quote, type PoolClient } from 'pg';
import type { OperationDecision } from '../src/plugin-operations.ts';
import { disposable, localDocker } from './plugin-operations-docker.ts';
import { fixture, wire } from './plugin-operations-kit.ts';

type Stage = {
  ns: string; pool: Pool; verify: () => void;
  approve: (d: OperationDecision) => Promise<unknown>;
  call: (d: OperationDecision, input: unknown) => ReturnType<ReturnType<typeof fixture>['adapter']['invoke']>;
  inTurn: <T>(work: (db: PoolClient) => Promise<T>) => Promise<T>;
};

// Only the explicit disposable checks call this helper.
export async function withStage(t: TestContext, setup: ReturnType<typeof fixture>,
    admission: { jobs: string; notices: string }, run: (stage: Stage) => Promise<void>) {
  assert.ok(!Object.keys(process.env).some(key => /^PG/i.test(key)));
  const cluster = disposable(localDocker()), password = randomUUID();
  t.after(() => cluster.close());
  const port = cluster.start(password);
  for (let i = 0; !cluster.ready(port); i++) {
    if (i >= 59) throw Error('Plugin operation fixture did not start');
    await delay(250);
  }
  cluster.verify(port);
  const options = { host: '127.0.0.1', port, password, user: 'postgres', ssl: false, connectionTimeoutMillis: 5000 };
  const admin = new Client({ ...options, database: 'postgres' });
  await admin.connect();
  try {
    cluster.verify(port);
    await admin.query('CREATE DATABASE wiblet_test TEMPLATE template0');
  }
  finally { await admin.end(); }
  cluster.verify(port);
  const pool = new Pool({ ...options, database: 'wiblet_test', max: 4 });
  try {
    const { adapter, scope } = setup;
    const ns = quote(adapter.namespace), reader = quote(adapter.namespace + '_read'), writer = quote(adapter.namespace + '_write');
    // Mirror the Forms columns and NOLOGIN permissions in Keeper's plan. No membership or login is granted.
    await pool.query(readFileSync(new URL('../src/live.sql', import.meta.url), 'utf8'));
    await pool.query(`
      REVOKE CONNECT,TEMPORARY ON DATABASE wiblet_test FROM PUBLIC;
      CREATE SCHEMA plugin_control;
      CREATE TABLE plugin_control.prepared(plugin text PRIMARY KEY, layout text NOT NULL);
      CREATE SCHEMA ${ns};
      CREATE ROLE ${reader} NOLOGIN NOINHERIT;
      CREATE ROLE ${writer} NOLOGIN NOINHERIT;
      GRANT USAGE ON SCHEMA ${ns} TO ${reader}, ${writer};
      CREATE TABLE ${ns}.enquiry (
        _number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        _time timestamptz NOT NULL DEFAULT clock_timestamp(), _version bigint NOT NULL DEFAULT 1 CHECK (_version>0),
        form text NOT NULL, name text, "from" text, message text, more jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(more)='array'),
        state text NOT NULL CHECK(state IN ('new','open','handled','spam')), note text,
        "like" bigint REFERENCES ${ns}.enquiry(_number) ON DELETE SET NULL);
      GRANT SELECT ON ${ns}.enquiry TO ${reader};
      GRANT SELECT,INSERT,UPDATE,DELETE ON ${ns}.enquiry TO ${writer};
    `);
    await pool.query(readFileSync(new URL('../src/plugin-operations.sql', import.meta.url), 'utf8'));
    await pool.query('INSERT INTO live.bridge(name,stage) VALUES ($1,$2)', [scope.database, scope.stage]);
    await pool.query('INSERT INTO plugin_control.prepared VALUES ($1,$2)', [scope.pin.id, scope.layout]);
    await pool.query(`INSERT INTO plugin_ops.current_release
      (plugin,site,stage,database_id,generation,candidate,package,schema_digest,layout,binding,enabled)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)`, [scope.pin.id, scope.site, scope.stage, scope.database,
      scope.generation, scope.candidate, scope.pin.digest, scope.schema, scope.layout, adapter.binding]);
    const call = (d: OperationDecision, input: unknown) => adapter.invoke(pool, async () => d, wire(d, input));
    const approve = (d: OperationDecision) => pool.query(`INSERT INTO plugin_ops.grants
      VALUES ($1,$2,$3,clock_timestamp()+interval '5 minutes',true)`, [scope.pin.id, scope.generation, adapter.authority(d)]);
    await pool.query(admission.jobs);
    await pool.query(admission.notices);
    await pool.query('INSERT INTO job_trial.binding(stage,name,epoch) VALUES ($1,$2,1)', [scope.stage, scope.database]);
    async function inTurn<T>(work: (db: PoolClient) => Promise<T>) {
      cluster.verify(port);
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SET LOCAL search_path=pg_catalog,pg_temp');
        const value = await work(db);
        assert.equal((await db.query('COMMIT')).command, 'COMMIT');
        return value;
      } catch (error) { await db.query('ROLLBACK'); throw error; }
      finally { db.release(); }
    }
    await run({ ns, pool, approve, call, inTurn, verify: () => cluster.verify(port) });
  } finally { await pool.end(); }
}
