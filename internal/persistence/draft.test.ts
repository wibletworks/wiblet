import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

// Only the synthetic Compose service. Never accept a connection string or user input.
const project = 'wiblet-test-' + createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12);
const schema = 'trial_' + randomUUID().replaceAll('-', '');
const setup = readFileSync(new URL('./draft.sql', import.meta.url), 'utf8');
const composeArgs = ['compose', '-p', project, '-f', 'compose.test.yaml'];
// PostgreSQL enforces these even if the harness dies, so no lock or transaction outlives a run.
const limits = `-c search_path=${schema} -c statement_timeout=10s -c idle_in_transaction_session_timeout=10s`;
const psql = ['exec', '-T', '-e', `PGOPTIONS=${limits}`, 'db',
  'psql', '-XqAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'];

function compose(...args: string[]) {
  return execFileSync('docker', [...composeArgs, ...args], { encoding: 'utf8', timeout: 60000 });
}
function sql(statement: string) {
  return compose(...psql, '-c', statement).trim();
}
// Like psql -f: every statement commits by itself.
function script(statements: string) {
  return execFileSync('docker', [...composeArgs, ...psql], { encoding: 'utf8', timeout: 60000, input: statements }).trim();
}

// One live connection. Statements go through stdin: psql -c sends its whole string as one
// message, and PostgreSQL may hold every reply until the last statement in it finishes.
function openSession(t: TestContext) {
  const child = spawn('docker', [...composeArgs, ...psql], { timeout: 30000 });
  // Subscribe now. A process that ends before anyone waits must still be observable.
  const closed = once(child, 'close');
  closed.catch(() => {});
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk; });
  child.stdin.on('error', () => {}); // reported through closed
  t.after(async () => { child.kill(); await closed; });
  return {
    // For statements that return exactly one row.
    async ask(statement: string) {
      child.stdin.write(statement + ';\n');
      const { value, done } = await lines.next();
      if (done) throw new Error(`session ended with ${(await closed)[0]}: ${errors}`);
      return value as string;
    },
    async finish() {
      child.stdin.end();
      assert.equal((await closed)[0], 0, errors);
    },
  };
}

async function untilBlocked(waiter: string, holder: string) {
  const deadline = Date.now() + 5000;
  while (sql(`SELECT pg_blocking_pids(${waiter}) = ARRAY[${holder}]`) !== 't') {
    assert.ok(Date.now() < deadline, `backend ${waiter} was never blocked by ${holder}`);
    await delay(25);
  }
}

before(() => {
  compose('up', '-d', '--wait', '--wait-timeout', '45');
  sql(`CREATE SCHEMA ${schema}; ${setup}`);
});
after(() => { compose('stop', 'db'); });

test('a lost acknowledgement survives restart without replaying an edit', () => {
  assert.equal(sql('SHOW listen_addresses'), '');
  sql("INSERT INTO drafts(id) VALUES ('one'), ('two')");
  const save = `SELECT save_edit('one','jo','a',0,'{"opens":"2027-02-12"}')`;
  sql(save); // client loses this reply
  const read = "SELECT revision, body FROM edits WHERE draft='one' ORDER BY revision";
  assert.equal(sql(`SELECT save_edit('one','jo','a',1,'{"opens":"2027-02-12"}')`), 'mismatch');
  assert.equal(sql(`SELECT save_edit('one','jo','',1,'{}')`), 'invalid');
  assert.equal(sql(`SELECT save_edit('absent','jo','a',0,'{}')`), 'missing');
  assert.equal(sql(read), '1|{"opens": "2027-02-12"}');
  assert.equal(sql("SELECT * FROM read_draft('one')"), '1|{"opens": "2027-02-12"}');
  // A commit may be read back or acknowledged only once it is on disk.
  assert.equal(sql("SELECT current_setting('fsync'), current_setting('synchronous_commit')"), 'on|on');
  const started = sql('SELECT pg_postmaster_start_time()');
  compose('restart', 'db');
  compose('up', '-d', '--wait', '--wait-timeout', '45');
  assert.notEqual(sql('SELECT pg_postmaster_start_time()'), started);
  assert.equal(sql("SELECT * FROM read_draft('one')"), '1|{"opens": "2027-02-12"}');
  assert.equal(sql(save), '1');
  assert.equal(sql(`SELECT save_edit('one','jo','b',0,'{}')`), 'stale');
  assert.equal(sql(`SELECT save_edit('one','jo','a',0,'{}')`), 'mismatch');
  assert.equal(sql(read), '1|{"opens": "2027-02-12"}');
  assert.equal(sql(`SELECT save_edit('one','ana','a',1,'{}')`), '2');
  assert.equal(sql(save), '1');
  assert.equal(sql(`SELECT save_edit('two','jo','a',0,'{}')`), '1');
  assert.equal(sql("SELECT count(*) FROM edits WHERE draft='one'"), '2');
});

