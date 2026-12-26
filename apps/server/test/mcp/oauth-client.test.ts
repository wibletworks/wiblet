import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exerciseClient } from './oauth-client.ts';

test('Official MCP client performs OAuth and scoped calls in both protocol generations', async () => {
  await exerciseClient('https://management.example', local => local);
});

test('Official client uses allowlisted CIMD instead of dynamic registration', async () => {
  await exerciseClient('https://management.example', local => local, 'document');
});

test('A pre-registered public client uses its existing resource link', async () => {
  await exerciseClient('https://management.example', local => local, 'existing');
});

test('Loopback management origin with an independent client callback, entirely in memory', async () => {
  const origin = 'https://127.0.0.1:47813';
  for (const mode of ['existing', 'document', 'dynamic'] as const) {
    const stages: string[] = [];
    await exerciseClient(origin, local => async request => {
      assert.ok(new URL(request.url).origin === origin);
      // Reconstruct Fetch bodies and headers like the HTTPS adapter, without opening a socket.
      const headers = new Headers(request.headers);
      headers.set('host', new URL(origin).host);
      const body = Buffer.from(await request.arrayBuffer());
      if (body.length) headers.set('content-length', String(body.length));
      const response = await local(new Request(request.url, { method: request.method, headers,
        ...(body.length ? { body } : {}) }));
      const bytes = Buffer.from(await response.arrayBuffer());
      return new Response(bytes.length ? bytes : null,
        { status: response.status, headers: Object.fromEntries(response.headers) });
    }, mode, stage => stages.push(stage));
    assert.deepEqual(stages, ['setup', 'challenge', 'registration', 'sign-in', 'authorization', 'consent', 'exchange',
      '2025-11-25 negotiate', '2025-11-25 list', '2025-11-25 call',
      '2026-07-28 negotiate', '2026-07-28 list', '2026-07-28 call', 'refresh', 'demotion', 'passed']);
  }
});

test('A failed registration stops at a fixed milestone without reporting provider data', async () => {
  const stages: string[] = [];
  await assert.rejects(exerciseClient('https://management.example', local => async request => {
    if (new URL(request.url).pathname === '/api/auth/oauth2/register')
      return Response.json({ error: 'invalid_client_metadata', error_description: 'synthetic detail' }, { status: 400 });
    return local(request);
  }, 'dynamic', stage => stages.push(stage)));
  assert.deepEqual(stages, ['setup', 'challenge', 'registration']);
});

test('Official client selects a native port for each registered literal host in both revisions', async () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const port = 49152 + crypto.getRandomValues(new Uint16Array(1))[0]! % 16384;
    for (const mode of ['existing', 'dynamic', 'document'] as const)
      await exerciseClient('https://management.example', local => local, mode, undefined, {
        registered: `http://${host}/callback`, selected: `http://${host}:${port}/callback`,
      });
  }
});
