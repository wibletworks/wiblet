import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { draftGateway, type Body, type Host } from './gateway.ts';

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
    // For any one statement with bound values. A marker row shows where its rows end.
    async value(statement: string, values: string[]) {
      const end = randomUUID();
      const bound = values.map(v => `'${v.replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'`).join(' ');
      let line = await this.ask(`${statement} \\bind ${bound} \\g\nSELECT '${end}'`);
      const first = line === end ? undefined : line;
      while (line !== end) line = (await lines.next()).value ?? assert.fail(errors);
      return first;
    },
    abandon() { child.stdin.end(); }, // PostgreSQL rolls back an open transaction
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

test('the database ties each opaque draft ID to one site and name for good', () => {
  const make = (site: string, name: string) => sql(`SELECT create_draft('${site}','${name}')`);
  const north = make('map-north', 'home');
  const south = make('map-south', 'home');
  for (const id of [north, south]) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(north, south);
  assert.throws(() => make('map-north', 'home'), /duplicate key/);
  assert.throws(() => make('', 'home'), /violates check constraint/);
  assert.throws(() => make('map-north', ''), /violates check constraint/);
  // One stored draft cannot appear on a second site, or twice on one.
  for (const site of ['map-south', 'map-north']) {
    assert.throws(() => sql(`INSERT INTO site_drafts(site, name, draft) VALUES ('${site}','copy','${north}')`), /duplicate key/);
  }
  assert.throws(() => sql("INSERT INTO site_drafts(site, name, draft) VALUES ('map-south','ghost','no-such-draft')"), /foreign key/);
  for (const change of ["UPDATE site_drafts SET site='map-south', name='moved'", "UPDATE site_drafts SET name='renamed'", 'DELETE FROM site_drafts']) {
    assert.throws(() => sql(`${change} WHERE draft='${north}'`), /site mapping cannot change/);
  }
  // In a schema of its own, in case the refusal is missing.
  const other = schema + '_emptied';
  sql(`CREATE SCHEMA ${other}; SET search_path TO ${other}; ${setup}; SELECT create_draft('map-north','home')`);
  assert.throws(() => sql(`TRUNCATE ${other}.site_drafts CASCADE`), /site mapping cannot change/);
  assert.throws(() => sql(`TRUNCATE ${other}.drafts CASCADE`), /cannot change/); // more than one table refuses
  assert.equal(sql("SELECT site, name, draft FROM site_drafts WHERE site LIKE 'map-%' ORDER BY site"),
    `map-north|home|${north}\nmap-south|home|${south}`);
  assert.equal(sql("SELECT count(*) FROM drafts d WHERE NOT EXISTS (SELECT FROM site_drafts m WHERE m.draft = d.id) AND d.id ~ '^[0-9a-f]{8}-'"), '0');
});

/** Grants one action on named fields. A null expiry lasts until revoked. */
const allow = (actor: string, site: string, name: string, action: 'read' | 'save', fields: string[], expires = 'NULL') =>
  sql(`INSERT INTO draft_grants(site, name, actor, action, field, expires_at)
    SELECT '${site}', '${name}', '${actor}', '${action}', unnest('{${fields}}'::text[]), ${expires}`);

test('a read returns only the fields granted on that site now', () => {
  const load = (site: string, name: string, actor: string) => sql(`SELECT * FROM load_draft('${site}','${name}','${actor}')`);
  const north = sql("SELECT create_draft('read-north','home')");
  sql("SELECT create_draft('read-south','home')");
  allow('ed', 'read-north', 'home', 'read', ['title', 'opens']);
  assert.equal(load('read-north', 'home', 'ed'), '0|{}');
  sql(`SELECT save_edit('${north}','owner','a',0,'{"title":"Open day","fee":"SECRET","opens":null}')`);
  assert.equal(load('read-north', 'home', 'ed'), '1|{"opens": null, "title": "Open day"}');

  // No row in every case where nothing may be read, whether or not something is there.
  allow('writer', 'read-north', 'home', 'save', ['title']);
  allow('late', 'read-north', 'home', 'read', ['title'], "now() - interval '1 second'");
  for (const [site, name, actor] of [['read-south', 'home', 'ed'], ['read-north', 'absent', 'ed'], ['read-north', north, 'ed'],
    ['read-north', 'home', 'nobody'], ['read-north', 'home', 'writer'], ['read-north', 'home', 'late']]) {
    assert.equal(load(site, name, actor), '', `${site} ${name} ${actor}`);
  }
  // A grant names a field that need not exist. The reader still learns nothing about the others.
  allow('odd', 'read-north', 'home', 'read', ['nothing-here']);
  assert.equal(load('read-north', 'home', 'odd'), '1|{}');

  sql("DELETE FROM draft_grants WHERE actor='ed' AND field='opens'");
  assert.equal(load('read-north', 'home', 'ed'), '1|{"title": "Open day"}');
  sql("DELETE FROM draft_grants WHERE actor='ed'");
  assert.equal(load('read-north', 'home', 'ed'), '');
  // An older snapshot could still show a grant that has gone.
  assert.throws(() => sql("BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT * FROM load_draft('read-north','home','writer'); COMMIT"), /READ COMMITTED/);
});

test('the database refuses a grant that is vague or points nowhere', () => {
  sql("SELECT create_draft('grant-north','home')");
  assert.throws(() => allow('ed', 'grant-south', 'home', 'read', ['title']), /foreign key/);
  assert.throws(() => allow('ed', 'grant-north', 'absent', 'read', ['title']), /foreign key/);
  assert.throws(() => allow('ed', 'grant-north', 'home', 'publish' as never, ['title']), /check constraint/);
  assert.throws(() => allow('', 'grant-north', 'home', 'read', ['title']), /check constraint/);
  assert.throws(() => allow('ed', 'grant-north', 'home', 'read', ['NULL']), /null value/);
});

const store = (site: string, name: string, actor: string, op: string, base: number, body: Body) =>
  sql(`SELECT save_draft('${site}','${name}','${actor}','${op}',${base},'${JSON.stringify(body)}')`);

test('a save changes granted fields and keeps every other field intact', () => {
  const id = sql("SELECT create_draft('save-north','home')");
  const latest = () => JSON.parse(sql(`SELECT body FROM read_draft('${id}')`));
  sql(`SELECT save_edit('${id}','owner','seed',0,'{"title":"Old","opens":"2027-02-12","fee":"SECRET"}')`);
  allow('ed', 'save-north', 'home', 'read', ['title', 'opens', 'note']);
  allow('ed', 'save-north', 'home', 'save', ['title', 'note', 'fee']);
  const ed = (op: string, base: number, body: Body) => store('save-north', 'home', 'ed', op, base, body);

  // The withheld fee is neither sent nor lost.
  assert.equal(ed('a', 1, { title: 'New', opens: '2027-02-12' }), '2');
  assert.deepEqual(latest(), { title: 'New', opens: '2027-02-12', fee: 'SECRET' });
  // Readable but not savable: unchanged is fine, changed is not. An addition counts as a change.
  assert.equal(ed('b', 2, { title: 'New', opens: '2027-03-01' }), 'denied');
  // Naming a withheld field is refused alike for the right value, a wrong one and a field that is not there,
  // even with a grant to save it. Otherwise the reply would confirm a guess.
  for (const extra of [{ fee: 'SECRET' }, { fee: 'guess' }, { fee: null }, { imaginary: 1 }]) {
    assert.equal(ed('c', 2, { title: 'New', opens: '2027-02-12', ...extra }), 'denied');
    assert.equal(ed('a', 1, { title: 'New', opens: '2027-02-12', ...extra }), 'denied');
  }
  // Leaving out a readable field never deletes it. Clear a field by sending null.
  assert.equal(ed('d', 2, { title: 'Newer' }), 'stale');
  assert.equal(ed('d', 2, { title: null, opens: '2027-02-12', note: 'added' }), '3');
  assert.deepEqual(latest(), { title: null, opens: '2027-02-12', note: 'added', fee: 'SECRET' });

  // A change to a withheld field still moves the revision, and the next save builds on it.
  sql(`SELECT save_edit('${id}','owner','fee',3,'{"title":null,"opens":"2027-02-12","note":"added","fee":"RAISED"}')`);
  assert.equal(ed('e', 3, { title: 'Late', opens: '2027-02-12', note: 'added' }), 'stale');
  assert.equal(ed('e', 4, { title: 'Late', opens: '2027-02-12', note: 'added' }), '5');
  assert.equal(latest().fee, 'RAISED');
  // Saving takes both grants on some field. Otherwise an empty body would report whether a revision is current.
  allow('blind', 'save-north', 'home', 'save', ['fee']);
  assert.equal(store('save-north', 'home', 'blind', 'g', 5, {}), 'denied');
  allow('blind', 'save-north', 'home', 'read', ['title']);
  for (const base of [4, 5]) assert.equal(store('save-north', 'home', 'blind', 'g', base, {}), 'denied');
  assert.equal(ed('f', 5, 7 as never), 'invalid');
  assert.equal(ed('', 5, {}), 'invalid');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '5');
});

test('a retry needs the same current grants and settles by what was sent', () => {
  const id = sql("SELECT create_draft('retry-north','home')");
  sql(`SELECT save_edit('${id}','owner','seed',0,'{"title":"Old","fee":"SECRET"}')`);
  allow('ed', 'retry-north', 'home', 'read', ['title', 'note']);
  allow('ed', 'retry-north', 'home', 'save', ['title', 'note']);
  const ed = (op: string, base: number, body: Body) => store('retry-north', 'home', 'ed', op, base, body);
  assert.equal(ed('a', 1, { title: 'New', note: 'x' }), '2');
  assert.equal(ed('b', 2, { title: 'Newest', note: 'x' }), '3');
  assert.equal(ed('a', 1, { note: 'x', title: 'New' }), '2');
  // Different intent, including one that only sends less.
  for (const body of [{ title: 'New' }, { title: 'New', note: 'y' }] as Body[]) assert.equal(ed('a', 1, body), 'mismatch');
  assert.equal(ed('a', 2, { title: 'New', note: 'x' }), 'mismatch');

  // Gaining a field must not turn an old retry into something else, nor a stale screen into a deletion.
  allow('ed', 'retry-north', 'home', 'read', ['fee']);
  allow('ed', 'retry-north', 'home', 'save', ['fee']);
  assert.equal(ed('a', 1, { title: 'New', note: 'x' }), '2');
  assert.equal(ed('c', 3, { title: 'Next', note: 'x' }), 'stale');
  assert.match(sql(`SELECT body FROM read_draft('${id}')`), /SECRET/);

  // Losing the right to a field the attempt changed, or to see one it named, ends the retry.
  sql("DELETE FROM draft_grants WHERE actor='ed' AND action='save' AND field='note'");
  assert.equal(ed('a', 1, { title: 'New', note: 'x' }), 'denied');
  assert.equal(ed('b', 2, { title: 'Newest', note: 'x' }), '3'); // b did not change the note
  sql("DELETE FROM draft_grants WHERE actor='ed' AND action='read' AND field='note'");
  assert.equal(ed('b', 2, { title: 'Newest', note: 'x' }), 'denied');
  sql("DELETE FROM draft_grants WHERE actor='ed' AND action='save'");
  assert.equal(ed('b', 2, { title: 'Newest' }), 'denied');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '3');
});

test('a grant that expires while a save waits stops that save', { timeout: 40000 }, async t => {
  const id = sql("SELECT create_draft('expire-north','home')");
  allow('ed', 'expire-north', 'home', 'read', ['title']);
  const holder = openSession(t);
  const saver = openSession(t);
  const holderPid = await holder.ask('SELECT pg_backend_pid()');
  const saverPid = await saver.ask('SELECT pg_backend_pid()');
  await holder.ask(`BEGIN; SELECT id FROM drafts WHERE id='${id}' FOR UPDATE`);
  allow('ed', 'expire-north', 'home', 'save', ['title'], "clock_timestamp() + interval '1 second'");
  const saving = saver.ask(`SELECT save_draft('expire-north','home','ed','a',0,'{"title":"x"}')`);
  saving.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(saverPid, holderPid);
  sql("SELECT pg_sleep_until((SELECT expires_at FROM draft_grants WHERE site='expire-north' AND action='save'))");
  await holder.ask("COMMIT; SELECT 'done'");
  assert.equal(await saving, 'denied');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '0');
});

