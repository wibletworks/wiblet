// An ordinary plugin on Test from its installation to someone's use of it, with everything real but the people: two PostgreSQL servers,
// the installation's own database with real sessions and agent keys, and the running Bridge behind its socket. Linux, a local Docker socket and postgres:17.11.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool, type PoolClient } from 'pg';
import { introduce, peerFile, reachFile, selfFile } from '../../bridge/src/folder.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { runLive } from '../../bridge/src/live.ts';
import { ordinaryStage } from '../../bridge/src/ordinary/host.ts';
import { areaOf, LOGIN, prepareOrdinary, prepareTables, type Binding } from '../../bridge/src/ordinary/keeper.ts';
import type { Refusal } from '../../../internal/bridge/link.ts';
import type { Files, Scope } from '../../../internal/plugin/ordinary.mts';
import { agentAccess } from '../src/agents.ts';
import { authenticatorSchema, enrolmentSchema } from '../src/authenticator.ts';
import { pair } from '../src/bridge.ts';
import { adminPool, draftsPool, identityPool, PEOPLE_TURN, sessionHost } from '../src/database.ts';
import type { Session } from '../src/identity.ts';
import { establish, freshInstallation } from '../src/installation.ts';
import { ordinaryTest } from '../src/ordinary-test.ts';

