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

// Synthetic stand-in for the host. Real grants, site mapping and a database driver are not decided here.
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
    access: async (value, r) => await value(
      'SELECT stored FROM test_grants WHERE actor = $1 AND site = $2 AND draft = $3 AND action = $4 FOR SHARE',
      [r.actor, r.site, r.draftId, r.action]) ?? null,
  };
}
function grant(actor: string, site: string, draft: string, stored: string, ...actions: string[]) {
  sql(`CREATE TABLE IF NOT EXISTS test_grants (actor text, site text, draft text, action text, stored text);
    INSERT INTO test_grants SELECT '${actor}', '${site}', '${draft}', unnest('{${actions}}'::text[]), '${stored}'`);
}
const revoke = (actor: string, action: string) => `DELETE FROM test_grants WHERE actor='${actor}' AND action='${action}'`;
const edit = (operationId: string, baseRevision: number, body: Body, draftId = 'home') => ({ draftId, operationId, baseRevision, body });

test('the gateway acts only within the actor, site and action granted', { timeout: 40000 }, async t => {
  sql("INSERT INTO drafts(id) VALUES ('north-home'), ('south-home')");
  grant('gw-jo', 'north', 'home', 'north-home', 'read', 'save');
  grant('gw-ana', 'north', 'home', 'north-home', 'read');
  grant('gw-bo', 'south', 'home', 'south-home', 'read', 'save');
  const h = host(t);
  const statements = new Set<string>();
  const jo = draftGateway({ ...h, transact: run => h.transact(value => run((statement, values) => {
    if (statement.includes('_edit(') || statement.includes('_draft(')) statements.add(statement);
    return value(statement, values);
  })) }, 'gw-jo', 'north');
  const denied = { status: 'denied' };

  assert.deepEqual(await jo.read('home'), { status: 'ok', draft: { draftId: 'home', revision: 0, body: {} } });
  // A name in the request is not an identity.
  const claimed = { ...edit('a', 0, { v: 'private' }), actor: 'gw-bo', site: 'south' };
  assert.deepEqual(await jo.save(claimed), { status: 'saved', revision: 1 });
  assert.equal(sql("SELECT actor, draft FROM edits WHERE operation='a' AND draft LIKE '%-home'"), 'gw-jo|north-home');
  // Some drivers declare every value as text rather than leaving the type open.
  assert.equal(statements.size, 2);
  for (const s of statements) sql(`PREPARE typed(${'text,'.repeat(s.match(/\$\d/g)!.length).slice(0, -1)}) AS ${s}`);

  const ana = draftGateway(h, 'gw-ana', 'north');
  assert.deepEqual(await ana.read('home'), { status: 'ok', draft: { draftId: 'home', revision: 1, body: { v: 'private' } } });
  assert.deepEqual(await ana.save(edit('b', 1, { v: 'no' })), denied);
  // The same draft name on another site is a different draft. Hidden and absent look alike.
  assert.deepEqual(await draftGateway(h, 'gw-bo', 'south').read('home'), { status: 'ok', draft: { draftId: 'home', revision: 0, body: {} } });
  const elsewhere = draftGateway(h, 'gw-jo', 'south');
  for (const id of ['home', 'south-home', 'north-home', 'absent']) {
    assert.deepEqual(await elsewhere.read(id), denied);
    assert.deepEqual(await elsewhere.save(edit('a', 0, { v: 'private' }, id)), denied);
  }

  // Losing the right to save also ends retries, without saying whether the edit was stored.
  sql(revoke('gw-jo', 'save'));
  assert.deepEqual(await jo.save(edit('a', 0, { v: 'private' })), denied);
  assert.deepEqual(await jo.save(edit('a', 0, { v: 'other' })), denied);
  assert.equal((await jo.read('home')).status, 'ok');
  sql(revoke('gw-jo', 'read'));
  assert.deepEqual(await jo.read('home'), denied);
  assert.equal(sql("SELECT count(*) FROM edits WHERE draft IN ('north-home','south-home')"), '1');
});

