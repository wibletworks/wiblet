// Opt in explicitly. Never take connection information from the caller.
import assert from 'node:assert/strict';
import { disposable, localDocker } from './plugin-operations-docker.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, Pool, escapeIdentifier as quote } from 'pg';
import type { OperationDecision } from '../src/plugin-operations.ts';
import { admissionFixture, intake } from './plugin-admission-kit.ts';
import type { PoolClient } from 'pg';
import { fixture, wire } from './plugin-operations-kit.ts';

test('one disposable PostgreSQL stage, two writers, one receipt and one winning version', async t => {
  const admission = await admissionFixture();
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
    const { adapter, scope, visitor, person, send, page, digest } = fixture(true);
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
    await pool.query('INSERT INTO notice_trial.policy(site,generation,external) VALUES ($1,7,true)', [scope.site]);
    async function inTurn<T>(work: (db: PoolClient) => Promise<T>) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SET LOCAL search_path=pg_catalog,pg_temp');
        const value = await work(db);
        await db.query('COMMIT');
        return value;
      } catch (error) { await db.query('ROLLBACK'); throw error; }
      finally { db.release(); }
    }
    const take = (key: string, available = true, input = send, fail = false) =>
      intake(adapter, { ...visitor, key }, input, admission.wrap(available), inTurn, moment => {
        if (fail && moment === 'kept') throw Error('rollback after admission');
      });
    const key = 'winning-attempt-1';
    await assert.rejects(take(key));
    await approve(visitor);
    await approve(person);
    cluster.verify(port);
    await assert.rejects(take(key, true, send, true), /rollback after admission/);
    for (const name of ['live.attempts', 'plugin_ops.attempts', 'plugin_ops.records', 'plugin_ops.journal',
      'notice_trial.decisions', 'job_trial.jobs', ns + '.enquiry'])
      assert.equal((await pool.query('SELECT count(*) FROM ' + name)).rows[0].count, '0');
    const [one, two] = await Promise.all([take(key), take(key)]);
    assert.equal(one.is, 'received');
    assert.deepEqual(two, one);
    assert.equal((await take(key, true, { ...send, fields: { ...send.fields, message: 'Different' } })).is, 'other');
    assert.deepEqual((await pool.query(`SELECT a.receipt, j.generation, j.actor, j.notice, j.notice_generation FROM plugin_ops.journal j
      JOIN live.attempts a USING(receipt) JOIN plugin_ops.attempts p USING(receipt)
      JOIN notice_trial.decisions n USING(receipt) JOIN job_trial.jobs q ON q.key=j.job AND n.job=q.key
      WHERE q.state='waiting'`)).rows,
      [{ receipt: one.receipt, generation: '4', actor: 'visitor', notice: 'queued', notice_generation: '7' }]);
    const listed = await call(person, page);
    assert.equal(listed.result, 'page');
    assert.equal(listed.rows.length, 1);
    const { ref, version } = listed.rows[0]!;
    const handler = { ...person, operation: 'forms.sort' };
    await approve(handler);
    cluster.verify(port);
    const race = await Promise.all(['open', 'handled'].map(state => {
      const key = randomUUID();
      return call({ ...handler, changeKey: key }, { key, state, ref, version });
    }));
    assert.deepEqual(race.map(r => r.result).sort(), ['changed', 'refused']);
    const note = { ...person, operation: 'forms.note', changeKey: randomUUID() };
    await approve(note);
    assert.equal((await call(note, { key: note.changeKey, column: 'note', value: 'Follow up', ref, version: 2 })).result, 'changed');
    const exporter = { ...person, operation: 'forms.export', projection: ['more','note'],
      answers: [{ digest, column: 'more', question: 'day' }] };
    await approve(exporter);
    const projected = await call(exporter, { ...page, columns: exporter.projection });
    assert.equal(projected.result, 'page');
    assert.deepEqual(projected.rows[0]!.values, { more: [{ id: 'day', question: 'When?', value: '2028-02-29' }], note: 'Follow up' });
    const remove = { ...person, operation: 'forms.delete', changeKey: randomUUID() };
    await approve(remove);
    const input = { key: remove.changeKey, ref, version: 3 };
    const deleted = await call(remove, input);
    assert.equal(deleted.result, 'changed');
    assert.deepEqual(await call(remove, input), deleted);
    assert.deepEqual(await take(key, false), one);
    assert.deepEqual(await call(person, page), { result: 'page', rows: [] });
    assert.equal((await pool.query('SELECT count(*) FROM plugin_ops.attempts')).rows[0].count, '4');
    const absent = await take('absent-provider-1', false);
    assert.equal(absent.is, 'received');
    assert.deepEqual(await take('absent-provider-1'), absent);
    const audit = await pool.query('SELECT actor,notice,job FROM plugin_ops.journal WHERE receipt=$1', [absent.receipt]);
    assert.deepEqual(audit.rows, [{ actor: 'visitor', notice: 'unavailable', job: null }]);
    assert.equal((await pool.query('SELECT count(*) FROM job_trial.jobs')).rows[0].count, '1');
    assert.equal((await pool.query('SELECT count(*) FROM plugin_ops.journal WHERE actor<>$1 AND generation=4',
      ['visitor'])).rows[0].count, '3');
    await pool.query('UPDATE plugin_ops.grants SET enabled=false WHERE authority=$1', [adapter.authority(person)]);
    assert.equal((await call(person, page)).result, 'refused');
    await pool.query('UPDATE plugin_ops.current_release SET generation=generation+1');
    await assert.rejects(take('fresh-after-roll-1'));
  } finally { await pool.end(); }
});
