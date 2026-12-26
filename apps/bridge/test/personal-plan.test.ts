import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkPersonalPlan, type PersonalPlan } from '../../../internal/bridge/personal-plan.ts';

const cli = fileURLToPath(new URL('../../../tools/personal-bridge-plan.mts', import.meta.url));
const example = readFileSync(new URL('../../../tools/personal-bridge-example.json', import.meta.url), 'utf8');
const plan: PersonalPlan = JSON.parse(example);

function run(input: string, exit: number) {
  const child = spawnSync(process.execPath, [cli, '-'], { input, encoding: 'utf8' });
  assert.equal(child.stderr, '');
  assert.equal(child.status, exit);
  return JSON.parse(child.stdout);
}

test('stdin example matches the offline checker and never grants access', () => {
  const status = run(example, 0);
  assert.deepEqual(status, checkPersonalPlan(plan));
  assert.ok(status.ok);
  assert.equal(status.canPair, false);
  assert.equal(status.preview, '127.0.0.1');
  assert.equal(status.transport, 'private-mtls');
  for (const input of ['{', example.replace('"stage":', '"stage":"test","stage":'),
    example.replace('"owner":', '"owner":"river","owner":'), ' '.repeat(17000) + example, JSON.stringify({ ...plan, token: 'private' })]) {
    assert.deepEqual(run(input, 2), { format: 1, ok: false, canPair: false, error: 'invalid_plan' });
  }
});

function both(change: object) {
  const request = { ...plan.request, ...change };
  return { ...plan, request, review: { ...plan.review, request } };
}

test('even matching records cannot select shared stages, real effects, storage or keys', () => {
  for (const stage of ['test', 'production', 'prod', 'Dev']) {
    assert.equal(run(JSON.stringify(both({ stage })), 2).error, 'invalid_plan');
  }
  for (const change of [{ environment: 'dev' }, { environment: 'dev-../test' }, { capability: 'publish' },
    { credentials: 'production' }, { volume: 'test' }, { preview: '0.0.0.0' }, { epoch: 0 },
    ...['http://10.1.1.1', 'https://10.1.1.1@host', 'https://172.32.0.1', 'https://192.168.1.1/test',
      'https://127.0.0.1', 'https://10.1', 'https://bridge.example'].map(privateBridgeOrigin => ({ privateBridgeOrigin }))]) {
    assert.equal(checkPersonalPlan(both(change)).ok, false);
  }
  assert.equal(checkPersonalPlan({ ...plan, format: 2 }).ok, false);
});

test('a separate current review covers the exact request', () => {
  for (const [review, exit, error] of [[null, 3, 'owner_required'], [{ ...plan.review, owner: 'river' }, 3, 'owner_required'],
    [{ ...plan.review, decision: 'revoked' }, 3, 'revoked'], [{ ...plan.review, expiresAt: 1 }, 4, 'expired']] as const) {
    assert.equal(run(JSON.stringify({ ...plan, review }), exit).error, error);
  }
  assert.equal(checkPersonalPlan(plan, plan.review!.expiresAt).ok, false);
  for (const change of [{ installation: 'other' }, { site: 'other' }, { developer: 'other' }, { environment: 'dev-eeee' },
    { deviceSha256: 'c'.repeat(64) }, { epoch: 2 }, { buildSha256: 'd'.repeat(64) }, { privateBridgeOrigin: 'https://10.1.1.1' }]) {
    assert.deepEqual(checkPersonalPlan({ ...plan, request: both(change).request }),
      { format: 1, ok: false, canPair: false, error: 'changed_request' });
  }
});

test('separate planned resources per personal environment and key rotation without data loss', () => {
  const one = checkPersonalPlan(plan), two = checkPersonalPlan(both({ environment: 'dev-aaaa' }));
  const rotated = checkPersonalPlan(both({ epoch: 2 }));
  const other = checkPersonalPlan(both({ developer: 'brook' }));
  assert.ok(other.ok && one.ok);
  assert.notEqual(one.volume, other.volume);
  assert.notEqual(one.credentials, other.credentials);
  assert.ok(one.ok && two.ok && rotated.ok);
  for (const key of ['volume', 'credentials', 'runtime'] as const) assert.notEqual(one[key], two[key]);
  const last = checkPersonalPlan(both({ epoch: Number.MAX_SAFE_INTEGER }));
  assert.ok(last.ok);
  for (const name of [last.runtime, last.volume, last.credentials]) assert.match(name, /^[a-z0-9_]{1,63}$/);
  assert.equal(one.volume, rotated.volume);
  assert.notEqual(one.credentials, rotated.credentials);
});
