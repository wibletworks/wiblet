import assert from 'node:assert/strict';
import { boundary, preflight } from './supervised.mjs';
preflight();
const origin = 'https://127.0.0.1:54321';
const noop = () => {};
let calls = 0;
const relay = boundary(origin, async req => {
  calls++;
  assert.equal(req.redirect, 'manual');
  assert.equal(req.credentials, 'omit');
  assert.equal(req.headers.has('authorization'), false);
  return new Response(null, { status: 204 });
}, noop);
for (const bad of ['https://localhost:54321', 'https://127.0.0.1:443', 'https://[::1]:54321',
  'https://user@127.0.0.1:54321', 'http://127.0.0.1:54321', origin + '/', origin + '\n']) {
  assert.throws(() => boundary(bad, noop, noop));
  await assert.rejects(relay(bad + '/mcp/login', 'GET'));
}
for (const path of ['/mcp', '/api/source', '/api/auth/oauth2/token', '/mcp/login#fragment']) {
  await assert.rejects(relay(origin + path, 'GET'));
}
await assert.rejects(relay('https://127.0.0.1:54322/mcp/login', 'GET'));
await assert.rejects(relay(origin + '/api/auth/oauth2/consent', 'POST',
  JSON.stringify({ accept: true, grantId: 'other' }), 'expected', true));
assert.equal(calls, 0);
await relay(origin + '/mcp/login', 'GET');
assert.equal(calls, 1);
await assert.rejects(boundary(origin, async () => Response.redirect('https://other.example'), noop)(
  origin + '/mcp/login', 'GET'));
console.log('Verified pinned browser inventory, deny-network profile compilation and synthetic relay scope only');
