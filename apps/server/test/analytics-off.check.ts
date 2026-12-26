import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { provisionTestOff, testPlanMessage, type Login, type Supervisor } from '../../bridge/src/keeper-off.ts';
import { forms111 } from '../../../internal/bridge/forms-pin.ts';
import { inspectProjectPlugins, readProjectPluginLock } from '../../../internal/plugin/project-lock.mts';
import { requestAcquisition, type Inputs } from '../../../tools/plugin-sdk/acquisition.mts';
import { prepareAnalyticsOff } from '../src/analytics-off.ts';
import { authenticatorSchema, enrolmentSchema } from '../src/authenticator.ts';
import { adminPool, draftsPool, identityPool } from '../src/database.ts';
import { establish, freshInstallation } from '../src/installation.ts';

// The analytics offer against two real PostgreSQL servers: Wiblet's own management tables with a held session, and a Test
// database that the Keeper's setup made, with its real roles, locks and passwords. Needs Docker, and is not part of the ordinary run.
const image = 'postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325';
const root = mkdtempSync(join(tmpdir(), 'analytics-off-'));
const stops: (() => unknown)[] = [() => rmSync(root, { recursive: true, force: true })];
after(async () => { for (const stop of stops.reverse()) await stop(); });
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000 }).trim();

async function server(name: string, args: string[], command: string[], address: (id: string) => pg.ClientConfig) {
  const id = docker('run', '--rm', '--detach', '--pull=never', '--env', 'POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256', ...args, image, 'postgres', ...command);
  stops.push(() => docker('rm', '--force', '--volumes', id));
  for (let i = 0; ; i++) {
    // The image starts PostgreSQL once to set it up and then again. Only the second one is process 1.
    const db = new pg.Client(address(id));
    try { assert.equal(docker('exec', id, 'cat', '/proc/1/comm'), 'postgres'); await db.connect(); return { id, db }; }
    catch (error) { await db.end().catch(() => {}); if (i === 80) throw Error(name + ' did not start', { cause: error }); await delay(250); }
  }
}

const site = 'studio', actor = 'owner', word = () => randomBytes(24).toString('hex');

// Management: an ordinary installation, plus the three files its owner adds for this.
const installation = freshInstallation({ host: '127.0.0.1', port: 0 }), settings = installation.database;
const management = await server('management', ['--publish', '127.0.0.1::5432', '--env', 'POSTGRES_PASSWORD=' + settings.adminPassword], [], id => {
  settings.port = Number(docker('port', id, '5432/tcp').split(':').at(-1));
  return { host: '127.0.0.1', port: settings.port, database: 'postgres', user: 'postgres', password: settings.adminPassword };
});
await management.db.end();
await establish(installation);
const admin = adminPool(settings), drafts = draftsPool(settings), identity = identityPool(settings);
stops.push(() => admin.end(), () => drafts.end(), () => identity.end());
await identity.query(enrolmentSchema);
for (const name of ['management', 'intent-management', 'owner-delivery'])
  await admin.query(readFileSync(new URL(`../../../tools/plugin-sdk/${name}.sql`, import.meta.url), 'utf8'));
await admin.query(`INSERT INTO identity."user"(id,name,email,"emailVerified","createdAt","updatedAt",wiblet_totp)
  VALUES ($1,'Sample','sample@example.invalid',true,now(),now(),true)`, [actor]);
await admin.query("INSERT INTO identity.wiblet_authenticator(actor,sealed,spent) VALUES ($1,'synthetic',0)", [actor]);
await identity.query(authenticatorSchema);
await admin.query("INSERT INTO installation.sites(id,name,digest,schema,template) VALUES ($1,'Studio',$2,'{}','export {}')", [site, 'e'.repeat(64)]);
await admin.query('INSERT INTO drafts.site_owners(site,actor) VALUES ($1,$2)', [site, actor]);
await admin.query("INSERT INTO releases.destinations(site,id,label,url) VALUES ($1,'test','Test','https://test.invalid')", [site]);
const signIn = async () => {
  const id = randomUUID();
  await admin.query(`INSERT INTO identity.session(id,"userId",token,"expiresAt","createdAt","updatedAt",wiblet_mfa)
    VALUES ($1,$2,$1,now()+interval '1 hour',now(),now(),true)`, [id, actor]);
  return { id, actor, name: 'Sample' };
};
const epoch = async () => (await admin.query('SELECT drafts.hold_credential_owner($1,$2) AS held', [site, actor])).rows[0].held as string;