/** Two connections to one draft that `ed` may read and save, for racing a save against a revocation. */
async function contest(t: TestContext, site: string) {
  const id = sql(`SELECT create_draft('${site}','home')`);
  allow('ed', site, 'home', 'read', ['title']);
  allow('ed', site, 'home', 'save', ['title']);
  const [saver, revoker] = [openSession(t), openSession(t)];
  return {
    id, saver, revoker,
    saverPid: await saver.ask('SELECT pg_backend_pid()'), revokerPid: await revoker.ask('SELECT pg_backend_pid()'),
    save: `SELECT save_draft('${site}','home','ed','a',0,'{"title":"x"}')`,
    revoke: `DELETE FROM draft_grants WHERE site='${site}' AND actor='ed' AND action='save'; SELECT 'revoked'`,
    edits: () => sql(`SELECT count(*) FROM edits WHERE draft='${id}'`),
  };
}

test('a revocation that starts first stops a waiting save', { timeout: 40000 }, async t => {
  for (const [end, site] of [['COMMIT', 'first-north'], ['ROLLBACK', 'undone-north']]) {
    const c = await contest(t, site!);
    assert.equal(await c.revoker.ask(`BEGIN; ${c.revoke}`), 'revoked');
    const saving = c.saver.ask(c.save);
    saving.catch(() => {}); // still awaited below unless an earlier check fails
    await untilBlocked(c.saverPid, c.revokerPid);
    await c.revoker.ask(`${end}; SELECT 'done'`);
    assert.equal(await saving, end === 'COMMIT' ? 'denied' : '1');
    assert.equal(c.edits(), end === 'COMMIT' ? '0' : '1');
  }
});

test('a revocation is not reported until a save already in progress has finished', { timeout: 40000 }, async t => {
  // Narrowing a grant by any route must wait, not only deleting it.
  for (const [i, change] of [null, 'UPDATE draft_grants SET expires_at = now()', "UPDATE draft_grants SET action='read', field='other'"].entries()) {
    const c = await contest(t, `second-north-${i}`);
    assert.equal(await c.saver.ask(`BEGIN; ${c.save}`), '1');
    const revoke = change ? `${change} WHERE site='second-north-${i}' AND action='save'; SELECT 'revoked'` : c.revoke;
    const revoking = c.revoker.ask(revoke);
    revoking.catch(() => {});
    await untilBlocked(c.revokerPid, c.saverPid);
    await c.saver.ask("COMMIT; SELECT 'done'");
    assert.equal(await revoking, 'revoked');
    assert.equal(await c.saver.ask(c.save), 'denied');
    assert.equal(c.edits(), '1');
  }
});

test('a stuck transaction makes saves and revocations fail in bounded time', { timeout: 60000 }, async t => {
  const c = await contest(t, 'stuck-north');
  const holder = openSession(t);
  const holderPid = await holder.ask('SELECT pg_backend_pid()');
  await holder.ask(`BEGIN; SELECT id FROM drafts WHERE id='${c.id}' FOR UPDATE`);
  const started = Date.now();
  // The revocation joins first. Behind the save it would wait twice, past this harness's statement limit.
  const revoking = assert.rejects(c.revoker.ask(c.revoke), /lock timeout/).then(() => Date.now() - started);
  await untilBlocked(c.revokerPid, holderPid);
  const saving = assert.rejects(c.saver.ask(c.save), /lock timeout/).then(() => Date.now() - started);
  const saveTook = await saving;
  await holder.ask("SELECT 'still here'");
  const revokeTook = await revoking;
  assert.ok(saveTook >= 2900 && saveTook < 6000, `save gave up after ${saveTook} ms`);
  assert.ok(revokeTook >= 7900 && revokeTook > saveTook, `revocation gave up after ${revokeTook} ms`);
  assert.equal(c.edits(), '0');
  // A second revocation of the same row, and setup, stop at the grant itself before reaching the draft.
  await holder.ask("COMMIT; SELECT 'done'");
  const [second, upgrade] = [openSession(t), openSession(t)];
  await holder.ask(`BEGIN; ${c.revoke}`);
  const again = Date.now();
  const late = [assert.rejects(second.ask(c.revoke), /lock timeout/), assert.rejects(upgrade.ask(`${setup} SELECT 'ready'`), /lock timeout/)];
  await delay(4000);
  await holder.ask("SELECT 'still here'");
  await Promise.all(late);
  assert.ok(Date.now() - again < 9900, 'these waits must end before the 10 second statement limit');
  await holder.ask("ROLLBACK; BEGIN; SELECT 'undone'");
  // A revocation that failed changed nothing. Its caller has the error and must try again.
  await holder.ask("COMMIT; SELECT 'done'");
  assert.equal(sql(c.save), '1');
  sql(c.revoke);
  assert.equal(sql(c.save), 'denied');
});

// Synthetic stand-in for the host's database driver, which is not decided here.
function host(t: TestContext): Host {
  return {
    async transact(run) {
      const session = openSession(t);
      try {
        await session.ask("BEGIN; SELECT 'open'");
        const result = await run((statement, values) => session.value(statement, values));
        assert.equal(await session.ask("COMMIT; SELECT 'committed'"), 'committed');
        return result;
      } finally { session.abandon(); }
    },
  };
}
const edit = (operationId: string, baseRevision: number, body: Body, draftId = 'home') => ({ draftId, operationId, baseRevision, body });
const denied = { status: 'denied' };
const saved = (revision: number) => ({ status: 'saved', revision });
const holds = (revision: number, body: Body, readOnly: string[] = [], draftId = 'home') => ({ status: 'ok', draft: { draftId, revision, body, readOnly } });

