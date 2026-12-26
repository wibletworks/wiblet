import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactTool as op } from '../../../internal/plugin/contact-contract.mts';
import { joined } from './contact-inbox-kit.ts';

test('an independent decision and matching active claim are both necessary for the joined directory', async t => {
  const k = joined(t);
  k.record();
  const saved = k.contacts().call(op('create'),{ name: 'Alex', request: 'one' });
  if (saved.status !== 'saved') throw Error('Missing fixture');
  const { ref } = saved;
  const response = await k.call('inbox');
  if (response.status !== 'ok' || !('items' in response.output)) throw Error('Missing inbox');
  const review = response.output.items[0]!.ref;
  const link = () => k.contacts().call(op('link'),{ ref, request: 'link', review });
  const approve = k.directory.review(ref,'link',0);
  k.directory.reviews.set(review,approve);
  assert.equal(link().status,'not-applied');
  await k.rpc('claim',{ ref: review, request: 'reserve' });
  for (const decision of [{ ...approve, reviewer: 'owner' }, { ...approve, slot: 'purchaser' }, { ...approve, instance: 'other' }]) {
    k.directory.reviews.set(review,decision);
    assert.equal(link().status,'not-applied');
  }
  k.directory.reviews.delete(review);
  assert.equal(link().status,'not-applied');
  k.directory.reviews.set(review,approve);
  k.state.claim = false;
  assert.equal(link().status,'not-applied');
  k.state.claim = true;
  assert.deepEqual(await k.rpc('reconcile',{ ref: review }),{ status: 'ok', output: { status: 'ok',
    items: [{ ref: review, state: 'unknown', read: false }] } });
  await k.rpc('pause',{ expected: 1 });
  assert.equal(link().status,'not-applied');
  await k.rpc('resume',{ expected: 2 });
  assert.equal(link().status,'saved');
  k.restart();
  assert.equal(link().status,'saved');
  assert.equal(k.count(),1);
  const hidden = { status: 'ok', output: { status: 'unavailable' } };
  k.directory.access.sourceVisible = () => false;
  assert.deepEqual(await k.rpc('reconcile',{ ref: review }),hidden);
  k.directory.access.sourceVisible = () => true;
  k.directory.access.visible = () => false;
  assert.deepEqual(await k.call('reconcile',{ ref: review }),hidden);
  k.directory.access.visible = () => true;
  const done = await k.rpc('reconcile',{ ref: review });
  assert.deepEqual(done,{ status: 'ok', output: { status: 'ok', items: [{ ref: review, state: 'linked', read: false }] } });
  assert.deepEqual(await k.call('inspect',{ ref: review }),done);
  k.directory.operations.delete('contacts_directory_read_history_v1');
  assert.deepEqual(await k.call('inspect',{ ref: review }),hidden);
  k.directory.operations.add('contacts_directory_read_history_v1');
  k.directory.reviews.set('correction',{ ...k.directory.review(ref,'detach',1), reviewer: 'owner' });
  assert.equal(k.contacts().call(op('detach'),{ ref, request: 'detach', review: 'correction' }).status,'not-applied','a sponsor is not independent of their operator');
  assert.equal(k.count(),1);
  k.directory.reviews.set('correction',k.directory.review(ref,'detach',1));
  assert.equal(k.contacts().call(op('detach'),{ ref, request: 'detach', review: 'correction' }).status,'saved');
  assert.deepEqual(await k.call('inspect',{ ref: review }),hidden);
});

test('pause survives restart, keeps held work, excludes skipped events and requires explicit control rights', async t => {
  const k = joined(t);
  k.record();
  const prior = await k.call('inbox');
  k.state.manage = false;
  assert.equal((await k.rpc() as string[]).length,5);
  assert.notEqual((await k.call('pause',{ expected: 1 })).status,'ok');
  k.state.manage = true;
  assert.equal((await k.rpc() as string[]).length,8);
  const paused = await k.rpc('pause',{ expected: 1 });
  assert.deepEqual(paused,{ status: 'ok', output: { status: 'ok', revision: 2, paused: true } });
  k.restart();
  assert.deepEqual(await k.call('pause',{ expected: 1 }),paused);
  assert.deepEqual(await k.rpc('status'),paused);
  assert.notEqual((await k.call('inbox')).status,'ok');
  k.record(2,'guest2');
  assert.deepEqual(await k.rpc('resume',{ expected: 1 }),{ status: 'ok', output: { status: 'unavailable' } });
  assert.deepEqual(await k.rpc('resume',{ expected: 2 }),{ status: 'ok', output: { status: 'ok', revision: 3, paused: false } });
  k.record(2,'guest2');
  assert.deepEqual(await k.call('inbox'),prior);
  assert.deepEqual(await k.rpc('pause',{ expected: 1 }),{ status: 'ok', output: { status: 'unavailable' } });
});

test('a link without its matching committed receipt cannot close a review', async t => {
  const k = joined(t);
  k.record();
  const result = await k.call('inbox');
  if (result.status !== 'ok' || !('items' in result.output)) throw Error('Missing inbox');
  const review = result.output.items[0]!.ref;
  const saved = k.contacts().call(op('create'),{ name: 'Alex', request: 'first' });
  if (saved.status !== 'saved') throw Error('Missing fixture');
  await k.call('claim',{ ref: review, request: 'claim' });
  k.directory.reviews.set(review,k.directory.review(saved.ref,'link',0));
  assert.equal(k.contacts().call(op('link'),{ ref: saved.ref, review, request: 'link' }).status,'saved');
  assert.equal(k.forgetReceipt('link'),1);
  assert.equal(k.count(),1);
  k.restart();
  assert.deepEqual(await k.rpc('reconcile',{ ref: review }),{ status: 'ok', output: { status: 'unavailable' } });
  assert.equal(k.count(),1);
});
