// Ordinary plugins on a real PostgreSQL, beside the real Forms setup. Linux, a local Docker socket and postgres:17.11.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool, type PoolClient } from 'pg';
import { forms111 } from '../../../internal/bridge/forms-pin.ts';
import { newOnce, type Refusal } from '../../../internal/bridge/link.ts';
import { CALL, decisionBytes, inspectOrdinary, written, type Action, type Decision, type Files, type Receipt, type Scope } from '../../../internal/plugin/ordinary.mts';
import { newReach, newSelf, reachFile, selfFile } from '../src/folder.ts';
import { provisionTestOff, testLogin, testPlanMessage } from '../src/keeper-off.ts';
import { ordinaryStage, type Listed } from '../src/ordinary/host.ts';
import { LOGIN, prepareOrdinary, rebindOrdinary, type Binding } from '../src/ordinary/keeper.ts';

const endpoint = process.env.DOCKER_HOST || execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
assert.match(endpoint, /^unix:\/\/\//, 'Use a local Docker socket');
const docker = (...args: string[]) => execFileSync('docker', ['--host', endpoint, ...args], { encoding: 'utf8', timeout: 30_000 }).trim();

const template = new URL('../../../tools/plugin-sdk/template/', import.meta.url);
function guestbook(version = '1.0.0', change = (data: any) => {}): Files {
  const files = new Map((readdirSync(template, { recursive: true }) as string[]).filter(name => statSync(new URL(name, template)).isFile())
    .map(name => [name, readFileSync(new URL(name, template))]));
  const data = JSON.parse(String(files.get('plugin.json')));
  data.version = version; change(data);
  return files.set('plugin.json', Buffer.from(JSON.stringify(data)));
}
const newOwner = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey, privateKey, spki: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') };
};