test('the gateway acts only as the session’s actor on the session’s site', { timeout: 40000 }, async t => {
  const north = sql("SELECT create_draft('gate-north','home')");
  const south = sql("SELECT create_draft('gate-south','home')");
  for (const action of ['read', 'save'] as const) {
    allow('jo', 'gate-north', 'home', action, ['v']);
    allow('bo', 'gate-south', 'home', action, ['v']);
  }
  allow('ana', 'gate-north', 'home', 'read', ['v']);
  const h = host(t);
  const statements = new Set<string>();
  const jo = draftGateway({ transact: run => h.transact(value => run((statement, values) => {
    if (statement.includes('$')) statements.add(statement);
    return value(statement, values);
  })) }, 'jo', 'gate-north');

  assert.deepEqual(await jo.read('home'), holds(0, {}));
  // A name in the request is not an identity.
  const claimed = { ...edit('a', 0, { v: 'private' }), actor: 'bo', site: 'gate-south' };
  assert.deepEqual(await jo.save(claimed), saved(1));
  assert.equal(sql(`SELECT actor, draft FROM edits WHERE draft IN ('${north}','${south}')`), `jo|${north}`);
  // Some drivers declare every value as text rather than leaving the type open.
  assert.equal(statements.size, 2);
  for (const s of statements) sql(`PREPARE typed(${[...new Set(s.match(/\$\d/g))].fill('text')}) AS ${s}`);

  const ana = draftGateway(h, 'ana', 'gate-north');
  assert.deepEqual(await ana.read('home'), holds(1, { v: 'private' }, ['v']));
  assert.deepEqual(await ana.save(edit('b', 1, { v: 'no' })), denied);
  // The same draft name on another site is a different draft. Hidden, absent and stored IDs look alike.
  assert.deepEqual(await draftGateway(h, 'bo', 'gate-south').read('home'), holds(0, {}));
  const elsewhere = draftGateway(h, 'jo', 'gate-south');
  for (const id of ['home', south, north, 'absent']) {
    assert.deepEqual(await elsewhere.read(id), denied);
    assert.deepEqual(await elsewhere.save(edit('a', 0, { v: 'private' }, id)), denied);
  }

  // Losing the right to save also ends retries, without saying whether the edit was stored.
  sql("DELETE FROM draft_grants WHERE actor='jo' AND action='save'");
  assert.deepEqual(await jo.save(edit('a', 0, { v: 'private' })), denied);
  assert.deepEqual(await jo.save(edit('a', 0, { v: 'other' })), denied);
  assert.equal((await jo.read('home')).status, 'ok');
  sql("DELETE FROM draft_grants WHERE actor='jo'");
  assert.deepEqual(await jo.read('home'), denied);
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft IN ('${north}','${south}')`), '1');
});

test('the gateway edits a title beside a protected fee it neither shows nor loses', { timeout: 40000 }, async t => {
  const id = sql("SELECT create_draft('fee-north','home')");
  sql(`SELECT save_edit('${id}','owner','seed',0,'{"title":"Old","fee":"SECRET"}')`);
  allow('ed', 'fee-north', 'home', 'read', ['title']);
  allow('ed', 'fee-north', 'home', 'save', ['title']);
  const replies: unknown[] = [];
  const gate = draftGateway(host(t), 'ed', 'fee-north');
  const save = async (r: ReturnType<typeof edit>) => { const reply = await gate.save(r); replies.push(reply); return reply; };
  const seen = await gate.read('home');
  replies.push(seen);
  assert.deepEqual(seen, holds(1, { title: 'Old' }));
  assert.deepEqual(await save(edit('a', 1, { title: 'New' })), saved(2));
  assert.deepEqual(await save(edit('a', 1, { title: 'New' })), saved(2));
  assert.deepEqual(await save(edit('b', 2, { title: 'New', fee: 'SECRET' })), denied);
  assert.deepEqual(await save(edit('b', 2, { title: 'New', nothing: 'here' })), denied);
  assert.doesNotMatch(JSON.stringify(replies), /SECRET|fee/);
  assert.deepEqual(JSON.parse(sql(`SELECT body FROM read_draft('${id}')`)), { title: 'New', fee: 'SECRET' });
});

test('a read names the fields the actor can see but not save, and nothing else', { timeout: 60000 }, async t => {
  const id = sql("SELECT create_draft('only-north','home')");
  sql("SELECT create_draft('only-south','home')");
  sql(`SELECT save_edit('${id}','owner','seed',0,'{"title":"Old","note":"","credit":null,"opens":"2027-02-12","__proto__":1,"fee":"SECRET"}')`);
  allow('ed', 'only-north', 'home', 'read', ['title', 'note', 'credit', 'opens', '__proto__', 'unset', 'ready']);
  // Saving the fee is granted but seeing it is not. The last two have no stored value.
  allow('ed', 'only-north', 'home', 'save', ['title', 'note', 'fee', 'ready']);
  allow('ed', 'only-south', 'home', 'save', ['opens']); // another site's grant changes nothing here
  let asked = 0;
  const h = host(t);
  const ed = draftGateway({ transact: run => h.transact(value => run((statement, values) => {
    if (values.length) asked++;
    return value(statement, values);
  })) }, 'ed', 'only-north');
  const body: Body = JSON.parse('{"title":"Old","note":"","credit":null,"opens":"2027-02-12","__proto__":1}');
  // Empty text and null are present. A field with no stored value is in neither place, like a withheld one.
  assert.deepEqual(await ed.read('home'), holds(1, body, ['__proto__', 'credit', 'opens']));
  assert.equal(asked, 1, 'body and readOnly must come from one statement, or a change between two could split them');

  // What a read says matches what a save then does.
  assert.deepEqual(await ed.save(edit('a', 1, { ...body, ['__proto__']: 1, credit: 'x' })), denied);
  const next = JSON.parse(JSON.stringify(body).replace('Old', 'New').replace('"note":""', '"note":"x"')) as Body;
  assert.deepEqual(await ed.save(edit('a', 1, next)), saved(2));
  // The server accepts a first value for a granted field, though the read could not advertise it.
  next.ready = 'first';
  assert.deepEqual(await ed.save(edit('b', 2, next)), saved(3));
  assert.deepEqual(await ed.read('home'), holds(3, next, ['__proto__', 'credit', 'opens']));

  allow('viewer', 'only-north', 'home', 'read', ['title', 'note']);
  assert.deepEqual(await draftGateway(h, 'viewer', 'only-north').read('home'), holds(3, { title: 'New', note: 'x' }, ['note', 'title']));
  allow('owner', 'only-north', 'home', 'read', ['title']);
  allow('owner', 'only-north', 'home', 'save', ['title']);
  assert.deepEqual(await draftGateway(h, 'owner', 'only-north').read('home'), holds(3, { title: 'New' }, []));
  assert.deepEqual(await draftGateway(h, 'ed', 'only-south').read('home'), denied);
});

test('after a denied save, a fresh read shows current access and nothing is resent for the person', { timeout: 60000 }, async t => {
  const id = sql("SELECT create_draft('narrow-north','home')");
  sql(`SELECT save_edit('${id}','owner','seed',0,'{"title":"Old","note":"n","fee":"SECRET"}')`);
  for (const action of ['read', 'save'] as const) allow('ed', 'narrow-north', 'home', action, ['title', 'note']);
  const h = host(t);
  const ed = draftGateway(h, 'ed', 'narrow-north');
  const lossy = draftGateway({ transact: async run => { await h.transact(run); throw new Error('reply lost'); } }, 'ed', 'narrow-north');
  const replies: unknown[] = [];
  const seen = async (reply: Promise<unknown>) => { replies.push(await reply); return replies.at(-1); };
  const drop = (action: string, field: string) =>
    sql(`DELETE FROM draft_grants WHERE site='narrow-north' AND actor='ed' AND action='${action}' AND field='${field}'`);
  const edits = () => sql(`SELECT count(*) FROM edits WHERE draft='${id}'`);
  assert.deepEqual(await seen(ed.read('home')), holds(1, { title: 'Old', note: 'n' }, []));

  // One save lands but its reply is lost, then the note becomes read-only.
  const both = edit('a', 1, { title: 'New', note: 'changed' });
  await assert.rejects(lossy.save(both), /reply lost/);
  drop('save', 'note');
  assert.deepEqual(await seen(ed.save(both)), denied);
  assert.deepEqual(await seen(ed.read('home')), holds(2, { title: 'New', note: 'changed' }, ['note']));
  // Trimming the refused request to fit is a different intent, not a retry.
  assert.deepEqual(await seen(ed.save(edit('a', 1, { title: 'New', note: 'n' }))), { status: 'mismatch' });

  // A whole edit is refused when part of it is. The title does not slip through.
  const mixed = edit('b', 2, { title: 'Newer', note: 'again' });
  for (let i = 0; i < 2; i++) assert.deepEqual(await seen(ed.save(mixed)), denied);
  assert.equal(edits(), '2');
  assert.deepEqual(await seen(ed.read('home')), holds(2, { title: 'New', note: 'changed' }, ['note']));
  assert.deepEqual(await seen(ed.save(edit('c', 2, { title: 'Newer', note: 'changed' }))), saved(3));

  // Losing sight of the note removes it from both places. Naming it is then refused like any guess.
  drop('read', 'note');
  assert.deepEqual(await seen(ed.save(edit('d', 3, { title: 'Last', note: 'changed' }))), denied);
  assert.deepEqual(await seen(ed.save(edit('d', 3, { title: 'Last', invented: 1 }))), denied);
  const narrowed = await seen(ed.read('home'));
  assert.deepEqual(narrowed, holds(3, { title: 'Newer' }, []));
  assert.doesNotMatch(JSON.stringify(narrowed), /note|invented/);

  // Expiry counts at once, without anyone deleting a row.
  sql("UPDATE draft_grants SET expires_at = clock_timestamp() WHERE site='narrow-north' AND actor='ed' AND action='save'");
  assert.deepEqual(await seen(ed.save(edit('e', 3, { title: 'Late' }))), denied);
  assert.deepEqual(await seen(ed.read('home')), holds(3, { title: 'Newer' }, ['title']));
  drop('read', 'title');
  assert.deepEqual(await seen(ed.save(edit('e', 3, { title: 'Late' }))), denied);
  assert.deepEqual(await seen(ed.read('home')), denied);

  // Access given back shows up in the next read, including fields never seen before.
  allow('ed', 'narrow-north', 'home', 'read', ['title']);
  assert.deepEqual(await seen(ed.read('home')), holds(3, { title: 'Newer' }, ['title']));
  assert.doesNotMatch(JSON.stringify(replies), /fee|SECRET/);
  allow('ed', 'narrow-north', 'home', 'read', ['fee']);
  assert.deepEqual(await ed.read('home'), holds(3, { title: 'Newer', fee: 'SECRET' }, ['fee', 'title']));
  assert.equal(edits(), '3');
});

test('a read during an uncommitted access change shows the old access whole', { timeout: 40000 }, async t => {
  const c = await contest(t, 'half-north');
  sql(`SELECT save_edit('${c.id}','owner','seed',0,'{"title":"x","note":"y"}')`);
  allow('ed', 'half-north', 'home', 'read', ['note']);
  const ed = draftGateway(host(t), 'ed', 'half-north');
  // Editing moves from the title to the note in one transaction.
  await c.revoker.ask(`BEGIN; UPDATE draft_grants SET field='note' WHERE site='half-north' AND action='save'; SELECT 'moved'`);
  assert.deepEqual(await ed.read('home'), holds(1, { title: 'x', note: 'y' }, ['note']));
  await c.revoker.ask("COMMIT; SELECT 'done'");
  assert.deepEqual(await ed.read('home'), holds(1, { title: 'x', note: 'y' }, ['title']));
});

test('a save grant that expires during a read is reported as gone', { timeout: 40000 }, async t => {
  // Slow the policy down, in a schema of its own, so that expiry falls between its two answers.
  const slow = schema + '_slow';
  const start = "BEGIN\n  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN\n    RAISE EXCEPTION 'draft access";
  assert.equal(setup.split(start).length, 2);
  sql(`CREATE SCHEMA ${slow}; SET search_path TO ${slow}; ${setup.replace(start, start.replace('BEGIN', 'BEGIN PERFORM pg_sleep(0.4);'))}`);
  sql(`SET search_path TO ${slow}; SELECT save_edit(create_draft('slow','home'),'owner','seed',0,'{"title":"x"}');
    INSERT INTO draft_grants SELECT 'slow', 'home', 'ed', unnest('{read,save}'::text[]), 'title'`);
  const { transact } = host(t);
  const ed = draftGateway({ transact: run => transact(async value => {
    await value("SELECT set_config('search_path', $1, true)", [slow]);
    await value("UPDATE draft_grants SET expires_at = clock_timestamp() + interval '0.6 seconds' WHERE action = $1", ['save']);
    return run(value);
  }) }, 'ed', 'slow');
  assert.deepEqual(await ed.read('home'), holds(1, { title: 'x' }, ['title']));
});

// Stable field IDs as a site might declare them for an exhibition. Synthetic; nothing installs them.
const exhibition = ['title', 'opens', 'closes', 'artist', 'cover', 'summary', 'fee'];
const declare = (site: string, name: string, fields: string[]) => sql(`SELECT create_draft('${site}','${name}','{${fields}}'::text[])`);

test('a new draft shows its declared fields as empty from the first read', { timeout: 60000 }, async t => {
  const id = declare('new-north', 'spring', exhibition);
  allow('ed', 'new-north', 'spring', 'read', ['title', 'opens', 'cover', 'summary', 'undeclared']);
  allow('ed', 'new-north', 'spring', 'save', ['title', 'summary', 'fee']);
  const h = host(t);
  const ed = draftGateway(h, 'ed', 'new-north');
  const blank = { title: null, opens: null, cover: null, summary: null };
  // The fee is withheld and `undeclared` does not exist. Neither is named.
  assert.deepEqual(await ed.read('spring'), holds(0, blank, ['cover', 'opens'], 'spring'));
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '0', 'creating a draft is not somebody’s edit');
  allow('viewer', 'new-north', 'spring', 'read', ['title']);
  assert.deepEqual(await draftGateway(h, 'viewer', 'new-north').read('spring'), holds(0, { title: null }, ['title'], 'spring'));
  allow('writer', 'new-north', 'spring', 'save', ['title']);
  for (const actor of ['writer', 'nobody']) assert.deepEqual(await draftGateway(h, actor, 'new-north').read('spring'), denied);
  assert.deepEqual(await ed.read('absent'), denied);

  // Access changes before the first edit, while the revision is still 0.
  sql("DELETE FROM draft_grants WHERE site='new-north' AND actor='ed' AND (field='summary' AND action='save' OR field='cover')");
  assert.deepEqual(await ed.read('spring'), holds(0, { title: null, opens: null, summary: null }, ['opens', 'summary'], 'spring'));
});

test('the first save of a new draft keeps to the same access and retry rules', { timeout: 60000 }, async t => {
  const id = declare('first-edit', 'spring', exhibition);
  allow('ed', 'first-edit', 'spring', 'read', ['title', 'opens', 'summary']);
  allow('ed', 'first-edit', 'spring', 'save', ['title', 'summary', 'fee']);
  const h = host(t);
  const ed = draftGateway(h, 'ed', 'first-edit');
  const send = (op: string, base: number, body: Body) => ed.save(edit(op, base, body, 'spring'));
  const first = { title: 'Tides', opens: null, summary: null };

  for (const opens of ['2027-02-05', '']) assert.deepEqual(await send('a', 0, { ...first, opens }), denied);
  for (const extra of [{ fee: null }, { fee: 1 }, { artist: null }, { imaginary: null }]) assert.deepEqual(await send('a', 0, { ...first, ...extra }), denied);
  assert.deepEqual(await send('a', 0, { title: 'Tides' }), { status: 'stale' });
  assert.deepEqual(await send('a', 1, first), { status: 'stale' });
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '0');

  // A locked empty field goes back as null. Fields the editor never saw are stored as empty too.
  assert.deepEqual(await send('a', 0, first), saved(1));
  assert.deepEqual(JSON.parse(sql(`SELECT body FROM read_draft('${id}')`)),
    { title: 'Tides', opens: null, closes: null, artist: null, cover: null, summary: null, fee: null });
  assert.equal(sql(`SELECT actor, revision FROM edits WHERE draft='${id}'`), 'ed|1');
  assert.deepEqual(await send('a', 0, first), saved(1));
  assert.deepEqual(await send('a', 0, { ...first, title: 'Banks' }), { status: 'mismatch' });

  // Another person who started from the same empty draft is told it moved on.
  for (const action of ['read', 'save'] as const) allow('jo', 'first-edit', 'spring', action, ['opens']);
  const jo = draftGateway(h, 'jo', 'first-edit');
  assert.deepEqual(await jo.save(edit('a', 0, { opens: '2027-02-05' }, 'spring')), { status: 'stale' });
  assert.deepEqual(await jo.save(edit('a', 1, { opens: '2027-02-05' }, 'spring')), saved(2));

  // A late retry of the first save still gets its receipt, though `opens` is locked and has moved on.
  assert.deepEqual(await send('a', 0, first), saved(1));
  assert.deepEqual(await ed.read('spring'), holds(2, { ...first, opens: '2027-02-05' }, ['opens'], 'spring'));
  // Losing a field the first save only repeated as empty does not end the retry. Losing one it set does.
  sql("DELETE FROM draft_grants WHERE site='first-edit' AND actor='ed' AND action='save' AND field='summary'");
  assert.deepEqual(await send('a', 0, first), saved(1));
  sql("DELETE FROM draft_grants WHERE site='first-edit' AND actor='ed' AND action='save' AND field='title'");
  allow('ed', 'first-edit', 'spring', 'save', ['summary']);
  assert.deepEqual(await send('a', 0, first), denied);
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '2');
});

test('two people making the first save at once get one save and one stale reply', { timeout: 40000 }, async t => {
  const id = declare('first-race', 'spring', ['title', 'opens', 'fee']);
  for (const who of ['ed', 'jo']) for (const action of ['read', 'save'] as const) allow(who, 'first-race', 'spring', action, ['title', 'opens']);
  const [one, two] = [openSession(t), openSession(t)];
  const [onePid, twoPid] = [await one.ask('SELECT pg_backend_pid()'), await two.ask('SELECT pg_backend_pid()')];
  const save = (who: string, base: number, body: Body) => `SELECT save_draft('first-race','spring','${who}','a',${base},'${JSON.stringify(body)}')`;
  assert.equal(await one.ask(`BEGIN; ${save('ed', 0, { title: 'Tides', opens: null })}`), '1');
  const waiting = two.ask(save('jo', 0, { title: null, opens: '2027-02-05' }));
  waiting.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(twoPid, onePid);
  await one.ask("COMMIT; SELECT 'done'");
  assert.equal(await waiting, 'stale');
  assert.equal(await two.ask(save('jo', 1, { title: 'Tides', opens: '2027-02-05' })), '2');
  assert.equal(await one.ask(save('ed', 0, { title: 'Tides', opens: null })), '1');
  assert.deepEqual(JSON.parse(sql(`SELECT body FROM read_draft('${id}')`)), { title: 'Tides', opens: '2027-02-05', fee: null });
});

test('creating an editor draft without usable field declarations fails and creates nothing', { timeout: 40000 }, async t => {
  const drafts = sql('SELECT count(*) FROM drafts');
  // What server code could pass by mistake. None may fall back to a draft no editor can use.
  for (const list of ['NULL', "'{}'", "'{NULL}'", `'{""}'`, "'{{title,opens}}'"]) {
    assert.throws(() => sql(`SELECT create_draft('editor-north','spring',${list})`), /draft_fields|multidimensional/, list);
  }
  assert.equal(sql('SELECT count(*) FROM drafts'), drafts);
  // The name is still free, and a declared draft can take its first save through the gateway.
  declare('editor-north', 'spring', ['title', 'fee']);
  for (const action of ['read', 'save'] as const) allow('ed', 'editor-north', 'spring', action, ['title']);
  const ed = draftGateway(host(t), 'ed', 'editor-north');
  assert.deepEqual(await ed.read('spring'), holds(0, { title: null }, [], 'spring'));
  assert.deepEqual(await ed.save(edit('a', 0, { title: 'Tides' }, 'spring')), saved(1));
});

test('creating a draft takes its own grant, and gives the creator only the fields that grant names', { timeout: 40000 }, async t => {
  const create = (site: string, who: string) => sql(`SELECT create_own_draft('${site}','${who}')`);
  const permit = (site: string, who: string, fields: string, granted: string, expires = 'NULL') =>
    sql(`INSERT INTO draft_creators VALUES ('${site}','${who}','${fields}','${granted}',${expires})`);
  permit('make-north', 'jo', '{title,opens,fee}', '{title,opens}');
  permit('make-north', 'late', '{title}', '{title}', "now() - interval '1 second'");
  // Editing an existing draft does not include making new ones.
  declare('make-north', 'spring', ['title']);
  for (const action of ['read', 'save'] as const) allow('ed', 'make-north', 'spring', action, ['title']);
  const drafts = sql('SELECT count(*) FROM drafts');
  for (const [site, who] of [['make-north', 'ed'], ['make-north', 'late'], ['make-south', 'jo'], ['make-north', 'nobody']]) assert.equal(create(site!, who!), '', `${site} ${who}`);
  assert.equal(sql('SELECT count(*) FROM drafts'), drafts);

  const [one, two] = [create('make-north', 'jo'), create('make-north', 'jo')];
  assert.match(one, /^[0-9a-f-]{36}$/); assert.notEqual(one, two);
  assert.equal(sql(`SELECT count(*) FROM site_drafts WHERE draft='${one}'`), '0', 'the ID clients use is not the stored one');
  assert.equal(sql(`SELECT * FROM load_draft('make-north','${one}','jo')`), '0|{"opens": null, "title": null}');
  assert.equal(sql(`SELECT body FROM site_drafts m, read_draft(m.draft) WHERE name='${one}'`), '{"fee": null, "opens": null, "title": null}');
  assert.equal(sql(`SELECT * FROM load_draft('make-north','${one}','ed')`), '');
  assert.equal(sql(`SELECT count(*), count(DISTINCT actor) FROM draft_grants WHERE name='${one}'`), '4|1');
  // A grant that ends takes with it the access it gave.
  sql("UPDATE draft_creators SET expires_at = now() + interval '1 hour' WHERE actor='jo'");
  assert.equal(sql(`SELECT count(*) FROM draft_grants WHERE name='${create('make-north', 'jo')}' AND expires_at IS NULL`), '0');

  for (const [fields, granted] of [['{}', '{}'], ['{title}', '{}'], ['{title}', '{title,fee}'], ['{title,NULL}', '{title}'], ['{title,""}', '{title}']]) {
    assert.throws(() => permit('make-north', 'bad', fields!, granted!), /check constraint/, `${fields} ${granted}`);
  }

  // Taking the right away waits for a creation under way, and a later one waits for it.
  const [maker, revoker] = [openSession(t), openSession(t)];
  const [makerPid, revokerPid] = [await maker.ask('SELECT pg_backend_pid()'), await revoker.ask('SELECT pg_backend_pid()')];
  await revoker.ask("BEGIN; DELETE FROM draft_creators WHERE actor='jo'; SELECT 'revoked'");
  const making = maker.ask("SELECT coalesce(create_own_draft('make-north','jo'), 'refused')");
  making.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(makerPid, revokerPid);
  await revoker.ask("COMMIT; SELECT 'done'");
  assert.equal(await making, 'refused');
});

test('declared fields are fixed at creation and leave other drafts alone', () => {
  const plain = sql("SELECT create_draft('declare-north','plain')");
  const id = declare('declare-north', 'spring', ['title', 'fee']);
  const rows = () => sql("SELECT m.name, d.* FROM site_drafts m, read_draft(m.draft) d WHERE site='declare-north' ORDER BY name");
  assert.equal(rows(), 'plain|0|\nspring|0|{"fee": null, "title": null}');
  assert.equal(sql(`SELECT count(*) FROM draft_grants WHERE site='declare-north'`), '0', 'declaring a field gives nobody access');

  // A bad list or a taken name creates nothing at all.
  const drafts = sql('SELECT count(*) FROM drafts');
  for (const fields of ["'{}'", 'NULL', "'{title,NULL}'", `'{title,""}'`]) {
    assert.throws(() => sql(`SELECT create_draft('declare-north','bad',${fields}::text[])`), /draft_fields/, fields);
  }
  assert.throws(() => declare('declare-north', 'spring', ['other']), /duplicate key/);
  assert.throws(() => declare('declare-north', 'plain', ['other']), /duplicate key/);
  assert.equal(sql('SELECT count(*) FROM drafts'), drafts);

  // Changing the list later would change what revision 0 was.
  for (const change of [`UPDATE draft_fields SET fields='{title}' WHERE draft='${id}'`, `DELETE FROM draft_fields WHERE draft='${id}'`, 'TRUNCATE draft_fields']) {
    assert.throws(() => sql(change), /declared fields cannot change/);
  }
  sql(setup);
  assert.equal(rows(), 'plain|0|\nspring|0|{"fee": null, "title": null}');
  // A draft without a list keeps its old behaviour, including after its first edit.
  sql(`SELECT save_edit('${plain}','owner','a',0,'{"title":"x"}')`);
  assert.equal(rows(), 'plain|1|{"title": "x"}\nspring|0|{"fee": null, "title": null}');
});

test('the gateway settles a lost reply and tells stale from reused operations', { timeout: 40000 }, async t => {
  const id = sql("SELECT create_draft('reply-north','home')");
  for (const action of ['read', 'save'] as const) allow('ria', 'reply-north', 'home', action, ['a', 'b']);
  const h = host(t);
  const ria = draftGateway(h, 'ria', 'reply-north');
  const lossy = draftGateway({ transact: async run => { await h.transact(run); throw new Error('reply lost'); } }, 'ria', 'reply-north');
  await assert.rejects(lossy.save(edit('a', 0, { a: 1, b: 2 })), /reply lost/);
  assert.deepEqual(await ria.save(edit('b', 1, { a: 2, b: 2 })), saved(2));
  assert.deepEqual(await ria.save(edit('a', 0, { b: 2, a: 1 })), saved(1)); // key order is not intent
  assert.deepEqual(await ria.save(edit('a', 0, { a: 3, b: 2 })), { status: 'mismatch' });
  assert.deepEqual(await ria.save(edit('c', 1, { a: 3, b: 2 })), { status: 'stale' });
  assert.deepEqual(await ria.save(edit('c', 2, { a: 3, b: 2 })), saved(3));
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '3');
});

test('a receipt outlives putting the old value back and a restart', { timeout: 60000 }, async t => {
  const person = sql("SELECT create_draft('back-north','home','{title,summary}')"), agents = sql("SELECT create_draft('back-north','other','{title,summary}')");
  for (const name of ['home', 'other']) for (const action of ['read', 'save'] as const) allow('ria', 'back-north', name, action, ['title', 'summary']);
  const agent = lend('back-north', 'ria');
  for (const action of ['read', 'save'] as const) allow(agent, 'back-north', 'other', action, ['title']);
  const h = host(t), ria = draftGateway(h, 'ria', 'back-north'), ed = draftGateway(h, agent, 'back-north');
  const was = { title: 'A', summary: null }, first = edit('a', 1, { ...was, title: 'B' });
  const one = { draftId: 'other', operationId: 'a', baseRevision: 1, field: 'title', value: 'B' };
  for (const name of ['home', 'other']) assert.deepEqual(await ria.save(edit('start', 0, was, name)), saved(1));
  // What Undo does: the old value again, as an edit of its own.
  assert.deepEqual([await ria.save(first), await ria.save(edit('undo', 2, was))], [saved(2), saved(3)]);
  assert.deepEqual([await ed.setField(one), await ed.setField({ ...one, operationId: 'undo', baseRevision: 2, value: 'A' })], [saved(2), saved(3)]);

  const started = sql('SELECT pg_postmaster_start_time()');
  compose('restart', 'db'); compose('up', '-d', '--wait', '--wait-timeout', '45');
  assert.notEqual(sql('SELECT pg_postmaster_start_time()'), started);
  assert.deepEqual([await ria.save(first), await ed.setField(one)], [saved(2), saved(2)], 'the first edit’s own answer, not a new edit');
  assert.deepEqual(await ria.save(edit('a', 1, was)), { status: 'mismatch' });
  for (const [name, id] of [['home', person], ['other', agents]] as const) {
    assert.deepEqual(await ria.read(name), holds(3, was, [], name));
    assert.equal(sql(`SELECT string_agg(operation, ' ' ORDER BY revision) FROM edits WHERE draft='${id}'`), 'start a undo');
  }
});

test('matching draft and operation IDs on two sites never share receipts or content', { timeout: 60000 }, async t => {
  const stored = { north: sql("SELECT create_draft('twin-north','home')"), south: sql("SELECT create_draft('twin-south','home')") };
  for (const action of ['read', 'save'] as const) {
    allow('sam', 'twin-north', 'home', action, ['v']);
    allow('sam', 'twin-south', 'home', action, ['v']);
    allow('tao', 'twin-south', 'home', action, ['v']);
  }
  const h = host(t);
  const lossy: Host = { transact: async run => { await h.transact(run); throw new Error('reply lost'); } };
  const north = draftGateway(h, 'sam', 'twin-north');
  const south = draftGateway(h, 'sam', 'twin-south');
  const rows = (id: string) => sql(`SELECT revision, operation, body->>'v' FROM edits WHERE draft='${id}' ORDER BY revision`);

  // One request, identical in every part, is separate work on each site.
  const same = edit('same', 0, { v: 'both' });
  assert.deepEqual(await north.save(same), saved(1));
  assert.deepEqual(await south.read('home'), holds(0, {}));
  assert.deepEqual(await south.save(same), saved(1));

  // Both sites lose the reply to the same operation ID, sent with different content.
  const northern = edit('lost', 1, { v: 'north secret' });
  const southern = edit('lost', 1, { v: 'south secret' });
  await assert.rejects(draftGateway(lossy, 'sam', 'twin-north').save(northern), /reply lost/);
  // South has no such receipt yet, so this is a new save and not a mismatch with north's.
  await assert.rejects(draftGateway(lossy, 'sam', 'twin-south').save(southern), /reply lost/);
  assert.deepEqual(await north.save(edit('later', 2, { v: 'north later' })), saved(3));
  assert.deepEqual(await south.save(southern), saved(2));
  assert.deepEqual(await north.save(northern), saved(2));
  assert.deepEqual(await south.save(northern), { status: 'mismatch' }); // with south's own receipt
  // An operation stored only on north is unknown on south: stale, neither replayed nor mismatched.
  assert.deepEqual(await south.save(edit('later', 1, { v: 'north later' })), { status: 'stale' });
  assert.deepEqual(await north.read('home'), holds(3, { v: 'north later' }));
  assert.deepEqual(await south.read('home'), holds(2, { v: 'south secret' }));

  // Neither someone never granted north nor someone who lost it learns what north holds. Its draft
  // stays locked throughout, so a denied call that looked at it for saving would wait and fail.
  sql("DELETE FROM draft_grants WHERE actor='sam' AND site='twin-north'");
  const holder = openSession(t);
  for (const actor of ['sam', 'tao']) {
    await holder.ask(`BEGIN; SELECT id FROM drafts WHERE id='${stored.north}' FOR UPDATE`);
    const outside = draftGateway(h, actor, 'twin-north');
    for (const request of [same, northern, southern, edit('never-sent', 3, { v: 'x' }), { ...northern, draftId: 'absent' }]) {
      assert.deepEqual(await outside.save(request), denied);
      assert.deepEqual(await outside.read(request.draftId), denied);
    }
    await holder.ask("COMMIT; SELECT 'done'");
  }
  for (const actor of ['sam', 'tao']) assert.deepEqual(await draftGateway(h, actor, 'twin-south').read('home'), holds(2, { v: 'south secret' }));
  assert.deepEqual(await south.save(southern), saved(2)); // losing north leaves south alone
  assert.equal(rows(stored.north), '1|same|both\n2|lost|north secret\n3|later|north later');
  assert.equal(rows(stored.south), '1|same|both\n2|lost|south secret');
});

test('the gateway binds hostile text as data and refuses what cannot be stored', { timeout: 40000 }, async t => {
  const id = `it's "$1" \\ '); DROP TABLE edits; --`;
  const quoted = id.replaceAll("'", "''");
  sql(`SELECT create_draft('text-north','${quoted}')`);
  const h = host(t);
  const hal = draftGateway(h, 'hal', 'text-north');
  const body: Body = JSON.parse(String.raw`{"text":"'; \\ \"$1\" \n\t\u0001 \\u0000 é 🎨","__proto__":{"x":[1.5,-1e21,true,null,{}]},"":""}`);
  body[id] = 'a hostile field name';
  for (const action of ['read', 'save']) sql(`INSERT INTO draft_grants(site, name, actor, action, field)
    SELECT 'text-north', '${quoted}', 'hal', '${action}', jsonb_object_keys('${JSON.stringify(body).replaceAll("'", "''")}')`);
  assert.deepEqual(await hal.save(edit(id, 0, body, id)), saved(1));
  assert.deepEqual(await hal.save(edit(id, 0, body, id)), saved(1));
  assert.deepEqual(await hal.read(id), holds(1, body, [], id));

  // PostgreSQL would raise an error for these, which a client must treat as unknown and retry forever.
  const offline = draftGateway({ transact: () => { throw new Error('reached the database'); } }, 'hal', 'text-north');
  let deep: Body = {};
  for (let i = 0; i < 10000; i++) deep = { deep };
  const bodies: unknown[] = [{ v: '\0' }, { 'k\0': 1 }, { v: [{ w: 'a\0b' }] }, { v: '\ud800' }, { v: NaN }, { v: Infinity },
    { v: undefined }, { v: new Date(0) }, { v: 1n }, { v: [,] }, deep, [], null, 'text', undefined];
  for (const value of bodies) assert.deepEqual(await offline.save(edit('a', 0, value as Body)), { status: 'invalid' });
  for (const op of ['', 'a\0', '\udc00', 'x'.repeat(201), 7, null]) {
    assert.deepEqual(await offline.save(edit(op as string, 0, {})), { status: 'invalid' });
  }
  for (const base of [-1, 0.5, NaN, 2 ** 53, '0', null]) {
    assert.deepEqual(await offline.save(edit('a', base as number, {})), { status: 'invalid' });
  }
  assert.deepEqual(await offline.save(null as never), { status: 'missing' });
  // No draft can have such an ID, so this says nothing about what exists.
  for (const bad of ['', 'home\0', '\ud800', 'x'.repeat(201), 7]) {
    assert.deepEqual(await offline.read(bad as string), { status: 'missing' });
    assert.deepEqual(await offline.save(edit('a', 0, {}, bad as string)), { status: 'missing' });
  }
  for (const who of ['', 'a\0']) {
    assert.throws(() => draftGateway(h, who, 'text-north'), /actor and site/);
    assert.throws(() => draftGateway(h, 'hal', who), /actor and site/);
  }
});

