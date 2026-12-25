import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isFrom, newPair, proof, proves, signed } from '../../../internal/bridge/link.ts';
import { ageOf, instant, moments, type Instant } from '../src/clock.ts';
import { introduce, newPeer, newSelf, peerFile, selfFile, tokenFile } from '../src/folder.ts';

const MINUTE = 60_000, then: Instant = { wall: 1_000_000, up: 500_000, boot: 'a' };

test('the longer of two clocks counts, and in doubt it is too long ago', () => {
  assert.equal(ageOf(then, { wall: 1_010_000, up: 510_000, boot: 'a' }), 10_000);
  assert.equal(ageOf(then, { wall: 1_000_001, up: 500_000 + 8 * MINUTE, boot: 'a' }), 8 * MINUTE, 'the wall clock was held back while it ran');
  assert.equal(ageOf(then, { wall: 1_000_000 + 8 * MINUTE, up: 500_001, boot: 'a' }), 8 * MINUTE, 'it slept, on a computer whose other clock stops then');
  assert.equal(ageOf(then, { wall: 999_999, up: 510_000, boot: 'a' }), Infinity, 'the wall clock was put back');
  assert.equal(ageOf(then, { wall: 1_010_000, up: 510_000, boot: 'b' }), Infinity, 'another start');
  assert.equal(ageOf(then, { wall: 1_010_000, up: 4_000, boot: 'a' }), Infinity, 'another start, where the system has no name for it');
  assert.ok(ageOf(instant(), instant()) < 1000);
});

test('a moment counts once for each question, for a minute, and only where it was given out', () => {
  let now = { ...then }; const clock = () => now, here = moments(clock), m = here.give();
  assert.deepEqual(here.take(m, 'one'), then);
  assert.equal(here.take(m, 'one'), null, 'the same question again');
  assert.deepEqual(here.take(m, 'two'), then, 'two questions at once');
  assert.equal(moments(clock).take(m, 'three'), null, 'after another start of the program');
  for (const bad of ['', '.', m.slice(0, -2), `${Buffer.from(JSON.stringify({ ...then, wall: 2e12 })).toString('base64url')}.${m.split('.')[1]}`]) assert.equal(here.take(bad, 'four'), null);
  now = { ...then, wall: then.wall + MINUTE + 1, up: then.up + MINUTE + 1 };
  assert.equal(here.take(m, 'five'), null);
});

test('a signature is for one direction and one key, and a proof for one token', () => {
  const a = newPair(), b = newPair(), text = '{"a":1}', by = signed(a, 'ask', text);
  assert.ok(isFrom(a.public, 'ask', text, by));
  for (const [key, word, said, given] of [[b.public, 'ask', text, by], [a.public, 'answer', text, by], [a.public, 'ask', '{"a":2}', by], [a.public, 'ask', text, undefined], [a.public, 'ask', text, 'x'], ['x', 'ask', text, by]] as const) assert.ok(!isFrom(key, word, said, given));
  assert.ok(proves(proof('t', 'admin', { x: 1 }), proof('t', 'admin', { x: 1 })));
  for (const other of [proof('u', 'admin', { x: 1 }), proof('t', 'bridge', { x: 1 }), proof('t', 'admin', { x: 2 }), '', null]) assert.ok(!proves(other, proof('t', 'admin', { x: 1 })));
});

test('both folders get the same token once, and an emptied one never gets another', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-bridge-')), admins = join(dir, 'a'), lives = join(dir, 'l'); t.after(() => rmSync(dir, { recursive: true }));
  assert.equal(introduce(admins, lives), 'introduced');
  const { token } = tokenFile.read(admins)!; assert.equal(tokenFile.read(lives)!.token, token);
  assert.equal(statSync(join(lives, 'pairing.json')).mode & 0o777, 0o600);
  // Stopped between the two, or started again before they have met.
  tokenFile.drop(lives); introduce(admins, lives); assert.equal(tokenFile.read(lives)!.token, token);
  // Only one side knows yet that they have met.
  tokenFile.drop(admins); tokenFile.drop(lives);
  selfFile.keep(lives, { ...newSelf('test'), admin: 'somebody' });
  assert.equal(introduce(admins, lives), 'known'); assert.deepEqual([tokenFile.read(admins), tokenFile.read(lives)], [null, null]);
  rmSync(lives, { recursive: true }); peerFile.keep(admins, { ...newPeer('test'), bridge: 'somebody', name: 'x' });
  assert.equal(introduce(admins, lives), 'known'); assert.throws(() => readdirSync(lives), /ENOENT/);
});

test('several that start at the same moment agree on one token', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-bridge-')), at = Date.now() + 700; t.after(() => rmSync(dir, { recursive: true }));
  const script = `import { introduce } from ${JSON.stringify(new URL('../src/folder.ts', import.meta.url).href)};
    while (Date.now() < ${at}); for (let i = 0; i < 20; i++) introduce(${JSON.stringify(dir)} + '/a' + i, ${JSON.stringify(dir)} + '/l' + i);`;
  const codes = await Promise.all([1, 2, 3].map(async () => (await once(spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' }), 'exit'))[0]));
  assert.deepEqual(codes, [0, 0, 0]);
  for (let i = 0; i < 20; i++) assert.equal(tokenFile.read(join(dir, `a${i}`))!.token, tokenFile.read(join(dir, `l${i}`))!.token);
});
