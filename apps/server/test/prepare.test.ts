import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keepInstallation, readInstallation } from '../src/installation.ts';
import { STAGES, peerFile, newPeer, tokenFile, reachFile, selfFile } from '../../bridge/src/folder.ts';
import { prepare, prepareBridge, prepareSeeds } from '../src/prepare.ts';

// Two folders in place of the two volumes. browser/container.rehearsal.ts does this with real ones.
const pair = () => { const at = mkdtempSync(join(tmpdir(), 'wiblet-prepare-')); for (const v of ['private', 'database']) mkdirSync(join(at, v)); return [join(at, 'private'), join(at, 'database')] as const; };
const all = (dir: string) => readdirSync(dir).sort().map(n => [n, readFileSync(join(dir, n), 'utf8')]);
const used = (dir: string) => keepInstallation(dir, { ...readInstallation(dir)!, established: true }, true);

test('a first start makes private files, and the next one keeps them', () => {
  const [mine, data] = pair();
  assert.match(prepare(mine, data), /New private files/);
  const state = readInstallation(mine)!;
  assert.deepEqual(all(data), [['installation', `${state.id}\n`], ['password', state.database.adminPassword]]);
  for (const file of [join(mine, 'state.json'), join(data, 'password'), join(data, 'installation')]) assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(new Set([state.secret, state.database.adminPassword, state.database.identityPassword, state.database.draftsPassword]).size, 4);
  const before = [all(mine), all(data)];
  assert.match(prepare(mine, data), /did not finish/); used(mine);
  assert.match(prepare(mine, data), /belong together/);
  assert.deepEqual([all(data), readInstallation(mine)!.id], [before[1], state.id]);
});

test('stopping after any file carries on with the same installation', () => {
  const [mine, data] = pair();
  prepare(mine, data);
  const { id } = readInstallation(mine)!;
  unlinkSync(join(data, 'password')); prepare(mine, data);
  assert.equal(all(data).length, 2);
  unlinkSync(join(data, 'password')); unlinkSync(join(data, 'installation')); prepare(mine, data);
  assert.deepEqual([all(data).length, readInstallation(mine)!.id], [2, id]);
  // Stopped inside one, which leaves the half it was writing.
  unlinkSync(join(data, 'password')); unlinkSync(join(data, 'installation'));
  for (const half of ['installation.0a1b2c3d', 'password.20261224']) writeFileSync(join(data, half), 'half');
  assert.match(prepare(mine, data), /did not finish/);
  // It leaves them there, because a name can't say whose file it is.
  assert.deepEqual(all(data), [['installation', `${id}\n`], ['installation.0a1b2c3d', 'half'], ['password', readInstallation(mine)!.database.adminPassword], ['password.20261224', 'half']]);
});

for (const [what, spoil, says] of [
  ['the database is gone', (_: string, data: string) => { for (const n of readdirSync(data)) rmSync(join(data, n)); }, /its database volume is missing or empty/],
  ['the private files are gone', (mine: string) => { rmSync(join(mine, 'state.json')); }, /private files is missing or empty/],
  ['the database is another’s', (_: string, data: string) => { writeFileSync(join(data, 'installation'), 'another\n'); }, /belongs to another installation/],
  ['the volume holds something else', (_: string, data: string) => { rmSync(join(data, 'installation')); }, /something else in it/],
] as const) test(`it stops and changes nothing when ${what}`, () => {
  const [mine, data] = pair();
  prepare(mine, data); used(mine); spoil(mine, data);
  const before = [all(mine), all(data)];
  assert.throws(() => prepare(mine, data), (e: Error) => says.test(e.message) && /Nothing was changed/.test(e.message));
  assert.deepEqual([all(mine), all(data)], before);
});

function example() {
  const [admin, data] = pair(), root = join(admin, 'example');
  prepare(admin, data);
  for (const name of ['keeper', 'database', ...STAGES.flatMap(s => [`seed/${s}`, `live/${s}`])]) mkdirSync(join(root, name), { recursive: true });
  return { admin, root, live: join(root, 'live/test'), keeper: join(root, 'keeper'), database: join(root, 'database'), go: () => prepareBridge(root, 'test') };
}