test('a save stuck before its commit cannot outlast a revocation', { timeout: 40000 }, async t => {
  const c = await contest(t, 'hung-north');
  let ran = (_pid: string) => {};
  const stuck = new Promise<string>(resolve => { ran = resolve; });
  // A host that stops after saving and never commits.
  const hung = draftGateway({ async transact(run) {
    const session = openSession(t);
    const pid = await session.ask('BEGIN; SELECT pg_backend_pid()');
    await run((statement, values) => session.value(statement, values));
    ran(pid);
    await delay(7000);
    await session.ask("COMMIT; SELECT 'committed'");
    throw new Error('a stuck save committed');
  } }, 'ed', 'hung-north');
  const saving = assert.rejects(hung.save(edit('a', 0, { title: 'x' })), /transaction timeout/);
  const stuckPid = await stuck;
  const revoking = c.revoker.ask(c.revoke);
  revoking.catch(() => {}); // still awaited below unless an earlier check fails
  await untilBlocked(c.revokerPid, stuckPid);
  assert.equal(await revoking, 'revoked');
  await saving;
  assert.equal(c.edits(), '0');
  assert.deepEqual(await draftGateway(host(t), 'ed', 'hung-north').save(edit('a', 0, { title: 'x' })), denied);
});

/** Two images and an artist on a site, and a draft that `ed` may read and save. `ed` is given `may`. */
function gallery(site: string, may: string[] = ['asset:tide', 'asset:bank', 'artist:alex']) {
  sql(`INSERT INTO link_targets VALUES ('${site}','asset','tide','tide.svg','data:image/svg+xml,tide'), ('${site}','asset','bank','bank.svg','data:image/svg+xml,bank'), ('${site}','asset','secret','secret.svg','data:image/svg+xml,secret'), ('${site}','artist','alex','Alex Lee',NULL), ('${site}','artist','sam','Sam Ray',NULL);
    INSERT INTO link_fields VALUES ('${site}','cover','asset'), ('${site}','artist','artist')`);
  const id = declare(site, 'home', ['title', 'cover', 'artist']);
  for (const action of ['read', 'save'] as const) allow('ed', site, 'home', action, ['title', 'cover', 'artist']);
  for (const m of may) permit('ed', site, m);
  return id;
}
const permit = (actor: string, site: string, target: string, expires = 'NULL') => sql(`INSERT INTO link_grants VALUES ('${site}','${target.split(':').join("','")}','${actor}',${expires})`);
const forbid = (site: string, target: string) => sql(`DELETE FROM link_grants WHERE site='${site}' AND kind || ':' || id = '${target}'`);
const none = { title: null, cover: null, artist: null };
const refused = (field: string) => ({ status: 'invalid', issues: { [field]: 'This isn’t available to you. Choose another.' } });
const tide = { asset: 'tide', alt: 'Two dark lines above a blue sea.' };

