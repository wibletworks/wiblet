import { test } from 'node:test';
import { exerciseClient } from './oauth-client.ts';

test('Official MCP client performs OAuth and scoped calls in both protocol generations', async () => {
  await exerciseClient('https://management.example', local => local);
});