test('the gateway settles a lost reply and tells stale from reused operations', { timeout: 40000 }, async t => {
  sql("INSERT INTO drafts(id) VALUES ('replies')");
  grant('gw-ria', 'north', 'home', 'replies', 'read', 'save');
  grant('gw-ria', 'north', 'unmade', 'never-created', 'read', 'save');
  const h = host(t);
  const ria = draftGateway(h, 'gw-ria', 'north');
  const lossy = draftGateway({ ...h, transact: async run => { await h.transact(run); throw new Error('reply lost'); } }, 'gw-ria', 'north');
  await assert.rejects(lossy.save(edit('a', 0, { a: 1, b: 2 })), /reply lost/);
  assert.deepEqual(await ria.save(edit('b', 1, { a: 2 })), { status: 'saved', revision: 2 });
  assert.deepEqual(await ria.save(edit('a', 0, { b: 2, a: 1 })), { status: 'saved', revision: 1 }); // key order is not intent
  assert.deepEqual(await ria.save(edit('a', 0, { a: 3 })), { status: 'mismatch' });
  assert.deepEqual(await ria.save(edit('c', 1, { a: 3 })), { status: 'stale' });
  assert.deepEqual(await ria.save(edit('c', 2, { a: 3 })), { status: 'saved', revision: 3 });
  assert.deepEqual(await ria.read('unmade'), { status: 'missing' });
  assert.deepEqual(await ria.save(edit('a', 0, {}, 'unmade')), { status: 'missing' });

  // If the check itself fails, the outcome is a rejection and nothing is stored.
  const broken = draftGateway({ ...h, access: async () => { throw new Error('grants unavailable'); } }, 'gw-ria', 'north');
  await assert.rejects(broken.save(edit('d', 3, {})), /grants unavailable/);
  await assert.rejects(broken.read('home'), /grants unavailable/);
  const vague = draftGateway({ ...h, access: async () => undefined as never }, 'gw-ria', 'north');
  assert.deepEqual(await vague.save(edit('d', 3, {})), { status: 'denied' });
  assert.equal(sql("SELECT count(*) FROM edits WHERE draft='replies'"), '3');
});

test('matching draft and operation IDs on two sites never share receipts or content', { timeout: 60000 }, async t => {
  sql("INSERT INTO drafts(id) VALUES ('sam-north'), ('sam-south')");
  grant('gw-sam', 'north', 'home', 'sam-north', 'read', 'save');
  grant('gw-sam', 'south', 'home', 'sam-south', 'read', 'save');
  grant('gw-tao', 'south', 'home', 'sam-south', 'read', 'save');
  const h = host(t);
  let touched = 0; // statements that reach a draft, as opposed to checking access
  const watched: Host = { ...h, transact: run => h.transact(value => run((statement, values) => {
    if (/save_edit|read_draft|edits|drafts/.test(statement)) touched++;
    return value(statement, values);
  })) };
  const lossy: Host = { ...h, transact: async run => { await h.transact(run); throw new Error('reply lost'); } };
  const north = draftGateway(watched, 'gw-sam', 'north');
  const south = draftGateway(watched, 'gw-sam', 'south');
  const saved = (revision: number) => ({ status: 'saved', revision });
  const holds = (revision: number, body: Body) => ({ status: 'ok', draft: { draftId: 'home', revision, body } });
  const rows = (stored: string) => sql(`SELECT revision, operation, body->>'v' FROM edits WHERE draft='${stored}' ORDER BY revision`);

  // One request, identical in every part, is separate work on each site.
  const same = edit('same', 0, { v: 'both' });
  assert.deepEqual(await north.save(same), saved(1));
  assert.deepEqual(await south.read('home'), holds(0, {}));
  assert.deepEqual(await south.save(same), saved(1));

  // Both sites lose the reply to the same operation ID, sent with different content.
  const northern = edit('lost', 1, { v: 'north secret' });
  const southern = edit('lost', 1, { v: 'south secret' });
  await assert.rejects(draftGateway(lossy, 'gw-sam', 'north').save(northern), /reply lost/);
  // South has no such receipt yet, so this is a new save and not a mismatch with north's.
  await assert.rejects(draftGateway(lossy, 'gw-sam', 'south').save(southern), /reply lost/);
  assert.deepEqual(await north.save(edit('later', 2, { v: 'north later' })), saved(3));
  assert.deepEqual(await south.save(southern), saved(2));
  assert.deepEqual(await north.save(northern), saved(2));
  assert.deepEqual(await south.save(northern), { status: 'mismatch' }); // with south's own receipt
  // An operation stored only on north is unknown on south: stale, neither replayed nor mismatched.
  assert.deepEqual(await south.save(edit('later', 1, { v: 'north later' })), { status: 'stale' });
  assert.deepEqual(await north.read('home'), holds(3, { v: 'north later' }));
  assert.deepEqual(await south.read('home'), holds(2, { v: 'south secret' }));

  // Neither someone never granted north nor someone who lost it learns what north holds.
  sql("DELETE FROM test_grants WHERE actor='gw-sam' AND site='north'");
  for (const actor of ['gw-sam', 'gw-tao']) {
    const outside = draftGateway(watched, actor, 'north');
    touched = 0;
    for (const request of [same, northern, southern, edit('never-sent', 3, { v: 'x' }), { ...northern, draftId: 'absent' }]) {
      assert.deepEqual(await outside.save(request), { status: 'denied' });
      assert.deepEqual(await outside.read(request.draftId), { status: 'denied' });
    }
    assert.equal(touched, 0, 'a denied call must not look at any draft');
  }
  assert.deepEqual(await south.save(southern), saved(2)); // losing north leaves south alone
  assert.ok(touched > 0, 'the counter must see an allowed call');
  assert.equal(rows('sam-north'), '1|same|both\n2|lost|north secret\n3|later|north later');
  assert.equal(rows('sam-south'), '1|same|both\n2|lost|south secret');
});