test('a read separates an absent draft, an unedited one and the latest edit', () => {
  sql("INSERT INTO drafts(id) VALUES ('read')");
  assert.equal(sql("SELECT count(*) FROM read_draft('absent')"), '0');
  assert.equal(sql("SELECT revision, body IS NULL FROM read_draft('read')"), '0|t');
  // Past nine edits, so ordering revisions as text would return the wrong one.
  for (let base = 0; base < 10; base++) {
    assert.equal(sql(`SELECT save_edit('read','jo','op${base}',${base},'{"n":${base + 1}}')`), `${base + 1}`);
  }
  assert.equal(sql("SELECT * FROM read_draft('read')"), '10|{"n": 10}');
});

test('setup can run again without losing edits', () => {
  sql("INSERT INTO drafts(id) VALUES ('kept')");
  const save = `SELECT save_edit('kept','jo','a',0,'{"v":1}')`;
  assert.equal(sql(save), '1');
  sql(setup);
  assert.equal(sql(save), '1');
  assert.equal(sql("SELECT revision, body FROM edits WHERE draft='kept'"), '1|{"v": 1}');
});

test('a caller with another search path still reaches the installed tables', () => {
  const other = schema + '_other';
  sql("INSERT INTO drafts(id) VALUES ('path')");
  sql(`CREATE SCHEMA ${other}; SET search_path TO ${other}; ${setup}; INSERT INTO drafts(id) VALUES ('path')`);
  const elsewhere = `SET search_path TO ${other};`;
  assert.equal(sql(`${elsewhere} SELECT ${schema}.save_edit('path','jo','a',0,'{"v":1}')`), '1');
  assert.equal(sql(`${elsewhere} SELECT * FROM ${schema}.read_draft('path')`), '1|{"v": 1}');
  assert.equal(sql(`SELECT count(*) FROM ${other}.edits`), '0');
  // PostgreSQL searches temporary tables first unless pg_temp is listed last.
  assert.equal(sql(`CREATE TEMP TABLE edits (LIKE ${schema}.edits); SELECT revision FROM read_draft('path')`), '1');
  assert.equal(sql(`CREATE TEMP TABLE edits (LIKE ${schema}.edits); SELECT save_edit('path','jo','b',1,'{"v":2}')`), '2');
  assert.equal(sql("SELECT * FROM read_draft('path')"), '2|{"v": 2}');
});

test('a save refuses isolation levels that would hide the previous writer', () => {
  sql("INSERT INTO drafts(id) VALUES ('isolation')");
  for (const level of ['REPEATABLE READ', 'SERIALIZABLE']) {
    assert.throws(() => sql(`BEGIN ISOLATION LEVEL ${level}; SELECT save_edit('isolation','jo','a',0,'{}'); COMMIT`),
      /save_edit requires READ COMMITTED/);
  }
  assert.equal(sql("SELECT count(*) FROM edits WHERE draft='isolation'"), '0');
});

test('setup refuses unless its one named schema exists', () => {
  const other = schema + '_refused';
  sql(`CREATE SCHEMA ${other}`);
  // RESET would return to the schema in PGOPTIONS, so a silent fallback would land in this run's tables.
  for (const path of [`''`, 'absent_schema', `absent_schema, ${other}`, `${other}, absent_schema`, 'pg_temp']) {
    assert.throws(() => script(`SET search_path TO ${path}; ${setup}`), /draft setup needs search_path/, path);
  }
  // A temporary schema has a real name too, once something is in it.
  assert.throws(() => script(`CREATE TEMP TABLE drafts (id text);
    SELECT set_config('search_path', pg_my_temp_schema()::regnamespace::text, false); ${setup}`), /draft setup needs search_path/);
  assert.equal(sql(`SELECT count(*) FROM pg_class WHERE relnamespace = '${other}'::regnamespace`), '0');
});

test('setup is all or nothing even when run statement by statement', () => {
  const failed = schema + '_failed';
  script(`CREATE SCHEMA ${failed}; CREATE FUNCTION ${failed}.read_draft(target text) RETURNS integer LANGUAGE sql AS 'SELECT 1';`);
  assert.throws(() => script(`SET search_path TO ${failed}; ${setup}`), /cannot change return type/);
  assert.equal(sql(`SELECT count(*) FROM pg_class WHERE relnamespace = '${failed}'::regnamespace`), '0');

  const applied = schema + '_applied';
  script(`CREATE SCHEMA ${applied}; SET search_path TO ${applied}; ${setup} INSERT INTO drafts VALUES ('d');`);
  assert.equal(script(`CREATE TEMP TABLE drafts AS SELECT 'd'::text AS id; CREATE TEMP TABLE edits (LIKE ${applied}.edits);
    SELECT ${applied}.save_edit('d','jo','a',0,'{}');`), '1');
  assert.equal(sql(`SELECT count(*) FROM ${applied}.edits`), '1');
});

