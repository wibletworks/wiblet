import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import test from 'node:test';
import { decide, decisionBytes, inspectOrdinary, layoutOf, nothing, readDecision, signedDecision, type Decision } from '../../../internal/plugin/ordinary.mts';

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

test('install, update, withdraw and remove keep one identity and turn nothing on', () => {
  const v1 = decision(), two = inspectOrdinary(guestbook('1.1.0')).pin, three = inspectOrdinary(guestbook('1.2.0')).pin;
  const a = decide(nothing(), v1, instance);
  assert.deepEqual(a.family, { ...inspectOrdinary(guestbook()).pin, instance, revision: 1, state: 'off', allows: [] });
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

test('only a decision that names the operations and the tables turns one on, and everything else waits until it is off', () => {
  const files = guestbook(), { digest: layout, open, may } = layoutOf(files), two = inspectOrdinary(guestbook('1.1.0')).pin;
  assert.deepEqual(open, ['guestbook.browse', 'guestbook.mark'], 'what a visitor sends stays closed');
  assert.deepEqual(may, { entry: { set: ['state'], remove: false } });
  assert.equal(layoutOf(guestbook('1.1.0', d => { d.says = 'Other words.'; })).digest, layout);
  assert.notEqual(layoutOf(guestbook('1.1.0', d => { d.tables.entry.columns.name = 'text?'; d.tables.entry.personal.push('name'); })).digest, layout);
  const on = decision({ action: 'turn-on', revision: 1, allows: ['guestbook.browse'], layout });
  assert.deepEqual(readDecision(decisionBytes(on).toString()), on);
  const { allows: _, layout: __, ...bare } = on;
  for (const wrong of [bare, { ...on, allows: [] }, { ...on, allows: ['guestbook.mark', 'guestbook.browse'] }, { ...on, allows: ['forms.send'] }, { ...on, layout: 'x' }, { ...on, action: 'turn-off' as const }])
    assert.throws(() => decisionBytes(wrong as Decision));

  const a = decide(nothing(), decision(), instance), b = decide(a, on, instance);
  assert.deepEqual([b.family?.state, b.family?.allows], ['on', ['guestbook.browse']]);
  for (const over of [{ ...two, action: 'update' }, { action: 'remove' }] as Partial<Decision>[]) assert.throws(() => decide(b, decision({ ...over, revision: 2 }), instance), /off|installed/);
  assert.throws(() => decide(b, { ...on, revision: 2 }, instance), /only when it is off/);
  const c = decide(b, decision({ action: 'turn-off', revision: 2 }), instance);
  assert.deepEqual([c.family?.state, c.family?.allows], ['off', []]);
  assert.throws(() => decide(c, decision({ action: 'turn-off', revision: 3 }), instance), /isn’t on/);

  const d = decide(c, decision({ ...two, action: 'update', revision: 3 }), instance);
  assert.throws(() => decide(d, decision({ ...inspectOrdinary(guestbook('0.9.0')).pin, action: 'go-back', revision: 4 }), instance), /earlier version/);
  assert.equal(decide(d, decision({ action: 'go-back', revision: 4 }), instance).family?.version, '1.0.0');
  const stopped = decide(b, decision({ action: 'withdraw', revision: 2 }), instance);
  assert.equal(stopped.family?.state, 'withdrawn', 'withdrawing stops it too');
  assert.throws(() => decide(stopped, { ...on, revision: 3 }, instance), /only when it is off/);
  const later = decide(stopped, decision({ ...two, action: 'update', revision: 3 }), instance);
  assert.throws(() => decide(later, decision({ action: 'go-back', revision: 4 }), instance), /withdrawn/);
});
