// One stage's Bridge, and then three: its real programs in processes of their own, a real PostgreSQL for it and another for the admin.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import { introduce, peerFile, reachFile, selfFile, STAGES, tokenFile, type Reach, type Stage } from '../../bridge/src/folder.ts';
import { keepAll, keepStage, type Server } from '../../bridge/src/keeper.ts';
import { runLive } from '../../bridge/src/live.ts';
import { instant } from '../../bridge/src/clock.ts';
import { asking, newOnce, newPair, post, Refusal, signed, SIGNATURE } from '../../../internal/bridge/link.ts';
import { goOnFrom, keepBridges, standing, type Bridges } from '../src/bridge.ts';
import { compose, localState, startDatabase, type State } from '../src/checkout.ts';
import { adminPool, draftsPool, setUp, type DatabaseSettings } from '../src/database.ts';
import { setUpPublishing } from '../src/releases/setup.ts';

const root = mkdtempSync(join(tmpdir(), 'wb-')), here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const admins = (stage: string) => join(root, 'admin', stage), lives = (stage: string) => join(root, 'live', stage);
const sockets = Object.fromEntries(STAGES.map(s => [s, join(root, `${s}.sock`)])) as Record<Stage, string>;
const bridges: Bridges = { folder: join(root, 'admin'), sockets, every: 100, fresh: 1 };
let adminState: State, bridgeState: State, server: Server, database: DatabaseSettings, pool: Pool;
const programs = new Set<ChildProcess>();
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, is: () => Promise<boolean> | boolean) { for (let n = 0; n < 200; n++) { if (await is()) return; await wait(50); } assert.fail(`never: ${what}`); }

async function live(stage: Stage) {
  const child = spawn(process.execPath, [here('../../bridge/src/main.ts'), stage, lives(stage), sockets[stage]], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { PATH: process.env.PATH } });
  programs.add(child); let said = ''; child.stdout!.on('data', d => { said += d; }); child.stderr!.on('data', d => { said += d; });
  await until(`${stage} runs`, () => /runs/.test(said) || child.exitCode !== null); assert.equal(child.exitCode, null, said);
  return { child, said: () => said, async stop(signal: NodeJS.Signals = 'SIGTERM') { if (child.exitCode === null && !child.signalCode) { const gone = once(child, 'exit'); child.kill(signal); await gone; } programs.delete(child); } };
}
const now = async (stage: Stage) => (await standing(pool, bridges, stage)).now;
/** As the one who is paired. */
const ask = (stage: Stage) => { const peer = peerFile.read(admins(stage))!; return asking(sockets[stage], { ...peer, bridge: peer.bridge! }); };
const as = async (reach: Reach, other: Partial<Reach> = {}) => { const c = new Client({ ...reach, ...other }); c.on('error', () => {}); await c.connect(); return c; };
/** As the server’s administrator, on a connection of its own, because some tests stop the server. */
const top = { async query(sql: string, database = 'postgres') { const c = new Client({ ...server, user: 'postgres', database }); c.on('error', () => {}); await c.connect(); try { return await c.query(sql); } finally { await c.end(); } } };
/** What becomes of everything in one stage’s database, and its folder, when a volume is put back or lost. */
const dropped = async (stage: Stage) => { await top.query(`DROP DATABASE wiblet_${stage} WITH (FORCE)`); };

before(async () => {
  [adminState, bridgeState] = [await localState(here('../../../.wiblet-local/test/')), await localState(here('../../../.wiblet-local/test-bridge/'))];
  startDatabase(adminState); startDatabase(bridgeState);
  database = { ...adminState.database, database: `bridge_${Date.now()}` };
  const first = adminPool(adminState.database); try { await first.query(`CREATE DATABASE ${database.database}`); } finally { await first.end(); }
  await setUp(database, adminState.secret); await setUpPublishing(database); await setUpPublishing(database);
  pool = draftsPool(database);
  server = { host: '127.0.0.1', port: bridgeState.database.port, password: bridgeState.database.adminPassword };
  for (const stage of STAGES) await top.query(`DROP DATABASE IF EXISTS wiblet_${stage} WITH (FORCE)`);
});
after(async () => {
  for (const child of programs) child.kill('SIGKILL');
  await pool?.end(); rmSync(root, { recursive: true, force: true });
  if (bridgeState) compose(bridgeState, 'stop', 'db');
});

