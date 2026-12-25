import assert from 'node:assert/strict';
import { join } from 'node:path';
import { STAGES } from '../../apps/bridge/src/folder.ts';
import { hash, root, suffix, until, type Lab, type Project } from './lab.mts';
import { archive, database, login, snapshot, type Frozen } from './preflight.mts';

const services = (kind: string) => STAGES.map(s => kind + suffix(s));
const start = (p: Project, ...names: string[]) => p.compose('up', '-d', '--no-build', '--pull', 'never', '--no-deps', ...names);
const privateMount = (source: Frozen) => ['-v', source.volume('private') + ':/original:ro'];
const checkFiles = (lab: Lab, source: Frozen) => {
  assert.equal(hash(archive(lab, source.image, source.volume('private'), 'bridge')), source.adminFiles.digest);
  for (const item of source.stages) {
    assert.equal(hash(archive(lab, source.image, item.live, 'bridge.json', 'database.json', 'opaque.fixture')), item.files.digest);
    assert.equal(hash(archive(lab, source.image, item.release, '.')), item.delivery.digest);
  }
};

async function replay(lab: Lab, source: Frozen, project: Project) {
  start(project, ...services('live'), ...services('site'));
  for (const item of source.stages) {
    await until(item.stage + ' delivery', () => lab.page(item.stage));
    await until(item.stage + ' original receipt', async () => await lab.submit(item.stage) === item.expected.receipt);
    assert.equal(await lab.submit(item.stage, 'closed'), null);
  }
  const original = project === lab.old;
  assert.deepEqual(lab.signed(project, original ? 'status' : 'restored', original ? [] : privateMount(source)), source.peers);
  for (const item of source.stages) {
    assert.deepEqual(snapshot(project, original ? 'bridge-db' : 'bridge-db' + suffix(item.stage), item.stage), item.expected);
  }
}

async function rollback(lab: Lab, source: Frozen) {
  const { old } = lab;
  assert.deepEqual(lab.target().running(), []);
  checkFiles(lab, source);
  start(old, 'bridge-db', 'db');
  await until('original servers', () => old.sql('bridge-db', 'postgres', 'SELECT system_identifier FROM pg_control_system()') === source.cluster &&
    old.sql('db', 'postgres', 'SELECT stage,number,kept FROM bridges.policies ORDER BY stage') === source.counts);
  await replay(lab, source, old);
  old.compose('down');
  checkFiles(lab, source);
  console.log('Rollback passed. The old cluster, authoring policy counters, releases, signed pairings and retry receipts agree.');
}

async function restore(lab: Lab, source: Frozen, fault: boolean) {
  const target = lab.target();
  assert.deepEqual(lab.old.running(), []);
  assert.deepEqual(target.running(), []);
  checkFiles(lab, source);
  // Keep the old authoring plane. Read its pairings without ever starting a second admin or making a token.
  target.compose('run', '--rm', '-T', '--no-deps', ...privateMount(source), '--entrypoint', 'node', 'prepare', '--input-type=module', '-e',
    "import {prepareSeeds} from './apps/server/src/prepare.ts'; prepareSeeds('/original','/var/lib/wiblet-bridge')");
  const clusters = new Set([source.cluster]), masters = new Set([source.master]);
  const logins = new Set(source.stages.map(item => item.previousLogin));
  for (const item of source.stages) {
    const { stage, expected, files, dump, delivery } = item, service = 'bridge-db' + suffix(stage), user = login(stage);
    const prepare = 'prepare-' + stage;
    const helper = (step: string) => target.compose('run', '--rm', '-T', '--no-deps', '-v', join(root, 'tools/bridge-migration/restore.mjs') + ':/app/restore.mjs:ro',
      '--entrypoint', 'node', prepare, 'restore.mjs', step, stage);
    const master = helper('new');
    assert.match(master, /^[a-f0-9]{64}$/);
    assert.ok(!masters.has(master)); masters.add(master);
    start(target, service);
    const sql = (q: string) => target.sql(service, 'postgres', q);
    await until('new ' + stage + ' server', () => sql('SELECT 1') === '1');
    const cluster = sql('SELECT system_identifier FROM pg_control_system()');
    assert.ok(!clusters.has(cluster)); clusters.add(cluster);
    assert.equal(sql("SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'"), '0');
    sql(`CREATE ROLE ${user} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
    // One archive and a fresh role, never a copy of the shared server or global roles.
    target.pipe(['exec', '-T', service, 'pg_restore', '-U', 'postgres', '--exit-on-error', '--create', '-d', 'postgres'], dump.verified());
    assert.equal(sql("SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'"), database(stage));
    assert.equal(target.sql(service, database(stage), 'SELECT name,stage FROM live.bridge'), expected.identity);
    const extract = (where: string, to: string, bytes: Buffer) =>
      target.pipe(['run', '--rm', '-T', '--no-deps', '--entrypoint', 'tar', where, '--no-same-owner', '-xf', '-', '-C', to], bytes);
    extract(prepare, '/var/lib/wiblet-bridge/live/' + stage, files.verified());
    extract('prepare', stage === 'test' ? '/var/lib/wiblet-published' : '/var/lib/wiblet-stages/' + stage, delivery.verified());
    const password = helper('bind');
    assert.match(password, /^[a-f0-9]{64}$/);
    assert.ok(!logins.has(password)); logins.add(password);
    target.compose('run', '--rm', '-T', '--no-deps', prepare);
    start(target, 'keeper' + suffix(stage));
    await until('restricted ' + stage + ' login', () => sql("SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname <> 'postgres'") === user &&
      sql(`SELECT has_database_privilege('${user}','postgres','CONNECT')`) === 'f');
    assert.deepEqual(snapshot(target, service, stage), expected);
    if (fault) {
      target.sql(service, database(stage), `REVOKE INSERT ON live.attempts FROM ${user}`);
      assert.deepEqual(snapshot(target, service, stage), expected, 'Injected grant mismatch');
      throw new Error('Missed a grant mismatch');
    }
  }
  assert.deepEqual(target.running(), [...services('bridge-db'), ...services('keeper')].sort());
  // Observe actual mount sources and compare every delivery byte and the original private signing / opaque key files.
  const volume = target.inventory();
  for (const item of source.stages) {
    const stage = item.stage, image = target.model.services['prepare-' + stage].image;
    const stable = (v: string) => hash(archive(lab, image, v, 'bridge.json', 'opaque.fixture'));
    assert.equal(stable(volume('bridge-' + stage)), stable(item.live));
    const dest = target.model.volumes['published' + suffix(stage)].name;
    assert.equal(hash(archive(lab, image, dest, '.')), item.delivery.digest);
  }
  await replay(lab, source, target);
  target.inventory();
  console.log('All three restored stages agree. Unique cluster IDs and new credentials, signed status, prior receipt replay and new writes closed.');
}

export async function rehearse(lab: Lab, source: Frozen) {
  const target = lab.target();
  const [a, b] = source.stages;
  assert.throws(() => a!.dump.verified(b!.dump.verified()), /Backup mismatch/);
  assert.throws(() => b!.files.verified(Buffer.alloc(0)), /Backup mismatch/);
  source.adminFiles.verified();
  target.compose('build', 'prepare', ...services('site'), ...services('bridge-db'));
  await assert.rejects(restore(lab, source, true), /Injected grant mismatch/);
  assert.deepEqual(target.running(), ['bridge-db-dev', 'keeper-dev']);
  target.compose('down', '--volumes'); // Discard only this randomly generated failed target.
  await rollback(lab, source);
  await restore(lab, source, false);
  target.compose('down');
  await rollback(lab, source);
}
