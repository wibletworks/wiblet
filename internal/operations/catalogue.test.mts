import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogue, selected } from './catalogue.mts';

const base = {
  owner: 'core', id: 'core.entry.set_field', major: 1, revision: 'a'.repeat(64),
  kind: 'draft', target: 'draft', purpose: 'Set a field in a draft',
  input: 'set-field-v1', output: 'saved-v1', errors: 'draft-errors-v1',
  checks: ['draft-field-permission'], preconditions: ['observed-revision'],
  retry: 'same-key', retention: 'draft receipt', jobs: 'none',
  preview: null, verify: 'core.entry.read', reverse: 'core.entry.set_field',
  guide: 'docs/architecture/13-operations.md',
} as const;

test('one immutable versioned descriptor preserves the existing direct tool name', () => {
  const source = { ...base, checks: [...base.checks] as string[] };
  const [one] = catalogue([source]);
  assert.equal(one!.name, 'core_entry_set_field_v1');
  assert.deepEqual(one!.effects, ['draft-write']);
  assert.equal(one!.fingerprint, catalogue([base])[0]!.fingerprint);
  source.checks.push('would widen the policy');
  assert.deepEqual(one!.checks, ['draft-field-permission']);
  assert.notEqual(one!.fingerprint, catalogue([source])[0]!.fingerprint);
});

test('a complete owner-reviewed selection never grows to a new capability, revision or version', () => {
  const before = catalogue([base]), approved = new Set(before.map(d => d.fingerprint));
  const next = catalogue([base, { ...base, id: 'core.entry.remove', kind: 'remove' }, { ...base, major: 2 }]);
  assert.deepEqual(selected(approved, next), before);
  assert.deepEqual(selected(approved, catalogue([{ ...base, revision: 'b'.repeat(64) }])), []);
  assert.deepEqual(selected(approved, catalogue([{ ...base, preconditions: ['something else'] }])), []);
});

test('the host cannot accidentally list a write as a retry-safe read or disguise an additional effect', () => {
  assert.throws(() => catalogue([{ ...base, retry: 'read' }]), /Invalid/);
  assert.throws(() => catalogue([{ ...base, kind: 'read', retry: 'read', additional: ['external-effect'] }]), /Invalid/);
  assert.throws(() => catalogue([{ ...base, kind: 'constructor' as never }]), /Invalid/);
  assert.throws(() => catalogue([{ ...base, additional: ['pretend-read' as never] }]), /Invalid/);
  assert.deepEqual(catalogue([{ ...base, kind: 'external', retry: 'reconcile', additional: ['record-write'] }])[0]!.effects, ['external-effect', 'record-write']);
});

test('duplicate operations and projected direct names fail closed; long names are stable and bounded', () => {
  assert.throws(() => catalogue([base, base]), /Invalid/);
  assert.throws(() => catalogue([{ ...base, id: 'core.a_b.c' }, { ...base, id: 'core.a.b_c' }]), /Invalid/);
  const a = { ...base, id: 'plugin.' + 'a'.repeat(30) + '.' + 'b'.repeat(30) + '.first' };
  const b = { ...a, id: a.id.replace('first', 'second') };
  const got = catalogue([a, b]);
  assert.equal(got[0]!.name.length, 64);
  assert.notEqual(got[0]!.name, got[1]!.name);
  assert.equal(got[0]!.name, catalogue([a])[0]!.name);
});