test('a save fails rather than using temporary tables when its schema is gone', () => {
  const old = schema + '_old';
  const renamed = schema + '_renamed';
  sql(`CREATE SCHEMA ${old}; SET search_path TO ${old}; ${setup}; INSERT INTO drafts(id) VALUES ('d')`);
  sql(`ALTER SCHEMA ${old} RENAME TO ${renamed}`);
  const decoy = `CREATE TEMP TABLE drafts AS SELECT 'd'::text AS id; CREATE TEMP TABLE edits (LIKE ${renamed}.edits);`;
  assert.throws(() => sql(`${decoy} SELECT ${renamed}.save_edit('d','jo','a',0,'{}')`), /does not exist/);
  assert.throws(() => sql(`${decoy} SELECT * FROM ${renamed}.read_draft('d')`), /does not exist/);
  // Setup under the new name restores saving without touching the draft.
  sql(`SET search_path TO ${renamed}; ${setup}`);
  assert.equal(sql(`${decoy} SELECT ${renamed}.save_edit('d','jo','a',0,'{}')`), '1');
});

test('two first-time setups at once both succeed', { timeout: 40000 }, async t => {
  const fresh = schema + '_fresh';
  sql(`CREATE SCHEMA ${fresh}`);
  const first = openSession(t);
  const second = openSession(t);
  const pid = `SET search_path TO ${fresh}; SELECT pg_backend_pid()`;
  const firstPid = await first.ask(pid);
  const secondPid = await second.ask(pid);
  const begin = `BEGIN; ${setup}; SELECT 'ready'`;
  assert.equal(await first.ask(begin), 'ready');
  const waiting = second.ask(begin);
  waiting.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(secondPid, firstPid);
  assert.equal(await first.ask("COMMIT; SELECT 'committed'"), 'committed');
  assert.equal(await waiting, 'ready');
  assert.equal(await second.ask("COMMIT; SELECT 'committed'"), 'committed');
  await first.finish();
  await second.finish();
  assert.equal(sql(`SELECT count(*) FROM ${fresh}.drafts`), '0');
});

test('a session that ends early reports its error to a late caller', { timeout: 40000 }, async t => {
  const session = openSession(t);
  await assert.rejects(session.ask('SELECT 1/0'), /division by zero/);
  await assert.rejects(session.ask('SELECT 1'), /session ended with 3/);
});

test('a writer blocked on the same draft becomes stale, then retries', { timeout: 40000 }, async t => {
  sql("INSERT INTO drafts(id) VALUES ('race'), ('elsewhere')");
  const winner = openSession(t);
  const loser = openSession(t);
  const winnerPid = await winner.ask('SELECT pg_backend_pid()');
  const loserPid = await loser.ask('SELECT pg_backend_pid()');

  assert.equal(await winner.ask(`BEGIN; SELECT save_edit('race','jo','left',0,'{"v":"left"}')`), '1');
  const losing = loser.ask(`SELECT save_edit('race','ana','right',0,'{"v":"right"}')`);
  losing.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(loserPid, winnerPid);
  // Only this draft is locked. A read does not wait and does not show the uncommitted edit.
  assert.equal(sql(`SELECT save_edit('elsewhere','ana','right',0,'{}')`), '1');
  const read = "SELECT revision, actor, body FROM edits WHERE draft='race' ORDER BY revision";
  assert.equal(sql(read), '');
  assert.equal(sql("SELECT revision, body IS NULL FROM read_draft('race')"), '0|t');

  assert.equal(await winner.ask("COMMIT; SELECT 'committed'"), 'committed');
  assert.equal(await losing, 'stale');
  assert.equal(sql(read), '1|jo|{"v": "left"}');
  assert.equal(await loser.ask("SELECT * FROM read_draft('race')"), '1|{"v": "left"}');

  // Reconciled: same operation, new base. A stale reply left no receipt to conflict with it.
  const retry = `SELECT save_edit('race','ana','right',1,'{"v":"right"}')`;
  assert.equal(await loser.ask(retry), '2');
  assert.equal(await loser.ask(retry), '2');
  // The operation now has a receipt at base 1, so its original base is changed intent.
  assert.equal(await loser.ask(`SELECT save_edit('race','ana','right',0,'{"v":"right"}')`), 'mismatch');
  assert.equal(sql(read), '1|jo|{"v": "left"}\n2|ana|{"v": "right"}');
  await winner.finish();
  await loser.finish();
});
