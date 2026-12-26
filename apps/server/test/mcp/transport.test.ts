import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SetFieldRequest } from '../../src/mcp/handler.ts';
import { httpReadSchema, httpSetField, readToken } from '../../src/mcp/transport.ts';

// A made-up server on this computer. It proves what is sent and how answers are taken, not that access is checked.
const TOKEN = `wiblet_agent_${'Synthetic0'.repeat(4)}abc`;
const edit: SetFieldRequest = { draftId: 'tides', operationId: 'edit-85', baseRevision: 4, field: 'title', value: 'Low “water”' };
const got: { method: string; url: string; headers: IncomingMessage['headers']; body: string }[] = [];
let respond: (res: ServerResponse, req: IncomingMessage) => void;
const listen = async (on: RequestListener) => { const s = createServer(on); await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok)); return { s, port: (s.address() as AddressInfo).port }; };
const json = (value: unknown, status = 200) => (res: ServerResponse) => { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value)); };
const main = await listen(async (req, res) => {
  let body = ''; for await (const c of req.setEncoding('utf8')) body += c;
  got.push({ method: req.method!, url: req.url!, headers: req.headers, body }); respond(res, req);
});
const { port } = main;
after(() => { main.s.closeAllConnections(); main.s.close(); });
const dir = mkdtempSync(join(tmpdir(), 'wiblet-mcp-'));
const file = (name: string, text: string, mode = 0o600) => { const p = join(dir, name); writeFileSync(p, text, { mode }); chmodSync(p, mode); return p; };