test('an image or a linked record is saved only when this actor may use it on this site', { timeout: 60000 }, async t => {
  const id = gallery('link-north');
  gallery('link-south', ['asset:secret']);
  sql(`INSERT INTO link_targets VALUES ('link-south','asset','elsewhere','elsewhere.svg','data:image/svg+xml,e')`);
  permit('ed', 'link-south', 'asset:elsewhere');
  permit('ed', 'link-north', 'artist:sam', "now() - interval '1 second'");
  const ed = draftGateway(host(t), 'ed', 'link-north');
  assert.deepEqual(await ed.save(edit('a', 0, { ...none, cover: tide, artist: 'alex' })), saved(1));
  assert.deepEqual(await ed.read('home'), holds(1, { ...none, cover: tide, artist: 'alex' }));

  // Hidden, absent, of another kind, expired and another site’s: one answer, and nothing is saved, not even the title.
  for (const asset of ['secret', 'absent', 'alex', 'elsewhere', 'TIDE', "x' OR true --"]) {
    assert.deepEqual(await ed.save(edit(`x-${asset}`, 1, { title: 'New', cover: { asset, alt: '' }, artist: 'alex' })), refused('cover'), asset);
  }
  for (const artist of ['sam', 'absent', 'tide']) assert.deepEqual(await ed.save(edit(`y-${artist}`, 1, { title: 'New', cover: tide, artist })), refused('artist'), artist);
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '1');

  // A value that is not a link of its kind could never be saved, so the answer is final.
  for (const cover of ['tide', 7, [], true, { asset: 7 }, { asset: null }, { asset: 'tide', alt: 7 }, { asset: 'tide', alt: '', src: 'https://example.test/x.png' }]) {
    assert.deepEqual(await ed.save(edit('shape', 1, { ...none, cover: cover as never, artist: 'alex' })), { status: 'invalid' }, JSON.stringify(cover));
  }
  for (const artist of [7, { id: 'alex' }, ['alex']]) assert.deepEqual(await ed.save(edit('shape', 1, { ...none, cover: tide, artist })), { status: 'invalid' });

  // Unfinished choices are ordinary drafts.
  let revision = 1;
  for (const cover of [{ asset: 'bank' }, { asset: 'bank', alt: '' }, { alt: 'Words first' }, {}, null]) {
    assert.deepEqual(await ed.save(edit(`part-${revision}`, revision, { ...none, cover })), saved(++revision));
    assert.deepEqual(await ed.read('home'), holds(revision, { ...none, cover }));
  }
});

