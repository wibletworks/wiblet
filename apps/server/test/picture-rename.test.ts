import assert from 'node:assert/strict';
import test from 'node:test';
import { duringRename } from '../browser/picture-rename.ts';
import { settleWords } from '../../admin/connected/picture-words.ts';

const sent = { label: 'Old port', credit: 'Iris Calloway', alt: 'Red above blue.' };
function request(order: string[], method: string, label: string, status = 'saved') {
  const response = { json: async () => ({ status, revision: 8 }) };
  return {
    request: () => ({ method: () => method, postDataJSON: () => ({ ...sent, label }) }),
    fallback: async () => { order.push('pass'); },
    fetch: async () => { order.push(status); return response; },
    fulfill: async (reply: { response: unknown }) => { assert.equal(reply.response, response); order.push('deliver'); },
  };
}

test('a list poll cannot consume the rename or release its response before both edits', async () => {
  const order: string[] = [];
  let local = sent, remote = sent;
  const intercept = duringRename(sent.label, async (revision, credit) => {
    assert.equal(revision, 8);
    assert.equal(credit, sent.credit);
    local = { ...sent, credit: 'Oona Blyth' };
    order.push('type');
    await intercept(request(order, 'POST', sent.label));
    remote = { ...sent, alt: 'Red above blue, at noon.' };
    order.push('colleague');
  });
  await intercept(request(order, 'GET', ''));
  await intercept(request(order, 'POST', 'Port'));
  await intercept(request(order, 'POST', sent.label, 'stale'));
  const rename = intercept(request(order, 'POST', sent.label));
  await Promise.all([rename, intercept(request(order, 'GET', ''))]);
  await intercept(request(order, 'POST', sent.label));
  assert.deepEqual(order, ['pass','pass','stale','deliver','saved','pass','type','pass','colleague','deliver','pass']);
  assert.deepEqual(settleWords(sent, local, remote),
    { words: { ...sent, credit: 'Oona Blyth', alt: 'Red above blue, at noon.' }, clash: [] });
});

test('a failed concurrent edit still releases the original response and fails the journey', async () => {
  const order: string[] = [];
  const intercept = duringRename(sent.label, async () => { throw Error('edit failed'); });
  await assert.rejects(intercept(request(order, 'POST', sent.label)), /edit failed/);
  assert.deepEqual(order, ['saved','deliver']);
});
