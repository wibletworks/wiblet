import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAGES, type Stage } from '../../apps/bridge/src/folder.ts';
import { TABLE } from '../../apps/bridge/test/trial.ts';
import { hash, suffix, until, type Lab, type Project } from './lab.mts';

export const database = (stage: Stage) => `wiblet_${stage}`;
export const login = (stage: Stage) => `${database(stage)}_live`;

// This fixture has a closed set of tables. Refuse unknown data rather than silently leaving it behind.
export function snapshot(p: Project, service: string, stage: Stage) {
  const sql = (q: string) => p.sql(service, database(stage), q);
  const tables = sql("SELECT schemaname||'.'||tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1").split('\n');
  assert.deepEqual(tables, ['live.attempts', 'live.bridge', 'live.policy', 'live.trial']);
  const rows = tables.map(table => hash(sql(`SELECT to_jsonb(t)::text FROM ${table} t ORDER BY 1`)));
  const grants = sql(`SELECT table_name,privilege_type,is_grantable FROM information_schema.role_table_grants
    WHERE grantee='${login(stage)}' AND table_schema='live' ORDER BY 1,2`);
  assert.equal(sql(`SELECT count(*) FROM pg_roles WHERE rolname='${login(stage)}' AND rolcanlogin AND NOT
    (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND rolconnlimit=20
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid)
    AND has_database_privilege(rolname,current_database(),'CONNECT') AND NOT has_database_privilege(rolname,'postgres','CONNECT')
    AND has_schema_privilege(rolname,'live','USAGE') AND NOT has_schema_privilege(rolname,'live','CREATE')
    AND NOT has_table_privilege(rolname,'live.bridge','UPDATE')`), '1');
  const identity = sql('SELECT name,stage FROM live.bridge');
  const policy = sql("SELECT number FROM live.policy WHERE open='{}'");
  const receipt = sql("SELECT receipt FROM live.attempts INNER JOIN live.trial USING (receipt)");
  const sequence = sql('SELECT last_value,is_called FROM live.synthetic_counter');
  return { identity, rows, grants, policy, receipt, sequence };
}

export function backup(folder: string, file: string, data: Buffer) {
  const path = join(folder, file), digest = hash(data);
  writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
  function verified(bytes = readFileSync(path)) {
    if (!bytes.length || hash(bytes) !== digest) throw new Error(`Backup mismatch for ${file}`);
    return bytes;
  }
  verified();
  return { digest, verified };
}

export function archive(lab: Lab, image: string, volume: string, ...paths: string[]) {
  return lab.raw(['run', '--rm', '--network', 'none', '--read-only', '--mount', `type=volume,src=${volume},dst=/source,readonly`,
    '--entrypoint', 'tar', image, '--sort=name', '--mtime=@0', '-cf', '-', '-C', '/source', ...paths]);
}