test('a stage gets only its own token and the same server login after an interrupted first start', () => {
  const { admin, root, keeper, database, live, go } = example();
  prepareSeeds(admin, root); go();
  const token = tokenFile.read(live)!.token;
  assert.equal(token, tokenFile.read(join(admin, 'bridge/test'))!.token);
  assert.notEqual(token, tokenFile.read(join(admin, 'bridge/dev'))!.token);
  assert.deepEqual(all(database), [['password', readFileSync(join(keeper, 'password'), 'utf8')]]);
  const before = [all(keeper), all(live), all(database)];
  go(); assert.deepEqual([all(keeper), all(live), all(database)], before);
  assert.throws(() => prepareBridge(root, 'dev'), /mismatched/);
  assert.deepEqual([all(keeper), all(live), all(database)], before);
});

for (const old of ['keeper', 'database']) test(`nonempty legacy ${old} prevents a new pairing`, () => {
  const { admin, root, live, go } = example();
  writeFileSync(join(root, old, 'password'), 'legacy');
  prepareSeeds(admin, root);
  assert.throws(go, /mismatched/);
  assert.deepEqual(all(live), []);
  assert.equal(tokenFile.read(join(admin, 'bridge/test')), null);
  assert.deepEqual(all(join(root, old)), [['password', 'legacy']]);
});

for (const missing of ['database/password', 'keeper/password', 'keeper/identity', 'live/test/bridge.json', 'live/test/database.json', 'database/pgdata']) test(`no replacement after loss of ${missing}`, () => {
  const { admin, root, database, live, go } = example();
  prepareSeeds(admin, root); go();
  const peer = newPeer('test'), self = selfFile.read(live)!, reach = reachFile.read(live)!;
  peerFile.keep(join(admin, 'bridge/test'), { ...peer, bridge: self.key.public, name: reach.name });
  selfFile.keep(live, { ...self, admin: peer.key.public }, true);
  reachFile.keep(live, { ...reach, established: true }, true); mkdirSync(join(database, 'pgdata'));
  tokenFile.drop(live); tokenFile.drop(join(admin, 'bridge/test'));
  // The old volumes mounted by prepare are separate from the new stage volumes.
  go();
  rmSync(join(root, missing), { recursive: true });
  assert.throws(go, /mismatched/);
  assert.equal(tokenFile.read(live), null);
  assert.equal(readdirSync(join(root, missing, '..')).includes(missing.split('/').at(-1)!), false);
});

test('a consumed invitation cannot initialise another private folder or server during a scoped restart', () => {
  const { admin, root, database, keeper, live, go } = example();
  prepareSeeds(admin, root); go();
  const seed = JSON.parse(readFileSync(join(root, 'seed/test/seed.json'), 'utf8'));
  assert.ok(seed.identity && !seed.token);
  for (const dir of [database, keeper, live]) { rmSync(dir, { recursive: true }); mkdirSync(dir); }
  assert.throws(go, /mismatched/);
  for (const dir of [database, keeper, live]) assert.deepEqual(all(dir), []);
});

test('a matching signed peer survives admin setup and a damaged Development pairing cannot block Test', () => {
  const { admin, root, database, live, go } = example();
  prepareSeeds(admin, root); go();
  const peer = newPeer('test'), self = selfFile.read(live)!, reach = reachFile.read(live)!;
  peerFile.keep(join(admin, 'bridge/test'), { ...peer, bridge: self.key.public, name: reach.name });
  selfFile.keep(live, { ...self, admin: peer.key.public }, true);
  reachFile.keep(live, { ...reach, established: true }, true);
  mkdirSync(join(database, 'pgdata'));
  tokenFile.drop(live); tokenFile.drop(join(admin, 'bridge/test'));
  const before = all(live);
  // Use different directories for the two empty legacy volumes that only admin setup can see.
  const other = join(root, 'old');
  mkdirSync(join(other, 'keeper'), { recursive: true }); mkdirSync(join(other, 'database'));
  writeFileSync(join(admin, 'bridge/dev/bridge.json'), 'broken');
  renameSync(join(root, 'seed'), join(other, 'seed'));
  prepareSeeds(admin, other);
  renameSync(join(other, 'seed'), join(root, 'seed'));
  go(); assert.deepEqual(all(live), before);
  assert.throws(() => prepareBridge(root, 'dev'), /mismatched/);
  assert.ok(!readFileSync(join(root, 'seed/test/seed.json'), 'utf8').includes(peer.key.private));
});
