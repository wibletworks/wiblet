import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import type { Host } from '../../../internal/persistence/gateway.ts';
import { signedInAgent } from '../attention-fixture/client.mts';
import { openStage } from '../attention-fixture/stage.mts';
import { rehearse } from '../attention-fixture/postgres.mts';
import { importNotice, type NoticePin } from '../src/attention-host/bridge.ts';
import { mountReview } from '../src/attention-host/mount.ts';
import { attentionOperations } from '../src/attention/operations.ts';
import { inbox, operator, type Access, type Action } from '../src/attention/queue.ts';
import { adminPool, draftsHost } from '../src/database.ts';
import { compose, localState, startDatabase } from '../src/local.ts';

// The review queue on real PostgreSQL, in a Test stage made by the Bridge's own SQL and code. Every person and message is invented.
const state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
const sql = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const LOGINS = ['attention_importer', 'attention_desk', 'attention_trial_reader'], password = randomBytes(24).toString('hex');
const settings = { ...state.database, database: 'wiblet_test' };
const text = { getTypeParser: () => (value: unknown) => value } as never;
const as = (user: string, max = 2) => {
  const pool = new Pool({ host: '127.0.0.1', port: settings.port, database: 'wiblet_test', user, password, max, types: text,
    options: '-c search_path=attention -c statement_timeout=8s' });
  pool.on('error', () => {});
  return pool;
};
let db: Client, stage: Awaited<ReturnType<typeof openStage>>, pools: Pool[] = [];
let importing: Host, desk: Host;
/** Roles and `wiblet_test` belong to the whole service, so an interrupted run may have left them. */
async function clear() {
  const root = adminPool(state.database);
  try {
    await root.query('DROP DATABASE IF EXISTS wiblet_test WITH (FORCE)');
    for (const role of LOGINS) await root.query('DROP ROLE IF EXISTS ' + role);
  } finally { await root.end(); }
}
before(async () => {
  startDatabase(state);
  await clear();
  const root = adminPool(state.database);
  try { await root.query('CREATE DATABASE wiblet_test'); await root.query('REVOKE ALL ON DATABASE wiblet_test FROM PUBLIC'); } finally { await root.end(); }
  db = new Client({ host: '127.0.0.1', port: settings.port, database: 'wiblet_test', user: 'postgres', password: settings.adminPassword });
  await db.connect();
  stage = await openStage(db);
  await db.query('BEGIN; CREATE SCHEMA attention; SET LOCAL search_path=attention');
  await db.query(sql('attention/queue.sql'));
  await db.query('SET LOCAL search_path=pg_catalog,pg_temp');
  await db.query(sql('attention-host/roles.sql'));
  await db.query('COMMIT');
  for (const role of LOGINS.slice(0, 2)) await db.query(`GRANT CONNECT ON DATABASE wiblet_test TO ${role}; ALTER ROLE ${role} LOGIN PASSWORD '${password}'`);
  pools = [as('attention_importer'), as('attention_desk', 5)];
  [importing, desk] = pools.map(pool => draftsHost(pool, async () => {})) as [Host, Host];
});
after(async () => {
  await Promise.all(pools.map(pool => pool.end()));
  await db?.end();
  await clear();
  compose(state, 'stop', 'db');
});

const load = (pin: NoticePin | null, host = importing) => importNotice(host, async () => pin);
const reviews = async () => (await db.query('SELECT count(*)::int AS n FROM attention.attention_review')).rows[0].n;
const access = (pin: NoticePin, rights: Action[] = ['status', 'request', 'acknowledge', 'handled'], more: Partial<Access> = {}): Access => {
  const who = randomUUID();
  return { target: pin.target, actor: who, sponsor: who, epoch: '1', expires: pin.expires, rights, ...more };
};
const person = (who: Access, host = desk) => operator(host, async () => who);
const command = (pin: NoticePin, version: number) => ({ resource: pin.target.resource, version, request: randomUUID() });
async function uncertain() { const saved = await stage.receive(); await stage.send(saved.job, false); return { saved, pin: stage.pin(saved) }; }

