import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import test from 'node:test';
import { decide, decisionBytes, inspectOrdinary, nothing, readDecision, signedDecision, type Decision } from '../../../internal/plugin/ordinary.mts';

const folder = (path: string) => {
  const root = new URL('../../../' + path + '/', import.meta.url);
  return new Map((readdirSync(root, { recursive: true }) as string[]).filter(name => statSync(new URL(name, root)).isFile())
    .map(name => [name, readFileSync(new URL(name, root))]));
};
const guestbook = (version = '1.0.0', change = (data: any) => {}) => {
  const files = folder('tools/plugin-sdk/template'), data = JSON.parse(String(files.get('plugin.json')));
  data.version = version; change(data);
  return files.set('plugin.json', Buffer.from(JSON.stringify(data)));
};
const now = 1_800_000_000, instance = randomUUID();
const scope = { installation: randomUUID(), site: 'garden', stage: 'test' as const, database: randomUUID(), epoch: 1, owner: 'jo' };
const decision = (over: Partial<Decision> = {}, files = guestbook()): Decision => ({ ...scope, ...inspectOrdinary(files).pin,
  action: 'install', revision: 0, once: 'a'.repeat(24), issued: now, expires: now + 300, ...over });

test('the owner signs one spelling of one decision', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const d = decision(), text = decisionBytes(d).toString(), signature = sign(null, Buffer.from(text), privateKey).toString('base64url');
  assert.deepEqual(signedDecision(text, signature, spki), d);
  assert.throws(() => signedDecision(text.replace('"install"', '"remove"'), signature, spki), /signature/);
  const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  assert.throws(() => signedDecision(text, signature, other), /signature/);
  for (const spelling of [' ' + text, JSON.stringify({ ...JSON.parse(text), more: 1 }), text.replace('/v1', '/v2')])
    assert.throws(() => readDecision(spelling), /Unexpected/);
});

test('a decision outside one Test stage, or for longer than 15 minutes, has no bytes to sign', () => {
  for (const over of [{ stage: 'production' }, { epoch: 0 }, { database: 'x' }, { expires: now + 901 }, { expires: now }, { once: 'short' },
    { id: 'forms' }, { action: 'enable' }, { revision: -1 }, { digest: 'x' }] as Partial<Decision>[]) assert.throws(() => decisionBytes(decision(over)));
});

test('the review names what the package brings, and refuses what has its own path', () => {
  const { brings } = inspectOrdinary(guestbook());
  assert.deepEqual(brings.tables.map(table => table.name), ['entry']);
  assert.ok(brings.operations.every(op => op.name.startsWith('guestbook.')));
  assert.throws(() => inspectOrdinary(folder('plugins/forms-1.1.1')), /own installation path/);
  assert.throws(() => inspectOrdinary(folder('plugins/resend')), /own installation path|Invalid/);
  assert.throws(() => inspectOrdinary(guestbook('1.0.0', data => { data.needs = [{ publisher: 'example', id: 'other', version: '1.0.0' }]; })), /needs/);
  assert.throws(() => inspectOrdinary(guestbook().set('large.txt', Buffer.alloc(720_000))), /too large/);
});

test('install, update, withdraw and remove keep one identity and are never on', () => {
  const v1 = decision(), two = inspectOrdinary(guestbook('1.1.0')).pin, three = inspectOrdinary(guestbook('1.2.0')).pin;
  const a = decide(nothing(), v1, instance);
  assert.deepEqual(a.family, { ...inspectOrdinary(guestbook()).pin, instance, revision: 1, state: 'off' });
  const b = decide(a, decision({ ...two, action: 'update', revision: 1 }), instance);
  const c = decide(b, decision({ ...two, action: 'withdraw', revision: 2 }), instance);
  assert.equal(c.family?.state, 'withdrawn');
  const d = decide(c, decision({ ...two, action: 'remove', revision: 3 }), instance);
  assert.deepEqual([d.family?.state, d.family?.instance, d.family?.revision], ['removed', instance, 4]);
  assert.equal(decide(d, decision({ ...three, revision: 4 }), instance).family?.state, 'off');
  assert.equal(decide(c, decision({ ...three, action: 'update', revision: 3 }), instance).family?.state, 'off');

  assert.throws(() => decide(a, v1, instance), /changed after/);
  assert.throws(() => decide(a, decision({ revision: 1 }), instance), /already/);
  assert.throws(() => decide(a, decision({ revision: 1, action: 'update' }), instance), /newer/);
  assert.throws(() => decide(b, decision({ revision: 2, action: 'withdraw' }), instance), /installed one/);
  assert.throws(() => decide(d, decision({ ...two, revision: 4 }), instance), /withdrawn/);
  assert.throws(() => decide(d, decision({ ...three, publisher: 'someone', revision: 4 }), instance), /publisher/);
  assert.throws(() => decide(d, decision({ digest: 'f'.repeat(64), revision: 4 }), instance), /other bytes/);
  assert.throws(() => decide(d, decision({ ...three, revision: 4 }), randomUUID()), /identity/);
});
