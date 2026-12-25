import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  assert.ok(replies[1].result.tools.some((t: any) => t.name === 'core_entry_set_field_v1'));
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

/** What it printed and how it ended. */
async function run(command: string, args: string[], input: string, env: object = {}) {
  const child = spawn(command, args, { stdio: 'pipe', env: { ...process.env, ...env } }), said = { out: '', err: '', code: null as number | null, signal: null as string | null };
  child.stdout.on('data', d => { said.out += d; }); child.stderr.on('data', d => { said.err += d; });
  child.stdin.on('error', () => {}).end(input);
  await new Promise<void>(ok => child.once('close', (code, signal) => { Object.assign(said, { code, signal }); ok(); }));
  return said;
}
const stdio = fileURLToPath(new URL('../../src/mcp/stdio.ts', import.meta.url)), ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}\n';
const call = '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"core_schema_read_v1","arguments":{"draftId":"x"}}}\n';

test('in the container the first line is the token, which is never answered or repeated', async () => {
  const good = await run(process.execPath, [stdio, '-'], `wiblet_agent_made-up\n${ping}`, { PORT: '4400' });
  assert.deepEqual([JSON.parse(good.out), good.err], [{ jsonrpc: '2.0', id: 1, result: {} }, '']);
  for (const [first, PORT, says] of [['two words', '4400', 'the token must be one line'], ['wiblet_agent_made-up', 'x', 'PORT must be a port number']] as const) {
    const bad = await run(process.execPath, [stdio, '-'], `${first}\n${call}`, { PORT });
    assert.equal(bad.err, `Not connected: ${says}\n`); assert.match(bad.out, /authority-unavailable/); assert.ok(!(bad.out + bad.err).includes(first));
  }
});

test('the script for Docker passes the token as input only, wants a private file, and ends when the container does', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-agent-')), script = fileURLToPath(new URL('../../docker/agent.sh', import.meta.url)), token = 'wiblet_agent_made-up';
  t.after(() => rmSync(dir, { recursive: true }));
  const file = (name: string, text: string, mode: number) => { const at = join(dir, name); writeFileSync(at, text); chmodSync(at, mode); return at; };
  // A docker that says how it was called and what it was given. container.rehearsal.ts has the real one.
  file('docker', '#!/bin/sh\necho "$@"; env; echo "--"; if [ -n "$GONE" ]; then exit 1; fi; exec cat\n', 0o755);
  const mine = (path: string, more: object = {}, ...how: string[]) => run('sh', [...how, script], ping, { PATH: `${dir}:${process.env.PATH}`, HOME: dir, token: 'theirs', ...(path ? { WIBLET_AGENT_TOKEN_FILE: path } : {}), ...more });
  for (const text of [`${token}\n`, token]) {
    file('wiblet-agent-token', text, 0o600);
    const { out, err, code } = await mine(''), [before, after] = out.split('--\n') as [string, string];
    assert.deepEqual([after, err, code], [`${token}\n${ping}`, '', 0]);
    assert.ok(!before.includes(token), 'neither in an argument nor in an environment variable, even where the client’s own has that name');
    assert.match(before, /^compose -f \/.*\/compose\.yaml exec -T wiblet node apps\/server\/src\/mcp\/stdio\.ts -\n/);
  }
  // Someone looking for a fault may ask the shell to export or to print everything.
  const all = await mine('', {}, '-ax'), [seen] = all.out.split('--\n'); assert.equal(all.code, 0); assert.ok(!(seen! + all.err).includes(token));
  symlinkSync(join(dir, 'wiblet-agent-token'), join(dir, 'link'));
  for (const [path, says] of [[file('open', token, 0o644), /chmod 600/], [file('group', token, 0o640), /chmod 600/], [join(dir, 'link'), /plain file/], [join(dir, 'nowhere'), /plain file/], [file('empty', '', 0o600), /empty/]] as const) {
    const { out, err, code } = await mine(path);
    assert.match(err, /^Not connected: /); assert.match(err, says); assert.deepEqual([out, code], ['', 1]); assert.ok(!err.includes(token));
  }
  // The client still has its end open, as a real one does, and has to hear of it.
  const child = spawn('sh', [script], { stdio: ['pipe', 'ignore', 'pipe'], env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, GONE: '1' } });
  let err = ''; child.stderr.on('data', d => { err += d; });
  await new Promise<void>((ok, no) => { child.once('exit', () => ok()); setTimeout(() => no(new Error('it goes on without a container')), 5000).unref(); });
  child.stdin.destroy(); assert.match(err, /container isn’t running/);
});
