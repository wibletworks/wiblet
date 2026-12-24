import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claim, ownership } from '../connected/connection.ts';

// A stand-in for the transport only. apps/server/test/claim.test.ts has the real answers.
const says = (status: number, value?: unknown) => (async () => value === undefined ? new Response('no', { status }) : Response.json(value, { status })) as unknown as typeof fetch;
const mine = { code: 'ABCD-EFGH-JKMN', name: 'Ada', email: 'ada@example.test', password: 'synthetic password 1' };

test('an installation has an owner, has none, or we can’t tell', async () => {
  assert.deepEqual(await ownership(says(200, { claimed: true })), { claimed: true });
  assert.deepEqual(await ownership(says(200, { claimed: false, command: 'pnpm wiblet claim' })), { claimed: false, command: 'pnpm wiblet claim' });
  assert.deepEqual(await ownership(says(200, { claimed: true, installation: '3f9a2c1d' })), { claimed: true, installation: '3f9a2c1d' });
  assert.deepEqual(await ownership(says(200, { claimed: false, command: 'x', installation: 5 })), { claimed: false, command: 'x' }, 'a name we can’t show is no reason to stop a claim');
  for (const odd of [says(503), says(404, { claimed: true }), says(200, { claimed: false }), says(200, null)]) await assert.rejects(ownership(odd));
});

test('a claim is only called claimed when the server says so', async () => {
  assert.equal(await claim(mine, says(201, { status: 'claimed' })), 'claimed');
  for (const why of ['closed', 'code', 'name', 'email', 'password'] as const) assert.equal(await claim(mine, says(422, { error: why })), why);
  for (const odd of [says(503, { error: 'unavailable' }), says(200, {}), says(500), (async () => { throw new Error('lost'); }) as unknown as typeof fetch]) assert.equal(await claim(mine, odd), 'unknown');
});