export async function preflight(lab: Lab) {
  const { old, folder, signed, submit, page } = lab;
  old.build();
  old.compose('up', '-d', '--pull', 'never', '--no-build');
  await until('old three-stage pairing', () => old.compose('exec', '-T', 'wiblet', 'wiblet', 'bridge').split('runs,').length === 4);
  // Pairing can finish before the author's first policy round has been acknowledged.
  await until('three initial authoring policies', () => old.sql('db', 'postgres',
    'SELECT count(*) FROM bridges.policies WHERE kept = number AND kept > 0') === '3');
  const volume = old.inventory();
  const image = old.model.services.prepare.image;
  const master = lab.docker('run', '--rm', '--network', 'none', '--read-only', '-v', volume('bridge-keeper') + ':/keeper:ro',
    '--entrypoint', 'sha256sum', image, '/keeper/password').split(' ')[0];
  old.compose('stop', 'wiblet', 'draw');
  const admin = (sql: string) => old.sql('db', 'postgres', sql);
  for (const s of STAGES) old.sql('bridge-db', database(s), `${TABLE}; GRANT SELECT,INSERT,UPDATE,DELETE ON live.trial TO ${login(s)};
    CREATE SEQUENCE live.synthetic_counter; SELECT setval('live.synthetic_counter', 37)`);
  signed(old, 'seed');
  const receipts = new Map<Stage, string>();
  for (const s of STAGES) {
    assert.ok(await page(s));
    const receipt = await submit(s); assert.ok(receipt); receipts.set(s, receipt);
  }
  assert.equal(new Set(receipts.values()).size, 3);
  const peers = signed(old, 'close');
  for (const peer of peers) {
    assert.ok(STAGES.includes(peer.stage) && Number.isSafeInteger(peer.policy));
    admin(`UPDATE bridges.policies SET number=${peer.policy}, kept=${peer.policy} WHERE stage='${peer.stage}'`);
    assert.equal(await submit(peer.stage, 'closed'), null);
    assert.equal(await submit(peer.stage), receipts.get(peer.stage));
  }
  const counts = admin('SELECT stage,number,kept FROM bridges.policies ORDER BY stage');
  assert.equal(counts, peers.map(p => `${p.stage}|${p.policy}|${p.policy}`).sort().join('\n'));
  old.compose('stop', 'keeper', 'db', ...STAGES.flatMap(s => ['site' + suffix(s), 'live' + suffix(s)]));
  assert.deepEqual(old.running(), ['bridge-db']);
  const catalog = (q: string) => old.sql('bridge-db', 'postgres', q);
  assert.equal(catalog("SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY datname"), STAGES.map(database).sort().join('\n'));
  assert.equal(catalog("SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()"), '0');
  const cluster = catalog('SELECT system_identifier FROM pg_control_system()');
  const adminFiles = backup(folder, 'peers.tar', archive(lab, image, volume('private'), 'bridge'));
  const stages = STAGES.map(stage => {
    const expected = snapshot(old, 'bridge-db', stage), peer = peers.find(p => p.stage === stage);
    assert.equal(expected.identity, `${peer.name}|${stage}`); assert.equal(expected.policy, String(peer.policy));
    assert.equal(expected.receipt, receipts.get(stage));
    const live = volume('bridge-' + stage), release = volume('published' + suffix(stage));
    const check = lab.docker('run', '--rm', '--network', 'none', '--read-only', '-v', live + ':/live:ro',
      '-v', volume('private') + ':/author:ro', '--entrypoint', 'node', image, '--input-type=module', '-e', `
        import { peerFile, selfFile, reachFile, tokenFile } from './apps/bridge/src/folder.ts';
        import { sha256 } from './internal/publishing/delivery.ts';
        import assert from 'node:assert/strict';
        const peer=peerFile.read('/author/bridge/${stage}'), self=selfFile.read('/live'), reach=reachFile.read('/live');
        assert.ok(self.stage === '${stage}' && self.epoch === peer.epoch && self.admin === peer.key.public && self.key.public === peer.bridge);
        assert.ok(reach.established && reach.stage === '${stage}' && reach.name === peer.name && reach.database === '${database(stage)}' &&
          reach.user === '${login(stage)}' && reach.host === 'bridge-db' && reach.port === 5432 && !tokenFile.read('/live'));
        console.log(sha256(reach.password));`);
    const files = backup(folder, stage + '.tar', archive(lab, image, live, 'bridge.json', 'database.json', 'opaque.fixture'));
    const delivery = backup(folder, stage + '.release', archive(lab, image, release, '.'));
    const dump = backup(folder, stage + '.dump', old.pipe(['exec', '-T', 'bridge-db', 'pg_dump', '-U', 'postgres', '-Fc', '--create', '-d', database(stage)]));
    const list = old.pipe(['exec', '-T', 'bridge-db', 'pg_restore', '--list'], dump.verified()).toString();
    assert.ok(list.includes('dbname: ' + database(stage)) && list.includes('TABLE DATA live attempts') && list.includes('SEQUENCE SET live synthetic_counter'));
    return { stage, expected, files, delivery, dump, live, release, previousLogin: check };
  });
  assert.deepEqual(old.running(), ['bridge-db']);
  old.stop(); // Keep the old volumes. Never run two sets of writers.
  console.log('Frozen shared source. Three logical backups, identities, grants, sequences, release files and receipts checked.');
  return { adminFiles, counts, master, peers, cluster, stages, volume, image };
}
export type Frozen = Awaited<ReturnType<typeof preflight>>;
