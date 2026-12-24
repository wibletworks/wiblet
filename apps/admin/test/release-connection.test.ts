import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseConnection } from '../connected/release-connection.ts';
import type { FreezeRequest } from '../src/release-contracts.ts';

const request: FreezeRequest = { operationId: 'op-1', destinationId: 'test', expectedGeneration: 3, changes: [], note: '' };
const answers = (said: unknown) => { const sent: { path: string; body: unknown }[] = []; return { sent, releases: releaseConnection({ request: async (path, body) => { sent.push({ path, body }); return said; }, keep: () => ({ load: () => null, store: () => {}, clear: () => {} }), keptIn: () => [] }) }; };

test('a refusal says which pages would go, and agreeing names exactly those', async () => {
  const refused = { status: 'changed', message: 'This takes /about off Test site.', removes: [{ path: '/about', label: 'About' }] }, { sent, releases } = answers(refused);
  assert.deepEqual(await releases.freeze(request), refused);
  await releases.freeze({ ...request, operationId: 'op-2', removes: ['/about'] });
  assert.deepEqual(sent, [{ path: '/api/release/freeze', body: request }, { path: '/api/release/freeze', body: { ...request, operationId: 'op-2', removes: ['/about'] } }]);
});

test('pages that can’t be named are no answer, so nobody is asked about something they can’t read', async () => {
  for (const removes of ['/about', [{ path: '/about' }], [{ label: 'About' }], null]) await assert.rejects(answers({ status: 'changed', message: '', removes }).releases.freeze(request), JSON.stringify(removes));
});
