import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, notice, request, type Pin, type Registry, type Event } from './providers.mts';

const pin = (id: string, digit: string): Pin =>
  ({ publisher: 'example', id, version: '1.0.0', contract: 1, digest: digit.repeat(64) });
const forms = pin('forms', 'a'), resend = pin('resend', 'b'), smtp = pin('smtp', 'c');
const capability = { service: 'email.transactional', major: 1 } as const;
const purpose = { purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' } as const;
const input = { uses: 'email.transactional', major: 1, ...purpose };
const event: Event = { site: 'example', stage: 'dev', consumer: forms,
  event: 'A', job: '12345678-1111-4444-8888-123456789abc' };

function fixture(stage = 'dev', provider = resend, generation = 1) {
  const scope = { site: 'example', stage };
  const installed = { ...scope, installed: true, enabled: true };
  const offer = { ...capability, sender: 'from', secret: 'key' };
  const binding = { ...scope, ...capability, generation, provider };
  return {
    ...scope, generation,
    registrations: [
      { ...installed, pin: forms, uses: [{ ...capability, ...purpose }] },
      { ...installed, pin: resend, provides: [offer] },
      { ...installed, pin: smtp, provides: [offer] },
    ],
    bindings: [binding],
    ownerGrants: [{ ...binding, ...purpose, consumer: forms, right: 'notify', sender: 'from', secret: 'key' }],
  } as const satisfies Registry;
}

const dev = fixture();
const [caller, first, second] = dev.registrations;
const [selection] = dev.bindings;
const [grant] = dev.ownerGrants;
const queued = decide(dev, event, true, input, 'new').decision;

test('same notice and Forms declaration with independent stage selections', () => {
  assert.deepEqual(notice, input);
  for (const registry of [dev, fixture('production', smtp)]) {
    const source = { ...event, stage: registry.stage, job: event.job.slice(0, -1) + (registry === dev ? 'c' : 'd') };
    const result = decide(registry, source, true, input, 'new');
    assert.equal(result.enqueue, true);
    const expected = { ...source, provider: registry === dev ? resend : smtp, generation: 1, notice: input };
    assert.deepEqual(request(registry, source, true, JSON.parse(JSON.stringify(result.decision))), expected);
    assert.deepEqual(result.decision, { ...expected, status: 'queued' });
  }
});

test('switch, rotation and switch back hold the original job and only admit new events', () => {
  for (const registry of [fixture('dev', smtp, 2), fixture('dev', smtp, 1), fixture('dev', resend, 3)]) {
    assert.equal(request(registry, event, true, queued), undefined);
    assert.deepEqual(decide(registry, event, true, input, queued), { decision: queued, enqueue: false });
    const next = { ...event, event: 'B', job: event.job.slice(0, -1) + 'd' };
    const result = decide(registry, next, true, input, 'new');
    assert.deepEqual(request(registry, next, true, result.decision)?.provider, registry.bindings[0].provider);
  }
  assert.equal(request(dev, event, false, queued), undefined);
});

test('off and unavailable decisions survive serialization and later connection', () => {
  for (const enabled of [false, true]) {
    const result = decide({ ...dev, bindings: [] }, event, enabled, input, 'new');
    assert.deepEqual(result, { enqueue: false, decision: { ...event, status: enabled ? 'unavailable' : 'off' } });
    const saved = JSON.parse(JSON.stringify(result.decision));
    assert.deepEqual(decide(dev, event, true, input, saved), result);
    assert.equal(request(dev, event, true, saved), undefined);
  }
});

test('no caller-selected routing, changed payload or extra field', () => {
  for (const field of Object.keys(input)) {
    const changed = { ...input, [field]: 'other' };
    assert.equal(decide(dev, event, true, changed, 'new').enqueue, false);
    assert.equal(request(dev, event, true, JSON.parse(JSON.stringify({ ...queued, notice: changed }))), undefined);
  }
  for (const extra of ['address', 'url', 'secret', 'provider', 'stage', 'body']) {
    const result = decide(dev, event, true, { ...input, [extra]: 'private' }, 'new');
    assert.deepEqual(result.decision, { ...event, status: 'unavailable' });
  }
});

test('event, job, scope and authenticated consumer must agree on replay', () => {
  for (const change of [{ site: 'other' }, { stage: 'production' }, { consumer: smtp },
    { event: 'B' }, { job: event.job.slice(0, -1) + '0' }]) {
    const other = { ...event, ...change };
    assert.throws(() => decide(dev, other, true, input, queued), /Conflicting/);
    assert.equal(request(dev, other, true, queued), undefined);
  }
  assert.throws(() => decide(dev, event, true, input, JSON.parse('null')), /Conflicting/);
  for (const change of [{ stage: '' }, { site: '' }, { event: '' }, { job: 'missing' },
    { consumer: { ...forms, digest: 'bad' } }]) {
    assert.throws(() => decide(dev, { ...event, ...change }, true, input, 'new'), /Invalid/);
  }
});

const refusals = {
  'wrong site': { site: 'other' },
  'wrong stage': fixture('production'),
  'no provider': { registrations: [caller, second] },
  'other stage provider': { registrations: [caller, { ...first, stage: 'test' }] },
  'uninstalled': { registrations: [caller, { ...first, installed: false }] },
  'disabled': { registrations: [caller, { ...first, enabled: false }, second] },
  'consumer off': { registrations: [{ ...caller, enabled: false }, first] },
  'unknown consumer': { registrations: [first] },
  'duplicate provider': { registrations: [caller, first, first] },
  'duplicate consumer': { registrations: [caller, caller, first] },
  'duplicate selection': { bindings: [selection, { ...selection, provider: smtp }] },
  'no selection': { bindings: [] },
  'other stage selection': { bindings: [{ ...selection, stage: 'test' }] },
  'unknown provider': { bindings: [{ ...selection, provider: pin('other', 'd') }] },
  'stale policy': { generation: 2 },
  'invalid generation': fixture('dev', resend, 0),
  'no approval': { ownerGrants: [] },
  'stale grant': { ownerGrants: [{ ...grant, generation: 2 }] },
  'ambiguous approval': { ownerGrants: [grant, grant] },
  'approval elsewhere': { ownerGrants: [{ ...grant, stage: 'test' }] },
  'wrong sender': { ownerGrants: [{ ...grant, sender: 'other' }] },
  'wrong secret reference': { ownerGrants: [{ ...grant, secret: 'other' }] },
  'unapproved switch': { bindings: [{ ...selection, provider: smtp }] },
  'publisher': { registrations: [caller, { ...first, pin: { ...resend, publisher: 'other' } }] },
  'changed version': { registrations: [caller, { ...first, pin: { ...resend, version: '1.0.1' } }] },
  'changed bytes': { registrations: [caller, { ...first, pin: { ...resend, digest: smtp.digest } }] },
  'changed caller': { ownerGrants: [{ ...grant, consumer: { ...forms, digest: smtp.digest } }] },
  'wrong right': { ownerGrants: [{ ...grant, right: 'read' }] },
  'wrong purpose': { ownerGrants: [{ ...grant, purpose: 'marketing' }] },
  'unsupported contract': fixture('dev', { ...resend, contract: JSON.parse('2') }),
  'unsupported major': { bindings: [{ ...selection, major: 2 }] },
  'incompatible offer': { registrations: [caller, { ...first, provides: [{ ...first.provides[0], major: 2 }] }] },
  'incompatible consumer': { registrations: [{ ...caller, uses: [{ ...caller.uses[0], service: 'other' }] }, first] },
};
for (const [reason, change] of Object.entries(refusals)) {
  test('deny at admission and before dispatch: ' + reason, () => {
    const registry = JSON.parse(JSON.stringify({ ...dev, ...change }));
    assert.equal(decide(registry, event, true, input, 'new').decision.status, 'unavailable');
    assert.equal(request(registry, event, true, queued), undefined);
  });
}
