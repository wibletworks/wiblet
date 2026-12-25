import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keepInstallation, readInstallation } from '../src/installation.ts';
import { peerFile, newPeer, tokenFile } from '../../bridge/src/folder.ts';
import { prepare, prepareBridge } from '../src/prepare.ts';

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

test('the Bridge gets a password and a token once, and a lost volume isn’t made to look whole', () => {
  const [at] = pair(), dir = (n: string) => { const d = join(at, n); mkdirSync(d, { recursive: true }); return d; }, [admins, lives, keeper, data] = [join(at, 'bridge'), dir('live'), dir('keeper'), dir('data')];
  const go = () => prepareBridge(admins, lives, keeper, data), word = (d: string) => readFileSync(join(d, 'password'), 'utf8');
  go(); const password = word(data); assert.ok(password.length >= 32); assert.equal(word(keeper), password);
  assert.equal(tokenFile.read(join(admins, 'test'))!.token, tokenFile.read(join(lives, 'test'))!.token); assert.notEqual(tokenFile.read(join(admins, 'dev'))!.token, tokenFile.read(join(admins, 'test'))!.token);
  // Stopped between the two, Keeper's volume lost, or the database's.
  for (const lost of [keeper, data]) { unlinkSync(join(lost, 'password')); go(); assert.deepEqual([word(keeper), word(data)], [password, password]); }
  // The server was made with its own.
  writeFileSync(join(keeper, 'password'), 'another'); go(); assert.equal(word(keeper), password);
  // Once they have met, an emptied volume gets no other token.
  peerFile.keep(join(admins, 'test'), { ...newPeer('test'), bridge: 'x', name: 'x' }); rmSync(join(lives, 'test'), { recursive: true }); go(); assert.equal(tokenFile.read(join(lives, 'test')), null);
  // What is wrong with one is said, and holds up nothing else.
  assert.deepEqual(go(), []); writeFileSync(join(admins, 'dev', 'pairing.json'), 'x'); unlinkSync(join(lives, 'production', 'pairing.json'));
  const said = go(); assert.equal(said.length, 1); assert.match(said[0]!, /live side for dev .*is damaged.*The rest starts without it/); assert.ok(tokenFile.read(join(lives, 'production')));
});
