import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startListeners, Taken } from '../src/live.ts';
import { secretsOf } from '../src/secrets.ts';

test('a partial start closes only the acquired listener and settles the first key before pool teardown', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'wb-stop-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const unused = async (): Promise<never> => assert.fail();
  const secrets = secretsOf({ stage: 'test', folder, epoch: () => 1, inTurn: unused,
    inLine: unused, policyIn: unused, tell: () => assert.fail() });
  const first = createServer(); // Never listen on a port or socket.
  let closed = false, finished = false;
  t.mock.method(first, 'close', (callback: () => void) => { closed = true; callback(); });
  const busy = new Taken();
  await assert.rejects(startListeners([async () => first, async () => { throw busy; }],
    secrets.stop, async () => {
      assert.ok(closed);
      const info = await lstat(join(folder, 'secrets.json'));
      assert.ok(info.isFile());
      assert.equal(info.mode & 0o777, 0o600);
      finished = true;
    }), error => error === busy);
  assert.ok(finished);
});

test('concurrent shutdown waits for initialization and releases pools once', async () => {
  const events: string[] = [];
  let finish!: () => void;
  const key = new Promise<void>(resolve => { finish = resolve; });
  const stop = await startListeners([], () => { events.push('stop'); return key; },
    async () => { events.push('done'); });
  const stopping = stop();
  assert.equal(stop(), stopping);
  assert.deepEqual(events, ['stop']);
  finish();
  await stopping;
  assert.deepEqual(events, ['stop', 'done']);
});

test('a refused first listener never starts the next one', async () => {
  const events: string[] = [];
  await assert.rejects(startListeners([async () => { throw new Taken(); }, async () => assert.fail()],
    async () => { events.push('stop'); }, async () => { events.push('done'); }), Taken);
  assert.deepEqual(events, ['stop', 'done']);
});
