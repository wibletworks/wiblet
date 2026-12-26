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