test('it sends the five arguments and the token to the one address, and no more', async () => {
  got.length = 0; respond = json({ status: 'saved', revision: 5 });
  assert.deepEqual(await httpSetField({ port, token: TOKEN })({ ...edit, actor: 'forged' } as SetFieldRequest), { status: 'saved', revision: 5 });
  const [{ method, url, headers, body }] = got as [typeof got[0]];
  assert.deepEqual([method, url, headers.host], ['POST', '/api/agent/draft/set-field', `127.0.0.1:${port}`]);
  assert.equal(headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(headers['content-type'], 'application/json');
  for (const name of ['cookie', 'origin', 'sec-fetch-site']) assert.equal(headers[name], undefined, name);
  assert.deepEqual(JSON.parse(body), edit);
});

test('where the server’s own port has another number, it asks for the one people use', async () => {
  respond = json({ status: 'saved', revision: 5 }); got.length = 0;
  await httpSetField({ port, publicPort: 4999, token: TOKEN })(edit);
  assert.equal(got[0]!.headers.host, '127.0.0.1:4999');
});

test('it passes on each answer of the server, without anything else in it', async () => {
  const set = httpSetField({ port, token: TOKEN });
  for (const said of [{ status: 'saved', revision: 5 }, { status: 'denied' }, { status: 'stale' }, { status: 'mismatch' }, { status: 'missing' }, { status: 'invalid' }, { status: 'invalid', issues: { title: 'Too long' } }]) {
    respond = json({ ...said, extra: 'x' });
    assert.deepEqual(await set(edit), said);
  }
  respond = json({ error: 'invalid-proof' }, 401);
  assert.deepEqual(await set(edit), { status: 'invalid-proof' });
});

test('anything else is unknown, and a redirect is never followed', { timeout: 10_000 }, async () => {
  const set = httpSetField({ port, token: TOKEN, timeout: 300 });
  let followed = 0;
  const elsewhere = await listen((_req, res) => { followed++; json({ status: 'saved', revision: 9 })(res); });
  const cases: [string, (res: ServerResponse) => void][] = [
    ...[201, 204, 400, 403, 404, 413, 415, 429, 500, 503].map(status => [String(status), json({ status: 'saved', revision: 5 }, status)] as [string, (res: ServerResponse) => void]),
    ...[301, 302, 303, 307, 308].map(status => [String(status), (res: ServerResponse) => { res.writeHead(status, { location: `http://127.0.0.1:${elsewhere.port}/` }).end(); }] as [string, (res: ServerResponse) => void]),
    ...[null, [], 'saved', {}, { status: 'published' }, { status: 'unknown' }, { status: 'invalid-proof' }, { status: 'saved' }, { status: 'saved', revision: '5' }, { status: 'saved', revision: 0 }, { status: 'invalid', issues: 'x' }, { status: 'invalid', issues: { title: 7 } }, { status: 'invalid', issues: { title: TOKEN } }]
      .map(value => [JSON.stringify(value), json(value)] as [string, (res: ServerResponse) => void]),
    ['not JSON', res => { res.end('saved'); }], ['too much', json({ status: 'denied', extra: 'x'.repeat(200_000) })],
    ['cut off', res => { res.writeHead(200, { 'content-length': '500' }); res.write('{"status":'); setTimeout(() => res.destroy(), 20); }],
    ['101', res => { res.socket!.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n'); }],
    ['no answer', res => { res.destroy(); }], ['too slow', () => {}],
    ['never ends', res => { res.writeHead(200); const drip = setInterval(() => res.write(' '), 50); res.on('close', () => clearInterval(drip)); }],
  ];
  for (const [what, way] of cases) { respond = way; assert.deepEqual(await set(edit), { status: 'unknown' }, what); }
  assert.equal(followed, 0);
  await new Promise(done => elsewhere.s.close(done));
  assert.deepEqual(await httpSetField({ port: elsewhere.port, token: TOKEN })(edit), { status: 'unknown' }, 'nothing listening');
});

test('a token is read only from a private file of this account', () => {
  assert.equal(readToken(file('good', `${TOKEN}\n`)), TOKEN);
  assert.equal(readToken(file('read-only', TOKEN, 0o400)), TOKEN);
  symlinkSync(join(dir, 'good'), join(dir, 'link')); mkdirSync(join(dir, 'folder'), { mode: 0o700 });
  const bad = [file('group', TOKEN, 0o640), file('others', TOKEN, 0o604), file('empty', '\n'), file('two', `${TOKEN}\n${TOKEN}\n`), file('spaces', `a ${TOKEN}`), file('long', 'x'.repeat(5000)), join(dir, 'link'), join(dir, 'folder'), join(dir, 'absent')];
  for (const path of bad) assert.throws(() => readToken(path), (e: Error) => !e.message.includes(TOKEN), path);
});

/** Runs the real program. */
async function program(env: Record<string, string>, messages: object[]) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../src/mcp/stdio.ts', import.meta.url))], { stdio: 'pipe', env: { PATH: process.env.PATH, ...env } });
  let out = '', err = ''; child.stdout.setEncoding('utf8').on('data', c => { out += c; }); child.stderr.setEncoding('utf8').on('data', c => { err += c; });
  child.stdin.end(messages.map(m => JSON.stringify(m) + '\n').join(''));
  const code = await new Promise(ok => child.once('close', ok));
  return { code, out, err, replies: out.split('\n').filter(Boolean).map(l => JSON.parse(l)) };
}
const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'core_entry_set_field_v1', arguments: edit } });