test('only a sent job with no answer, or a confirmed one, becomes a review, and never from a wrong pairing', async () => {
  const saved = await stage.receive(), pin = stage.pin(saved);
  assert.equal(await load(pin), false, 'still waiting');
  const claimed = await stage.receive();
  await stage.claim(claimed.job);
  assert.equal(await load(stage.pin(claimed)), false, 'claimed, never sent');
  await stage.send(saved.job, false);
  const other = await stage.receive();
  const digest = 'f'.repeat(64);
  for (const wrong of [{ receipt: other.receipt }, { ref: other.ref }, { name: randomUUID() }, { epoch: '2' }, { releaseDigest: digest },
    { bindingDigest: digest }, { providerDigest: digest }, { target: { ...pin.target, site: 'elsewhere' } }, { target: { ...pin.target, installation: randomUUID() } }])
    assert.equal(await load({ ...pin, ...wrong }), false, JSON.stringify(wrong));
  assert.equal(await reviews(), 0);
  assert.equal(await load(pin), true);
  assert.equal(await load(pin), true, 'again changes nothing');
  assert.equal(await reviews(), 1);
  assert.equal(await load({ ...pin, target: { ...pin.target, resource: randomUUID() } }), false, 'one job, one review');
  await stage.send(other.job, true);
  const done = stage.pin(other);
  assert.equal(await load(done), true);
  const seen = await person(access(done))('status', {});
  assert.deepEqual([seen?.phase, seen?.evidence, seen?.delivery, seen?.next], ['confirmed', 'job-confirmed', 'unverified', []]);
});

test('each login can do its own part and nothing else', async () => {
  const { pin } = await uncertain();
  assert.equal(await load(pin), true);
  const [importer, writer] = pools as [Pool, Pool];
  for (const statement of ['UPDATE attention.attention_review SET due=NULL', 'DELETE FROM attention.attention_review', 'TRUNCATE attention.attention_review',
    'DROP TABLE attention.attention_review', 'CREATE TABLE attention.more(x int)', 'CREATE TEMP TABLE more(x int)', 'SELECT request FROM job_trial.jobs',
    'SELECT * FROM plugin_ops.records', "UPDATE job_trial.jobs SET state='waiting'", 'SELECT seal FROM live.attempts', 'SELECT pins FROM notice_trial.policy'])
    for (const pool of [importer, writer]) await assert.rejects(pool.query(statement), { code: /^(42501|42P01)$/ }, statement);
  for (const table of ['job_trial.jobs', 'notice_trial.forms_received', 'notice_trial.evidence', 'live.bridge'])
    await assert.rejects(writer.query('SELECT 1 FROM ' + table), { code: '42501' }, table);
  assert.equal(await load(pin, desk), false, 'the desk cannot import');
});

test('two people press at once: one decision is kept, and a repeated request is not a second one', async () => {
  const { pin } = await uncertain();
  await load(pin);
  const ada = access(pin), kit = access(pin), both = [person(ada), person(kit)];
  const pressed = await Promise.all(both.map(run => run('acknowledge', command(pin, 1))));
  assert.equal(pressed.filter(Boolean).length, 1);
  for (const run of both) assert.deepEqual([(await run('status', {}))?.version, (await run('status', {}))?.phase], [2, 'acknowledged']);
  const same = command(pin, 2), winner = pressed[0] ? both[0]! : both[1]!;
  const twice = await Promise.all([winner('handled', same), winner('handled', same)]);
  assert.ok(twice.some(Boolean));
  assert.equal((await winner('handled', same))?.version, 3, 'the same request answers again');
  const found = (await db.query('SELECT count(*)::int AS n FROM attention.attention_review WHERE origin = (SELECT origin FROM attention.attention_review ORDER BY (record::jsonb->>\'at\')::bigint DESC LIMIT 1)')).rows[0].n;
  assert.equal(found, 3);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM job_trial.jobs j JOIN notice_trial.forms_received f ON f.job=j.key WHERE f.receipt=$1 AND j.state='unknown' AND j.tries=1", [pin.receipt])).rows[0].n, 1, 'the job is untouched');
});

test('a review outlives the program, and the duty owner sees it after its deadline', async () => {
  const { pin } = await uncertain();
  await load(pin);
  await person(access(pin))('request', command(pin, 1));
  const again = as('attention_desk'), host = draftsHost(again, async () => {});
  try {
    const seen = await person(access(pin), host)('status', {});
    assert.deepEqual([seen?.phase, seen?.review], ['requested', 'operations']);
    const duty = access(pin, ['status'], { expires: seen!.deadline + 60_000 });
    const late = await inbox(host, async () => [duty], () => seen!.deadline)();
    assert.deepEqual(late?.map(item => [item.resource, item.review, item.next]), [[pin.target.resource, 'duty-owner', []]]);
  } finally { await again.end(); }
});