test('a crop belongs to one use of an image, in three whole numbers, for a person and an agent alike', { timeout: 60000 }, async t => {
  // A database set up before crops existed refuses them, and keeps what it holds when it is set up again.
  sql(`CREATE OR REPLACE FUNCTION link_shaped(what text, value jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
    SELECT CASE jsonb_typeof(value) WHEN 'null' THEN true WHEN 'string' THEN what <> 'asset' WHEN 'object' THEN what = 'asset'
      AND NOT EXISTS (SELECT FROM jsonb_each(value) f WHERE f.key NOT IN ('asset', 'alt') OR jsonb_typeof(f.value) <> 'string') ELSE false END $fn$`);
  gallery('crop-north');
  gallery('crop-south');
  const h = host(t), ed = draftGateway(h, 'ed', 'crop-north'), south = draftGateway(h, 'ed', 'crop-south');
  const crop = { x: 30, y: 0, zoom: 150 }, framed = { ...tide, crop }, uncropped = edit('a', 0, { ...none, cover: tide });
  for (const site of [ed, south]) assert.deepEqual(await site.save(uncropped), saved(1));
  assert.deepEqual(await ed.save(edit('b', 1, { ...none, cover: framed })), { status: 'invalid' });
  sql(setup);
  assert.deepEqual([await ed.read('home'), await ed.save(uncropped)], [holds(1, { ...none, cover: tide }), saved(1)]);

  assert.deepEqual(await ed.save(edit('b', 1, { ...none, cover: framed })), saved(2));
  assert.deepEqual(await ed.read('home'), holds(2, { ...none, cover: framed }));
  // The same image elsewhere, and the image itself, are as they were.
  assert.deepEqual(await south.read('home'), holds(1, { ...none, cover: tide }));
  assert.equal(sql("SELECT label, src FROM link_targets WHERE site='crop-north' AND id='tide'"), 'tide.svg|data:image/svg+xml,tide');

  const agent = lend('crop-north', 'ed');
  for (const action of ['read', 'save'] as const) allow(agent, 'crop-north', 'home', action, ['title', 'cover', 'artist']);
  for (const asset of ['asset:tide', 'asset:bank']) permit(agent, 'crop-north', asset);
  const wrong = [null, 'centre', 7, true, [], [30, 40, 150], {}, { x: 30, y: 40 }, { x: 30, zoom: 150 }, { x: 30, y: 40, scale: 150 }, { ...crop, width: 10 },
    ...['x', 'y'].flatMap(k => [-1, 101, 0.5, '30', null, [30], 1e30].map(v => ({ ...crop, [k]: v }))), ...[99, 401, 0, 150.5, '150', null].map(zoom => ({ ...crop, zoom }))];
  let revision = 2;
  for (const who of [ed, draftGateway(h, agent, 'crop-north')]) {
    for (const bad of wrong) assert.deepEqual(await who.save(edit('shape', revision, { ...none, cover: { ...tide, crop: bad } as never })), { status: 'invalid' }, JSON.stringify(bad));
    for (const cover of [{ crop }, { alt: 'Words first', crop }, { asset: '', crop }]) assert.deepEqual(await who.save(edit('shape', revision, { ...none, cover })), { status: 'invalid' }, 'a crop of nothing');
    assert.deepEqual(await who.read('home'), holds(revision, { ...none, cover: framed }));
    // Each end of each range, and a crop without a description. Leaving the crop out takes it away.
    for (const cover of [{ asset: 'bank', crop: { x: 0, y: 0, zoom: 100 } }, { ...tide, crop: { x: 100, y: 100, zoom: 400 } }, tide, framed]) {
      assert.deepEqual(await who.save(edit(`fits-${revision}`, revision, { ...none, cover })), saved(++revision));
      assert.deepEqual(await who.read('home'), holds(revision, { ...none, cover }));
    }
  }
});

test('choices are only what this actor may use, for fields they can see', { timeout: 60000 }, async t => {
  gallery('pick-north');
  gallery('pick-south', []);
  const h = host(t), ed = draftGateway(h, 'ed', 'pick-north');
  const image = (value: string) => ({ value, label: `${value}.svg` });
  assert.deepEqual(await ed.choices('home', 'cover'), { status: 'ok', choices: [image('bank'), image('tide')] });
  assert.deepEqual(await ed.choices('home', 'artist'), { status: 'ok', choices: [{ value: 'alex', label: 'Alex Lee' }] });
  assert.deepEqual(await draftGateway(h, 'ed', 'pick-south').choices('home', 'cover'), { status: 'ok', choices: [] });
  assert.deepEqual(await ed.choices('home', 'title'), { status: 'unlisted' });
  permit('ed', 'pick-north', 'artist:sam', "now() - interval '1 second'");
  forbid('pick-north', 'asset:bank');
  sql("DELETE FROM draft_grants WHERE site='pick-north' AND field='artist' AND action='read'");
  assert.deepEqual(await ed.choices('home', 'cover'), { status: 'ok', choices: [image('tide')] });
  assert.deepEqual(await ed.choices('home', 'artist'), denied);
  // The bytes come one picture at a time, to whoever may use it.
  assert.deepEqual(await ed.picture('tide'), { id: 'tide', label: 'tide.svg', src: 'data:image/svg+xml,tide' });
  for (const id of ['bank', 'alex', 'nowhere', '', 'a b']) assert.equal(await ed.picture(id), null, id);
  assert.equal(await draftGateway(h, 'ed', 'pick-south').picture('tide'), null);
  // Access to images alone says nothing about a draft, hidden or absent.
  permit('mo', 'pick-north', 'asset:tide');
  for (const name of ['home', 'absent', '']) for (const field of ['cover', 'title', '']) assert.deepEqual(await draftGateway(h, 'mo', 'pick-north').choices(name, field), denied);
  sql("SELECT create_draft('pick-plain','home','{title}'::text[])");
  allow('ed', 'pick-plain', 'home', 'read', ['title']);
  assert.deepEqual(await draftGateway(h, 'ed', 'pick-plain').choices('home', 'cover'), { status: 'unlisted' });
});

test('a link to something hidden is withheld with its field, and survives other edits', { timeout: 60000 }, async t => {
  const id = gallery('veil-north');
  for (const action of ['read', 'save'] as const) allow('ana', 'veil-north', 'home', action, ['title', 'cover', 'artist']);
  permit('ana', 'veil-north', 'asset:secret');
  const h = host(t), ed = draftGateway(h, 'ed', 'veil-north'), ana = draftGateway(h, 'ana', 'veil-north');
  const first = edit('a', 0, { ...none, cover: tide });
  assert.deepEqual(await ed.save(first), saved(1));
  // Ana may not see what is there, so she cannot replace it unseen, or learn what it is.
  assert.deepEqual(await ana.read('home'), holds(1, { title: null, artist: null }));
  assert.deepEqual(await ana.save(edit('blind', 1, { title: null, artist: null, cover: { asset: 'secret' } })), denied);
  permit('ana', 'veil-north', 'asset:tide');
  assert.deepEqual(await ana.save(edit('b', 1, { ...none, cover: { asset: 'secret', alt: 'Private words' } })), saved(2));

  const seen = await ed.read('home');
  assert.deepEqual(seen, holds(2, { title: null, artist: null }));
  assert.deepEqual(await ed.choices('home', 'cover'), denied);
  assert.deepEqual(await ed.save(edit('c', 2, { title: 'Tides', artist: null })), saved(3));
  assert.deepEqual(await ana.read('home'), holds(3, { title: 'Tides', artist: null, cover: { asset: 'secret', alt: 'Private words' } }));
  // The answer to an old request must not get round this either.
  assert.deepEqual(await ed.save(first), denied);
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '3');
});

test('a retry of a link needs the same access as the first attempt', { timeout: 60000 }, async t => {
  gallery('again-north');
  const ed = draftGateway(host(t), 'ed', 'again-north');
  const first = edit('a', 0, { ...none, cover: tide });
  assert.deepEqual(await ed.save(first), saved(1));
  assert.deepEqual(await ed.save(edit('b', 1, { ...none, cover: { asset: 'bank', alt: 'A green bank.' } })), saved(2));
  assert.deepEqual(await ed.save(edit('late', 1, { ...none, cover: null })), { status: 'stale' });
  assert.deepEqual(await ed.save(first), saved(1));
  assert.deepEqual(await ed.save({ ...first, body: { ...none, cover: { ...tide, alt: 'Other words' } } }), { status: 'mismatch' });
  forbid('again-north', 'asset:tide');
  assert.deepEqual(await ed.save(first), denied);
  assert.deepEqual(await ed.read('home'), holds(2, { ...none, cover: { asset: 'bank', alt: 'A green bank.' } }));
});

test('taking an image away takes turns with a save that uses it', { timeout: 60000 }, async t => {
  for (const [i, end] of ['COMMIT', 'ROLLBACK'].entries()) {
    const site = `turn-north-${i}`, id = gallery(site);
    const [saver, revoker] = [openSession(t), openSession(t)];
    const [saverPid, revokerPid] = [await saver.ask('SELECT pg_backend_pid()'), await revoker.ask('SELECT pg_backend_pid()')];
    const save = `SELECT save_draft('${site}','home','ed','a',0,'{"title":null,"artist":null,"cover":{"asset":"tide"}}')`;
    const revoke = `DELETE FROM link_grants WHERE site='${site}' AND id='tide'; SELECT 'revoked'`;
    // The save came first, so the revocation is not reported until that save has ended.
    await saver.ask(`BEGIN; ${save}`);
    const revoking = revoker.ask(revoke); revoking.catch(() => {});
    await untilBlocked(revokerPid, saverPid);
    await saver.ask("ROLLBACK; SELECT 'undone'");
    assert.equal(await revoking, 'revoked');
    assert.equal(await saver.ask(save), 'link cover');
    // The revocation came first, so the save waits to learn whether it stands.
    permit('ed', site, 'asset:tide');
    await revoker.ask(`BEGIN; ${revoke}`);
    const saving = saver.ask(save); saving.catch(() => {});
    await untilBlocked(saverPid, revokerPid);
    await revoker.ask(`${end}; SELECT 'done'`);
    assert.equal(await saving, end === 'COMMIT' ? 'link cover' : '1');
    assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), end === 'COMMIT' ? '0' : '1');
  }
});

test('a field is not declared a link over a value that could never be seen again', () => {
  for (const [i, value] of ['"Alex Lee"', '{"name":"Alex"}', '"alex"'].entries()) {
    const site = `old-north-${i}`, declared = `INSERT INTO link_fields VALUES ('${site}','artist','artist')`;
    declare(site, 'home', ['title', 'artist']);
    declare(site, 'plain', ['title']); sql(`SELECT create_draft('${site}','bare')`); // Without the field there is nothing to refuse.
    for (const action of ['read', 'save'] as const) allow('ed', site, 'home', action, ['title', 'artist']);
    assert.equal(sql(`SELECT save_draft('${site}','home','ed','a',0,'{"title":null,"artist":${value}}')`), '1');
    assert.throws(() => sql(declared), /already holds/);
    // Still theirs to correct. Then it can be declared.
    sql(`INSERT INTO link_targets VALUES ('${site}','artist','alex','Alex Lee',NULL)`);
    if (i < 2) { assert.throws(() => sql(declared), /already holds/); assert.equal(sql(`SELECT save_draft('${site}','home','ed','b',1,'{"title":null,"artist":"alex"}')`), '2'); }
    sql(declared);
    permit('ed', site, 'artist:alex');
    assert.match(sql(`SELECT body FROM load_draft('${site}','home','ed')`), /"artist": "alex"/);
  }
});

test('access to an image that runs out hides the cover at once', { timeout: 40000 }, async t => {
  gallery('lapse-north');
  const ed = draftGateway(host(t), 'ed', 'lapse-north');
  assert.deepEqual(await ed.save(edit('a', 0, { ...none, cover: tide })), saved(1));
  sql("UPDATE link_grants SET expires_at = now() WHERE site='lapse-north' AND id='tide'");
  assert.deepEqual(await ed.read('home'), holds(1, { title: null, artist: null }));
  assert.deepEqual(await ed.save(edit('a', 0, { ...none, cover: tide })), denied);
  // Given back, it returns, and a request that left it out is out of date.
  sql("UPDATE link_grants SET expires_at = NULL WHERE site='lapse-north' AND id='tide'");
  assert.deepEqual(await ed.save(edit('b', 1, { title: 'x', artist: null })), { status: 'stale' });
  assert.deepEqual(await ed.read('home'), holds(1, { ...none, cover: tide }));
});

test('what an ID or a field links to never changes, and a grant names something real', () => {
  gallery('fixed-north');
  for (const change of ["UPDATE link_targets SET src='data:image/png,other'", "DELETE FROM link_targets WHERE site='fixed-north'", "UPDATE link_fields SET kind='artist'", 'DELETE FROM link_fields', 'TRUNCATE link_fields', 'TRUNCATE link_targets CASCADE']) {
    assert.throws(() => sql(change), /cannot change/, change);
  }
  assert.throws(() => permit('ed', 'fixed-north', 'asset:absent'), /foreign key/);
  assert.throws(() => permit('ed', 'fixed-north', 'artist:tide'), /foreign key/);
  // Nothing here may be fetched from somewhere else.
  for (const row of ["'asset','remote','r','https://example.test/x.png'", "'asset','bare','b',NULL", "'artist','face','f','data:image/png,x'", "'asset','no address','n','data:image/png,x'"]) {
    assert.throws(() => sql(`INSERT INTO link_targets VALUES ('fixed-north',${row})`), /check constraint/, row);
  }
});