test('the gateway binds hostile text as data and refuses what cannot be stored', { timeout: 40000 }, async t => {
  const id = `it's "$1" \\ '); DROP TABLE edits; --`;
  const quoted = id.replaceAll("'", "''");
  sql(`INSERT INTO drafts(id) VALUES ('${quoted}')`);
  grant('gw-hal', 'north', quoted, quoted, 'read', 'save');
  const h = host(t);
  const hal = draftGateway(h, 'gw-hal', 'north');
  const body: Body = JSON.parse(String.raw`{"text":"'; \\ \"$1\" \n\t\u0001 \\u0000 é 🎨","__proto__":{"x":[1.5,-1e21,true,null,{}]},"":""}`);
  assert.deepEqual(await hal.save(edit(id, 0, body, id)), { status: 'saved', revision: 1 });
  assert.deepEqual(await hal.save(edit(id, 0, body, id)), { status: 'saved', revision: 1 });
  assert.deepEqual(await hal.read(id), { status: 'ok', draft: { draftId: id, revision: 1, body } });

  // PostgreSQL would raise an error for these, which a client must treat as unknown and retry forever.
  const offline = draftGateway({ ...h, transact: () => { throw new Error('reached the database'); } }, 'gw-hal', 'north');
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
    assert.throws(() => draftGateway(h, who, 'north'), /actor and site/);
    assert.throws(() => draftGateway(h, 'gw-hal', who), /actor and site/);
  }
});

test('access revoked while a save waits applies from the next call', { timeout: 40000 }, async t => {
  sql("INSERT INTO drafts(id) VALUES ('contended')");
  grant('gw-kit', 'north', 'home', 'contended', 'read', 'save');
  const kit = draftGateway(host(t), 'gw-kit', 'north');
  const winner = openSession(t);
  const revoker = openSession(t);
  const winnerPid = await winner.ask('SELECT pg_backend_pid()');
  const revokerPid = await revoker.ask('SELECT pg_backend_pid()');
  assert.equal(await winner.ask(`BEGIN; SELECT save_edit('contended','jo','left',0,'{"v":"left"}')`), '1');
  const saving = kit.save(edit('right', 0, { v: 'right' }));
  saving.catch(() => {}); // still awaited below unless an earlier check fails
  const waiterOf = (pid: string) => sql(`SELECT pid FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid))`);
  const deadline = Date.now() + 5000;
  let saverPid = '';
  while (!(saverPid = waiterOf(winnerPid))) { assert.ok(Date.now() < deadline, 'the save never waited'); await delay(25); }
  const revoking = revoker.ask(`${revoke('gw-kit', 'save')}; SELECT 'revoked'`);
  revoking.catch(() => {});
  await untilBlocked(revokerPid, saverPid);

  await winner.ask("COMMIT; SELECT 'committed'");
  assert.deepEqual(await saving, { status: 'stale' });
  assert.equal(await revoking, 'revoked');
  assert.deepEqual(await kit.read('home'), { status: 'ok', draft: { draftId: 'home', revision: 1, body: { v: 'left' } } });
  assert.deepEqual(await kit.save(edit('right', 1, { v: 'right' })), { status: 'denied' });
  assert.equal(sql("SELECT count(*) FROM edits WHERE draft='contended'"), '1');
});
