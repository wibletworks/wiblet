import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

async function exchange(messages: unknown[], configured = false) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../src/mcp/stdio.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...(configured ? { WIBLET_MCP_TEST_TRANSPORT: '1' } : {}) } });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => output += chunk);
  child.stdin.end(messages.map(message => JSON.stringify(message)).join('\n') + '\n');
  await new Promise<void>((resolve, reject) => { child.once('close', () => resolve()); child.once('error', reject); });
  return output.split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test('MCP stdio stays unconfigured whatever a test flag in its environment says', async () => {
  const replies = await exchange([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'core_entry_set_field_v1', arguments: { draftId: 'demo', field: 'title', value: 'Example', baseRevision: 0, operationId: 'op-1', actor: 'forged' } } },
  ], true);
  assert.deepEqual(replies[0].result, { isError: true, content: [{ type: 'text', text: 'authority-unavailable' }] });
});

test('MCP stdio lists and invokes the scalar tool with fail-closed authority', async () => {
  const replies = await exchange([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'core_entry_set_field_v1', arguments: { draftId: 'demo', field: 'title', value: 'Example', baseRevision: 0, operationId: 'op-1', actor: 'forged' } } },
  ]);
  assert.equal(replies[0].result.protocolVersion, '2025-03-26');
  assert.equal(replies[1].result.tools[0].name, 'core_entry_set_field_v1');
  assert.deepEqual(replies[2].result, { isError: true, content: [{ type: 'text', text: 'authority-unavailable' }] });
});

test('MCP stdio ends a message only at a newline, and answers a last one without it', async () => {
  // JSON allows these two line separators inside a string, and pasted text has them.
  const replies = await exchange([{ jsonrpc: '2.0', id: 'a\u2028b\u2029c', method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'ping' }]);
  assert.deepEqual(replies.map(r => r.id), ['a\u2028b\u2029c', 2]);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../src/mcp/stdio.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'ignore'] });
  let output = ''; child.stdout.setEncoding('utf8').on('data', chunk => output += chunk);
  child.stdin.end('{"jsonrpc":"2.0","id":1,"method":"ping"}\r\n{"jsonrpc":"2.0","id":2,"method":"ping"}');
  await new Promise(resolve => child.once('close', resolve));
  assert.deepEqual(output.trim().split('\n').map(line => JSON.parse(line).id), [1, 2]);
});
