import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, restoreJob, schedule, tick, timerBatch, type Job } from '../src/jobs.ts';

const source = { stage: 'test' as const, name: '11111111-1111-4111-8111-111111111111' };
const fresh = { ...source, name: '22222222-2222-4222-8222-222222222222' };
const dev = { ...source, stage: 'dev' as const };
const time = (ms: number) => ({ wall: 100_000 + ms, up: 50_000 + ms, boot: 'a' });
const initial = schedule(source, 'example', 'external', time(0).wall);
const poll = (job: Job, ms: number) => tick(source, [job], time(ms))[0]!;
const claimed = poll(initial, 0);
const sending = advance(claimed, claimed, 'recordSend', time(1))!;
const unknown = advance(sending, sending, 'uncertain', time(2))!;

test('claim loss waits for lease and retry delay, and fences the old worker', () => {
  assert.equal(poll(initial, -1), initial);
  assert.equal(claimed.state, 'claimed');
  assert.equal(poll(claimed, 29_999), claimed);
  const waiting = poll(claimed, 30_000);
  assert.equal(waiting.state, 'waiting');
  assert.equal(poll(waiting, 30_999), waiting);
  const again = poll(waiting, 31_000);
  assert.equal(again.tries, 2);
  assert.equal(again.key, initial.key);
  assert.equal(advance(again, claimed, 'recordSend', time(31_001)), null);
  assert.equal(advance(again, again, 'recordSend', time(61_000))?.state, 'waiting');
});

test('one send intent per claim, then ambiguity always waits for a person', () => {
  assert.equal(sending.state, 'sending');
  assert.equal(advance(sending, claimed, 'recordSend', time(2)), null);
  assert.throws(() => advance(sending, sending, 'failedBeforeSend', time(3)));
  assert.equal(advance(sending, sending, 'confirmed', time(2))?.state, 'done');
  assert.equal(advance(sending, sending, 'confirmed', time(30_000))?.state, 'unknown');
  assert.equal(unknown.state, 'unknown');
  assert.equal(poll(unknown, 1_000_000), unknown);
  assert.equal(advance(unknown, sending, 'confirmed', time(4)), null);
  const done = advance(unknown, unknown, 'ownerConfirmed', time(5))!;
  assert.equal(done.state, 'done');
  assert.equal(advance(done, unknown, 'ownerVerifiedAbsent', time(6)), null);
  const retry = advance(unknown, unknown, 'ownerVerifiedAbsent', time(5))!;
  assert.equal(advance(retry, unknown, 'ownerVerifiedAbsent', time(6)), null);
  assert.equal(poll(retry, 1004), retry);
  assert.equal(poll(retry, 1005).tries, 2);
});

test('a restart, backward clock or elapsed uptime expires the original send lease even with timers off', () => {
  for (const now of [{ ...time(2), boot: 'b' }, time(-1), { ...time(3), up: time(30_000).up }]) {
    assert.equal(tick(source, [sending], now, false)[0]?.state, 'unknown');
  }
  assert.throws(() => tick(source, [initial], time(NaN)));
  assert.throws(() => schedule(source, 'bad', 'local', Infinity));
});

test('local work can complete once, and ten safe failures stop automatic claims', () => {
  let job = schedule(source, 'other', 'local', 0);
  for (let i = 0; i < 10; i++) {
    const ms = i * 60_000, current = poll(job, ms);
    assert.equal(current.tries, i + 1);
    assert.throws(() => advance(current, current, 'recordSend', time(ms)));
    const done = advance(current, current, 'localDone', time(ms))!;
    assert.equal(done.state, 'done');
    assert.equal(advance(done, current, 'localDone', time(ms)), null);
    job = advance(current, current, 'failedBeforeSend', time(ms))!;
  }
  assert.equal(job.state, 'stopped');
  assert.equal(poll(job, 1_000_000), job);
});

test('one bounded timer page, Development off by default, no crossing keys, databases or stages', () => {
  const row = schedule(dev, initial.key, 'external', 0);
  assert.equal(tick(dev, [row], time(0))[0], row);
  assert.equal(tick(dev, [row], time(0), true)[0]?.state, 'claimed');
  assert.throws(() => tick(source, [initial, row], time(0)));
  assert.throws(() => tick(source, [row], time(0)));
  assert.throws(() => tick(fresh, [initial], time(0)));
  assert.throws(() => advance(claimed, { ...claimed, key: 'other' }, 'recordSend', time(0)));
  assert.throws(() => advance(claimed, { ...claimed, ...dev }, 'recordSend', time(0)));
  const page = Array.from({ length: timerBatch }, (_, i) => schedule(source, String(i), 'local', 0));
  assert.equal(tick(source, page, time(0)).length, timerBatch);
  assert.throws(() => tick(source, [...page, initial], time(0)));
});

test('restoring even a waiting job holds it under a fresh database identity', () => {
  for (const job of [initial, claimed, sending, unknown]) {
    const restored = restoreJob(source, fresh, job);
    assert.equal(restored.state, 'unknown');
    assert.equal(tick(fresh, [restored], time(1_000_000))[0], restored);
    assert.throws(() => advance(restored, job, 'ownerConfirmed', time(5)));
  }
  const done = advance(sending, sending, 'confirmed', time(2))!;
  assert.equal(restoreJob(source, fresh, done).state, 'done');
  assert.throws(() => restoreJob(source, source, initial));
  assert.throws(() => restoreJob(source, { ...fresh, stage: 'dev' }, initial));
});
