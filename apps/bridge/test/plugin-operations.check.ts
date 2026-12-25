// Opt in explicitly. Never take connection information from the caller.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, Pool, escapeIdentifier as quote } from 'pg';
import type { OperationDecision } from '../src/plugin-operations.ts';
import { fixture, wire } from './plugin-operations-kit.ts';

test('one disposable PostgreSQL stage, two writers, one receipt and one winning version', async t => {
  const endpoint = process.env.DOCKER_HOST || execFileSync('docker', ['context', 'inspect', '--format',
    '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
  assert.match(endpoint, /^unix:\/\/\//);
  const docker = (...args: string[]) => execFileSync('docker', ['--host', endpoint, ...args],
    { encoding: 'utf8', timeout: 30000 }).trim();
  const password = randomUUID();
  const id = docker('run', '--rm', '--detach', '--pull=never', '--name', 'plugin-ops-' + randomUUID(),
    '--publish', '127.0.0.1::5432', '--env', 'POSTGRES_PASSWORD=' + password, 'postgres:17.11');
  t.after(() => { docker('stop', '--timeout', '3', id); });
  const port = Number(docker('port', id, '5432/tcp').split(':').at(-1));
  assert.ok(Number.isInteger(port) && port > 0);
  for (let i = 0; i < 60; i++) {
    try { docker('exec', id, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'); break; }
    catch (error) { if (i === 59) throw error; await delay(250); }
  }
  const options = { host: '127.0.0.1', port, password, user: 'postgres', ssl: false, connectionTimeoutMillis: 5000 };
  const admin = new Client({ ...options, database: 'postgres' });
  await admin.connect();
  try { await admin.query('CREATE DATABASE wiblet_test TEMPLATE template0'); }
  finally { await admin.end(); }
  const pool = new Pool({ ...options, database: 'wiblet_test', max: 4 });
  try {
    const { adapter, scope, visitor, person, send, page, digest } = fixture();
    const ns = quote(adapter.namespace), reader = quote(adapter.namespace + '_read'), writer = quote(adapter.namespace + '_write');
    // Mirror the Forms columns and NOLOGIN permissions in Keeper's plan. No membership or login is granted.
    await pool.query(`
      REVOKE CONNECT,TEMPORARY ON DATABASE wiblet_test FROM PUBLIC;
      CREATE SCHEMA live;
      CREATE TABLE live.bridge(name uuid PRIMARY KEY, stage text NOT NULL);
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
    await pool.query('INSERT INTO live.bridge VALUES ($1,$2)', [scope.database, scope.stage]);
    await pool.query('INSERT INTO plugin_control.prepared VALUES ($1,$2)', [scope.pin.id, scope.layout]);
    await pool.query(`INSERT INTO plugin_ops.current_release
      (plugin,site,stage,database_id,generation,candidate,package,schema_digest,layout,binding,enabled)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)`, [scope.pin.id, scope.site, scope.stage, scope.database,
      scope.generation, scope.candidate, scope.pin.digest, scope.schema, scope.layout, adapter.binding]);
    const call = (d: OperationDecision, input: unknown) => adapter.invoke(pool, async () => d, wire(d, input));
    const approve = (d: OperationDecision) => pool.query(`INSERT INTO plugin_ops.grants
      VALUES ($1,$2,$3,clock_timestamp()+interval '5 minutes',true)`, [scope.pin.id, scope.generation, adapter.authority(d)]);
    assert.equal((await call(visitor, send)).result, 'refused');
    await approve(visitor);
    await approve(person);
    const [one, two] = await Promise.all([call(visitor, send), call(visitor, send)]);
    assert.equal(one.result, 'added');
    assert.deepEqual(two, one);
    assert.equal((await call(visitor, { ...send, fields: { ...send.fields, message: 'Different' } })).result, 'refused');
    const listed = await call(person, page);
    assert.equal(listed.result, 'page');
    assert.equal(listed.rows.length, 1);
    const { ref, version } = listed.rows[0]!;
    const handler = { ...person, operation: 'forms.sort' };
    await approve(handler);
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
    assert.deepEqual(await call(visitor, send), one);
    assert.deepEqual(await call(person, page), { result: 'page', rows: [] });
    assert.equal((await pool.query('SELECT count(*) FROM plugin_ops.attempts')).rows[0].count, '4');
    await pool.query('UPDATE plugin_ops.grants SET enabled=false WHERE authority=$1', [adapter.authority(person)]);
    assert.equal((await call(person, page)).result, 'refused');
    await pool.query('UPDATE plugin_ops.current_release SET generation=generation+1');
    assert.equal((await call(visitor, send)).result, 'refused');
  } finally { await pool.end(); }
});
