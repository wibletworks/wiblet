import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Only the synthetic Compose service. Never accept a connection string or user input.
const project = 'wiblet-test-' + createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12);
const schema = 'trial_' + randomUUID().replaceAll('-', '');
function compose(...args: string[]) {
  return execFileSync('docker', ['compose', '-p', project, '-f', 'compose.test.yaml', ...args],
    { encoding: 'utf8', timeout: 60000 });
}
function sql(statement: string) {
  return compose('exec', '-T', 'db', 'psql', '-XqAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1',
    '-c', `SET search_path TO ${schema}; ${statement}`).trim();
}

test('a lost acknowledgement survives restart without replaying an edit', () => {
  const ddl = readFileSync(new URL('./draft.sql', import.meta.url), 'utf8');
  compose('up', '-d', '--wait', '--wait-timeout', '45');
  try {
    assert.equal(sql('SHOW listen_addresses'), '');
    sql(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}; ${ddl}`);
    sql("INSERT INTO drafts(id) VALUES ('one'), ('two')");
    const save = `SELECT save_edit('one','jo','a',0,'{"opens":"2027-02-12"}')`;
    sql(save); // client loses this reply
    const read = 'SELECT revision, body FROM edits ORDER BY revision';
    assert.equal(sql(`SELECT save_edit('one','jo','a',1,'{"opens":"2027-02-12"}')`), 'mismatch');
    assert.equal(sql(`SELECT save_edit('one','jo','',1,'{}')`), 'invalid');
    assert.equal(sql(`SELECT save_edit('absent','jo','a',0,'{}')`), 'missing');
    assert.equal(sql(read), '1|{"opens": "2027-02-12"}');
    const started = sql('SELECT pg_postmaster_start_time()');
    compose('restart', 'db');
    compose('up', '-d', '--wait', '--wait-timeout', '45');
    assert.notEqual(sql('SELECT pg_postmaster_start_time()'), started);
    assert.equal(sql(save), '1');
    assert.equal(sql(`SELECT save_edit('one','jo','b',0,'{}')`), 'stale');
    assert.equal(sql(`SELECT save_edit('one','jo','a',0,'{}')`), 'mismatch');
    assert.equal(sql(read), '1|{"opens": "2027-02-12"}');
    assert.equal(sql(`SELECT save_edit('one','ana','a',1,'{}')`), '2');
    assert.equal(sql(save), '1');
    assert.equal(sql(`SELECT save_edit('two','jo','a',0,'{}')`), '1');
    assert.equal(sql("SELECT count(*) FROM edits WHERE draft='one'"), '2');
  } finally {
    compose('stop', 'db');
  }
});
