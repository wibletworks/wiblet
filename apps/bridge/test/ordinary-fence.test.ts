import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decisionBytes, type Action } from '../../../internal/plugin/ordinary.mts';
import { closed, expecting, follow, inOrder, keepFence, newFence, next, readFence, START, type Step } from '../../../internal/plugin/ordinary-fence.mts';

const database = randomUUID(), pin = { id: 'guestbook', version: '1.0.0' };
const step = (action: Action, revision: number): Step => ({ signature: 's' + revision, spki: '', message: decisionBytes({ installation: randomUUID(), site: 'garden', stage: 'test', database, epoch: 1, owner: 'jo',
  action, publisher: 'example', ...pin, digest: 'a'.repeat(64), revision, once: 'a'.repeat(24), issued: 1, expires: 2 }).toString() });
const at = (steps: Step[], binding = 1) => ({ number: steps.length, binding, head: steps.reduce((head, { message, signature }) => next(head, message, signature), START) });

test('what is remembered goes on only with every step in between, and never back', () => {
  const steps = [step('install', 0), step('withdraw', 1), step('remove', 2)], [a, b, c] = steps as [Step, Step, Step], none = newFence(database);
  const one = follow(none, database, at([a]), [a])!, three = follow(one, database, at(steps), [b, c])!;
  assert.deepEqual([three.number, three.withdrawn], [3, ['guestbook@1.0.0']]);
  assert.deepEqual(follow(three, database, at(steps), []), three);
  assert.equal(follow(three, database, at([a]), []), null, 'an earlier copy');
  assert.equal(follow(one, database, at(steps), [c]), null, 'a missing step');
  assert.equal(follow(one, database, at([a, c, b]), [b, c]), null, 'another order');
  assert.equal(follow(three, randomUUID(), at(steps), []), null, 'another database');
  assert.equal(follow(follow(three, database, at(steps, 2), [])!, database, at(steps), []), null, 'an earlier pairing');
});

test('a withdrawal without an answer counts, and the plugin stays closed until a later step is known', () => {
  const [a, b] = [step('install', 0), step('withdraw', 1)], one = follow(newFence(database), database, at([a]), [a])!, sent = expecting(one, b.message);
  assert.ok(!closed(one, pin) && closed(sent, pin));
  const put = follow(sent, database, at([a]), [])!;
  assert.ok(closed(put, pin) && put.withdrawn.includes('guestbook@1.0.0'));
  assert.deepEqual(follow(sent, database, at([a, b]), [b])!.doubt, []);
});

test('it is kept whole for each folder, refused if damaged, and used one at a time', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-fence-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  assert.equal(readFence(folder), null);
  keepFence(folder, newFence(database)); assert.deepEqual(readFence(folder), newFence(database));
  writeFileSync(join(folder, 'plugins-seen.json'), '{}'); assert.throws(() => readFence(folder), /damaged/);
  const order: string[] = [];
  await Promise.allSettled([inOrder(folder, async () => { order.push('a'); await new Promise(ok => setTimeout(ok, 20)); order.push('b'); throw new Error(); }), inOrder(folder, async () => { order.push('c'); })]);
  assert.deepEqual(order, ['a', 'b', 'c']);
});
