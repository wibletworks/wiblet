import assert from 'node:assert/strict';
import test from 'node:test';
import { formPolicy } from './form-policy.mts';

const scope = { site: 'workshop', stage: 'test', plugin: 'forms',
  pin: 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341' };
const owner = { ...scope, person: 'sample-owner', owner: true };
const a = { form: 'enquiry', digest: 'a'.repeat(64), fields: ['name', 'from', 'message', 'day'] };
const b = { form: 'question', digest: 'b'.repeat(64), fields: ['from', 'message'] };
const target = ({ form, digest }) => ({ ...scope, form, digest });
const route = form => ({ ...target(form), generation: 1, approval: form === a ? '1'.repeat(64) : '2'.repeat(64) });
const event = (form, receipt) => ({ ...target(form), receipt, eligible: true });
const edit = (form, alerts, revision = 0) => ({ ...form, alerts, revision });
const setup = () => formPolicy(scope, [a, b]);

test('default off, independently approved per form and stage, no retroactive queue', () => {
  const policy = setup();
  const first = event(a, 'one');
  const off = policy.accept(first, route(a));
  assert.equal(off.decision.status, 'off');
  assert.equal(off.enqueue, false);
  assert.deepEqual(policy.read(owner, a.form), { ...edit(a, false), fields: [] });
  policy.save(owner, edit(a, true), route(a));
  assert.deepEqual(policy.accept(first, route(a)), off);
  assert.equal(policy.accept(event(b, 'two'), route(b)).decision.status, 'off');
  assert.equal(policy.accept(event(a, 'three'), route(a)).enqueue, true);
  assert.equal(policy.accept(event(a, 'three'), route(a)).enqueue, false);
  assert.throws(() => policy.accept(event(b, 'three'), route(b)));
  const other = formPolicy({ ...scope, stage: 'production' }, [a]);
  assert.equal(other.accept({ ...first, stage: 'production' }).decision.status, 'off');
});

test('owner only, fresh revision and exact approval, no routing or permission fields from UI', () => {
  const policy = setup();
  for (const change of [{ owner: false }, { person: '' }, { stage: 'dev' }, { site: 'other' },
    { plugin: 'other' }, { pin: 'f'.repeat(64) }]) {
    const actor = { ...owner, ...change };
    assert.throws(() => policy.read(actor, a.form));
    assert.throws(() => policy.save(actor, edit(a, true), route(a)));
  }
  for (const approval of [undefined, route(b), { ...route(a), stage: 'dev' }, { ...route(a), generation: 0 }])
    assert.throws(() => policy.save(owner, edit(a, true), approval));
  for (const change of [{ digest: b.digest }, { alerts: 1 }, { recipient: 'alternate' }, { rights: ['handle'] },
    { fields: ['note'] }, { fields: ['day', 'day'] }])
    assert.throws(() => policy.save(owner, { ...edit(a, true), ...change }, route(a)));
  const saved = policy.save(owner, edit(a, true), route(a));
  assert.equal(saved.revision, 1);
  assert.throws(() => policy.save(owner, edit(a, false)));
  assert.equal(policy.read(owner, b.form).revision, 0);
});

test('form-specific projection narrows existing grants and refuses stale or mismatched snapshots', () => {
  const policy = setup();
  const fields = ['name', 'day'];
  const result = policy.save(owner, { ...edit(a, false), fields });
  fields.push('message');
  assert.throws(() => result.fields.push('note'));
  assert.deepEqual(policy.projection(target(a), 1, ['name', 'message']), ['name']);
  assert.deepEqual(policy.projection(target(a), 1, []), []);
  assert.deepEqual(policy.projection(target(b), 0, a.fields), []);
  assert.throws(() => policy.save(owner, { ...edit(b, false), fields: ['day'] }));
  assert.throws(() => policy.projection(target(a), 0, a.fields));
  assert.throws(() => policy.projection({ ...target(a), digest: b.digest }, 1, a.fields));
  assert.throws(() => policy.projection({ ...target(a), stage: 'production' }, 1, a.fields));
  assert.throws(() => formPolicy(scope, [a, a]));
  assert.throws(() => formPolicy(scope, [a, { ...b, digest: a.digest }]));
});

test('an unavailable or wrong route never falls back, even after a later approval', () => {
  const policy = setup();
  policy.save(owner, edit(a, true), route(a));
  policy.save(owner, edit(b, true), route(b));
  for (const [i, unavailable] of [undefined, route(b), { ...route(a), approval: route(b).approval },
    { ...route(a), generation: 2 }].entries()) {
    const input = event(a, 'missing-' + i);
    const result = policy.accept(input, unavailable);
    assert.equal(result.decision.status, 'unavailable');
    assert.equal(result.enqueue, false);
    assert.deepEqual(policy.accept(input, route(a)), result);
  }
  const held = { ...event(b, 'held'), eligible: false };
  assert.equal(policy.accept(held, route(b)).decision.status, 'off');
  assert.throws(() => policy.accept({ ...held, eligible: true }, route(b)));
});

test('changes hold earlier work even when restored and do not affect a sibling form', () => {
  const policy = setup();
  const first = event(a, 'one'), second = event(b, 'two');
  policy.save(owner, edit(a, true), route(a));
  policy.save(owner, edit(b, true), route(b));
  const outcome = policy.accept({ ...first, answers: ['private'] }, route(a));
  assert.equal(outcome.decision.status, 'requested');
  assert.ok(!('answers' in outcome.decision) && !('approval' in outcome.decision));
  assert.equal(policy.accept(second, route(b)).enqueue, true);
  assert.ok(policy.stillApproved(first, route(a)));
  assert.equal(policy.stillApproved(first, { ...route(a), generation: 2 }), false);
  assert.equal(policy.stillApproved(first, route(b)), false);
  policy.save(owner, edit(a, false, 1));
  assert.equal(policy.stillApproved(first, route(a)), false);
  policy.save(owner, edit(a, true, 2), route(a));
  assert.equal(policy.stillApproved(first, route(a)), false);
  assert.ok(policy.stillApproved(second, route(b)));
  assert.equal(policy.accept(first, route(a)).enqueue, false);
  assert.ok(policy.accept(event(a, 'three'), route(a)).enqueue);
});