// Test: no network at all. One private socket, and a password for each login.
const socket = join(root, 'socket'); mkdirSync(socket); chmodSync(socket, 0o777);
const password: Record<string, string> = { postgres: word(), off_writer: word(), off_decider: word() };
const at = (user: string) => ({ host: socket, database: 'wiblet_test', user, password: password[user] });
const stage = await server('test', ['--network', 'none', '--volume', socket + ':/var/run/postgresql', '--env', 'POSTGRES_DB=wiblet_test',
  '--env', 'POSTGRES_PASSWORD=' + password.postgres], ['-c', 'listen_addresses='], () => at('postgres'));
stops.push(() => stage.db.end());
const system = (await stage.db.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id as string;
const managementSystem = (await admin.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id as string;
const database = randomUUID(), { publicKey, privateKey } = generateKeyPairSync('ed25519');
const approve = (message: Buffer) => sign(null, message, privateKey).toString('hex');
await stage.db.query('REVOKE ALL ON DATABASE wiblet_test,postgres,template1 FROM PUBLIC');
await stage.db.query(readFileSync(new URL('../../bridge/src/live.sql', import.meta.url), 'utf8'));
await stage.db.query("INSERT INTO live.bridge(stage,name) VALUES ('test',$1)", [database]);
async function login(user: string) {
  const db = new pg.Client(at(user));
  await db.connect();
  return { query: (sql: string, values?: unknown[]) => db.query(sql, values), release() { void db.end().catch(() => {}); } };
}
const plan: Supervisor['plan'] = { systems: { management: managementSystem, test: system, production: '7999999999999999999' },
  review: { installation: installation.id, site, owner: actor, database, epoch: 1, generation: 1, admin: 'admin', bridge: 'bridge',
    ownerSpki: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'), policy: 1, sourcePin: 'd'.repeat(64), request: 'a'.repeat(64),
    pin: { id: 'forms', publisher: 'wiblet-works', version: '1.1.1', digest: forms111 }, operations: ['forms.read'], expires: Math.floor(Date.now() / 1000) + 600 } };
await provisionTestOff({ plan, signature: approve(testPlanMessage(plan)), trusted: publicKey, signal: new AbortController().signal, current: async () => true },
  { connect: () => login('postgres') as never, async provisionScram(db, role: Login) { await db.query(`ALTER ROLE ${role} LOGIN PASSWORD '${password[role]}'`); } });

execFileSync(process.execPath, [fileURLToPath(new URL('../../../tools/plugin-sdk/build.mjs', import.meta.url)), join(root, 'kit')],
  { env: { ...process.env, PATH: fileURLToPath(new URL('../node_modules/.bin/', import.meta.url)) + ':' + process.env.PATH } });
const kit: typeof import('../../../tools/plugin-sdk/index.mjs') = await import(pathToFileURL(join(root, 'kit/index.mjs')).href);
const files = new Map(['plugin.json', 'setup.md', 'use.md'].map(path => [path, readFileSync(new URL('../../../plugins/posthog/package/' + path, import.meta.url))]));
const { lock } = kit.planProject([files], []), entry = lock.plugins[0]!, sourcePin = 'c'.repeat(64);
const input: Inputs = { manifest: JSON.stringify(lock), scope: { site, database, epoch: 1, generation: 0, stage: 'test' }, inventory: [], configuredGit: [],
  captures: [{ id: entry.id, origin: 'source', sourcePin, source: entry.source, files }] };
const asked = requestAcquisition({ readProjectPluginLock, inspectProjectPlugins, planProject: kit.planProject, isAddress: () => false }, input, new Map());
assert.ok(asked.status === 'pending-owner');
const request = asked.identity;
type Source = Parameters<typeof prepareAnalyticsOff>[0];
async function source(change: Partial<Source> = {}): Promise<Source> {
  return { owner: { session: await signIn(), drafts, epoch: await epoch() }, kit, input: structuredClone(input), request, signal: new AbortController().signal,
    paired: () => ({ owner: actor, publicKey, installation: installation.id, name: database, site, epoch: 1, system, stage: 'test', ready: true }),
    open: role => login(role) as never, ...change };
}
const kept = async () => (await stage.db.query(`SELECT (SELECT generation::int FROM plugin_off.stage) AS generation, (SELECT count(*)::int FROM plugin_off.job) AS jobs,
  (SELECT count(*)::int FROM plugin_off.receipt) AS receipts, (SELECT count(*)::int FROM plugin_off.package) AS packages`)).rows[0];
const none = { generation: 0, jobs: 0, receipts: 0, packages: 0 };
/** Whoever sets the Test database up records which source was reviewed. The Keeper's setup records only Forms. */
const reviewed = (pin: string) => stage.db.query("UPDATE plugin_off.stage SET source_pins = source_pins || jsonb_build_object('posthog', $1::text)", [pin]);

test('PostgreSQL refuses an unreviewed source, a wrong database, an ended session and a wrong signature', async () => {
  await assert.rejects(source().then(prepareAnalyticsOff), /Inactive intent unavailable/, 'no reviewed analytics source yet');
  await reviewed('b'.repeat(64));
  await assert.rejects(source().then(prepareAnalyticsOff), /Inactive intent unavailable/, 'another source');
  await reviewed(sourcePin);
  const s = await source();
  await assert.rejects(prepareAnalyticsOff({ ...s, paired: () => ({ ...s.paired(), system: managementSystem }) }), /Inactive intent unavailable/, 'another physical database');
  await assert.rejects(prepareAnalyticsOff({ ...s, open: () => login('off_decider') as never }), /Inactive intent unavailable/, 'another login');
  await assert.rejects(prepareAnalyticsOff({ ...s, owner: { ...s.owner, epoch: '1:999' } }), /acquisition unavailable/, 'an older owner');
  const pending = await prepareAnalyticsOff(s);
  await assert.rejects(pending.record('0'.repeat(128)), /Inactive intent unavailable/);
  const second = await prepareAnalyticsOff(s);
  await admin.query('DELETE FROM identity.session WHERE id=$1', [s.owner.session.id]);
  await assert.rejects(second.record(approve(second.message)), 'signed out after the review');
  assert.deepEqual(await kept(), none);
});

test('a sign-out waits until the approval that uses the session is finished', async () => {
  let recording = false, signedOut = false, leaving: Promise<unknown> | undefined;
  const s = await source();
  const open = async (role: 'off_writer') => {
    // By now this transaction holds the session. Refuse the write, so that nothing is kept.
    if (recording) {
      leaving = admin.query('DELETE FROM identity.session WHERE id=$1', [s.owner.session.id]).then(() => { signedOut = true; });
      await delay(300);
      assert.equal(signedOut, false);
      throw Error('No connection');
    }
    return login(role) as never;
  };
  const pending = await prepareAnalyticsOff({ ...s, open });
  recording = true;
  await assert.rejects(pending.record(approve(pending.message)));
  await leaving;
  assert.equal(signedOut, true);
  assert.deepEqual(await kept(), none);
});

test('the restricted login cannot reach past the writer', async () => {
  const db = new pg.Client(at('off_writer'));
  await db.connect();
  try {
    for (const sql of ['SELECT * FROM live.bridge', 'SELECT files FROM plugin_off.package', 'UPDATE plugin_off.stage SET active=true', 'UPDATE plugin_off.stage SET source_pins=\'{}\'',
      'DELETE FROM plugin_off.receipt', 'SELECT * FROM plugin_off.install_decision', 'CREATE TABLE plugin_off.x()', 'CREATE TEMP TABLE x()'])
      await assert.rejects(db.query(sql), { code: '42501' }, sql);
  } finally { await db.end(); }
  await assert.rejects(new pg.Client({ ...at('off_writer'), password: 'wrong' }).connect(), { code: '28P01' });
});

test('two approvals at once leave one receipt, off', async () => {
  const s = await source(), other = await source();
  const [one, two] = [await prepareAnalyticsOff(s), await prepareAnalyticsOff(other)];
  const results = await Promise.allSettled([one.record(approve(one.message)), two.record(approve(two.message))]);
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  const [won] = results.filter(r => r.status === 'fulfilled');
  assert.deepEqual(won!.value, { status: 'recorded', generation: 1, activation: false, grants: false, provider: false });
  assert.deepEqual(await kept(), { generation: 1, jobs: 1, receipts: 1, packages: 1 });
  const { record } = (await stage.db.query('SELECT record FROM plugin_off.package')).rows[0];
  assert.deepEqual([record.id, record.digest, record.sourcePin, record.state], ['posthog', entry.digest, sourcePin, 'off']);
  assert.equal((await stage.db.query('SELECT count(*)::int AS n FROM plugin_off.install_decision')).rows[0].n, 0);
  await assert.rejects(source().then(prepareAnalyticsOff), 'the generation has moved on');
});