test('three databases from nothing, each open to its own login only', async () => {
  // Two at once, as when two programs start together.
  await Promise.all([...STAGES, ...STAGES].map(stage => keepStage(server, stage, lives(stage))));
  for (const stage of STAGES) assert.deepEqual(await keepStage(server, stage, lives(stage)), { is: 'ready' });
  const reach = reachFile.read(lives('test'))!, other = reachFile.read(lives('production'))!;
  assert.ok(reach.password.length >= 32 && reach.password !== other.password && reach.name !== other.name);
  for (const wrong of ['postgres', 'template1', other.database]) await assert.rejects(as(reach, { database: wrong }), /permission denied for database/);
  await assert.rejects(as(reach, { user: other.user }), /password authentication failed/);
  const mine = await as(reach);
  for (const no of ['CREATE TABLE live.x ()', 'CREATE TABLE public.x ()', 'CREATE SCHEMA x', 'DROP TABLE live.policy', "UPDATE live.bridge SET stage = 'dev'", 'CREATE ROLE x', "SET temp_file_limit = '-1'", 'SET ROLE postgres']) await assert.rejects(mine.query(no), /permission denied|must be owner/, no);
  await mine.end();
});

test('they pair by themselves, once, and nothing is open', async () => {
  for (const stage of STAGES) assert.equal(introduce(admins(stage), lives(stage)), 'introduced');
  assert.equal((await now('test')).is, 'absent');
  const one = await live('test');
  assert.deepEqual(await now('test'), { stage: 'test', is: 'ready', why: '', policy: 0 });
  assert.deepEqual([tokenFile.read(admins('test')), tokenFile.read(lives('test'))], [null, null], 'the token is gone from both');
  assert.equal(introduce(admins('test'), lives('test')), 'known');
  // What it says about itself has no secret in it.
  const status = await ask('test')('status'); assert.deepEqual(Object.keys(status as object).sort(), ['epoch', 'name', 'open', 'policy', 'speaks', 'stage', 'state', 'why']);
  for (const file of ['database.json', 'bridge.json']) for (const s of [reachFile.read(lives('test'))!.password, selfFile.read(lives('test'))!.key.private]) assert.ok(!one.said().includes(s) && !JSON.stringify(status).includes(s), file);
  await assert.rejects(ask('test')('policy.publish', { number: 1, fresh: 30, open: { enquiry: true } }), (e: Refusal) => e.refused === 'policy');
  await one.stop();
});

test('a lost answer to the pairing is asked for again, by the same admin only', async () => {
  const one = await live('dev'), token = tokenFile.read(lives('dev'))!;
  assert.equal((await now('dev')).is, 'ready');
  // The admin was killed before it kept what it heard, and Live before it dropped the token.
  tokenFile.keep(admins('dev'), token); tokenFile.keep(lives('dev'), token);
  peerFile.keep(admins('dev'), { ...peerFile.read(admins('dev'))!, bridge: null, name: null }, true);
  assert.equal((await now('dev')).is, 'ready');
  // Someone else who has got hold of the token.
  tokenFile.keep(lives('dev'), token); const thief = join(root, 'thief');
  tokenFile.keep(join(thief, 'dev'), token);
  assert.equal((await standing(pool, { ...bridges, folder: thief }, 'dev')).now.is, 'stranger');
  // And someone who hasn't.
  assert.equal((await standing(pool, { ...bridges, folder: join(root, 'nobody') }, 'dev')).now.is, 'unpaired');
  await one.stop();
});

test('nothing but the paired admin, for this stage, now and once, is answered', async () => {
  const one = await live('production'); assert.equal((await now('production')).is, 'ready');
  const peer = peerFile.read(admins('production'))!, socket = sockets.production, paired = { ...peer, bridge: peer.bridge! };
  await assert.rejects(asking(socket, { ...paired, key: newPair() })('status'), /isn’t this Bridge/);
  await assert.rejects(asking(socket, { ...paired, stage: 'test' })('status'), (e: Refusal) => e.refused === 'pairing');
  await assert.rejects(asking(socket, { ...paired, epoch: 2 })('status'), (e: Refusal) => e.refused === 'pairing');
  await assert.rejects(asking(socket, { ...paired, bridge: newPair().public })('status'), /isn’t this Bridge/);
  await assert.rejects(asking(socket, paired)('constructor'), (e: Refusal) => e.refused === 'unknown');
  // Recorded on the way, and sent once more.
  let sent = '';
  async function said(key: typeof peer.key, more: object) { sent = JSON.stringify({ format: 1, stage: 'production', epoch: 1, once: newOnce(), call: 'policy.publish', given: { number: 5, fresh: 30, open: {} }, ...more }); return post(socket, '/ask', sent, { [SIGNATURE]: signed(key, 'ask', sent) }); }
  const { moment } = JSON.parse((await said(peer.key, { moment: '' })).text);
  assert.deepEqual(JSON.parse((await said(peer.key, { moment })).text).value, { number: 5 });
  assert.equal(JSON.parse((await post(socket, '/ask', sent, { [SIGNATURE]: signed(peer.key, 'ask', sent) })).text).refused, 'moment');
  assert.deepEqual([(await post(socket, '/ask', 'x')).status, (await post(socket, '/nothing', '{}')).status, (await post(socket, '/ask', 'x'.repeat(1_000_001))).status], [403, 404, 413]);
  // An older one, and one that was sent in the wrong order.
  for (const number of [4, 5]) await assert.rejects(ask('production')('policy.publish', { number, fresh: 30, open: {} }), (e: Refusal) => e.refused === 'older');
  await one.stop();
});

