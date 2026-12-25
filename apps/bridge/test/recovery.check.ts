import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { readInterval } from '../src/recovery.ts';

const endpoint = process.env.DOCKER_HOST || execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
assert.match(endpoint, /^unix:\/\/\//, 'Use a local Docker socket');
const docker = (...args: string[]) => execFileSync('docker', ['--host', endpoint, ...args], { encoding: 'utf8', timeout: 30_000 }).trim();
const sql = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('a stage can retry a bounded interval without trusting a partial read', async t => {
  const password = randomUUID(), source = { stage: 'test' as const, name: randomUUID(), epoch: 1 };
  const id = docker('run', '--rm', '--detach', '--pull=never', '--name', 'reader-' + source.name,
    '--publish', '127.0.0.1::5432', '--env', 'POSTGRES_PASSWORD=' + password, 'postgres:17.11');
  t.after(() => { docker('stop', '--timeout', '3', id); });
  const port = Number(docker('port', id, '5432/tcp').split(':').at(-1));
  assert.ok(Number.isInteger(port) && port > 0);
  const address = { host: '127.0.0.1', port, database: 'postgres', user: 'postgres', password };
  for (let i = 0; i < 60; i++) {
    try { docker('exec', id, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'); break; }
    catch (error) { if (i === 59) throw error; await delay(250); }
  }
  const db = new Client(address);
  await db.connect();
  try {
    await db.query(sql('../src/live.sql'));
    await db.query('INSERT INTO live.bridge(stage,name) VALUES ($1,$2)', [source.stage, source.name]);
    const install = sql('../recovery/journal.sql');
    await db.query(install);
    const empty = await readInterval(address, source, null);
    assert.deepEqual(empty.records, []);
    await db.query(`INSERT INTO live.attempts(form,key,receipt,seal,sealed_by,act,rush)
      SELECT '例', lpad(i::text,16,'0'), gen_random_uuid(), decode(repeat('aa',32),'hex'), 'trial','send',false
      FROM generate_series(1,32) i`);
    const all = await readInterval(address, source, null);
    assert.equal(all.records.length, 32);
    assert.equal(all.bytes, Buffer.byteLength(all.records.flat().join('')));
    await assert.rejects(readInterval(address, source, null, { bytes: all.bytes - 1 }), /byte limit/);
    await assert.rejects(readInterval(address, source, empty.mark, { rows: 31 }), /row limit/);
    await assert.rejects(readInterval(address, source, { ...empty.mark, id: randomUUID() }), /no rows/);
    await assert.rejects(readInterval(address, { ...source, stage: 'dev' }, null), /Wrong stage/);
    await assert.rejects(readInterval(address, { ...source, name: randomUUID() }, null), /Wrong stage/);
    await assert.rejects(readInterval(address, source, { ...empty.mark, epoch: 2 }), /Invalid recovery identity/);
    await assert.rejects(readInterval(address, source, empty.mark, { bytes: Infinity }), /Invalid recovery limit/);

    // Inject a cursor cut short at a page boundary. The independent snapshot count must catch it.
    const start = install.slice(install.indexOf('CREATE FUNCTION recovery.start_copy'), install.indexOf('REVOKE ALL ON FUNCTION recovery.start_copy'))
      .replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION');
    await db.query(start.replace('ORDER BY line;', 'ORDER BY line LIMIT 16;'));
    await assert.rejects(readInterval(address, source, empty.mark), /Incomplete recovery interval/);
    await db.query(start);
    await db.query('BEGIN; LOCK TABLE recovery.journal IN ACCESS EXCLUSIVE MODE');
    try {
      await assert.rejects(readInterval(address, source, empty.mark, { milliseconds: 200 }), /timed out|timeout/);
    } finally { await db.query('ROLLBACK'); }
    const retry = await readInterval(address, source, empty.mark, { rows: 32 });
    assert.equal(retry.previous, empty.mark.id);
    assert.equal(retry.records.length, 32);
    assert.equal(new Set(retry.records.map(row => row[1])).size, 1);
    assert.deepEqual((await readInterval(address, source, retry.mark)).records, []);
    assert.equal((await db.query('SELECT count(*) FROM recovery.marks')).rows[0].count, '4');
  } finally { await db.end(); }
});
