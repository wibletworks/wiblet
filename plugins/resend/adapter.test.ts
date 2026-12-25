import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, prepare, rehearsal, type Binding, type Notice, type Prepared } from './adapter.ts';

const notice: Notice = {
  uses: 'email.transactional', major: 1, purpose: 'submission.notice',
  recipient: 'office', template: 'submission.notice.v1',
};
const job = '12345678-1111-4444-8888-123456789abc';
const policy: Binding = {
  stage: 'test', approvedStage: 'test', generation: 1, consumer: 'forms',
  sender: 'mail@example.invalid', office: 'desk@example.invalid',
};
const success = { status: 200, body: { id: '11111111-aaaa-4222-8000-000000000000' } };
const limited = { status: 429, body: { name: 'rate_limit_exceeded' }, retryAfter: '8' };

test('owner route and template pin exactly one labelled, plain-text notice', () => {
  const spec = JSON.parse(readFileSync(new URL('./provider.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('./plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.provides, [{
    service: spec.provides, major: spec.major, secret: spec.request.bearer, sender: 'sender',
  }]);
  assert.deepEqual(manifest.needs, []);
  assert.deepEqual(manifest.guides, spec.guides);
  for (const guide of manifest.guides) assert.ok(readFileSync(new URL(guide, import.meta.url), 'utf8').trim());
  for (const key of ['id', 'publisher', 'version']) assert.equal(manifest[key], spec[key]);
  assert.deepEqual(spec.secrets['mail-key'], { scope: 'stage', permission: 'sending_access', domain: 'sender' });
  assert.equal(manifest.secrets['mail-key'].use, 'bearer');
  assert.equal(manifest.secrets['mail-key'].required, true);
  assert.equal(manifest.secrets['mail-key'].address, 'send');
  assert.deepEqual(manifest.addresses, { send: { method: spec.request.method, url: spec.request.url } });
  const request = prepare('test', job, policy, notice)!;
  assert.equal(spec.provides, notice.uses);
  assert.equal(spec.major, notice.major);
  assert.deepEqual(spec.purposes, [notice.purpose]);
  assert.deepEqual(spec.request, {
    method: 'POST', url: 'https://api.resend.com/emails', redirect: 'error', bearer: 'mail-key',
  });
  assert.deepEqual(request, {
    ...spec.request, stage: 'test', generation: 1,
    headers: { 'Idempotency-Key': 'wiblet/test/' + job, 'User-Agent': 'Wiblet-Resend/0.2.0',
      'Content-Type': 'application/json' },
    body: JSON.stringify({ from: policy.sender, to: [policy.office], subject: '[test] New enquiry',
      text: '[test] A new enquiry is ready to read in Wiblet.' }),
  });
  assert.ok(Object.isFrozen(request) && Object.isFrozen(request.headers));
  assert.ok(request.body.length < 1024);
  const prod = prepare('production', job, { ...policy, stage: 'production', approvedStage: 'production' }, notice)!;
  assert.equal(JSON.parse(prod.body).subject, 'New enquiry');
  assert.notEqual(prod.headers['Idempotency-Key'], request.headers['Idempotency-Key']);
});

test('wrong approval, stage or consumer never invokes transport', async () => {
  let calls = 0;
  for (const stage of ['dev', 'test', 'production'] as const) {
    const send = rehearsal(stage, async () => { calls++; return success; }, () => 0);
    for (const change of [{ approvedStage: stage === 'test' ? 'dev' : 'test' },
      { stage: stage === 'production' ? 'dev' : 'production' }, { consumer: 'visitor' }, { consumer: 'agent' } ] as const)
      assert.equal(await send(job, { ...policy, stage, approvedStage: stage, ...change }, notice), 'denied');
  }
  assert.equal(calls, 0);
});

test('closed JSON shape rejects unapproved destinations, content and header injection', () => {
  for (const extra of [{ url: 'https://example.invalid' }, { recipient: 'new@example.invalid' },
    { subject: 'Hello' }, { headers: {} }, { attachments: [] }, { purpose: 'marketing' }, { major: 2 },
    { template: 'other' }, { text: 'x'.repeat(5000) }, { to: [policy.office] }])
    assert.equal(prepare('test', job, policy, { ...notice, ...extra }), undefined);
  for (const bad of ['a@example.invalid\r\nBcc:b@example.invalid', 'a@example.invalid,b@example.invalid',
    'A <a@example.invalid>', 'a..b@example.invalid', 'a'.repeat(65) + '@example.invalid'])
    for (const field of ['sender', 'office'])
      assert.equal(prepare('test', job, { ...policy, [field]: bad }, notice), undefined);
  assert.equal(prepare('test', job + '\n', policy, notice), undefined);
});

test('concurrent and completed duplicates share one attempt, changed payload conflicts', async () => {
  let calls = 0;
  const send = rehearsal('test', async () => { calls++; return success; }, () => 0);
  const first = send(job, policy, notice);
  assert.equal(await send(job, policy, notice), 'pending');
  assert.equal(await first, 'accepted');
  assert.equal(await send(job, policy, notice), 'accepted');
  assert.equal(await send(job, { ...policy, office: 'other@example.invalid' }, notice), 'conflict');
  assert.equal(await send(job, { ...policy, generation: 2 }, notice), 'conflict');
  assert.equal(calls, 1);
});

test('ambiguous outcomes stop, even if the next call could succeed', async () => {
  for (const reply of [undefined, { status: 200, body: { id: 'echo' } },
    { status: 409, body: { name: 'concurrent_idempotent_requests' } },
    ...[302, 408, 500, 503].map(status => ({ status, body: {} }))]) {
    let calls = 0;
    const send = rehearsal('test', async () => {
      calls++;
      if (!reply) throw new Error('simulated timeout');
      return reply;
    }, () => 0);
    assert.equal(await send(job, policy, notice), 'unknown');
    assert.equal(await send(job, policy, notice), 'unknown');
    assert.equal(calls, 1);
  }
});

test('provider errors return a fixed vocabulary and bounded delay', () => {
  for (const status of [400, 401, 403, 404, 422])
    assert.equal(classify({ status, body: { message: 'discard me' } }), 'failed');
  assert.equal(classify({ status: 409, body: { name: 'invalid_idempotent_request' } }), 'conflict');
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded'])
    assert.equal(classify({ status: 429, body: { name } }), 'quota');
  for (const retryAfter of ['301', '-5', '9.5', '2\n', '999999'])
    assert.equal(classify({ ...limited, retryAfter }), 'rate-held');
  assert.equal(classify({ status: 429, body: {} }), 'rate-held');
  assert.deepEqual(classify({ ...limited, retryAfter: '0' }), { waitSeconds: 1 });
  assert.deepEqual(classify({ ...limited, retryAfter: undefined }), { waitSeconds: 5 });
});

test('wait from receipt, recheck permission, reuse frozen request and stop at three', async () => {
  let now = 0;
  const seen: Prepared[] = [];
  const send = rehearsal('test', async request => { seen.push(request); now += 500; return limited; }, () => now);
  assert.deepEqual(await send(job, policy, notice), { retryAt: 8500 });
  now = 8499;
  assert.deepEqual(await send(job, policy, notice), { retryAt: 8500 });
  now++;
  assert.equal(await send(job, { ...policy, approvedStage: undefined }, notice), 'denied');
  assert.equal(await send(job, { ...policy, sender: 'b@example.invalid' }, notice), 'conflict');
  assert.deepEqual(await send(job, policy, notice), { retryAt: 17000 });
  now = 17000;
  assert.equal(await send(job, policy, notice), 'exhausted');
  assert.equal(await send(job, policy, notice), 'exhausted');
  assert.equal(seen.length, 3);
  assert.ok(seen.every(request => request === seen[0]));
});

test('at 24 hours the same job requires manual reconciliation', async () => {
  let now = 0, calls = 0;
  const send = rehearsal('test', async () => ++calls === 1 ? limited : success, () => now);
  assert.deepEqual(await send(job, policy, notice), { retryAt: 8000 });
  now = 86_400_000;
  assert.equal(await send(job, policy, notice), 'unknown');
  assert.equal(calls, 1);
});

test('a valid Off event stays suppressed after connection, rerouting and stale replay', async () => {
  let calls = 0;
  const attempt = rehearsal('test', async () => { calls++; return success; }, () => 0);
  const off = { stage: 'test', consumer: 'forms', generation: 1 } as const;
  assert.equal(await attempt(job, off, notice), 'suppressed');
  assert.equal(await attempt(job, policy, notice), 'suppressed');
  assert.equal(await attempt(job, { ...policy, generation: 2, office: 'new@example.invalid' }, notice), 'suppressed');
  assert.equal(await attempt(job, off, notice), 'suppressed');
  assert.equal(await attempt(job, policy, { ...notice, recipient: 'visitor' }), 'denied');
  assert.equal(await attempt(job, policy, notice), 'suppressed');
  assert.equal(calls, 0);
  assert.equal(await attempt(success.body.id, policy, notice), 'accepted');
  assert.equal(calls, 1);
});

test('invalid callers and requests cannot reserve an event while Off', async () => {
  let calls = 0;
  const attempt = rehearsal('test', async () => { calls++; return success; }, () => 0);
  const off = { ...policy, approvedStage: undefined };
  for (const change of [{ consumer: 'visitor' }, { consumer: 'agent' }, { stage: 'production' },
    { approvedStage: 'dev' }, { generation: 0 }] as const)
    assert.equal(await attempt(job, { ...off, ...change }, notice), 'denied');
  assert.equal(await attempt(job, off, { ...notice, to: 'new@example.invalid' }), 'denied');
  assert.equal(calls, 0);
  assert.equal(await attempt(job, policy, notice), 'accepted');
  assert.equal(calls, 1);
});

test('repairing missing or invalid owner addresses never backfills an eligible event', async () => {
  for (const stage of ['dev', 'test', 'production'] as const) {
    const repaired = { ...policy, stage, approvedStage: stage };
    for (const change of [{ office: undefined }, { office: 'invalid' }, { sender: undefined }]) {
      let calls = 0;
      const attempt = rehearsal(stage, async () => { calls++; return success; }, () => 0);
      assert.equal(await attempt(job, { ...repaired, ...change }, notice), 'suppressed');
      assert.equal(await attempt(job, repaired, notice), 'suppressed');
      assert.equal(calls, 0);
    }
  }
});