test('the policy runs out by itself, whichever clock says so, and outlives the program', async () => {
  let shift = { wall: 0, up: 0 }, boot = 'a'; const clock = () => { const n = instant(); return { wall: n.wall + shift.wall, up: n.up + shift.up, boot }; };
  const start = () => runLive('dev', lives('dev'), sockets.dev, { clock });
  let one = await start(); const open = async () => ((await ask('dev')('status')) as { open: boolean }).open;
  await ask('dev')('policy.publish', { number: 10, fresh: 30, open: {} }); assert.equal(await open(), true);
  await one.stop(); one = await start(); assert.equal(await open(), true, 'another start of the program');
  for (const [what, change] of [['the wall clock', { wall: 31_000, up: 0 }], ['the other', { wall: 0, up: 31_000 }], ['put back', { wall: -5_000, up: 0 }]] as const) { shift = change; assert.equal(await open(), false, what); }
  shift = { wall: 0, up: 0 }; assert.equal(await open(), true); boot = 'b'; assert.equal(await open(), false, 'the computer started again');
  // The admin's clock is nowhere in this.
  await ask('dev')('policy.publish', { number: 11, fresh: 30, open: {} }); assert.equal(await open(), true);
  await one.stop();
});

test('the server says it again and again, and it ends when the server stops', async () => {
  const one = await live('test'), desk = keepBridges(pool, bridges);
  await until('it has heard three', async () => ((await ask('test')('status')) as { policy: number }).policy >= 3);
  await until('the first is ready', () => desk.now().find(s => s.stage === 'test')?.is === 'ready'); assert.equal(desk.now().find(s => s.stage === 'dev')?.is, 'absent');
  // Live is killed, and the database stopped, while it goes on.
  await one.stop('SIGKILL'); await until('it is missed', () => desk.now().find(s => s.stage === 'test')?.is === 'absent');
  const two = await live('test'); await until('it is back', () => desk.now().find(s => s.stage === 'test')?.is === 'ready');
  compose(bridgeState, 'stop', 'db'); await until('its database is missed', () => desk.now().find(s => s.stage === 'test')?.is === 'away');
  startDatabase(bridgeState); await until('it is back', () => desk.now().find(s => s.stage === 'test')?.is === 'ready');
  await desk.stop(); assert.equal(((await ask('test')('status')) as { open: boolean }).open, true);
  await wait(1100); assert.equal(((await ask('test')('status')) as { open: boolean }).open, false);
  await two.stop();
});

test('a database of the admin from an earlier day opens nothing until someone has looked', async () => {
  const one = await live('production'), admin = adminPool(database);
  await admin.query("INSERT INTO bridges.policies VALUES ('production', 3) ON CONFLICT (stage) DO NOTHING"); // Its Bridge has heard 5.
  const desk = keepBridges(pool, bridges);
  await until('it is seen', () => desk.now().find(s => s.stage === 'production')?.is === 'older'); await wait(300);
  assert.equal(((await ask('production')('status')) as { policy: number }).policy, 5);
  assert.equal((await goOnFrom(pool, bridges, 'production')).is, 'older');
  await until('it goes on', () => desk.now().find(s => s.stage === 'production')?.is === 'ready');
  assert.ok(((await ask('production')('status')) as { policy: number }).policy > 5);
  await assert.rejects(admin.query("UPDATE bridges.policies SET number = 1 WHERE stage = 'production'"), /only grows/);
  await desk.stop(); await admin.end(); await one.stop();
});