const endpoint = process.env.DOCKER_HOST || execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
assert.match(endpoint, /^unix:\/\/\//, 'Use a local Docker socket');
const docker = (...args: string[]) => execFileSync('docker', ['--host', endpoint, ...args], { encoding: 'utf8', timeout: 30_000 }).trim();

const template = new URL('../../../tools/plugin-sdk/template/', import.meta.url);
function guestbook(version = '1.0.0'): Files {
  const files = new Map((readdirSync(template, { recursive: true }) as string[]).filter(name => statSync(new URL(name, template)).isFile())
    .map(name => [name, readFileSync(new URL(name, template))]));
  return files.set('plugin.json', Buffer.from(JSON.stringify({ ...JSON.parse(String(files.get('plugin.json'))), version })));
}
const site = 'garden', v1 = guestbook(), v2 = guestbook('1.1.0'), both = ['guestbook.browse', 'guestbook.mark'];
const refused = (word: string) => (error: Refusal) => { assert.equal(error.refused, 'plugin-' + word, String(error)); return true; };
const page = JSON.stringify({ operation: 'guestbook.browse', input: { columns: ['form', 'state'], offset: 0, limit: 50 } });

test('an owner turns a plugin on, gives people and agents access, and putting a copy back opens nothing', async t => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-workflow-')), stops: (() => unknown)[] = [];
  t.after(async () => { for (const stop of stops.reverse()) await stop(); rmSync(at, { recursive: true, force: true }); });
  chmodSync(at, 0o755);
  /** A PostgreSQL server of its own: a socket and no port. */
  async function server(name: string, password: string) {
    const sockets = join(at, name); mkdirSync(sockets); chmodSync(sockets, 0o777);
    const id = docker('run', '--rm', '--detach', '--pull=never', '--network', 'none', '--volume', sockets + ':/var/run/postgresql', '--env', 'POSTGRES_PASSWORD=' + password,
      '--env', 'POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256', 'postgres:17.11', '-c', 'listen_addresses=');
    const root = new Pool({ host: sockets, user: 'postgres', password, database: 'postgres' }); root.on('error', () => {});
    stops.push(async () => { await root.end(); docker('exec', id, 'sh', '-c', 'chmod 777 /var/run/postgresql'); docker('stop', '--timeout', '5', id); });
    for (let i = 0; ; i++) { try { await root.query('SELECT 1'); await delay(300); await root.query('SELECT 1'); break; } catch (error) { if (i > 80) throw error; await delay(250); } }
    /** An exact copy of one database, and putting it back in place of what is there by then. */
    async function copy(database: string) {
      const kept = `kept_${randomUUID().slice(0, 8)}`, close = (name: string) => root.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [name]);
      const make = async (to: string, from: string) => { await close(from); await root.query(`CREATE DATABASE ${to} TEMPLATE ${from}`); await root.query('UPDATE pg_database SET datacl = (SELECT datacl FROM pg_database WHERE datname = $1) WHERE datname = $2', [from, to]); };
      await make(kept, database);
      return async () => { await root.query(`DROP DATABASE ${database} WITH (FORCE)`); await make(database, kept); };
    }
    return { sockets, root, copy };
  }
  const settings = freshInstallation({ host: join(at, 'management'), port: 5432 }), installation = { ...settings, database: { ...settings.database, database: 'wiblet' } };
  const rootPassword = randomUUID(), [management, stage] = await Promise.all([server('management', settings.database.adminPassword), server('stage', rootPassword)]);
  await management.root.query('CREATE DATABASE wiblet');

  // The installation, as it is set up, with invented people.
  await establish(installation);
  const admin = adminPool(installation.database); stops.push(() => admin.end());
  const identity = identityPool(installation.database); await identity.query(enrolmentSchema);
  for (const who of ['jo', 'sam', 'visitor']) {
    await admin.query(`INSERT INTO identity."user"(id,name,email,"emailVerified","createdAt","updatedAt",wiblet_totp) VALUES ($1,$1,$1||'@example.invalid',true,now(),now(),true)`, [who]);
    await admin.query("INSERT INTO identity.wiblet_authenticator(actor,sealed,spent) VALUES ($1,'synthetic',0)", [who]);
  }
  await identity.query(authenticatorSchema); await identity.end();
  await admin.query("INSERT INTO installation.sites(id,name,digest,schema,template) VALUES ($1,'Garden',$2,'{}','export {}')", [site, 'e'.repeat(64)]);
  await admin.query("INSERT INTO drafts.site_owners(site,actor) VALUES ($1,'jo')", [site]);
  await admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ($1,'sam','{editor}')", [site]);
  await admin.query(readFileSync(new URL('../src/ordinary-authority.sql', import.meta.url), 'utf8'));
  async function signIn(actor: string, strict = true): Promise<Session> {
    const id = randomUUID();
    await admin.query(`INSERT INTO identity.session(id,"userId",token,"expiresAt","createdAt","updatedAt",wiblet_mfa) VALUES ($1,$2,$1,now()+interval '1 hour',now(),now(),$3)`, [id, actor, strict]);
    return { id, actor, name: actor } as Session;
  }
  const epoch = async () => (await admin.query("SELECT drafts.hold_credential_owner($1,'jo') AS e", [site])).rows[0].e as string;

  // Test, made by its own Keeper and paired over the running Bridge's socket.
  const folder = join(at, 'bridge'), mine = join(at, 'admin', 'test'), socket = join(at, 'bridge.sock');
  await keepStage({ host: stage.sockets, port: 5432, password: rootPassword }, 'test', folder);
  introduce(mine, folder);
  const { name: database } = reachFile.read(folder)!, stageAdmin = () => { const pool = new Pool({ host: stage.sockets, user: 'postgres', password: rootPassword, database: 'wiblet_test', max: 2 }); pool.on('error', () => {}); return pool; };
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'), ownerSpki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const scope: Scope = { installation: installation.id, site, stage: 'test', database, epoch: 1, owner: 'jo' }, passwords = new Map<string, string>(), key = Buffer.alloc(32, 7);
  const live = await runLive('test', folder, socket, { tell: () => {} });
  try { assert.ok(await pair(socket, mine)); } finally { await live.stop(); }
  assert.equal(peerFile.read(mine)!.name, database); assert.equal(selfFile.read(folder)!.epoch, 1);

  /** The supervisor and the Bridge as new programs, with nothing kept in memory from before. */
  async function start() {
    const pools: Pool[] = [], lost = new AbortController(), drafts = draftsPool(installation.database), logins = new Map<string, Pool>(); pools.push(drafts);
    const connect = (login: string) => {
      if (!logins.has(login)) { const pool = new Pool({ host: stage.sockets, user: login, password: passwords.get(login)!, database: 'wiblet_test', max: 3 }); pool.on('error', () => {}); logins.set(login, pool); pools.push(pool); }
      return logins.get(login)!.connect();
    };
    const ordinary = ordinaryTest({ drafts, ownerSpki, scope, folder: mine, socket, signal: lost.signal });
    const bridge = await runLive('test', folder, socket, { tell: () => {}, ordinary: ordinaryStage({ folder, scope, ownerSpki, signal: lost.signal, connect: () => connect(LOGIN), on: { connect, allows: ordinary.allows, key } }) });
    let stopped = false;
    return { drafts, ordinary, bridge, async stop() { if (stopped) return; stopped = true; await bridge.stop(); await Promise.all(pools.map(pool => pool.end())); } };
  }

  const setUp = stageAdmin(), system = String((await setUp.query('SELECT (pg_control_system()).system_identifier AS id')).rows[0].id), { stage: _, ...where } = scope;
  const binding: Binding = { ...where, ownerSpki, system };
  const keeper = { connect: () => setUp.connect(), current: async () => true, password: async (db: PoolClient, login: string) => { passwords.set(login, randomUUID()); await db.query(`ALTER ROLE ${login} LOGIN PASSWORD '${passwords.get(login)}'`); } };
  await prepareOrdinary(keeper, binding);

  let now = await start(); stops.push(() => now.stop());
  const restart = async (between = async () => {}) => { await now.stop(); await between(); now = await start(); };
  let session = await signIn('jo'), tenure = await epoch();
  const owner = () => now.ordinary.owner(session, tenure);
  type Wanted = Parameters<ReturnType<typeof owner>['review']>[0];
  const approve = (message: string) => sign(null, Buffer.from(message), privateKey).toString('base64url');
  async function decide(wanted: Wanted) {
    const review = await owner().review(wanted), sent = await owner().send(review, approve(review.message));
    assert.ok(sent.is === 'done'); return { review, receipt: sent.receipt };
  }
  const state = async () => (await owner().list()).map(plugin => [plugin.version, plugin.state, plugin.ready]);
  const issued = async (client: string) => {
    const made = await agentAccess(sessionHost(now.drafts, session, PEOPLE_TURN), 'jo', site).issue({ client, reach: { whole: true, collections: [], entries: [], saves: false, adds: false, private: false }, hours: 1 });
    assert.ok(typeof made === 'object', String(made)); return { id: made.id, header: `Bearer ${made.token}` };
  };
  const sam = await signIn('sam'), helper = await issued('Helper'), other = await issued('Other');
  const asSam = (request = page, who = sam) => now.ordinary.person(who)('guestbook', request), asHelper = async (request = page) => (await now.ordinary.agent(helper.header))('guestbook', request);
  const reading = { plugin: 'guestbook', actor: 'sam', rights: ['read' as const], personal: false, hours: 1 }, handling = { ...reading, actor: helper.id, rights: ['read' as const, 'handle' as const] };
  let area = '', mark = '';

  await t.test('installed and off, nobody can use it or be given access', async () => {
    const { receipt } = await decide({ action: 'install', files: v1 }); area = areaOf(database, receipt.instance);
    const { once: _, action: __, ...family } = receipt;
    await prepareTables(keeper, binding, family);
    await setUp.query(`INSERT INTO ${area}.entry (state, form, message, "like") VALUES ('new', 'visit', 'Hello', NULL), ('new', 'visit', 'Again', 1)`);
    assert.deepEqual(await state(), [['1.0.0', 'off', false]]);
    assert.equal(await now.ordinary.allows({ ...family, allows: both }), false);
    await assert.rejects(owner().grant(reading), refused('owner'));
    await assert.rejects(asSam(), refused('grant'));
  });

  await t.test('once the owner turned it on, only those with a grant use it, over the real link', async () => {
    const { receipt } = await decide({ action: 'turn-on', files: v1, allows: both });
    const { once: _, action: __, ...family } = receipt;
    assert.deepEqual(await state(), [['1.0.0', 'on', true]]);
    assert.equal(await now.ordinary.allows(family), true);
    for (const over of [{ allows: ['guestbook.browse'] }, { digest: 'f'.repeat(64) }, { instance: randomUUID() }, { version: '1.0.1' }]) assert.equal(await now.ordinary.allows({ ...family, ...over }), false);
    await assert.rejects(asSam(), refused('grant'));
    await assert.rejects(owner().grant({ ...reading, actor: 'visitor' }), refused('owner'), 'someone without access to the site');
    await assert.rejects(owner().grant({ ...reading, hours: 721 }), refused('owner'));
    assert.throws(() => now.ordinary.owner(sam, tenure), refused('owner'), 'someone who isn’t an owner');
    assert.equal((await now.drafts.query('SELECT installation.grant_plugin($1, $2, $3, $4) AS made', [JSON.stringify(scope), 'sam', sam.id, JSON.stringify(reading)])).rows[0].made, null, 'the database says so too');
    await assert.rejects(now.ordinary.owner(await signIn('jo', false), tenure).grant(reading), /./, 'a session without the authenticator');
    await owner().grant(reading); await owner().grant(handling);
    const got = await asSam(), also = await asHelper();
    assert.ok(got.result === 'page' && also.result === 'page'); assert.deepEqual(got.rows.map(row => row.values), Array(2).fill({ form: 'visit', state: 'new' })); assert.deepEqual(also, got);
    mark = JSON.stringify({ operation: 'guestbook.mark', input: { ref: got.rows[0]!.ref, version: 1, key: 'k'.repeat(20), state: 'handled' } });
    await assert.rejects(asSam(mark), refused('request'));
    await assert.rejects(asSam(page.replace('"state"', '"message"')), refused('request'), 'what a visitor wrote needs its own yes');
    assert.deepEqual([await asHelper(mark), await asHelper(mark)], Array(2).fill({ result: 'changed' }));
    assert.deepEqual((await setUp.query(`SELECT actor, kind, operation FROM ${area}._act`)).rows, [{ actor: helper.id, kind: 'agent', operation: 'guestbook.mark' }], 'once');
    await assert.rejects((await now.ordinary.agent(other.header))('guestbook', page), refused('grant'));
    await assert.rejects(now.ordinary.agent('Bearer wiblet_agent_' + 'a'.repeat(43)), refused('grant'));
    await assert.rejects(asSam(page, await signIn('sam', false)), refused('grant'));
    await assert.rejects(asSam(page, { ...sam, id: randomUUID() }));
    assert.deepEqual((await admin.query('SELECT g.kind, u.operation, count(*)::int AS n FROM installation.plugin_uses u JOIN installation.plugin_grants g ON g.id = u.grant_id GROUP BY 1, 2 ORDER BY 1, 2')).rows,
      [{ kind: 'agent', operation: 'guestbook.browse', n: 1 }, { kind: 'agent', operation: 'guestbook.mark', n: 2 }, { kind: 'person', operation: 'guestbook.browse', n: 1 }]);
    assert.equal((await Promise.all(Array.from({ length: 12 }, (_, i) => i % 2 ? asSam() : asHelper()))).length, 12, 'more at once than there are connections');
    for (const table of ['plugin_stages', 'plugin_allowances', 'plugin_grants', 'plugin_uses']) await assert.rejects(now.drafts.query(`SELECT * FROM installation.${table}`), /permission denied/, table);
    await assert.rejects(now.drafts.query('SELECT installation.plugin_owner($1, $2, $3)', [site, 'jo', session.id]), /permission denied/);
  });

  await t.test('access ends with the grant, the session, the agent or the membership', async () => {
    const grants = async () => (await owner().grants()).map(grant => [grant.actor, grant.works]);
    assert.deepEqual(await grants(), [['sam', true], [helper.id, true]]);
    const [first] = await owner().grants();
    await owner().end(first!.id); await owner().end(first!.id);
    await assert.rejects(asSam(), refused('grant')); await asHelper();
    await owner().grant(reading); await asSam();
    const gone = await signIn('sam'); await asSam(page, gone); await admin.query('DELETE FROM identity.session WHERE id = $1', [gone.id]); await assert.rejects(asSam(page, gone));
    await admin.query('DELETE FROM drafts.members WHERE actor = $1', ['sam']); await assert.rejects(asSam(), refused('grant')); assert.deepEqual(await grants(), [[helper.id, true], ['sam', false]]);
    await admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ($1,'sam','{editor}')", [site]); await asSam();
    const brief = await issued('Brief'); await owner().grant({ ...reading, actor: brief.id }); const ask = await now.ordinary.agent(brief.header); await ask('guestbook', page);
    await admin.query("SELECT drafts.end_agent($1, 'jo', $2)", [site, brief.id]); await assert.rejects(ask('guestbook', page), refused('grant')); await assert.rejects(now.ordinary.agent(brief.header), refused('grant'));

    // Ending one waits for the answer that is on its way, and no other begins after it.
    const [grant] = (await owner().grants()).filter(grant => grant.actor === 'sam'), slow = await setUp.connect(); await slow.query(`BEGIN; LOCK TABLE ${area}.entry IN ACCESS EXCLUSIVE MODE`);
    const order: string[] = [], use = asSam().then(() => order.push('used')); await delay(500);
    const end = owner().end(grant!.id).then(() => order.push('ended')); await delay(300); assert.deepEqual(order, []);
    await slow.query('ROLLBACK'); slow.release(); await Promise.all([use, end]); assert.deepEqual(order, ['used', 'ended']); await assert.rejects(asSam(), refused('grant'));
    await owner().grant(reading); await asSam();
  });

  await t.test('stopping needs no key and no Bridge, and an update needs a new yes for everyone', async () => {
    await now.bridge.stop(); await owner().stop('guestbook'); await restart();
    assert.deepEqual(await state(), [['1.0.0', 'on', true]], 'its own record still says on');
    await assert.rejects(asSam(), refused('grant')); await assert.rejects(asHelper(), refused('grant'));
    await decide({ action: 'turn-off', id: 'guestbook' });
    const earlier = await decide({ action: 'turn-on', files: v1, allows: both }); await asSam();
    await decide({ action: 'turn-off', id: 'guestbook' });
    // The earlier review again gives its earlier answer, and turns nothing on.
    const again = await owner().send(earlier.review, approve(earlier.review.message)); assert.ok(again.is === 'done');
    assert.deepEqual(await state(), [['1.0.0', 'off', false]]); await assert.rejects(asSam(), refused('grant')); await assert.rejects(owner().grant(reading), refused('owner'));
    await decide({ action: 'update', files: v2 }); assert.deepEqual(await state(), [['1.1.0', 'off', false]]);
    await decide({ action: 'turn-on', files: v2, allows: both });
    await assert.rejects(asSam(), refused('grant'), 'a grant is for one exact package'); assert.ok((await owner().grants()).every(grant => !grant.works));
    await owner().grant(reading); await owner().grant(handling); await asSam();
    assert.deepEqual(await asHelper(mark), { result: 'changed' }); assert.equal((await setUp.query(`SELECT count(*)::int AS n FROM ${area}._act`)).rows[0].n, 1, 'the same act, also after the update');
  });

  await t.test('after a restart of both programs it goes on', async () => {
    await restart(); assert.deepEqual(await state(), [['1.1.0', 'on', true]]); await asSam(); await asHelper();
  });

  /** Both private folders, as a backup of this computer has them. */
  const folders = () => { const copy = mkdtempSync(join(at, 'copy-')); for (const one of [folder, mine]) cpSync(one, join(copy, one === folder ? 'bridge' : 'admin'), { recursive: true });
    return (only = [folder, mine]) => { for (const one of only) { rmSync(one, { recursive: true }); cpSync(join(copy, one === folder ? 'bridge' : 'admin'), one, { recursive: true }); } }; };

  await t.test('Test and both folders put back together open nothing, and what came after is still known', async () => {
    let old!: () => Promise<void>, oldFolders!: ReturnType<typeof folders>, late!: () => Promise<void>, lateFolders!: ReturnType<typeof folders>;
    await setUp.end();
    await restart(async () => { old = await stage.copy('wiblet_test'); oldFolders = folders(); });
    assert.deepEqual(await state(), [['1.1.0', 'on', true]]);
    await decide({ action: 'withdraw', id: 'guestbook' });
    await restart(async () => { late = await stage.copy('wiblet_test'); lateFolders = folders(); await old(); oldFolders(); });
    const check = stageAdmin(); assert.deepEqual((await check.query('SELECT version, state FROM ordinary.family')).rows, [{ version: '1.1.0', state: 'on' }], 'on Test the withdrawal is gone'); await check.end();
    await assert.rejects(owner().list(), refused('restored'));
    await assert.rejects(owner().review({ action: 'turn-off', id: 'guestbook' }), refused('restored'));
    await assert.rejects(asSam()); await assert.rejects(asHelper());
    await restart(); await assert.rejects(owner().list(), refused('restored'), 'also after another start');
    // Nothing was spoilt: with the right copy it goes on.
    await restart(async () => { await late(); lateFolders(); });
    assert.deepEqual(await state(), [['1.1.0', 'withdrawn', false]]);
  });

  await t.test('a management database that was put back can’t give back what had ended', async () => {
    const v3 = guestbook('1.2.0'), v4 = guestbook('1.3.0'), on = async (files: Files) => { await decide({ action: 'turn-on', files, allows: both }); await owner().grant(reading); await owner().grant(handling); };
    await decide({ action: 'remove', id: 'guestbook' }); await decide({ action: 'install', files: v3 }); await on(v3); await asSam();
    let old!: () => Promise<void>, oldFolders!: ReturnType<typeof folders>;
    const back = async (alsoMine: boolean) => restart(async () => { await old(); if (alsoMine) oldFolders([mine]); });
    const keep = () => restart(async () => { old = await management.copy('wiblet'); oldFolders = folders(); });
    await keep(); const sams = (await owner().grants()).find(grant => grant.actor === 'sam'); await owner().end(sams!.id); await assert.rejects(asSam(), refused('grant'));
    await back(false);
    await assert.rejects(asSam(), refused('paused')); await assert.rejects(asHelper(), refused('paused')); await assert.rejects(owner().grant(reading), refused('paused'));
    await owner().renew(); assert.deepEqual(await owner().grants(), []); assert.deepEqual(await state(), [['1.2.0', 'on', true]]); await assert.rejects(asSam(), refused('grant'));
    await decide({ action: 'turn-off', id: 'guestbook' }); await on(v3); await asSam();

    // With the admin's folder as well, a decision on Test that neither of them knows gives it away.
    await keep(); await decide({ action: 'turn-off', id: 'guestbook' }); await decide({ action: 'update', files: v4 });
    await back(true);
    await assert.rejects(owner().list(), refused('paused')); await assert.rejects(asSam());
    await owner().renew(); assert.deepEqual(await state(), [['1.3.0', 'off', false]]); await on(v4); await asSam(); await asHelper();
  });

  await t.test('when its owner’s sign-in changes, the plugin stops until an owner says yes again', async () => {
    await admin.query('UPDATE drafts.site_owners SET credentials_epoch = credentials_epoch + 1 WHERE site = $1', [site]);
    await assert.rejects(asSam(), refused('grant')); await assert.rejects(asHelper()); await assert.rejects(owner().list());
    tenure = await epoch(); session = await signIn('jo');
    assert.ok((await owner().grants()).every(grant => !grant.works));
    await decide({ action: 'turn-off', id: 'guestbook' }); await decide({ action: 'remove', id: 'guestbook' }); assert.deepEqual(await state(), [['1.3.0', 'removed', false]]);
  });
});
