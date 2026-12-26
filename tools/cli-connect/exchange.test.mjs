import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { test } from 'node:test';
import { exchanger } from './exchange.mjs';
import { certificates, scratch } from './fixtures.mjs';

test('one origin, checked certificates and bounded answers', async t => {
  const tls = certificates(scratch(t)), seen = [];
  const server = createServer(tls, async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    seen.push({ url: req.url, body, headers: req.headers });
    if (req.url === '/hang') return;
    if (req.url === '/large') return res.end(Buffer.alloc(2000));
    if (req.url === '/zip') return res.writeHead(200, { 'content-encoding': 'gzip' }).end('x');
    if (req.url === '/cut') { res.writeHead(200, { 'content-length': '10' }); res.write('x'); return res.destroy(); }
    if (req.url === '/move') return res.writeHead(302, { location: 'https://other.example/' }).end();
    if (req.url === '/switch') return res.socket.end('HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: x\r\n\r\n');
    if (req.url === '/none') return res.writeHead(204).end();
    res.writeHead(200, { 'set-cookie': 'a=b', 'content-type': 'text/plain' }).end('ok');
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'https://localhost:' + server.address().port;
  const send = exchanger(origin, { ca: tls.ca, limit: 1000, timeout: 1000 });
  const names = ['HTTPS_PROXY', 'https_proxy', 'NODE_USE_ENV_PROXY', 'NODE_TLS_REJECT_UNAUTHORIZED'], before = names.map(n => process.env[n]);
  names.forEach((n, i) => { process.env[n] = ['http://127.0.0.1:1', 'http://127.0.0.1:1', '1', '0'][i]; });
  t.after(() => names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; }));

  const ok = await send(new Request(origin + '/a?b=c', { method: 'POST', body: 'hello', headers: { authorization: 'Bearer x' } }));
  assert.equal(await ok.text(), 'ok');
  assert.equal(ok.headers.has('set-cookie'), false);
  assert.deepEqual([seen[0].url, seen[0].body, seen[0].headers.authorization], ['/a?b=c', 'hello', 'Bearer x']);
  assert.equal((await send(new Request(origin + '/none'))).status, 204);
  const moved = await send(new Request(origin + '/move'));
  assert.equal(moved.status, 302);
  assert.equal(seen.at(-1).url, '/move');
  for (const path of ['/large', '/zip', '/cut', '/switch', '/hang']) await assert.rejects(send(new Request(origin + path)), path);

  const count = seen.length;
  await assert.rejects(exchanger(origin)(new Request(origin + '/untrusted')), /certificate/);
  const other = 'https://127.0.0.1:' + server.address().port;
  await assert.rejects(exchanger(other, { ca: tls.ca })(new Request(other + '/wrong-name')), /IP|altnames/);
  await assert.rejects(send(new Request('https://other.example/')), /Refused/);
  await assert.rejects(send(new Request('http://localhost/')), /Refused/);
  const stop = AbortSignal.abort();
  await assert.rejects(exchanger(origin, { ca: tls.ca, signal: stop })(new Request(origin + '/stopped')));
  assert.equal(seen.length, count);
  for (const bad of ['http://localhost', origin + '/', origin + '/path']) assert.throws(() => exchanger(bad));
});