test('an emptied database, or another in its place, is a lost one and never a new one', async () => {
  const one = await live('test');
  await dropped('test');
  assert.deepEqual(await keepStage(server, 'test', lives('test')), { is: 'lost', why: 'its database is gone' });
  assert.equal((await top.query("SELECT FROM pg_database WHERE datname = 'wiblet_test'")).rowCount, 0, 'none was made');
  assert.equal((await now('test')).is, 'lost');
  await top.query('CREATE DATABASE wiblet_test'); assert.deepEqual(await keepStage(server, 'test', lives('test')), { is: 'lost', why: 'its database is empty' });
  await dropped('test');
  // The whole of another one, as when the wrong volume is put back.
  const kept = join(root, 'kept'); cpSync(lives('test'), kept, { recursive: true }); rmSync(join(lives('test'), 'database.json'));
  assert.deepEqual(await keepStage(server, 'test', lives('test')), { is: 'made' });
  assert.equal((await now('test')).is, 'lost', 'the admin knows another name'); // Live has a folder that fits the new one.
  cpSync(kept, lives('test'), { recursive: true });
  assert.deepEqual(await keepStage(server, 'test', lives('test')), { is: 'lost', why: 'another database is in its place' });
  assert.equal((await now('test')).is, 'lost');
  await one.stop();
});

test('its database from an earlier day is a lost one too', async () => {
  const one = await live('production'), desk = keepBridges(pool, bridges);
  const heard = async () => ((await ask('production')('status')) as { policy: number }).policy, first = await heard();
  await until('it has heard more', async () => await heard() > first + 2); await desk.stop();
  assert.equal((await now('production')).is, 'ready');
  await top.query(`UPDATE live.policy SET number = ${first}`, 'wiblet_production');
  assert.deepEqual(await now('production'), { stage: 'production', is: 'lost', why: 'its database was put back from an earlier copy', policy: first });
  const again = keepBridges(pool, bridges); await wait(400); await again.stop(); assert.equal(await heard(), first, 'and nothing is told to it');
  await one.stop();
});

test('a second one for the same stage leaves the first alone', async () => {
  const one = await live('production');
  const two = spawn(process.execPath, [here('../../bridge/src/main.ts'), 'production', lives('production'), sockets.production], { stdio: 'ignore' }), [code] = await once(two, 'exit');
  assert.equal(code, 3); await ask('production')('status'); await one.stop();
});

test('a lost folder is a stranger to the admin, and the database keeps its name', async () => {
  const name = reachFile.read(lives('dev'))!.name; rmSync(lives('dev'), { recursive: true });
  assert.deepEqual(await keepStage(server, 'dev', lives('dev')), { is: 'made' }); assert.equal(reachFile.read(lives('dev'))!.name, name);
  assert.equal(introduce(admins('dev'), lives('dev')), 'known'); assert.equal(tokenFile.read(lives('dev')), null);
  const one = await live('dev'); assert.equal((await now('dev')).is, 'stranger'); await one.stop();
});

test('the first start carries on from wherever it was stopped', async () => {
  // What is there after each step: the folder's file, the login, an empty database, its tables without a name.
  for (const steps of [1, 2, 3, 4]) {
    const folder = join(root, `cut-${steps}`); await dropped('production').catch(() => {}); await top.query('DROP ROLE IF EXISTS wiblet_production_live');
    await keepStage(server, 'production', folder); const reach = reachFile.read(folder)!; await dropped('production');
    reachFile.keep(folder, { ...reach, established: false }, true);
    if (steps < 2) await top.query('DROP ROLE wiblet_production_live');
    if (steps > 2) await top.query('CREATE DATABASE wiblet_production');
    if (steps > 3) await top.query(readFileSync(here('../../bridge/src/live.sql'), 'utf8'), 'wiblet_production');
    assert.deepEqual(await keepStage(server, 'production', folder), { is: 'made' }, String(steps)); assert.equal(reachFile.read(folder)!.name, reach.name);
    const c = await as(reachFile.read(folder)!); assert.equal((await c.query('SELECT name FROM live.bridge')).rows[0].name, reach.name); await c.end();
  }
});

test('Keeper waits for a database that isn’t there yet, and one lost stage holds up no other', async () => {
  const said: string[] = [], stop = new AbortController(), folder = (s: string) => join(root, 'fresh', s);
  for (const s of ['dev', 'production'] as const) await dropped(s);
  await top.query('DROP DATABASE IF EXISTS wiblet_test WITH (FORCE)'); await keepStage(server, 'test', folder('test')); await dropped('test');
  compose(bridgeState, 'stop', 'db');
  const kept = keepAll(server, { test: folder('test'), dev: folder('dev'), production: folder('production') }, w => said.push(w), { every: 100, signal: stop.signal });
  await until('it says that it waits', () => said.filter(w => /waiting/.test(w)).length === 3);
  startDatabase(bridgeState); await until('the others are made', () => said.filter(w => /is made/.test(w)).length === 2);
  assert.ok(said.some(w => /^test: its database is gone\. Nothing was made/.test(w))); stop.abort(); await kept;
  assert.ok(existsSync(join(folder('dev'), 'database.json')));
});