// Someone's agent. Its own grants are a ceiling; what its sponsor may do now is the other one.
const lend = (site: string, sponsor: string, until = "now() + interval '1 hour'") =>
  sql(`INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ('${site}','${sponsor}','Example agent',${until}) RETURNING actor`);
const trail = (agent: string) => sql(`SELECT s.operation || ':' || s.outcome FROM delegated_saves s WHERE s.actor='${agent}' ORDER BY s.id`).split('\n').filter(Boolean);
const words = { title: 'Open day', summary: 'Two rooms', fee: 12 };
function sponsored(site: string) {
  const id = declare(site, 'home', Object.keys(words));
  for (const action of ['read', 'save'] as const) allow('ed', site, 'home', action, ['title', 'summary']);
  allow('owner', site, 'home', 'read', Object.keys(words)); allow('owner', site, 'home', 'save', Object.keys(words));
  assert.equal(store(site, 'home', 'owner', 'first', 0, words), '1');
  return id;
}

test('an agent does only what both it and its sponsor may do now', { timeout: 60000 }, async t => {
  sponsored('lend-north'); sponsored('lend-south');
  const agent = lend('lend-north', 'ed'), h = host(t), bot = draftGateway(h, agent, 'lend-north');
  assert.match(agent, /^[0-9a-f-]{36}$/);
  // Being delegated grants nothing, and neither does being granted more than the sponsor has.
  assert.deepEqual(await bot.read('home'), denied);
  allow(agent, 'lend-north', 'home', 'read', ['title', 'fee']); allow(agent, 'lend-north', 'home', 'save', ['title', 'fee']);
  assert.deepEqual(await bot.read('home'), holds(1, { title: 'Open day' }));
  assert.deepEqual(await bot.save(edit('fee', 1, { title: 'Open day', fee: 0 })), denied);
  assert.deepEqual(await bot.save(edit('summary', 1, { title: 'Open day', summary: 'x' })), denied);
  assert.deepEqual(await bot.save(edit('title', 1, { title: 'Late opening' })), saved(2));
  assert.equal(sql(`SELECT body FROM load_draft('lend-north','home','owner')`), '{"fee": 12, "title": "Late opening", "summary": "Two rooms"}');

  // A delegation is for one site, whatever rows exist elsewhere.
  allow(agent, 'lend-south', 'home', 'read', ['title']); allow(agent, 'lend-south', 'home', 'save', ['title']);
  const south = draftGateway(h, agent, 'lend-south');
  assert.deepEqual([await south.read('home'), await south.save(edit('x', 1, { title: 'x' }))], [denied, denied]);

  // The sponsor losing a right ends it for the agent, in the same commit.
  sql("DELETE FROM draft_grants WHERE site='lend-north' AND actor='ed' AND field='title' AND action='save'");
  assert.deepEqual(await bot.read('home'), holds(2, { title: 'Late opening' }, ['title']));
  assert.deepEqual(await bot.save(edit('again', 2, { title: 'x' })), denied);
  assert.deepEqual(await bot.save(edit('title', 1, { title: 'Late opening' })), denied); // a retry too
  sql("DELETE FROM draft_grants WHERE site='lend-north' AND actor='ed'");
  assert.deepEqual(await bot.read('home'), denied);
});

test('an agent links only to what both it and its sponsor may use', { timeout: 60000 }, async t => {
  gallery('lend-links', ['asset:tide', 'artist:alex']);
  const agent = lend('lend-links', 'ed'), bot = draftGateway(host(t), agent, 'lend-links');
  for (const action of ['read', 'save'] as const) allow(agent, 'lend-links', 'home', action, ['title', 'cover', 'artist']);
  permit(agent, 'lend-links', 'asset:tide'); permit(agent, 'lend-links', 'asset:bank');
  const picks = await bot.choices('home', 'cover');
  assert.deepEqual(picks.status === 'ok' && picks.choices.map(c => c.value), ['tide']);
  assert.equal((await bot.picture('tide'))?.id, 'tide'); assert.equal(await bot.picture('bank'), null);
  const late = lend('lend-links', 'ed', "now() - interval '1 second'"); permit(late, 'lend-links', 'asset:tide');
  assert.equal(await draftGateway(host(t), late, 'lend-links').picture('tide'), null, 'nor after its time');
  assert.deepEqual(await bot.save(edit('a', 0, { ...none, cover: { asset: 'bank' } })), refused('cover')); // its own, not its sponsor's
  assert.deepEqual(await bot.save(edit('b', 0, { ...none, artist: 'alex' })), refused('artist')); // its sponsor's, not its own
  assert.deepEqual(await bot.save(edit('c', 0, { ...none, cover: tide })), saved(1));
  sql("DELETE FROM link_grants WHERE site='lend-links' AND id='tide' AND actor='ed'");
  assert.deepEqual(await bot.read('home'), holds(1, { title: null, artist: null }));
  assert.deepEqual(await bot.choices('home', 'cover'), denied);
});

test('ending a delegation takes turns with its saves, and cannot be undone', { timeout: 60000 }, async t => {
  for (const first of ['save', 'end'] as const) {
    const site = `lend-end-${first}`, id = sponsored(site), agent = lend(site, 'ed');
    for (const action of ['read', 'save'] as const) allow(agent, site, 'home', action, ['title']);
    const [saver, ender] = [openSession(t), openSession(t)];
    const [saverPid, enderPid] = [await saver.ask('SELECT pg_backend_pid()'), await ender.ask('SELECT pg_backend_pid()')];
    const save = `SELECT save_draft('${site}','home','${agent}','a',1,'{"title":"Agent"}')`;
    const end = `UPDATE delegations SET expires_at = now() WHERE actor='${agent}'; SELECT 'ended'`;
    if (first === 'save') {
      assert.equal(await saver.ask(`BEGIN; ${save}`), '2');
      const ending = ender.ask(end); ending.catch(() => {});
      await untilBlocked(enderPid, saverPid);
      await saver.ask("COMMIT; SELECT 'done'");
      assert.equal(await ending, 'ended');
    } else {
      await ender.ask(`BEGIN; ${end}`);
      const saving = saver.ask(save); saving.catch(() => {});
      await untilBlocked(saverPid, enderPid);
      await ender.ask("COMMIT; SELECT 'done'");
      assert.equal(await saving, 'denied');
    }
    assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), first === 'save' ? '2' : '1');
    assert.equal(await saver.ask(save), 'denied'); // even a retry of one that was stored
    assert.equal(sql(`SELECT count(*) FROM load_draft('${site}','home','${agent}')`), '0');
    assert.throws(() => sql(`UPDATE delegations SET expires_at = now() + interval '1 hour' WHERE actor='${agent}'`), /only be ended or shortened/);
  }
});

test('a delegation that runs out while a save waits stops that save', { timeout: 40000 }, async t => {
  const id = sponsored('lend-lapse'), agent = lend('lend-lapse', 'ed', "clock_timestamp() + interval '1500 milliseconds'");
  for (const action of ['read', 'save'] as const) allow(agent, 'lend-lapse', 'home', action, ['title']);
  const [holder, saver] = [openSession(t), openSession(t)];
  const [holderPid, saverPid] = [await holder.ask('SELECT pg_backend_pid()'), await saver.ask('SELECT pg_backend_pid()')];
  await holder.ask(`BEGIN; SELECT id FROM drafts WHERE id='${id}' FOR UPDATE`);
  const saving = saver.ask(`SELECT save_draft('lend-lapse','home','${agent}','a',1,'{"title":"Late"}')`); saving.catch(() => {});
  await untilBlocked(saverPid, holderPid);
  await holder.ask(`SELECT 'waited' FROM pg_sleep(1.6)`);
  await holder.ask("COMMIT; SELECT 'done'");
  assert.equal(await saving, 'denied');
});

test('every save an agent tries is on record with who lent it the right, without what it wrote', { timeout: 60000 }, async t => {
  sponsored('lend-trail');
  const agent = lend('lend-trail', 'ed'), bot = draftGateway(host(t), agent, 'lend-trail');
  for (const action of ['read', 'save'] as const) allow(agent, 'lend-trail', 'home', action, ['title']);
  await bot.save(edit('good', 1, { title: 'Private words' }));
  await bot.save(edit('good', 1, { title: 'Private words' }));
  await bot.save(edit('good', 1, { title: 'Other words' }));
  await bot.save(edit('old', 1, { title: 'Private words' }));
  await bot.save(edit('hidden', 2, { title: 'x', fee: 1 }));
  await bot.save(edit('absent', 0, { title: 'x' }, 'nowhere'));
  sql(`UPDATE delegations SET expires_at = now() WHERE actor='${agent}'`);
  await bot.save(edit('ended', 2, { title: 'x' }));
  assert.deepEqual(trail(agent), ['good:2', 'good:2', 'good:mismatch', 'old:stale', 'hidden:denied', 'absent:denied', 'ended:denied']);
  assert.equal(sql(`SELECT DISTINCT d.sponsor, d.client, s.site FROM delegated_saves s JOIN delegations d USING (actor) WHERE s.actor='${agent}'`), 'ed|Example agent|lend-trail');
  assert.doesNotMatch(sql(`SELECT json_agg(s) FROM delegated_saves s WHERE actor='${agent}'`), /words/);
  // A save that is undone leaves no record that it happened.
  sql(`BEGIN; SELECT save_draft('lend-trail','home','${agent}','undone',2,'{}'); ROLLBACK`);
  assert.equal(trail(agent).length, 7);
  // People's saves are the edits themselves, as before.
  assert.equal(sql("SELECT count(*) FROM delegated_saves WHERE actor IN ('ed','owner')"), '0');
  for (const change of ["UPDATE delegated_saves SET outcome='9'", 'DELETE FROM delegated_saves', 'TRUNCATE delegated_saves']) assert.throws(() => sql(change), /record of what agents did/, change);
});

test('who an agent is and who lent it the right never change', () => {
  const agent = lend('lend-fixed', 'ed');
  // The database picks the name, so an agent can't be given a person's.
  assert.notEqual(sql("INSERT INTO delegations (actor, site, sponsor, client, expires_at) VALUES ('owner','lend-fixed','ed','x',now() + interval '1 hour') RETURNING actor"), 'owner');
  assert.throws(() => lend('lend-fixed', agent), /cannot lend/);
  assert.throws(() => lend('lend-fixed', 'ed', 'NULL'), /not-null/);
  assert.throws(() => lend('lend-fixed', 'ed', "'-infinity'"), /check constraint/);
  for (const change of [`UPDATE delegations SET sponsor='owner'`, `UPDATE delegations SET site='lend-other'`, `UPDATE delegations SET client='y'`, `UPDATE delegations SET actor='ed'`, `UPDATE delegations SET expires_at='infinity'`]) {
    assert.throws(() => sql(`${change} WHERE actor='${agent}'`), /only be ended or shortened/, change);
  }
  for (const change of [`DELETE FROM delegations WHERE actor='${agent}'`, 'TRUNCATE delegations CASCADE']) assert.throws(() => sql(change), /only be ended or shortened/, change);
});

test('an owner can choose never expires without giving a scoped agent Full Owner', () => {
  sql("INSERT INTO site_owners (site, actor) VALUES ('lend-never','owner')");
  const issue = (who: string, hours: number) => sql(`SELECT let_in('lend-never','${who}','Example agent',
    '{"whole":true,"collections":[],"entries":[],"saves":false,"adds":false,"private":false}'::jsonb,
    ${hours},repeat('a',64))`);
  assert.equal(issue('ed', 0), 'denied');
  assert.equal(issue('owner', -1), 'invalid');
  assert.equal(issue('owner', 721), 'invalid');
  const agent = issue('owner', 0);
  assert.equal(sql(`SELECT d.expires_at::text, r.owner_v1, r.saves FROM delegations d
    JOIN agent_reaches r USING (actor) WHERE d.actor='${agent}'`), 'infinity|f|f');
  assert.equal(sql(`SELECT held_owner_chain('lend-never','owner','${agent}') IS NULL`), 't');
  assert.equal(sql(`SELECT end_agent('lend-never','owner','${agent}')`), 'ended');
  assert.throws(() => sql(`UPDATE delegations SET expires_at='infinity' WHERE actor='${agent}'`), /only be ended or shortened/);
});