test('an agent that signed in asks for a review, a person decides, and withdrawing ends the agent at once', async () => {
  const { pin } = await uncertain();
  await load(pin);
  const revision = 'a'.repeat(64), grant = randomUUID(), agent = randomUUID(), { target } = pin;
  let human: Access | null = null;
  const { client, status, refresh } = await signedInAgent(grant, sponsor => {
    human = { ...access(pin, ['status', 'acknowledge', 'handled']), actor: sponsor, sponsor };
    return mountReview(desk, async () => human, async (_value, binding) => {
      const principal = { installation: target.installation, workspace: target.workspace, site: target.site, stage: target.stage, agent, sponsor, grant, client: binding.clientId };
      const scope = { ...target, agent, sponsor, source: { kind: 'core' as const, revision }, restrictions: 'c'.repeat(64) };
      const { inventory, modules } = attentionOperations(revision, { async hold() { throw Error('Catalogue only'); } });
      const chosen = modules.map(m => m.descriptor).filter(d => /status|request/.test(d.id));
      // Never expires, as an owner may save it.
      return human && binding.creatorId === sponsor && binding.grantId === grant ? { principal, scope, saved: inventory.review(scope, 'granular', chosen, null),
        access: { ...human, actor: agent, rights: ['status', 'request'], expires: null } } : null;
    }, revision, 'https://management.example', async () => { throw Error('The issuer verifies'); }).tools;
  });
  try {
    assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(), ['core_attention_request_v1', 'core_attention_status_v1']);
    const call = async (name: string, args = {}) => (await client.callTool({ name, arguments: args })) as { isError?: boolean; structuredContent?: any };
    assert.equal((await call('core_attention_request_v1', command(pin, 1))).structuredContent.output.phase, 'requested');
    assert.equal((await call('core_attention_acknowledge_v1', command(pin, 2))).isError, true, 'not among what the owner chose');
    assert.equal(await refresh(), 'AUTHORIZED');
    assert.equal((await person(human!)('acknowledge', command(pin, 2)))?.phase, 'acknowledged');
    assert.deepEqual((await call('core_attention_status_v1')).structuredContent.output.next, []);
    human = null;
    assert.equal(await status(), 401);
    await assert.rejects(call('core_attention_status_v1'));
  } finally { await client.close(); }
});

test('a restored stage starts no review', async () => {
  const { pin } = await uncertain();
  await db.query('ALTER TABLE job_trial.binding DISABLE TRIGGER USER');
  try {
    await db.query('UPDATE job_trial.binding SET restored_from=$1', [randomUUID()]);
    assert.equal(await load(pin), false);
    await db.query('UPDATE job_trial.binding SET restored_from=NULL');
    assert.equal(await load(pin), true);
  } finally { await db.query('ALTER TABLE job_trial.binding ENABLE TRIGGER USER'); }
});

test('the whole journey runs as a reader with a temporary queue, and leaves nothing', async () => {
  const { pin } = await uncertain();
  // The same exact reads as the importer, and no queue of its own to keep.
  await db.query(`CREATE ROLE attention_trial_reader LOGIN NOINHERIT PASSWORD '${password}'; GRANT CONNECT,TEMP ON DATABASE wiblet_test TO attention_trial_reader`);
  const grants = sql('attention-host/roles.sql').split(';').map(s => s.trim()).filter(s => /^GRANT[^]*TO attention_importer$/.test(s.replace(/^--.*$/gm, '').trim()));
  assert.equal(grants.length, 11);
  for (const grant of grants) await db.query(grant.replace(/TO attention_importer$/, 'TO attention_trial_reader'));
  const client = new Client({ host: '127.0.0.1', port: settings.port, database: 'wiblet_test', user: 'attention_trial_reader', password });
  await client.connect();
  try {
    const { rows: [own] } = await client.query('SELECT pg_backend_pid() AS backend');
    const system = (await db.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    const before = await reviews();
    await rehearse({ client, system, backend: own.backend, async verify() {
      const { rows } = await db.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND usename='attention_trial_reader' AND datname='wiblet_test'", [own.backend]);
      assert.equal(rows.length, 1);
    } }, pin);
    assert.equal(await reviews(), before);
  } finally { await client.end(); }
});