test('the program repeats a call without a change, answers what it was asked before its input ended, and never shows the token', async () => {
  got.length = 0; let tries = 0;
  respond = (res, req) => {
    if (req.url === '/api/agent/tools') return json({ status: 'ok', tools: [] })(res);
    if (req.url !== '/api/agent/draft/set-field') return json({}, 404)(res);
    if (tries++ === 0) res.destroy();
    else json({ status: 'saved', revision: 5 })(res);
  };
  // A proxy setting must not send the token anywhere else.
  let proxied = 0; const proxy = await listen((_req, res) => { proxied++; res.end(); });
  const url = `http://127.0.0.1:${proxy.port}`;
  const ran = await program({ WIBLET_AGENT_PORT: String(port), WIBLET_AGENT_TOKEN_FILE: join(dir, 'good'), NODE_USE_ENV_PROXY: '1', HTTP_PROXY: url, http_proxy: url }, [{ jsonrpc: '2.0', id: 0, method: 'tools/list' }, call(1), call(2)]);
  proxy.s.close();
  assert.deepEqual([ran.code, ran.err, proxied], [0, '', 0]);
  assert.deepEqual(ran.replies.slice(1).map(r => r.result.structuredContent), [{ status: 'unknown', operationId: 'edit-85' }, { status: 'saved', revision: 5, operationId: 'edit-85' }]);
  assert.deepEqual(got.map(r => [r.method, r.url]), [
    ['POST', '/api/agent/tools'], ['POST', '/api/agent/draft/set-field'], ['POST', '/api/agent/draft/set-field'],
  ]);
  assert.deepEqual(JSON.parse(got[0]!.body), {});
  assert.equal(got[0]!.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(tries, 2);
  assert.deepEqual(JSON.parse(got[1]!.body), edit);
  assert.equal(got[1]!.body, got[2]!.body);
  assert.ok(!ran.out.includes(TOKEN));
});

test('without both settings, or with a wrong one, the program refuses and sends nothing', async () => {
  got.length = 0;
  const good = { WIBLET_AGENT_PORT: String(port), WIBLET_AGENT_TOKEN_FILE: join(dir, 'good') };
  const wrong: Record<string, string>[] = [{}, { WIBLET_AGENT_PORT: String(port) }, { WIBLET_AGENT_TOKEN_FILE: join(dir, 'good') }, { ...good, WIBLET_AGENT_TOKEN_FILE: join(dir, 'group') }, { ...good, WIBLET_AGENT_TOKEN_FILE: TOKEN },
    ...['0', '65536', 'x', '', `${port}@example.test`, `http://127.0.0.1:${port}`].map(p => ({ ...good, WIBLET_AGENT_PORT: p }))];
  for (const env of wrong) {
    const ran = await program(env, [call(1)]);
    assert.equal(ran.replies[0].result.content[0].text, 'authority-unavailable', JSON.stringify(env));
    assert.match(ran.err, /^Not connected: [^\n]+\n$/); assert.ok(!ran.err.includes(TOKEN));
  }
  assert.equal(got.length, 0);
});

test('it asks what a draft holds in the same way, and passes on only what belongs in the answer', { timeout: 10_000 }, async () => {
  const read = httpReadSchema({ port, token: TOKEN, timeout: 300 }), ask = () => read({ draftId: 'tides', site: 'forged' } as { draftId: string });
  const ok = { status: 'ok', collection: { id: 'exhibition', label: 'Exhibition' }, fields: [{ id: 'title', label: 'Title', type: 'text', help: 'One line.' }, { id: 'artist', label: 'Artist', type: 'choice', choices: [{ value: 'a', label: 'Iris' }] }, { id: 'closes', label: 'Closes', type: 'date', notBefore: 'opens' }, { id: 'letters', label: 'Letters', type: 'option', of: [{ value: 'book', label: 'Book letters' }] }] };
  got.length = 0; respond = json({ ...ok, extra: 1, collection: { ...ok.collection, revision: 9 }, fields: ok.fields.map(f => ({ ...f, shared: false })) });
  assert.deepEqual(await ask(), ok);
  assert.deepEqual([got[0]!.method, got[0]!.url, got[0]!.headers.authorization, JSON.parse(got[0]!.body)], ['POST', '/api/agent/schema', `Bearer ${TOKEN}`, { draftId: 'tides' }]);
  for (const [said, status, answer] of [[{ status: 'denied' }, 200, 'denied'], [{ status: 'invalid' }, 200, 'invalid'], [{}, 401, 'invalid-proof'], [ok, 503, 'unavailable'], [{ ...ok, fields: 'x' }, 200, 'unavailable'], [{ ...ok, collection: {} }, 200, 'unavailable'],
    [{ ...ok, fields: [{ id: 'title' }] }, 200, 'unavailable'], [{ ...ok, fields: [{ ...ok.fields[1], choices: [7] }] }, 200, 'unavailable'], [{ ...ok, fields: [{ ...ok.fields[3], of: ['book'] }] }, 200, 'unavailable'], [{ ...ok, fields: [{ ...ok.fields[2], notBefore: 7 }] }, 200, 'unavailable'], [{ ...ok, collection: { id: 'x', label: TOKEN } }, 200, 'unavailable']] as const) {
    respond = json(said, status); assert.deepEqual(await ask(), { status: answer }, JSON.stringify(said));
  }
});
