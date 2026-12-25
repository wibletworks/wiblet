import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, constants, createPrivateKey, privateDecrypt } from 'node:crypto';
import { fingerprintOf, grouped, LONGEST, newSealingPair, seal, SEALED, SEALING_KEY, unseal } from '../../../internal/bridge/seal.ts';

// Sealing alone. Every value is made up. apps/server/test/secrets.test.ts has it with the real programs.
const pair = await newSealingPair(), other = await newSealingPair(), to = { installation: 'one', stage: 'test', plugin: 'mail', name: 'key', use: 'aa'.repeat(32) }, VALUE = 'made-up-é-key-0123456789';
const opened = async (sealed: string, bound = to, key = pair) => { const said = await unseal(key.private, sealed, bound); return said && Buffer.from(said).toString(); };

test('what is sealed opens with the stage’s own key, for its own place', async () => {
  const sealed = await seal(pair.public, VALUE, to);
  assert.equal(await opened(sealed), VALUE);
  assert.match(pair.public, SEALING_KEY); assert.equal(createPrivateKey({ key: Buffer.from(pair.private, 'base64url'), format: 'der', type: 'pkcs8' }).asymmetricKeyDetails!.modulusLength, 3072);
  assert.equal(await opened(sealed, to, other), null, 'another stage’s key');
  for (const moved of [{ installation: 'two' }, { stage: 'production' }, { plugin: 'shop' }, { name: 'password' }, { use: 'ab'.repeat(32) }]) assert.equal(await opened(sealed, { ...to, ...moved }), null, JSON.stringify(moved));
  // The two ways to write the same letters in a row: what is where counts too.
  assert.equal(await opened(await seal(pair.public, VALUE, { ...to, plugin: 'a', name: 'b-c' }), { ...to, plugin: 'a-b', name: 'c' }), null);
});

test('the place is held by both halves, so neither can be taken from another value', async () => {
  const [a, b] = await Promise.all([seal(pair.public, VALUE, to), seal(pair.public, 'something else', { ...to, name: 'password' })]) as [string, string], [, lock, once, box] = a.split('.'), [, lock2] = b.split('.');
  assert.equal(await opened(`v1.${lock2}.${once}.${box}`), null);
  const key = createPrivateKey({ key: Buffer.from(pair.private, 'base64url'), format: 'der', type: 'pkcs8' });
  assert.throws(() => privateDecrypt({ key, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING }, Buffer.from(lock!, 'base64url')), 'without its label');
  for (const n of [5, 600, a.length - 5]) assert.equal(await opened(`${a.slice(0, n)}${a[n] === 'A' ? 'B' : 'A'}${a.slice(n + 1)}`), null, `changed at ${n}`);
  for (const bad of ['', 'v1...', a.slice(0, -1), `${a}A`, a.replace('v1', 'v2'), ` ${a}`]) assert.equal(await opened(bad), null);
});

test('neither the length nor a repeat shows', async () => {
  const some = await Promise.all(['', 'a', VALUE, VALUE, 'x'.repeat(LONGEST)].map(v => seal(pair.public, v, to)));
  assert.deepEqual([...new Set(some.map(s => s.length))], [some[0]!.length]); for (const s of some) assert.match(s, SEALED);
  assert.equal(new Set(some.flatMap(s => s.split('.').slice(1))).size, 15, 'the same value twice has nothing in common');
  assert.equal(await opened(some[4]!), 'x'.repeat(LONGEST)); assert.equal(await opened(some[0]!), '');
  await assert.rejects(seal(pair.public, 'é'.repeat(LONGEST / 2 + 1), to), (e: Error) => e instanceof RangeError && !e.message.includes('é'));
});

test('a fingerprint is the SHA-256 of the public key', async () => {
  const print = await fingerprintOf(pair.public);
  assert.equal(print, createHash('sha256').update(Buffer.from(pair.public, 'base64url')).digest('hex'));
  assert.match(grouped(print), /^([0-9a-f]{4} ){15}[0-9a-f]{4}$/); assert.notEqual(print, await fingerprintOf(other.public));
});
