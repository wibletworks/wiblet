import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { MemoryReleases } from '../example/memory-releases.ts';
import type { Intent } from '../src/release-contracts.ts';

// The stand-in must refuse what a server must refuse. Otherwise the admin’s own tests prove nothing about its answers.
async function setup() {
  const site = new MemoryReleases(new MemoryDrafts(served), served);
  const kit = site.as('Kit'), jo = site.as('Jo');
  const request = (operationId: string, expectedGeneration = 1) => ({ operationId, destinationId: 'test', expectedGeneration, note: '', changes: [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-12' }] });
  const made = await jo.freeze(request('f1'));
  assert.equal(made.status, 'frozen');
  const id = made.status === 'frozen' ? made.candidateId : '';
  const read = await kit.candidate(id);
  assert.equal(read.status, 'ok');
  const c = (read as Extract<typeof read, { status: 'ok' }>).candidate;
  const intent = (operationId: string, more: Partial<Intent> = {}): Intent => ({ operationId, candidateId: id, digest: c.digest, destinationId: 'test', expectedGeneration: 1, policyVersion: c.policyVersion, ...more });
  const page = () => site.visit('/exhibitions/tides')!;
  return { site, kit, jo, request, intent, page };
}

test('an intent that names anything else is refused', async () => {
  const { kit, intent } = await setup();
  for (const wrong of [{ digest: 'sha256:0' }, { destinationId: 'other' }, { expectedGeneration: 2 }, { policyVersion: 'p0' }]) assert.equal((await kit.approve(intent(JSON.stringify(wrong), wrong))).status, 'changed', JSON.stringify(wrong));
  assert.equal((await kit.approve(intent('a'))).status, 'applied');
});

test('people without the right are refused whatever their screen offered', async () => {
  const { kit, jo, intent, page } = await setup();
  assert.equal((await jo.approve(intent('a1'))).status, 'denied');
  await kit.approve(intent('a2'));
  assert.equal((await jo.activate(intent('p1'))).status, 'denied');
  assert.match(page(), /5 February/);
});

test('an unapproved copy can’t be published', async () => {
  const { kit, intent, page } = await setup();
  assert.equal((await kit.activate(intent('p'))).status, 'changed');
  assert.match(page(), /5 February/);
});

test('the same operation acts once, and its ID can’t be reused for something else', async () => {
  const { site, kit, jo, request, intent } = await setup();
  await kit.approve(intent('a'));
  assert.deepEqual([await kit.activate(intent('p')), await kit.activate(intent('p'))], [{ status: 'applied' }, { status: 'applied' }]);
  assert.equal(site.served('tides').releaseId, 't-2');
  assert.equal((await kit.approve(intent('p'))).status, 'changed');
  assert.deepEqual(await jo.freeze(request('f1')), { status: 'frozen', candidateId: 'c-1' });
  assert.deepEqual(await kit.candidate('c-2'), { status: 'missing' });
});

test('an operation reported as not applied never takes effect later', async () => {
  const { kit, intent, page } = await setup();
  await kit.approve(intent('a'));
  assert.deepEqual(await kit.operation('late'), { status: 'not-applied' });
  assert.equal((await kit.activate(intent('late'))).status, 'changed');
  assert.match(page(), /5 February/);
});

test('a copy can’t be made from an older release', async () => {
  const { kit, jo, request, intent } = await setup();
  await kit.approve(intent('a')); await kit.activate(intent('p'));
  const changes = [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-13' }];
  assert.equal((await jo.freeze({ ...request('f2', 1), changes })).status, 'changed');
  assert.equal((await jo.freeze({ ...request('f3', 2), changes })).status, 'frozen');
});
