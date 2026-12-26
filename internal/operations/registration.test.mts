import test from 'node:test';
import assert from 'node:assert/strict';
import { inventory, reviewPair } from './registration.mts';
const request = { owner: 'example.seo', id: 'seo.redirect.request', major: 1, revision: 'a'.repeat(64),
  kind: 'request', target: 'stage-record', purpose: 'Request review of an exact redirect set',
  input: 'redirect-request-v1', output: 'receipt-v1', errors: 'review-errors-v1',
  checks: ['owner','active-pin','stage'], preconditions: ['revision'], retry: 'same-key',
  retention: 'audit', jobs: 'none', preview: null, verify: 'seo.redirect.status', reverse: null, guide: 'example' } as const;
const status = { ...request, kind: 'read', retry: 'read', id: request.verify, input: 'status-v1' } as const;
test('a reviewed inventory cannot expand across mounts, owners, versions, revisions, schemas or effects', () => {
  const previous = inventory([status]), saved = previous.review('full', previous.descriptors)!;
  const next = inventory([request, status]);
  assert.equal(next.review('full', saved), null);
  assert.deepEqual(next.visible(saved).map(d => d.name), ['seo_redirect_status_v1']);
  assert.equal(next.review('granular', [saved[0]!, saved[0]!]), null);
  for (const change of [{ owner: 'other' }, { major: 2 }, { revision: 'b'.repeat(64) },
    { input: 'more' }, { checks: ['other'] }, { kind: 'act', retry: 'same-key' } as const]) {
    assert.deepEqual(inventory([{ ...status, ...change }]).visible(saved), []);
  }
});
test('request receipts bind principal, stage, target, reviewed operation and policy without granting approval', () => {
  const pair = reviewPair(request, status), scope = { site: 'one', stage: 'test', agent: 'key', sponsor: 'owner' } as const;
  const receipt = pair.receipt(scope, 'one', 'target', 'a'.repeat(64), '1');
  assert.deepEqual(pair.request.effects, ['review-request']);
  for (const change of [{ site: 'two' }, { stage: 'dev' } as const, { agent: 'other' }, { sponsor: 'other' }])
    assert.notEqual(pair.receipt({ ...scope, ...change }, 'one', 'target', 'a'.repeat(64), '1'), receipt);
  assert.notEqual(pair.receipt(scope, 'one', 'target', 'a'.repeat(64), '2'), receipt);
  assert.throws(() => reviewPair({ ...request, additional: ['approval'] }, status));
  assert.throws(() => reviewPair(request, { ...status, owner: 'other' }));
});

test('a complete property grant is bounded to the reviewed workspace, property, resources and deadline', async () => {
  const { resourceInventory } = await import('./registration.mts');
  const source = { kind: 'property', packageDigest: 'a'.repeat(64), binding: 'bound', property: 'example' } as const;
  const scope = { installation: 'here', workspace: 'one', site: 'gallery', stage: 'test', destination: 'preview',
    sponsor: 'owner', agent: 'reader', resource: 'article-7', restrictions: 'b'.repeat(64), source } as const;
  const initial = resourceInventory([status]);
  const grant = initial.review(scope, 'full', inventory([status]).descriptors, 10)!;
  const next = resourceInventory([request, status]);
  assert.deepEqual(next.visible(scope, grant, 9).map(x => x.name), ['seo_redirect_status_v1']);
  assert.deepEqual(next.visible(scope, grant, 10), []);
  assert.deepEqual(next.visible(scope, null, 0), []);
  for (const diff of [{ installation: 'there' }, { workspace: 'two' }, { resource: '*' }, { resource: 'article-8' },
    { restrictions: 'c'.repeat(64) }, { destination: 'next' }, { stage: 'production' } as const, { site: 'other' },
    { source: { ...source, binding: 'new' } }, { source: { ...source, packageDigest: 'b'.repeat(64) } },
    { source: { ...source, property: 'other' } }]) assert.deepEqual(next.visible({ ...scope, ...diff }, grant, 1), []);
});

test('one typed binding checks discovery, exact input, scope and expiry before commit', async () => {
  const { registeredService, resourceInventory } = await import('./registration.mts');
  const scope = { installation: 'here', workspace: 'one', site: 'gallery', stage: 'test', destination: 'preview',
    sponsor: 'owner', agent: 'reader', resource: 'article-7', restrictions: 'b'.repeat(64),
    source: { kind: 'core', revision: 'c'.repeat(64) } } as const;
  let time = 1, calls = 0, revoked = false, committed = 0;
  const service = registeredService<{ writes: number }, string, { state: string; hidden?: string }>(request, {
    decode: body => body === 'target' ? body : undefined,
    async run(tx) { calls++; tx.writes++; time++; return { state: 'pending', hidden: 'excluded' }; },
    project: ({ state }) => ({ state }),
  });
  const saved = resourceInventory([request]).review(scope, 'granular', [service.descriptor], 3);
  const hold = async <R,>(run: (c: import('./registration.mts').HeldResource<{ writes: number }>) => Promise<R>) => {
    const transaction = { writes: 0 };
    const result = await run({ transaction, scope, saved, allowed: async () => !revoked, now: () => time });
    committed += transaction.writes;
    return result;
  };
  assert.equal((await service.discover(hold))?.name, 'seo_redirect_request_v1');
  assert.deepEqual(await service.call(hold, { site: 'other' }), { status: 'invalid' });
  revoked = true;
  assert.equal(await service.discover(hold), undefined);
  assert.deepEqual(await service.call(hold, 'target'), { status: 'denied' });
  assert.equal(calls, 0);
  revoked = false;
  assert.deepEqual(await service.call(hold, 'target'), { status: 'ok', output: { state: 'pending' } });
  assert.deepEqual(await service.call(hold, 'target'), { status: 'denied' });
  assert.equal(committed, 1);
});

test('only explicit null removes the deadline, never the other scope limits', async () => {
  const { resourceInventory } = await import('./registration.mts');
  const scope = { installation: 'here', workspace: 'one', site: 'gallery', stage: 'test', destination: 'preview',
    sponsor: 'owner', agent: 'reader', resource: 'article-7', restrictions: 'b'.repeat(64),
    source: { kind: 'core', revision: 'c'.repeat(64) } } as const;
  const active = resourceInventory([status]);
  const requested = inventory([status]).descriptors;
  for (const mode of ['granular','full'] as const) {
    const saved = active.review(scope, mode, requested, null);
    assert.ok(saved);
    assert.equal(saved.expires, null);
    assert.deepEqual(active.visible(scope, saved, Number.MAX_SAFE_INTEGER), requested);
    assert.deepEqual(active.visible({ ...scope, stage: 'production' }, saved, 1), []);
    assert.deepEqual(active.visible(scope, saved, NaN), []);
    for (const invalid of [0, -1, NaN, Infinity, 1.5, undefined, 'never'] as unknown as number[]) {
      assert.equal(active.review(scope, mode, requested, invalid), null);
      assert.deepEqual(active.visible(scope, { ...saved, expires: invalid }, 1), []);
    }
    const { expires, ...missing } = saved;
    assert.deepEqual(active.visible(scope, missing as typeof saved, 1), []);
  }
});
