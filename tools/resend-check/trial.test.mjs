// Service-free Test fixture. Only the trusted, pinned adapter sees the synthetic mailboxes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { reviewedForms } from '../forms-notices/inputs.mjs';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { stageProvider } from '../../internal/plugin/provider-stage.mts';
import { providerOperation } from '../../apps/server/src/provider-settings.ts';
import { formNotifications } from '../../internal/plugin/form-notifications.mts';

const forms = reviewedForms();
const root = join(import.meta.dirname, '../../plugins/resend');
const files = new Map();
for (const path of readdirSync(root, { recursive: true })) {
  const stat = lstatSync(join(root, path));
  if (stat.isDirectory()) continue;
  assert(stat.isFile());
  files.set(path, readFileSync(join(root, path)));
}
const [pin] = validatePlugins([files]);
assert.equal(pin.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
const provider = { ...pin, contract: 1 };
const { prepare, classify } = await import('../../plugins/resend/adapter.ts');

test('Test owner selection, independent form approval and generic queue through the recorded adapter', async () => {
  const site = 'studio', stage = 'test', owner = randomUUID();
  const who = { site, actor: owner, human: owner, grant: null, issuer: null };
  const source = { stage, name: randomUUID(), epoch: 1 };
  const scope = { site, installation: randomUUID(), source };
  let policy = { generation: 1, external: false, profile: null, pins: null };
  const audits = [];
  // Script only the single-stage policy client. No locks, SQL execution or session.
  const host = stageProvider({ async query(sql, args) {
    if (sql.startsWith('SELECT p.generation')) {
      assert.deepEqual(args, [scope.installation, site, stage, source.name, source.epoch]);
      return { rows: [{ ...policy }] };
    }
    if (sql.startsWith('UPDATE notice_trial.policy')) {
      const [generation, external, profile, pins] = args;
      assert.equal(generation, policy.generation);
      policy = { generation: generation + 1, external, profile, pins: JSON.parse(pins) };
      return { rows: [{ generation: policy.generation }] };
    }
    assert(sql.startsWith('INSERT INTO notice_trial.audit'));
    return { rows: [{ ordinal: audits.push(args[2]) }] };
  } }, scope, async (_, target, held) => {
    if (!same(target, { ...who, stage, action: target.action }) || !same(scope, held)) return;
    return { scope, target, profile: 'a'.repeat(64), ready: true,
      consumer: { pin: forms.identity, management: forms.files, stage: forms.files },
      provider: { pin: provider, management: files, stage: files },
      withdrawn: new AbortController().signal, current: async () => true };
  });

  const definition = { form: forms.forms[0].id, digest: forms.forms[0].digest };
  const route = 'd'.repeat(64);
  const event = () => ({ site, stage, ...definition, receipt: randomUUID(), ref: randomUUID() });
  const calls = [], responses = [];
  let active, revision, now = 1000;
  const approved = (change, consumer) => same(consumer, forms.identity) &&
    same(change, { site, stage, ...definition, expected: 0, generation: active.generation, route });
  const queue = formNotifications({ site, stage }, forms.identity, [definition], {
    now: () => now, registry: () => active,
    authorize: (edit, consumer) => approved(edit, consumer) ? { owner, expires: 200_000_000 } : undefined,
    current: (edit, consumer, actor) => owner === actor && approved(edit, consumer),
    prepare(selected, target) {
      if (!same(selected.provider, provider) || target !== route || selected.stage !== stage) return;
      const request = prepare(stage, selected.job, { stage, approvedStage: stage,
        generation: selected.generation, consumer: selected.consumer.id,
        sender: 'hello@example.invalid', office: 'desk@example.invalid' }, selected.notice);
      if (!request) return;
      return async () => {
        calls.push(request);
        const reply = responses.shift();
        if (reply instanceof Error) throw reply;
        const result = classify(reply);
        return typeof result === 'string' ? result : { retryAt: now + result.waitSeconds * 1000 };
      };
    }
  });
  const operation = (action, raw, actor = who) => providerOperation({}, host, actor, action, raw, async () => true);
  async function admin(action) {
    if (action !== 'status') queue.authority.invalidate();
    const result = await operation(action, action === 'status' ? { stage } : { stage, expected: revision });
    assert.equal(result.delivery, 'off');
    revision = result.revision;
    const lock = await host.hold({}, { ...who, stage, action: 'status' });
    const registry = lock.registry;
    assert.deepEqual(registry.ownerGrants, []);
    // Synthetic notice grant for this fixture's single reviewed form. A separate
    // route approval is still required by the queue before admission.
    active = { ...registry, ownerGrants: registry.bindings.map(binding => ({
      ...binding, consumer: forms.identity, right: 'notify',
      ...registry.registrations[0].uses[0], ...registry.registrations[1].provides[0]
    })) };
    return result;
  }
  await assert.rejects(operation('status', { stage: 'production' }));
  await assert.rejects(operation('status', { stage }, { ...who, actor: randomUUID() }));
  assert.equal((await admin('status')).configured, false);
  const stale = revision, old = event();
  assert.equal(queue.admit(old), 'off');
  assert.equal((await admin('configure')).selected, false);
  await assert.rejects(operation('select', { stage, expected: stale }));
  assert.equal((await admin('select')).selected, true);
  assert.equal(queue.admit(event()), 'off');
  queue.configure({ site, stage, ...definition, expected: 0, generation: active.generation, route });
  assert.equal(queue.config(definition.form).state, 'approved');
  assert.equal(queue.admit(old), 'off');
  assert.equal(await queue.dispatch(old.receipt), 'off');
  assert.equal(calls.length, 0);

  const first = event();
  const rate = { status: 429, body: { name: 'rate_limit_exceeded' }, retryAfter: '7' };
  responses.push(rate, { status: 200, body: { id: randomUUID() } });
  assert.equal(queue.admit(first), 'queued');
  assert.equal(queue.admit(first), 'queued');
  assert.throws(() => queue.admit({ ...first, ref: randomUUID() }));
  assert.deepEqual(await Promise.all([queue.dispatch(first.receipt), queue.dispatch(first.receipt)]), ['waiting', 'pending']);
  now += 6999;
  assert.equal(await queue.dispatch(first.receipt), 'waiting');
  assert.equal(calls.length, 1);
  now++;
  assert.equal(await queue.dispatch(first.receipt), 'accepted');
  assert.equal(await queue.dispatch(first.receipt), 'accepted');
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert(Object.isFrozen(calls[0]) && Object.isFrozen(calls[0].headers));
  assert.match(calls[0].headers['Idempotency-Key'], /^wiblet\/test\/[a-f0-9-]{36}$/);
  assert.deepEqual(JSON.parse(calls[0].body).to, ['desk@example.invalid']);
  assert.deepEqual(queue.status(first.form, first.ref),
    { revision: 1, admission: 'queued', state: 'accepted', attempts: 2 });

  for (const [reply, state] of [[new Error('timeout'), 'unknown'], [{ status: 503 }, 'unknown'],
    [{ status: 403 }, 'failed'], [{ status: 409, body: { name: 'invalid_idempotent_request' } }, 'conflict']]) {
    const next = event(), before = calls.length;
    responses.push(reply);
    assert.equal(queue.admit(next), 'queued');
    assert.equal(await queue.dispatch(next.receipt), state);
    assert.equal(await queue.dispatch(next.receipt), state);
    assert.equal(calls.length, before + 1);
  }
  const expired = event(), held = event();
  queue.admit(expired);
  now += 86_400_000;
  assert.equal(await queue.dispatch(expired.receipt), 'unknown');
  assert.equal(queue.admit(held), 'queued');
  assert.equal((await admin('withdraw')).selected, false);
  assert.equal(await queue.dispatch(held.receipt), 'held');
  await admin('configure');
  await admin('select');
  assert.equal(queue.config(definition.form).state, 'unavailable');
  assert.equal(await queue.dispatch(held.receipt), 'held');
  assert.equal(queue.admit(event()), 'unavailable');
  assert.equal(calls.length, 6);
  assert.equal(new Set(calls.map(c => c.headers['Idempotency-Key'])).size, 5);
  assert.deepEqual(audits, ['status', 'configure', 'select', 'withdraw', 'configure', 'select']);
});

import { placementNoticeWorker } from '../../internal/plugin/form-notice-worker.mts';
import { resendTestCapture } from '../../internal/plugin/resend-test-capture.mts';
import { notice, decide } from '../../internal/plugin/providers.mts';
import { schedule, tick, advance } from '../../apps/bridge/src/jobs.ts';

test('placement worker reserves before capture and never confirms a refused or ambiguous attempt', async () => {
  const scope = { site: 'studio', stage: 'test' }, generation = 3;
  const source = { stage: 'test', name: randomUUID(), epoch: 1 };
  const route = 'b'.repeat(64), consumer = forms.identity;
  const uses = forms.manifest.uses, provides = JSON.parse(files.get('plugin.json')).provides;
  const binding = { ...scope, generation, provider, service: notice.uses, major: 1 };
  const active = { ...scope, enabled: true, installed: true };
  const registry = { ...scope, generation, bindings: [binding],
    registrations: [{ ...active, pin: consumer, uses }, { ...active, pin: provider, provides }],
    ownerGrants: [{ ...binding, consumer, right: 'notify', ...uses[0], ...provides[0] }] };
  async function run(script, mode) {
    const key = randomUUID();
    const { decision } = decide(registry, { ...scope, job: key, event: randomUUID(), consumer }, true, notice, 'new');
    const job = { decision, site: scope.site, source, release: randomUUID(), owner: randomUUID(), policy: 1,
      route, revision: 1, epoch: 1, form: forms.forms[0].id, digest: forms.forms[0].digest };
    let now = { wall: 1000, up: 1000, boot: 'test' };
    let row = tick(source, [schedule(source, key, 'external', now.wall)], now)[0];
    const journal = [], sink = resendTestCapture(scope.site, generation, route, script);
    const ports = {
      clock: () => now, authority: { hold: () => () => true },
      host: { transact: fn => fn(async sql => sql.includes('installation.site') ? scope.site :
        sql.includes('destinations') ? 'test' : key) },
      review: async () => mode === 'withdraw' && row.state === 'sending' ? undefined :
        { receipt: job, job, enabled: true, registry, expires: 100_000 },
      capture: mode === 'missing' ? undefined : sink.capture,
      async store(_, cmd) {
        if (cmd.action === 'recordSend') {
          assert.equal(sink.requests().length, row.tries - 1);
          if (mode === 'crash') throw Error('lost acknowledgement');
        }
        if (cmd.action === 'confirmed' && mode === 'lost') throw Error('lost commit');
        row = advance(row, { ...row, revision: cmd.revision }, cmd.action, now);
        journal.push(row.state);
        return row;
      },
      async deferRate(_, sending, due) {
        assert.deepEqual(sending, row);
        assert.equal(due, 8000);
        const { since, ...prior } = row;
        row = { ...prior, revision: prior.revision + 1, state: 'waiting', due };
        journal.push(row.state);
        return row;
      }
    };
    const result = await placementNoticeWorker(ports).run(job, row);
    if (result === 'waiting') {
      assert.equal(tick(source, [row], now)[0], row);
      now = { ...now, wall: 8000, up: 8000 };
      row = tick(source, [row], now)[0];
      assert.equal(await placementNoticeWorker(ports).run(job, row), 'recorded');
      const calls = sink.requests();
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]);
      assert.equal(calls[0].headers['Idempotency-Key'], 'wiblet/test/' + key);
    }
    if (mode === 'lost') {
      assert.equal(row.state, 'sending');
      row = tick(source, [row], { ...now, wall: 31000, up: 31000 })[0];
      assert.equal(row.state, 'unknown');
      assert.equal(await placementNoticeWorker(ports).run(job, row), 'held');
    }
    return [result, journal, sink.requests().length];
  }
  const ok = { status: 200, body: { id: randomUUID() } };
  assert.deepEqual(await run([ok], 'missing'), ['held', [], 0]);
  assert.deepEqual(await run([ok], 'crash'), ['unknown', [], 0]);
  assert.deepEqual(await run([ok], 'withdraw'), ['unknown', ['sending', 'unknown'], 0]);
  assert.deepEqual(await run([ok], 'lost'), ['unknown', ['sending'], 1]);
  assert.deepEqual(await run([{ status: 503 }]), ['unknown', ['sending', 'unknown'], 1]);
  assert.deepEqual(await run([{ status: 403 }]), ['unknown', ['sending', 'unknown'], 1]);
  assert.deepEqual(await run([{ status: 429, body: { name: 'rate_limit_exceeded' }, retryAfter: '7' }, ok]),
    ['waiting', ['sending', 'waiting', 'sending', 'done'], 2]);
});