test('setting one field changes only that field, and a lost reply is settled after later edits', { timeout: 60000 }, async t => {
  const id = sponsored('one-north'), h = host(t), ed = draftGateway(h, 'ed', 'one-north'), owner = draftGateway(h, 'owner', 'one-north');
  const set = (operationId: string, baseRevision: number, field: string, value: unknown, draftId = 'home') =>
    ed.setField({ draftId, operationId, baseRevision, field, value: value as never });
  assert.deepEqual(await set('a', 1, 'title', 'Late opening'), saved(2));
  assert.deepEqual(await owner.read('home'), holds(2, { ...words, title: 'Late opening' }));
  // Someone else moves on. The same request still means the first edit, and changes nothing now.
  assert.deepEqual(await owner.save(edit('later', 2, { title: 'Closed', summary: 'One room', fee: 9 })), saved(3));
  assert.deepEqual(await set('a', 1, 'title', 'Late opening'), saved(2));
  // The same operation with any other intent is refused, even one that matches what is stored.
  for (const [base, field, value] of [[1, 'title', 'Other'], [1, 'summary', 'Two rooms'], [2, 'title', 'Late opening'], [3, 'title', 'Late opening']] as const) {
    assert.deepEqual(await set('a', base, field, value), { status: 'mismatch' }, `${base} ${field}`);
  }
  assert.deepEqual(await set('old', 2, 'title', 'x'), { status: 'stale' });
  // Out of sight, unknown and absent get one answer.
  assert.deepEqual([await set('b', 3, 'fee', 0), await set('b', 3, 'nothing', 0), await set('b', 3, 'title', 'x', 'nowhere')], [denied, denied, denied]);
  assert.deepEqual(await set('c', 3, 'title', null), saved(4));
  assert.deepEqual(await ed.read('home'), holds(4, { title: null, summary: 'One room' }));
  // One value, not a structure, and nothing storage would refuse.
  for (const value of [undefined, {}, [], { asset: 'tide' }, NaN, Infinity, 'a\0b', '\ud800', () => 1]) assert.deepEqual(await set('d', 4, 'title', value), { status: 'invalid' });
  for (const wrong of [{ field: '' }, { field: 7 }, { operationId: '' }, { baseRevision: -1 }, { baseRevision: '4' }]) {
    assert.deepEqual(await ed.setField({ draftId: 'home', operationId: 'd', baseRevision: 4, field: 'title', value: 'x', ...wrong } as never), { status: 'invalid' });
  }
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '4');
  // Without the right any more, a retry says nothing of the first attempt.
  sql("DELETE FROM draft_grants WHERE site='one-north' AND actor='ed' AND field='summary'");
  assert.deepEqual(await set('a', 1, 'title', 'Late opening'), denied);
});

test('the first field set on a new draft can be retried, and a link keeps its own rules', { timeout: 60000 }, async t => {
  gallery('one-links');
  const ed = draftGateway(host(t), 'ed', 'one-links');
  const set = (operationId: string, baseRevision: number, field: string, value: never) => ed.setField({ draftId: 'home', operationId, baseRevision, field, value });
  assert.deepEqual(await set('a', 0, 'artist', 'alex' as never), saved(1));
  assert.deepEqual(await set('b', 1, 'title', 'Tides' as never), saved(2));
  assert.deepEqual(await set('a', 0, 'artist', 'alex' as never), saved(1));
  assert.deepEqual(await set('c', 2, 'artist', 'sam' as never), refused('artist'));
  assert.deepEqual(await set('c', 2, 'cover', 'tide' as never), { status: 'invalid' }); // an image needs more than one value
  assert.deepEqual(await ed.read('home'), holds(2, { title: 'Tides', artist: 'alex', cover: null }));
});

test('two copies of one field request at once make one edit', { timeout: 40000 }, async t => {
  const id = sponsored('one-race');
  const [a, b] = [openSession(t), openSession(t)];
  const [aPid, bPid] = [await a.ask('SELECT pg_backend_pid()'), await b.ask('SELECT pg_backend_pid()')];
  const save = `SELECT save_field('one-race','home','ed','a',1,'title','"Twice"')`;
  assert.equal(await a.ask(`BEGIN; ${save}`), '2');
  const second = b.ask(save); second.catch(() => {});
  await untilBlocked(bPid, aPid);
  await a.ask("COMMIT; SELECT 'done'");
  assert.equal(await second, '2');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '2');
});

test('an agent creates no drafts, even if someone gives it the right', () => {
  const agent = lend('lend-create', 'ed');
  sql(`INSERT INTO draft_creators (site, actor, declared, granted) VALUES ('lend-create','ed','{title}','{title}'), ('lend-create','${agent}','{title}','{title}')`);
  assert.equal(sql(`SELECT create_own_draft('lend-create','${agent}') IS NULL`), 't');
  assert.equal(sql("SELECT count(*) FROM site_drafts WHERE site='lend-create'"), '0');
  assert.notEqual(sql("SELECT create_own_draft('lend-create','ed')"), '');
});

test('a repeat takes its turn before it looks for its first attempt', { timeout: 40000 }, async t => {
  const id = sponsored('one-overlap');
  const [first, repeat] = [openSession(t), openSession(t)];
  const [firstPid, repeatPid] = [await first.ask('SELECT pg_backend_pid()'), await repeat.ask('SELECT pg_backend_pid()')];
  const save = `SELECT save_field('one-overlap','home','ed','a',1,'title','"Mine"')`;
  assert.equal(await first.ask(`BEGIN; ${save}`), '2');
  const waiting = repeat.ask(save); waiting.catch(() => {});
  await untilBlocked(repeatPid, firstPid);
  // Having looked already, it could miss the first attempt, then build on a later edit and answer mismatch.
  // That needs two commits between two of its statements, so check the order instead: a table it has read stays locked.
  assert.equal(sql(`SELECT count(*) FROM pg_locks WHERE pid=${repeatPid} AND relation='edit_requests'::regclass`), '0');
  assert.equal(await first.ask(`SELECT save_draft('one-overlap','home','owner','next',2,'{"title":"Mine","summary":"Theirs","fee":1}')`), '3');
  await first.ask("COMMIT; SELECT 'done'");
  assert.equal(await waiting, '2');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '3');
});

test('a delegation that runs out while a save waits for a picture stops that save', { timeout: 40000 }, async t => {
  const id = gallery('lend-slow', ['asset:tide']), agent = lend('lend-slow', 'ed', "clock_timestamp() + interval '2500 milliseconds'");
  for (const action of ['read', 'save'] as const) allow(agent, 'lend-slow', 'home', action, ['title', 'cover']);
  permit(agent, 'lend-slow', 'asset:tide');
  const [holder, saver] = [openSession(t), openSession(t)];
  const [holderPid, saverPid] = [await holder.ask('SELECT pg_backend_pid()'), await saver.ask('SELECT pg_backend_pid()')];
  await holder.ask(`BEGIN; UPDATE link_grants SET expires_at = NULL WHERE site='lend-slow' AND id='tide' AND actor='${agent}'; SELECT 'held'`);
  const saving = saver.ask(`SELECT save_draft('lend-slow','home','${agent}','a',0,'{"title":null,"cover":{"asset":"tide"}}')`); saving.catch(() => {});
  await untilBlocked(saverPid, holderPid);
  await holder.ask(`SELECT 'waited' FROM delegations, pg_sleep(greatest(0, extract(epoch FROM expires_at - clock_timestamp())) + 0.1) WHERE actor='${agent}'`);
  await holder.ask("COMMIT; SELECT 'done'");
  assert.equal(await saving, 'denied');
  assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '0');
});

test('a grant that runs out while a save waits for a picture stops that save', { timeout: 60000 }, async t => {
  for (const action of ['read', 'save'] as const) {
    const site = `slow-${action}`, id = gallery(site, ['asset:tide']);
    const [holder, saver] = [openSession(t), openSession(t)];
    const [holderPid, saverPid] = [await holder.ask('SELECT pg_backend_pid()'), await saver.ask('SELECT pg_backend_pid()')];
    await holder.ask(`BEGIN; UPDATE link_grants SET expires_at = NULL WHERE site='${site}' AND id='tide'; SELECT 'held'`);
    sql(`UPDATE draft_grants SET expires_at = clock_timestamp() + interval '2 seconds' WHERE site='${site}' AND actor='ed' AND action='${action}' AND field='title'`);
    const saving = saver.ask(`SELECT save_draft('${site}','home','ed','a',0,'{"title":"Late","cover":{"asset":"tide"},"artist":null}')`); saving.catch(() => {});
    await untilBlocked(saverPid, holderPid);
    await holder.ask(`SELECT 'waited' FROM pg_sleep(2.1)`);
    await holder.ask("COMMIT; SELECT 'done'");
    assert.equal(await saving, 'denied', action);
    assert.equal(sql(`SELECT count(*) FROM edits WHERE draft='${id}'`), '0');
  }
});

test('an artist whose grant runs out while the same save waits for a picture is refused, and nothing of it is stored or shown', { timeout: 60000 }, async t => {
  // Whose grant runs out, and on what kind of request. Saves take links by kind, so the artist comes first.
  for (const [site, lapses, repeat] of [['late-own', 'ed', false], ['late-sponsor', 'ed', false], ['late-agent', 'agent', false], ['late-repeat', 'ed', true]] as const) {
    const id = gallery(site), who = site === 'late-own' || repeat ? 'ed' : lend(site, 'ed'), loser = lapses === 'agent' ? who : lapses;
    if (who !== 'ed') {
      for (const action of ['read', 'save'] as const) allow(who, site, 'home', action, ['title', 'cover', 'artist']);
      permit(who, site, 'asset:tide'); permit(who, site, 'artist:alex');
    }
    // Someone else who can see everything here, looking before, during and after.
    allow('peer', site, 'home', 'read', ['title', 'cover', 'artist']); permit('peer', site, 'asset:tide'); permit('peer', site, 'artist:alex');
    const save = `SELECT save_draft('${site}','home','${who}','a',0,'{"title":"Late","cover":{"asset":"tide"},"artist":"alex"}')`;
    if (repeat) assert.equal(sql(save), '1');
    const seen = () => sql(`SELECT * FROM load_draft('${site}','home','peer')`), before = seen(), edits = repeat ? '1' : '0';

    const [holder, saver] = [openSession(t), openSession(t)];
    const [holderPid, saverPid] = [await holder.ask('SELECT pg_backend_pid()'), await saver.ask('SELECT pg_backend_pid()')];
    await holder.ask(`BEGIN; UPDATE link_grants SET expires_at = NULL WHERE site='${site}' AND id='tide' AND actor='${who}'; SELECT 'held'`);
    sql(`UPDATE link_grants SET expires_at = clock_timestamp() + interval '2 seconds' WHERE site='${site}' AND id='alex' AND actor='${loser}'`);
    const saving = saver.ask(save); saving.catch(() => {});
    await untilBlocked(saverPid, holderPid);
    assert.equal(seen(), before);
    await holder.ask("SELECT 'waited' FROM pg_sleep(2.1)");
    await holder.ask("COMMIT; SELECT 'done'");
    // The answer someone who never had it gets, about the field they sent. A repeat may have been stored, so it learns less.
    assert.equal(await saving, repeat ? 'denied' : 'link artist', site);
    assert.equal(sql(`SELECT count(*) || ' ' || (SELECT count(*) FROM edit_requests WHERE draft='${id}') FROM edits WHERE draft='${id}'`), `${edits} ${edits}`);
    assert.equal(seen(), before);
    if (who !== 'ed') {
      assert.deepEqual(trail(who), ['a:link artist']);
      assert.doesNotMatch(sql(`SELECT json_agg(s) FROM delegated_saves s WHERE actor='${who}'`), /alex|tide|Late/);
    }
  }
});
