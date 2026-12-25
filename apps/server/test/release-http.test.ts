import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askReleases, LARGEST_COPY, mayBeLarge } from '../src/releases/http.ts';

const asked: [string, unknown[]][] = [];
const people = new Proxy({}, { get: (_t, name: string) => async (...args: unknown[]) => { asked.push([name, args]); return null; } }) as Parameters<typeof askReleases>[0];
const intent = { operationId: 'o', candidateId: 'c-1', digest: 'sha256:0', destinationId: 'test', expectedGeneration: 0, policyVersion: 'p1' };
const freeze = { operationId: 'o', destinationId: 'test', expectedGeneration: 0, changes: [{ recordId: 'tides', fieldId: 'opens', value: null }], note: '' };

test('each address asks its one question with exactly what was sent', async () => {
  for (const [name, input, method, args] of [
    ['destinations', {}, 'destinations', []], ['approve', intent, 'approve', [intent]], ['approve', { ...intent, also: intent }, 'approve', [{ ...intent, also: intent }]], ['activate', intent, 'activate', [intent]], ['freeze', freeze, 'freeze', [freeze]],
    ['compare', { recordId: 'tides', destinationId: 'test' }, 'compare', [{ recordId: 'tides', destinationId: 'test' }]], ['compare', { destinationId: 'test' }, 'compare', [{ destinationId: 'test' }]],
    ['candidate', { candidateId: 'c-1' }, 'candidate', ['c-1']], ['page', { candidateId: 'c-1', side: 'after', path: '/' }, 'page', ['c-1', 'after', '/']], ['history', { destinationId: 'test' }, 'releases', ['test']],
    ['preview', { candidateId: 'c-1' }, 'preview', [{ candidateId: 'c-1' }]], ['preview', { candidateId: 'c-1', hours: 24 }, 'preview', [{ candidateId: 'c-1', hours: 24 }]], ['end-preview', { candidateId: 'c-1' }, 'endPreview', [{ candidateId: 'c-1' }]],
  ] as const) {
    asked.length = 0;
    assert.notEqual(await askReleases(people, `/api/release/${name}`, input), 'invalid', name);
    assert.deepEqual(asked, [[method, args]]);
  }
});

test('a text can be as long as a request, and too many things are told apart from what could never work', async () => {
  asked.length = 0;
  const ask = (changes: unknown[]) => askReleases(people, '/api/release/freeze', { ...freeze, changes }), change = freeze.changes[0]!;
  for (const changes of [[{ ...change, value: 'x'.repeat(LARGEST_COPY - 1000) }], Array(10_000).fill(change)]) assert.deepEqual(await ask(changes), { answer: null });
  assert.equal(await ask(Array(10_001).fill(change)), 'too-many-items');
  for (const changes of [[{ ...change, value: Array(200_001).fill({}) }], Array(5000).fill({ ...change, value: Array(50).fill(null) })]) assert.equal(await ask(changes), 'too-many-values');
  // Six request values and four per change, including its value array.
  assert.deepEqual(await ask([{ ...change, value: Array(199_990).fill(null) }]), { answer: null });
  const wide = Array(199_991).fill(null);
  Object.defineProperty(wide, 0, { get() { throw new Error('an oversized list must not be copied'); } });
  assert.equal(await ask([{ ...change, value: wide }]), 'too-many-values');
  assert.equal(asked.length, 3);
  // Only a copy is large, and only for someone who may prepare one. Nothing else is read that far.
  const may = (...may: string[]) => ({ destinations: async () => [{ may: [] }, { may }] }) as unknown as typeof people;
  for (const [who, path, yes] of [[may('prepare'), 'freeze', true], [may('approve'), 'freeze', false], [may('prepare'), 'compare', false]] as const) assert.equal(await mayBeLarge(who, `/api/release/${path}`), yes);
});

test('anything else is refused before it reaches the releases', async () => {
  asked.length = 0;
  for (const [name, input] of [
    ['approve', { ...intent, actor: 'kit' }], ['approve', { ...intent, expectedGeneration: '0' }], ['approve', { ...intent, digest: undefined }], ['approve', null], ['approve', [intent]], ['approve', { ...intent, also: null }], ['approve', { ...intent, also: { ...intent, actor: 'kit' } }], ['approve', { ...intent, also: { ...intent, also: intent } }], ['activate', { ...intent, also: intent }],
    ['freeze', { ...freeze, site: 'other' }], ['freeze', { ...freeze, changes: [{ recordId: 'tides', fieldId: 'opens' }] }], ['freeze', { ...freeze, changes: [{ ...freeze.changes[0], by: 'ana' }] }], ['freeze', { ...freeze, note: 'a\0b' }],
    ['freeze', { ...freeze, changes: [{ ...freeze.changes[0], value: { alt: '\0' } }] }],
    ['compare', { recordId: null, destinationId: 'test' }], ['compare', { recordId: '', destinationId: 'test' }], ['compare', { recordId: 'tides' }], ['compare', { destinationId: 'test', all: true }],
    ['page', { candidateId: 'c-1', side: 'both', path: '/' }], ['candidate', {}], ['operation', { operationId: 'x'.repeat(201) }],
    ...[0, 25, 1.5, '2', null, -1].map(hours => ['preview', { candidateId: 'c-1', hours }] as const), ['preview', { candidateId: 'c-1', actor: 'kit' }], ['preview', {}], ['end-preview', { candidateId: 'c-1', hours: 1 }],
  ] as const) assert.equal(await askReleases(people, `/api/release/${name}`, input), 'invalid', `${name} ${JSON.stringify(input)}`);
  for (const path of ['/api/release/', '/api/release/toString', '/api/release/approve/', '/api/releases/approve', '/api/release/publish']) assert.equal(await askReleases(people, path, intent), null, path);
  assert.deepEqual(asked, []);
});