test('ordinary plugins install, update, withdraw and are removed, off, beside Forms', async t => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-ordinary-')), sockets = join(at, 's'), folder = join(at, 'test');
  execFileSync('mkdir', [sockets]); chmodSync(at, 0o755); chmodSync(sockets, 0o777);
  // As a stage runs it: a socket and no port. Every login needs its password.
  const id = docker('run', '--rm', '--detach', '--pull=never', '--network', 'none', '--volume', sockets + ':/var/run/postgresql', '--env', 'POSTGRES_PASSWORD=' + randomUUID(),
    '--env', 'POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256', 'postgres:17.11', '-c', 'listen_addresses=');
  const pools: Pool[] = [];
  t.after(async () => {
    await Promise.all(pools.map(pool => pool.end()));
    docker('exec', id, 'sh', '-c', 'chmod 777 /var/run/postgresql'); docker('stop', '--timeout', '5', id);
    rmSync(at, { recursive: true, force: true });
  });
  const root = docker('exec', id, 'printenv', 'POSTGRES_PASSWORD');
  const open = (user: string, password: string, database = 'wiblet_test') => {
    const pool = new Pool({ host: sockets, user, password, database, max: 4 }); pool.on('error', () => {}); pools.push(pool); return pool;
  };
  const main = open('postgres', root, 'postgres');
  for (let i = 0; ; i++) { try { await main.query('SELECT 1'); await delay(300); await main.query('SELECT 1'); break; } catch (error) { if (i > 80) throw error; await delay(250); } }
  await main.query('CREATE DATABASE wiblet_test');
  await main.query('REVOKE ALL ON DATABASE wiblet_test, postgres, template1 FROM PUBLIC');
  const admin = open('postgres', root), one = async (sql: string, values: unknown[] = []) => Object.values((await admin.query(sql, values)).rows[0] ?? {})[0] as any;
  const database = randomUUID(), system = String(await one('SELECT (pg_control_system()).system_identifier'));
  await admin.query(readFileSync(new URL('../src/live.sql', import.meta.url), 'utf8') + '; REVOKE ALL ON SCHEMA public, live FROM PUBLIC');
  await admin.query("INSERT INTO live.bridge (stage, name) VALUES ('test', $1)", [database]);

  // Forms first, by its own real setup.
  const owner = newOwner(), passwords = new Map<string, string>();
  const vault = async (db: PoolClient, login: string) => {
    passwords.set(login, randomUUID());
    await db.query(`ALTER ROLE ${login} LOGIN PASSWORD '${passwords.get(login)}'`);
  };
  const seconds = Math.floor(Date.now() / 1000), plan = { systems: { management: '7000000000000000003', test: system, production: '7000000000000000002' }, review: {
    installation: randomUUID(), site: 'garden', owner: 'jo', database, epoch: 1, generation: 2, admin: 'admin', bridge: 'bridge', ownerSpki: owner.spki, policy: 1,
    sourcePin: 'd'.repeat(64), request: 'e'.repeat(64), pin: { id: 'forms', publisher: 'wiblet-works', version: '1.1.1', digest: forms111 }, operations: ['forms.read'], expires: seconds + 600 } };
  const forms = { plan, trusted: owner.publicKey, signal: new AbortController().signal, current: async () => true,
    signature: sign(null, testPlanMessage(plan), owner.privateKey).toString('hex') };
  await provisionTestOff(forms, { connect: () => admin.connect() as any, provisionScram: (db, role) => vault(db as any, role) });
  const formsNow = async () => JSON.stringify([
    await one(`SELECT jsonb_build_array((SELECT jsonb_agg(s) FROM plugin_off.stage s), (SELECT count(*) FROM plugin_off.job), (SELECT count(*) FROM plugin_off.receipt), (SELECT count(*) FROM plugin_off.package))`),
    await one(`SELECT jsonb_agg(jsonb_build_array(n.nspname, n.nspacl, c.relname, c.relacl) ORDER BY n.nspname, c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('plugin_off', 'job_trial', 'live')`),
    await one(`SELECT jsonb_agg(to_jsonb(r) - 'oid' ORDER BY rolname) FROM pg_roles r WHERE rolname LIKE 'off\\_%'`)]);
  const formsBefore = await formsNow();

  const binding: Binding = { installation: plan.review.installation, site: 'garden', database, epoch: 1, owner: 'jo', ownerSpki: owner.spki, system };
  const keeper = { connect: () => admin.connect(), password: vault, current: async () => true };
  // Setting up needs the right server, the current pairing and a stored password. Without them nothing is left behind.
  await assert.rejects(prepareOrdinary(keeper, { ...binding, system: '7000000000000000009' }), /can’t be prepared/);
  await assert.rejects(prepareOrdinary({ ...keeper, password: async () => {} }, binding), /can’t be prepared/);
  let looks = 0;
  await assert.rejects(prepareOrdinary({ ...keeper, current: async () => ++looks < 2 }, binding), /can’t be prepared/);
  assert.equal(await one("SELECT to_regnamespace('ordinary') IS NULL AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = $1)", [LOGIN]), true);
  await prepareOrdinary(keeper, binding);
  await assert.rejects(prepareOrdinary(keeper, binding), /can’t be prepared/);

  const writer = open(LOGIN, passwords.get(LOGIN)!), self = newSelf('test');
  selfFile.keep(folder, { ...self, admin: 'admin' });
  reachFile.keep(folder, { ...newReach('test', { host: sockets, port: 5432 }), name: database, established: true });
  const { ownerSpki: _, system: __, ...rest } = binding, scope: Scope = { ...rest, stage: 'test' }, lost = new AbortController();
  const stage = { folder, scope, ownerSpki: owner.spki, signal: lost.signal, connect: () => writer.connect() };
  const { calls, reopen } = ordinaryStage(stage);

  const v1 = guestbook(), v2 = guestbook('1.1.0'), v3 = guestbook('1.2.0');
  function decided(action: Action, revision: number, files: Files, over: Partial<Decision> = {}, by = owner) {
    const now = Math.floor(Date.now() / 1000);
    const message = decisionBytes({ ...scope, ...inspectOrdinary(files).pin, action, revision, once: newOnce(), issued: now - 1, expires: now + 300, ...over }).toString();
    return { do: 'change', message, signature: sign(null, Buffer.from(message), by.privateKey).toString('base64url'), files: action === 'install' || action === 'update' ? written(files) : null };
  }
  const send = (what: object, to = calls) => to[CALL]!(what) as Promise<Receipt>;
  const list = (from = calls) => from[CALL]!({ do: 'list' }) as Promise<Listed[]>;
  const refused = (word: string) => (error: Refusal) => { assert.equal(error.refused, 'plugin-' + word); return true; };
  const count = () => one('SELECT count(*)::int FROM ordinary.change');

  await t.test('the login can call three functions and nothing else', async () => {
    for (const sql of ['SELECT * FROM ordinary.family', 'SELECT * FROM ordinary.binding', 'DELETE FROM ordinary.file', 'SELECT * FROM live.bridge', 'SELECT * FROM plugin_off.stage',
      'CREATE TEMP TABLE x ()', 'CREATE TABLE ordinary.x ()', 'SELECT ordinary.bound()']) await assert.rejects(writer.query(sql), /permission denied/, sql);
    await assert.rejects(open(LOGIN, passwords.get(LOGIN)!, 'postgres').query('SELECT 1'), /permission denied/);
    await assert.rejects(open('off_writer', passwords.get('off_writer')!).query('SELECT ordinary.record()'), /permission denied/);
    assert.equal(await one('SELECT ordinary.record()'), null, 'also for the administrator there is no answer without the one login');
  });

  await t.test('only this owner’s current decision for exactly these bytes installs', async () => {
    const good = decided('install', 0, v1);
    await assert.rejects(send({ ...good, signature: decided('install', 0, v1).signature }), refused('signature'));
    await assert.rejects(send(decided('install', 0, v1, {}, newOwner())), refused('signature'));
    await assert.rejects(send({ ...good, files: written(v2) }), refused('package'));
    await assert.rejects(send({ ...good, files: null }), refused('package'));
    await assert.rejects(send({ ...good, files: [...written(v1), ['more', 'not base64']] }), refused('package'));
    for (const over of [{ epoch: 2 }, { site: 'other' }, { installation: randomUUID() }, { database: randomUUID() }, { owner: 'someone' }])
      await assert.rejects(send(decided('install', 0, v1, over)), refused('binding'));
    await assert.rejects(send(decided('install', 0, v1, { issued: seconds - 900, expires: seconds - 300 })), refused('expired'));
    await assert.rejects(send(decided('install', 0, v1, { issued: seconds + 3600, expires: seconds + 3700 })), refused('expired'));
    await assert.rejects(send(decided('install', 1, v1)), refused('revision'));
    await assert.rejects(send({ do: 'enable', message: good.message, signature: good.signature, files: null }), refused('package'));
    // The database works the digest out itself. A caller past the program's own check gets no further.
    await assert.rejects(writer.query('SELECT ordinary.apply($1, $2, $3, $4, $5)', [good.message, good.signature, owner.spki, ['plugin.json'], [Buffer.from('{}')]]), /package/);
    assert.equal(await count(), 0);
  });

  await t.test('the same decision twice, and at once, installs once', async () => {
    const same = decided('install', 0, v1), other = decided('install', 0, v1);
    const all = await Promise.allSettled([send(same), send(same), send(other), send(same)]);
    const receipts = all.filter(r => r.status === 'fulfilled').map(r => r.value), first = receipts[0]!;
    assert.ok(receipts.every(r => r.once === first.once && r.instance === first.instance && r.revision === 1 && r.state === 'off'));
    assert.equal(await count(), 1);
    const winner = first.once === JSON.parse(same.message).once ? same : other;
    assert.deepEqual(await send(winner), first);
    const again = decided('install', 0, v2, { once: first.once });
    await assert.rejects(send(again), refused('once'));
    assert.deepEqual((await list()).map(p => [p.id, p.version, p.state, p.damaged]), [['guestbook', '1.0.0', 'off', false]]);
    assert.deepEqual([...(await reopen('guestbook')).files.keys()].sort(), [...v1.keys()].sort());
  });

  await t.test('update, withdraw, remove and install again keep the instance', async () => {
    const { instance } = (await list())[0]!;
    await assert.rejects(send(decided('update', 1, guestbook('0.9.0'))), refused('older'));
    await assert.rejects(send(decided('update', 1, guestbook('1.1.0', d => { d.publisher = 'someone-else'; }))), refused('publisher'));
    await send(decided('update', 1, v2));
    await assert.rejects(send(decided('withdraw', 2, v1)), refused('installed'));
    await assert.rejects(send(decided('update', 2, guestbook('1.0.0', d => { d.says = 'Other words.'; }))), refused('bytes'));
    const withdrawn = await send(decided('withdraw', 2, v2));
    assert.equal(withdrawn.state, 'withdrawn');
    await assert.rejects(reopen('guestbook'), refused('installed'));
    const removed = await send(decided('remove', 3, v2));
    assert.equal(removed.state, 'removed');
    assert.equal(await one('SELECT count(*)::int FROM ordinary.file'), 0);
    await assert.rejects(send(decided('install', 4, v2)), refused('withdrawn'));
    await assert.rejects(send(decided('install', 4, guestbook('1.2.0', d => { d.publisher = 'someone-else'; }))), refused('publisher'));
    assert.deepEqual(await send(decided('install', 4, v3)), { ...inspectOrdinary(v3).pin, instance, revision: 5, state: 'off', once: (await one('SELECT once FROM ordinary.change WHERE revision = 5')), action: 'install' });
    assert.equal((await list())[0]!.damaged, false);
  });

  await t.test('one damaged plugin hides no other and can be withdrawn', async () => {
    const other = guestbook('1.0.0', d => { d.id = 'notes'; }), before = await count();
    await send(decided('install', 0, other));
    await admin.query("UPDATE ordinary.file SET bytes = bytes || '\\x20' WHERE id = 'guestbook' AND path = 'plugin.json'");
    assert.deepEqual((await list()).map(p => [p.id, p.damaged]), [['guestbook', true], ['notes', false]]);
    await assert.rejects(reopen('guestbook'), refused('installed'));
    await reopen('notes');
    await send(decided('withdraw', 5, v3)); await send(decided('remove', 6, v3));
    assert.equal(await count(), before + 3);
    // A step that nobody signed.
    await admin.query("UPDATE ordinary.family SET state = 'withdrawn' WHERE id = 'notes'");
    assert.deepEqual((await list()).map(p => [p.id, p.state, p.damaged]), [['guestbook', 'removed', false], ['notes', 'withdrawn', true]]);
    await admin.query("UPDATE ordinary.family SET state = 'off' WHERE id = 'notes'");
  });

  await t.test('losing the pairing before the commit leaves nothing', async () => {
    const late = new AbortController(), before = await count(), notes = guestbook('2.0.0', d => { d.id = 'notes'; });
    const gone = ordinaryStage({ ...stage, signal: late.signal, connect: async () => { const db = await writer.connect(); late.abort(); return db; } });
    await assert.rejects(send(decided('update', 1, notes), gone.calls), refused('binding'));
    selfFile.keep(folder, { ...self, admin: 'admin', epoch: 2 }, true);
    await assert.rejects(send(decided('update', 1, notes)), refused('binding'));
    await assert.rejects(list(), refused('binding'));
    selfFile.keep(folder, { ...self, admin: 'admin' }, true);
    assert.equal(await count(), before);
  });

  await t.test('a new owner and pairing keep what is installed and end earlier decisions', async () => {
    const next = newOwner(), held = decided('withdraw', 1, guestbook('1.0.0', d => { d.id = 'notes'; }));
    await assert.rejects(rebindOrdinary(keeper, binding), /can’t be prepared/);
    await assert.rejects(rebindOrdinary(keeper, { ...binding, epoch: 2, installation: randomUUID() }), /can’t be prepared/);
    await rebindOrdinary(keeper, { ...binding, epoch: 2, owner: 'sam', ownerSpki: next.spki });
    await assert.rejects(rebindOrdinary(keeper, binding), /can’t be prepared/);
    await assert.rejects(send(held), refused('binding'));
    await assert.rejects(list(), refused('binding'));
    selfFile.keep(folder, { ...self, admin: 'admin', epoch: 2 }, true);
    // Only the key changes, and a Bridge that still has the earlier one takes nothing signed with it.
    const old = ordinaryStage({ ...stage, ownerSpki: next.spki, scope: { ...scope, epoch: 2, owner: 'sam' } }), third = newOwner(), was = await count();
    await rebindOrdinary(keeper, { ...binding, epoch: 2, owner: 'sam', ownerSpki: third.spki });
    await assert.rejects(send(decided('install', 0, guestbook('1.0.0', d => { d.id = 'late'; }), { epoch: 2, owner: 'sam' }, next), old.calls), refused('binding'));
    assert.equal(await count(), was);
    await rebindOrdinary(keeper, { ...binding, epoch: 2, owner: 'sam', ownerSpki: next.spki });
    const now = ordinaryStage({ ...stage, ownerSpki: next.spki, scope: { ...scope, epoch: 2, owner: 'sam' } });
    assert.deepEqual((await list(now.calls)).map(p => [p.id, p.damaged]), [['guestbook', false], ['notes', false]]);
    const done = await send(decided('withdraw', 1, guestbook('1.0.0', d => { d.id = 'notes'; }), { epoch: 2, owner: 'sam' }, next), now.calls);
    assert.equal(done.state, 'withdrawn');

    // Room for 32, and an ID that is with the Forms setup is never taken twice.
    const as = { epoch: 2, owner: 'sam' };
    for (let i = 0; i < 31; i++) await send(decided('install', 0, guestbook('1.0.0', d => { d.id = 'p' + i; }), as, next), now.calls);
    await assert.rejects(send(decided('install', 0, guestbook('1.0.0', d => { d.id = 'p31'; }), as, next), now.calls), refused('full'));
    assert.equal(await formsNow(), formsBefore, 'nothing of Forms changed');
    (await testLogin(forms, 'off_writer', async role => await open(role, passwords.get(role)!).connect() as any)).release();
    await admin.query(`SET session_replication_role = replica; INSERT INTO plugin_off.package (job, record, files) VALUES ('x', '{"id":"p31","version":"1.0.0","state":"off"}', '{}'); RESET session_replication_role`);
    await assert.rejects(send(decided('install', 0, guestbook('1.0.0', d => { d.id = 'p31'; }), as, next), now.calls), refused('reserved'));
  });
});
