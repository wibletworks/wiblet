// An ordinary plugin on Test from its installation to someone's use of it, with everything real but the people: two PostgreSQL servers,
// the installation's own database with real sessions and agent keys, and the running Bridge behind its socket. Linux, a local Docker socket and postgres:17.11.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { hashPassword, symmetricEncrypt } from 'better-auth/crypto';
import { Pool, type PoolClient } from 'pg';
import { introduce, peerFile, reachFile, selfFile } from '../../bridge/src/folder.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { runLive } from '../../bridge/src/live.ts';
import { ordinaryStage, type Proven } from '../../bridge/src/ordinary/host.ts';
import { areaOf, LOGIN, prepareOrdinary, prepareTables, rebindOrdinary, type Binding } from '../../bridge/src/ordinary/keeper.ts';
import { newOnce, type Refusal } from '../../../internal/bridge/link.ts';
import { CALL, decisionBytes, readDecision, type Decision, type Files, type Scope } from '../../../internal/plugin/ordinary.mts';
import { agentAccess } from '../src/agents.ts';
import { authenticatorSchema, enrolmentSchema } from '../src/authenticator.ts';
import { pair } from '../src/bridge.ts';
import { adminPool, draftsPool, identityPool, PEOPLE_TURN, sessionHost } from '../src/database.ts';
import type { Session } from '../src/identity.ts';
import { establish, freshInstallation } from '../src/installation.ts';
import { ordinaryTest, type HeldLook, type HeldRead } from '../src/ordinary-test.ts';
import { strictIdentity } from '../src/strict-identity.ts';
import { testOwnerSigner } from '../src/test-owner-signer.ts';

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
  const password = randomUUID(), seed = base32.encode(Buffer.alloc(20, 9)), origin = 'https://owner.invalid', identity = identityPool(installation.database); await identity.query(enrolmentSchema);
  for (const who of ['jo', 'sam', 'visitor']) {
    await admin.query(`INSERT INTO identity."user"(id,name,email,"emailVerified","createdAt","updatedAt",wiblet_totp) VALUES ($1,$1,$1||'@example.invalid',true,now(),now(),true)`, [who]);
    await admin.query('INSERT INTO identity.wiblet_authenticator(actor,sealed,spent) VALUES ($1,$2,0)', [who, await symmetricEncrypt({ key: installation.secret, data: JSON.stringify({ actor: who, seed }) })]);
    await admin.query('INSERT INTO identity.account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES ($1,$1,\'credential\',$1,$2,now(),now())', [who, await hashPassword(password)]);
  }
  await identity.query(authenticatorSchema); stops.push(() => identity.end());
  await admin.query("INSERT INTO installation.sites(id,name,digest,schema,template) VALUES ($1,'Garden',$2,'{}','export {}')", [site, 'e'.repeat(64)]);
  await admin.query("INSERT INTO drafts.site_owners(site,actor) VALUES ($1,'jo')", [site]);
  await admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ($1,'sam','{editor}')", [site]);
  await admin.query("INSERT INTO releases.destinations(site,id,label,url) VALUES ($1,'test','Test','https://test.invalid')", [site]);
  for (const name of ['test-owner-signer', 'ordinary-authority', 'ordinary-signer']) await admin.query(readFileSync(new URL(`../src/${name}.sql`, import.meta.url), 'utf8'));
  async function signIn(actor: string, strict = true): Promise<Session> {
    const id = randomUUID();
    await admin.query(`INSERT INTO identity.session(id,"userId",token,"expiresAt","createdAt","updatedAt",wiblet_mfa) VALUES ($1,$2,$1,now()+interval '1 hour',now(),now(),$3)`, [id, actor, strict]);
    return { id, actor, name: actor } as Session;
  }

  // Test, made by its own Keeper and paired over the running Bridge's socket.
  const folder = join(at, 'bridge'), mine = join(at, 'admin', 'test'), socket = join(at, 'bridge.sock');
  await keepStage({ host: stage.sockets, port: 5432, password: rootPassword }, 'test', folder);
  introduce(mine, folder);
  const { name: database } = reachFile.read(folder)!, stageAdmin = () => { const pool = new Pool({ host: stage.sockets, user: 'postgres', password: rootPassword, database: 'wiblet_test', max: 2 }); pool.on('error', () => {}); return pool; };
  const scope: Scope = { installation: installation.id, site, stage: 'test', database, epoch: 1, owner: 'jo' }, passwords = new Map<string, string>(), key = Buffer.alloc(32, 7);
  const live = await runLive('test', folder, socket, { tell: () => {} });
  try { assert.ok(await pair(socket, mine)); } finally { await live.stop(); }
  assert.equal(peerFile.read(mine)!.name, database); assert.equal(selfFile.read(folder)!.epoch, 1);

  /** An owner's real sign-in and the enrolment of a new key, as docs/plugins/test-owner-signer.md says. The vault that keeps the key is made up. */
  const managementSystem = String((await admin.query('SELECT (pg_control_system()).system_identifier AS id')).rows[0].id);
  async function enrol(actor = 'jo') {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519'), der = publicKey.export({ format: 'der', type: 'spki' }), spki = der.toString('base64url');
    /** A code that works now. Here each one may follow the last at once, which a real person can't do. */
    const code = async () => { const left = 30_000 - Date.now() % 30_000; if (left < 3000) await delay(left + 50); await admin.query('UPDATE identity.wiblet_authenticator SET spent = 0'); return createOTP(base32.decode(seed)).totp(); };
    const come = async () => strictIdentity(identity, origin, installation.secret).handle(new Request(origin + '/api/auth/sign-in/email', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: `${actor}@example.invalid`, password }) }), await code());
    let came = await come(); while (came.status === 429) { await delay(3000); came = await come(); } // Sign-in is limited here too, so it waits as a person would.
    assert.equal(came.status, 200); const headers = new Headers({ origin, cookie: came.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ') });
    const signer = testOwnerSigner({ writer: admin, identity, origin, secret: installation.secret, scope: { installation: installation.id, site, stage: 'test', management: managementSystem }, operatorFingerprint: createHash('sha256').update(der).digest('hex') });
    const vault = (message: Buffer | string) => sign(null, Buffer.from(message), privateKey), challenge = await signer.challenge(headers, spki), lease = await challenge.enroll(headers, await code(), vault(challenge.message));
    const services = { admin: peerFile.read(mine)!.key.public, bridge: selfFile.read(folder)!.key.public }, paired = { is: true }, pairing = new AbortController();
    const ordinary = (over: object = {}) => lease.ordinary({ scope, services, signal: pairing.signal, current: async () => paired.is, ...over });
    return { spki, vault, lease, headers, ordinary, services, paired, pairing, revoke: () => signer.revoke(headers, lease.lease) };
  }
  let held = await enrol(), signer = held.ordinary(), ownerSpki = held.spki;

  /** For a Bridge that says something else than what is there. */
  let bent = (answer: Proven, _: string): unknown => answer, reads = 0;
  /** The supervisor and the Bridge as new programs, with nothing kept in memory from before. */
  async function start() {
    const pools: Pool[] = [], lost = new AbortController(), drafts = draftsPool(installation.database), logins = new Map<string, Pool>(); pools.push(drafts);
    const connect = (login: string) => {
      if (!logins.has(login)) { const pool = new Pool({ host: stage.sockets, user: login, password: passwords.get(login)!, database: 'wiblet_test', max: 3 }); pool.on('error', () => {}); logins.set(login, pool); pools.push(pool); }
      return logins.get(login)!.connect();
    };
    const ordinary = ordinaryTest({ drafts, ownerSpki, scope, folder: mine, socket, signal: lost.signal });
    const { calls } = ordinaryStage({ folder, scope, ownerSpki, signal: lost.signal, connect: () => connect(LOGIN), on: { connect, allows: ordinary.allows, key } });
    const bridge = await runLive('test', folder, socket, { tell: () => {}, ordinary: { calls: { [CALL]: async given => { const answer = await calls[CALL](given), what = (given as { do: string }).do; if (what === 'read') reads++; return what === 'read' || what === 'inspect' ? bent(answer as Proven, what) : answer; } } } });
    let stopped = false;
    return { drafts, ordinary, bridge, lose: () => lost.abort(), async stop() { if (stopped) return; stopped = true; await bridge.stop(); await Promise.all(pools.map(pool => pool.end())); } };
  }

  const setUp = stageAdmin(), system = String((await setUp.query('SELECT (pg_control_system()).system_identifier AS id')).rows[0].id), { stage: _, ...where } = scope;
  const binding: Binding = { ...where, ownerSpki, system };
  const keeper = { connect: () => setUp.connect(), current: async () => true, password: async (db: PoolClient, login: string) => { passwords.set(login, randomUUID()); await db.query(`ALTER ROLE ${login} LOGIN PASSWORD '${passwords.get(login)}'`); } };
  await prepareOrdinary(keeper, binding);

  let now = await start(); stops.push(() => now.stop());
  const restart = async (between = async () => {}) => { await now.stop(); await between(); now = await start(); };
  let { session, epoch: tenure } = signer;
  const owner = () => now.ordinary.owner(session, tenure), deciding = () => now.ordinary.signing(signer);
  type Wanted = Parameters<ReturnType<typeof deciding>['review']>[0];
  async function decide(wanted: Wanted) {
    const review = await deciding().review(wanted), signature = await review.approve(held.vault(review.message)), sent = await deciding().send(review, signature);
    assert.ok(sent.is === 'done'); return { review, signature, receipt: sent.receipt };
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

  const samReads = <T>(use: (held: HeldRead) => Promise<T>, request = page, once: string = newOnce(), who = sam, approve = async (_: HeldLook) => true) => now.ordinary.personReads(who).read('guestbook', request, { once, approve, use });
  const never = async () => {}; // If it runs, the read goes through, and `rejects` says so.
  const uses = async () => (await admin.query('SELECT count(*)::int AS n FROM installation.plugin_uses')).rows[0].n as number;

  await t.test('a held read gives a page exactly what it was allowed under, and once', async () => {
    const acts = async () => (await setUp.query(`SELECT count(*)::int AS n FROM ${area}._act`)).rows[0].n as number, [before, done] = [await uses(), await acts()], once = newOnce();
    const plugin = (await owner().list())[0]!, asked = async (held: HeldRead) => {
      const { value, signal, ...facts } = held;
      assert.equal(signal.aborted, false); assert.equal(await uses(), before, 'not confirmed yet');
      assert.equal(await value('SELECT installation.read_plugin_witness($1) IS NOT NULL', [JSON.stringify(scope)]), 't');
      return { facts, value };
    };
    const { facts, value } = await samReads(asked, page, once), rows = (await asSam() as Extract<Awaited<ReturnType<typeof asSam>>, { result: 'page' }>).rows;
    const [grant] = (await owner().grants()).filter(one => one.actor === 'sam'), last = (await admin.query('SELECT once, message, proof FROM installation.ordinary_owner_decisions ORDER BY number DESC LIMIT 1')).rows[0];
    const { publisher, id, version, digest, instance, revision, allows } = plugin, point = (await setUp.query('SELECT s.number, s.head, s.current AS binding FROM ordinary.stage s')).rows[0];
    const by = { session: sam.id }, jo = { actor: 'jo', epoch: tenure }, owners = { grant: jo, plugin: jo }, management = managementSystem, { message } = last;
    const seen = await now.ordinary.personReads(sam).inspect('guestbook', page, async ({ value: _, signal: __, ...look }) => look), { once: ___, page: ____, ...without } = facts;
    assert.deepEqual(seen, without, 'the same without the page');
    assert.deepEqual(facts, { scope, by, owners, management, operation: 'guestbook.browse', who: { actor: 'sam', kind: 'person', rights: ['read'], personal: false }, grant: { id: grant!.id, expires: grant!.expires }, once,
      plugin: { publisher, id, version, digest, instance, revision, allows }, decision: { once: last.once, layout: readDecision(message).layout, revision: revision - 1, message, signature: last.proof.toString('base64url'), spki: ownerSpki },
      at: { ...point, number: Number(point.number) }, test: { system, login: area }, columns: JSON.parse(page).input.columns, page: { rows, more: false } }, 'and nothing else');
    assert.deepEqual((await admin.query('SELECT g.actor, u.operation FROM installation.plugin_uses u JOIN installation.plugin_grants g ON g.id = u.grant_id WHERE u.once = $1', [once])).rows, [{ actor: 'sam', operation: 'guestbook.browse' }]);
    await assert.rejects(value('SELECT 1', []), refused('grant'), 'over with the read');

    const agent = await now.ordinary.agentReads(helper.header), theirs = await agent.read('guestbook', page, { once: newOnce(), approve: async () => true, use: async held => held });
    assert.deepEqual(theirs.by, { sponsor: 'jo', client: 'Helper', issuer: null });
    assert.deepEqual([theirs.page, theirs.who.kind, theirs.who.actor], [facts.page, 'agent', helper.id]);
    const count = await uses(); await assert.rejects(samReads(never, page, once), refused('grant'), 'spent'); await assert.rejects(agent.read('guestbook', page, { once, approve: async () => true, use: never }), refused('grant'), 'for everyone');
    const twice = newOnce(); assert.deepEqual((await Promise.allSettled([1, 2, 3].map(() => samReads(async () => 'shown', page, twice)))).map(one => one.status).sort(), ['fulfilled', 'rejected', 'rejected']);
    assert.equal(await uses(), count + 1); assert.equal(await acts(), done, 'Test keeps nothing of a read');
  });

  await t.test('a held read shows nothing when anything about it is wrong', async () => {
    let before = await uses();
    for (const once of ['', 'a'.repeat(23), 'a'.repeat(23) + '!', null as unknown as string]) await assert.rejects(samReads(never, page, once));
    await assert.rejects(samReads(never, mark)); await assert.rejects((await now.ordinary.agentReads(helper.header)).read('guestbook', mark, { once: newOnce(), approve: async () => true, use: never }), refused('request'), 'only a page');
    await assert.rejects(samReads(never, page.replace('"state"', '"message"')), refused('request'), 'what a visitor wrote');
    await assert.rejects(samReads(never, page, newOnce(), await signIn('sam', false)), refused('grant'));
    await assert.rejects((await now.ordinary.agentReads(other.header)).read('guestbook', page, { once: newOnce(), approve: async () => true, use: never }), refused('grant'));
    await assert.rejects(now.ordinary.agentReads('Bearer wiblet_agent_' + 'a'.repeat(43)), refused('grant'));

    // Not approved: Test is never asked for a record, and nothing is written down.
    let asked = reads; const no = async () => false, sees = async (look: HeldLook) => { assert.ok(!('page' in look) && !('once' in look)); return true; };
    for (const approve of [no, async () => 'yes' as unknown as boolean, async () => { throw new Error('not this one'); }, async ({ value }: HeldLook) => { await value('SELECT installation.record_plugin_use($1, $2)', [randomUUID(), 'x']); return true; }])
      await assert.rejects(samReads(never, page, newOnce(), sam, approve));
    assert.equal(reads, asked); await samReads(async () => {}, page, newOnce(), sam, sees); assert.equal(reads, asked + 1); assert.equal(await uses(), ++before);
    await now.ordinary.personReads(sam).inspect('guestbook', page, sees); assert.equal(reads, asked + 1); assert.equal(await uses(), before, 'a look leaves nothing');

    // A Bridge that answers with another server, login, decision or column, at the look or only at the read.
    const told = (message: string) => ({ message, signature: held.vault(message).toString('base64url') });
    const real = await new Promise<Proven>((tell, fail) => { bent = (answer, what) => { if (what === 'read') tell(answer); return answer; }; samReads(async () => {}).catch(fail); }), decision = readDecision(real.message); before++;
    const words = (change: Partial<Decision>) => told(decisionBytes({ ...decision, ...change }).toString()), row = real.page.rows[0]!;
    const facts: Partial<Proven>[] = [{ system: managementSystem }, { system: '' }, { login: LOGIN }, { login: areaOf(database, randomUUID()) }, { signature: 'A'.repeat(86) }, { message: real.message + ' ' },
      words({ digest: 'f'.repeat(64) }), words({ version: '1.0.1' }), words({ revision: decision.revision + 1 }), words({ allows: ['guestbook.browse'] }), words({ database: randomUUID() }), words({ epoch: 2 }), words({ site: 'other' }), words({ owner: 'sam' })];
    for (const at of ['inspect', 'read']) for (const change of [...facts, ...at === 'read' ? [{ page: { ...real.page, rows: [{ ...row, values: { ...row.values, message: 'Hello' } }] } }, { page: { ...real.page, rows: [{ ...row, _form: 'x' } as never] } }] : []]) {
      asked = reads; bent = (answer, what) => what === at ? { ...answer, ...change } : answer;
      await assert.rejects(samReads(never), `${at} ${JSON.stringify(change)}`); assert.equal(reads - asked, at === 'read' ? 1 : 0);
    }
    bent = answer => answer;
    await samReads(async () => {}); assert.equal(await uses(), ++before);

    // It can only read, and nothing comes out if it fails.
    await assert.rejects(samReads(({ value }) => value('SELECT installation.record_plugin_use($1, $2)', [randomUUID(), 'x'])), /read-only/);
    await assert.rejects(samReads(async () => { throw new Error('it failed'); }), /it failed/); assert.equal(await uses(), before);
    const from = Date.now(); await assert.rejects(samReads(({ signal }) => new Promise(done => { signal.addEventListener('abort', () => setTimeout(done, 100)); })), refused('closed')); assert.ok(Date.now() - from < 5000);
    await samReads(async () => {}); assert.equal(await uses(), before + 1, 'and the next one goes on');
  });

  await t.test('ending access waits for a held read, and one that ran out meanwhile shows nothing', async () => {
    const order: string[] = [], [grant] = (await owner().grants()).filter(one => one.actor === 'sam');
    let begun!: () => void; const begins = new Promise<void>(done => { begun = done; });
    const read = samReads(async () => { begun(); await delay(800); }).then(() => order.push('read')); await begins;
    await Promise.all([read, owner().end(grant!.id).then(() => order.push('ended'))]); assert.deepEqual(order, ['read', 'ended']); await assert.rejects(samReads(never), refused('grant'));
    await owner().grant(reading);
    const ends = (seconds: number) => admin.query(`BEGIN; ALTER TABLE installation.plugin_grants DISABLE TRIGGER keep_grant; UPDATE installation.plugin_grants SET created = clock_timestamp() - interval '1 hour', expires = clock_timestamp() + interval '${seconds} seconds' WHERE actor = 'sam' AND ended IS NULL; ALTER TABLE installation.plugin_grants ENABLE TRIGGER keep_grant; COMMIT`);
    await ends(1.5); const before = await uses(); await assert.rejects(samReads(() => delay(2000)), refused('grant')); await assert.rejects(samReads(never), refused('grant'));
    await owner().grant(reading); const short = await signIn('sam'); await admin.query(`UPDATE identity.session SET "expiresAt" = clock_timestamp() + interval '1.5 seconds' WHERE id = $1`, [short.id]);
    await assert.rejects(samReads(() => delay(2000), page, newOnce(), short), refused('grant'), 'the session ran out'); assert.equal(await uses(), before);
    const lost = now; await assert.rejects(samReads(async () => { lost.lose(); })); await restart(); await samReads(async () => {});
    await owner().stop('guestbook'); await assert.rejects(samReads(never), refused('grant'));
    await decide({ action: 'turn-off', id: 'guestbook' }); await assert.rejects(samReads(never), refused('grant')); await decide({ action: 'turn-on', files: v1, allows: both }); await samReads(async () => {});
  });

  /** A new enrolment always has a new key, and Keeper has to be told. */
  const enrolAgain = async () => { held = await enrol(); signer = held.ordinary(); ({ session, epoch: tenure } = signer); ownerSpki = held.spki;
      const late = stageAdmin(); await rebindOrdinary({ ...keeper, connect: () => late.connect() }, { ...binding, ownerSpki }); await late.end(); await restart(); };

  await t.test('only what the enrolled owner approved is sent, once, and for exactly this', async () => {
    const wanted = { action: 'turn-off' as const, id: 'guestbook' }, review = await deciding().review(wanted), decision = readDecision(review.message);
    const kept = async () => (await admin.query('SELECT count(*)::int AS n FROM installation.ordinary_owner_decisions')).rows[0].n as number, before = await kept(), was = await state();
    // The right signature without the approval, and the approval without the right signature.
    await assert.rejects(deciding().send(review, held.vault(review.message).toString('base64url')), refused('owner')); await asSam(); // It wasn't even stopped.
    await assert.rejects(review.approve(held.vault(review.message + ' '))); await assert.rejects(review.approve(held.vault(review.message)), 'a wrong signature ends the review');
    // Words for anything else are never shown for approval.
    const over = (change: Partial<Decision>) => decisionBytes({ ...decision, ...change }).toString();
    for (const change of [{ site: 'other' }, { installation: randomUUID() }, { database: randomUUID() }, { epoch: 2 }, { owner: 'sam' }, { issued: decision.issued - 60, expires: decision.issued - 1 }, { issued: Math.ceil(signer.expires / 1000) - 899, expires: Math.ceil(signer.expires / 1000) + 1 }])
      await assert.rejects(signer.review(over(change)), JSON.stringify(change));
    await assert.rejects(signer.review(review.message.replace('"stage":"test"', '"stage":"production"')));
    await assert.rejects(signer.review(review.message.replace('{', '{ ')), 'another spelling');
    for (const other of [{ scope: { ...scope, site: 'other' } }, { scope: { ...scope, owner: 'sam' } }, { services: { ...held.services, bridge: held.spki } }]) assert.throws(() => held.ordinary(other));
    const elsewhere = held.ordinary({ scope: { ...scope, database: randomUUID() } }); assert.throws(() => now.ordinary.signing(elsewhere), refused('owner'));
    assert.equal(await kept(), before); assert.deepEqual(await state(), was);

    // A newer review ends the older one, and the one-time value is spent for good.
    const older = await deciding().review(wanted), newer = await deciding().review(wanted);
    await assert.rejects(older.approve(held.vault(older.message)));
    const signature = await newer.approve(held.vault(newer.message)); await assert.rejects(newer.approve(held.vault(newer.message)));
    const again = await signer.review(newer.message); await assert.rejects(again.approve(held.vault(newer.message)), 'approved before');
    assert.equal(await kept(), before + 1);
    for (const sql of ['UPDATE installation.ordinary_owner_decisions SET revision = 9', 'DELETE FROM installation.ordinary_owner_decisions']) await assert.rejects(admin.query(sql), /only be ended/);
    await assert.rejects(now.drafts.query('SELECT * FROM installation.ordinary_owner_decisions'), /permission denied/);

    // Between the approval and the dispatch: the answer is lost, the owner signs out, or the enrolment is revoked. Only the first can be sent.
    assert.deepEqual((await admin.query('SELECT action, plugin, revision::int FROM installation.ordinary_owner_decisions ORDER BY number DESC LIMIT 1')).rows, [{ action: 'turn-off', plugin: 'guestbook', revision: decision.revision }]);
    const first = await deciding().send(newer, signature), second = await deciding().send(newer, signature);
    assert.ok(first.is === 'done' && second.is === 'done'); assert.deepEqual(second.receipt, first.receipt, 'the same answer, and nothing happened twice'); assert.equal((await state())[0]![1], 'off');
    for (const end of [() => held.revoke(), () => admin.query('DELETE FROM identity.session WHERE id = $1', [session.id]), async () => { held.paired.is = false; }, async () => held.pairing.abort(), async () => held.lease.close()]) {
      const last = await deciding().review({ action: 'turn-on', files: v1, allows: both }), signed = await last.approve(held.vault(last.message)), all = await kept();
      await end(); await assert.rejects(deciding().send(last, signed)); await assert.rejects(signer.review(last.message));
      const look = stageAdmin(); assert.deepEqual((await look.query('SELECT state FROM ordinary.family')).rows, [{ state: 'off' }]); await look.end();
      await enrolAgain();
      // The new key can't stand behind what the old one approved.
      await assert.rejects(deciding().send(last, signed)); assert.equal(await kept(), all);
    }
    await decide({ action: 'turn-on', files: v1, allows: both }); await owner().grant(reading); await owner().grant(handling); await asSam();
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

  await t.test('a busy plugin can be stopped, and access to it ended, as fast as a quiet one', async () => {
    /** Eight at a time without a pause, while `end` is on its way. */
    const during = async (ask: (at: number) => Promise<unknown>, end: () => Promise<unknown>) => {
      let on = true, answers = 0; const loops = Array.from({ length: 8 }, async (_, at) => { while (on) await ask(at).then(() => { answers++; }, () => delay(20)); });
      try {
        await delay(700); assert.ok(answers > 8, 'it is busy'); const from = Date.now(); await end(); const took = Date.now() - from;
        assert.ok(took < 3000, `it took ${took} ms`); await assert.rejects(ask(0)); await assert.rejects(ask(1));
      } finally { on = false; await Promise.all(loops); }
    };
    for (let time = 0; time < 2; time++) {
      const busy = await issued(`Busy ${time}`); await owner().grant({ ...reading, actor: busy.id });
      await during(async () => (await now.ordinary.agent(busy.header))('guestbook', page), () => admin.query("SELECT drafts.end_agent($1, 'jo', $2)", [site, busy.id]));
      const theirs = await signIn('sam'); await during(() => asSam(page, theirs), () => admin.query('DELETE FROM identity.session WHERE id = $1', [theirs.id]));
      await during(at => at % 2 ? asSam() : asHelper(), () => owner().stop('guestbook'));
      await decide({ action: 'turn-off', id: 'guestbook' }); await decide({ action: 'turn-on', files: v1, allows: both }); await asSam();
    }
  });

  await t.test('an owner’s change goes before every use that comes after it, also in another process', async () => {
    const place = { installation: scope.installation, site, stage: 'test', database: scope.database }, sam = await signIn('sam'), order: string[] = [];
    const use = async () => { const db = await now.drafts.connect(); await db.query("BEGIN; SET LOCAL idle_in_transaction_session_timeout = '9s'"); return { db, grant: () => db.query('SELECT installation.hold_plugin_grant($1,$2,$3,$4,NULL) AS g', [place, 'guestbook', 'sam', sam.id]).then(({ rows }) => rows[0].g as object | null) }; };
    const first = await use(), later = await use(); assert.ok(await first.grant());
    const stop = owner().stop('guestbook').then(() => order.push('stopped')); await delay(400);
    const asked = later.grant().then(grant => { order.push('asked'); return grant; }); await delay(400); assert.deepEqual(order, []);
    await first.db.query('COMMIT'); first.db.release(); await stop; assert.equal(await asked, null); assert.deepEqual(order, ['stopped', 'asked']); await later.db.query('COMMIT'); later.db.release();
    await decide({ action: 'turn-off', id: 'guestbook' }); await decide({ action: 'turn-on', files: v1, allows: both }); await asSam();
  });

  await t.test('what was approved before a stop can’t undo it', async () => {
    await decide({ action: 'turn-off', id: 'guestbook' }); const earlier = await decide({ action: 'turn-on', files: v1, allows: both });
    const same = await deciding().send(earlier.review, earlier.signature); assert.ok(same.is === 'done'); assert.deepEqual(same.receipt, earlier.receipt); await asSam();
    await owner().stop('guestbook'); await assert.rejects(deciding().send(earlier.review, earlier.signature), refused('owner')); await assert.rejects(asSam(), refused('grant'));
    await decide({ action: 'turn-off', id: 'guestbook' });

    // Also when Test never heard of it. Sent again before the stop, it goes through.
    const cut = async () => { const last = await deciding().review({ action: 'turn-on', files: v1, allows: both }), signature = await last.approve(held.vault(last.message)), place = { installation: scope.installation, site, stage: 'test', database: scope.database };
      const { id, publisher, version, digest, allows } = readDecision(last.message), instance = (await owner().list())[0]!.instance;
      assert.equal((await admin.query('SELECT installation.allow_plugin($1,$2,$3,$4) AS yes', [place, session.actor, session.id, { id, publisher, version, digest, instance, allows }])).rows[0].yes, true); return () => deciding().send(last, signature); };
    const stopped = await cut(); await owner().stop('guestbook'); await assert.rejects(stopped(), refused('owner')); assert.equal((await state())[0]![1], 'off');
    const again = await cut(); assert.equal((await again()).is, 'done'); assert.equal((await again()).is, 'done'); await asSam();
  });

  await t.test('stopping needs no key and no Bridge, and an update needs a new yes for everyone', async () => {
    await now.bridge.stop(); await owner().stop('guestbook'); await restart();
    assert.deepEqual(await state(), [['1.0.0', 'on', true]], 'its own record still says on');
    await assert.rejects(asSam(), refused('grant')); await assert.rejects(asHelper(), refused('grant'));
    await decide({ action: 'turn-off', id: 'guestbook' });
    const earlier = await decide({ action: 'turn-on', files: v1, allows: both }); await asSam();
    await decide({ action: 'turn-off', id: 'guestbook' });
    await assert.rejects(deciding().send(earlier.review, earlier.signature), refused('owner'), 'something later was approved');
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
    await assert.rejects(deciding().review({ action: 'turn-off', id: 'guestbook' }), refused('restored'));
    await assert.rejects(asSam()); await assert.rejects(asHelper()); await assert.rejects(samReads(never), refused('grant'));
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
    await assert.rejects(asSam(), refused('paused')); await assert.rejects(samReads(never), refused('paused')); await assert.rejects(asHelper(), refused('paused')); await assert.rejects(owner().grant(reading), refused('paused'));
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
    await assert.rejects(deciding().review({ action: 'turn-off', id: 'guestbook' }), 'the enrolment ended with it');
    // A new enrolment has a new key. Keeper has to be told, and that alone closes what was on.
    await enrolAgain();
    assert.deepEqual(await state(), [['1.3.0', 'on', false]]);
    assert.ok((await owner().grants()).every(grant => !grant.works));
    await decide({ action: 'turn-off', id: 'guestbook' }); await decide({ action: 'remove', id: 'guestbook' }); assert.deepEqual(await state(), [['1.3.0', 'removed', false]]);
  });
});
