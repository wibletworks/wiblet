import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { test } from 'node:test';
import { presenter } from './browser.mjs';
import { reserver } from './listener.mjs';

const origin = 'https://management.example', issuer = origin + '/api/auth';
const address = url => issuer + '/oauth2/authorize?' + new URLSearchParams({ state: 'expected', redirect_uri: url,
  resource: origin + '/mcp', code_challenge_method: 'S256' });
const answer = over => '/callback?' + new URLSearchParams({ code: 'one', state: 'expected', iss: issuer, ...over });

function get(host, port, path, options = {}) {
  return new Promise((resolve, reject) => request({ host, port, path, agent: false, ...options,
    headers: { host: (host === '::1' ? '[::1]' : host) + ':' + port, ...options.headers } }, response => {
    let text = '';
    response.on('data', part => { text += part; }).on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
  }).on('error', reject).end());
}
// Some containers have no IPv6 at all. CI sets WIBLET_CONNECT_STORE and may not skip these.
const six = Object.values(networkInterfaces()).flat().some(i => i.address === '::1') || Boolean(process.env.WIBLET_CONNECT_STORE);
const skip = !six && 'no ::1 on this computer';
const refusedPort = (host, port) => assert.rejects(get(host, port, '/'), { code: 'ECONNREFUSED' });

for (const [name, host] of [['localhost', '127.0.0.1'], ['localhost', '::1'], ['127.0.0.1', '127.0.0.1'], ['[::1]', '::1']]) {
  test('takes one exact answer for ' + name + ' over ' + host, { skip: host === '::1' && skip }, async () => {
    const held = await reserver({ origin, async present(url, { port }) {
      const own = { headers: { host: name + ':' + port } };
      for (const path of ['/', '/favicon.ico', answer({ state: 'other' }), answer({ iss: 'https://other.example' }), answer({ extra: '1' }),
        '/callback?error=access_denied&state=other&iss=' + encodeURIComponent(issuer)]) {
        const bad = await get(host, port, path, own);
        assert.equal(bad.status, 400);
        assert.doesNotMatch(bad.text, /other|extra/);
      }
      assert.equal((await get(host, port, answer(), { headers: { host: 'attacker.example:' + port } })).status, 400);
      assert.equal((await get(host, port, answer(), { ...own, method: 'POST' })).status, 400);
      const good = await get(host, port, answer(), own);
      assert.equal(good.status, 200);
      assert.equal(good.headers['cache-control'], 'no-store');
      assert.doesNotMatch(good.text, /expected|one/);
    } })('http://' + name + '/callback');
    assert.equal(held.url, 'http://' + name + ':' + held.port + '/callback');
    assert.equal(await held.authorize(address(held.url)), 'http://' + name + ':' + held.port + answer());
    await refusedPort(host, held.port);
    await assert.rejects(held.authorize(address(held.url)));
    await held.close();
  });
}

test('a refusal, Ctrl+C and the time limit give no code and free the port', async () => {
  const no = await reserver({ origin, present: (_, { port }) => get('127.0.0.1', port,
    '/callback?' + new URLSearchParams({ error: 'access_denied', state: 'expected', iss: issuer })) })('http://127.0.0.1/callback');
  assert.equal(await no.authorize(address(no.url)), null);
  const wrong = await reserver({ origin, present: (_, { port }) => get('127.0.0.1', port,
    '/callback?' + new URLSearchParams({ error: 'invalid_scope', state: 'expected', iss: issuer })) })('http://127.0.0.1/callback');
  await assert.rejects(wrong.authorize(address(wrong.url)), /refused/);
  const stop = new AbortController();
  const cut = await reserver({ origin, signal: stop.signal, present: () => stop.abort() })('http://127.0.0.1/callback');
  assert.equal(await cut.authorize(address(cut.url)), null);
  const late = await reserver({ origin, timeout: 20, present() {} })('http://127.0.0.1/callback');
  await assert.rejects(late.authorize(address(late.url)));
  const broken = await reserver({ origin, present() { throw Error('no'); } })('http://127.0.0.1/callback');
  await assert.rejects(broken.authorize(address(broken.url)));
  const unused = await reserver({ origin, present() {} })('http://127.0.0.1/callback');
  await unused.close();
  for (const { port } of [no, wrong, cut, late, broken, unused]) await refusedPort('127.0.0.1', port);
  await assert.rejects(reserver({ origin, present() {} })('http://192.0.2.1/callback'));
});

test('nothing else can wait on the other localhost address', { skip }, async () => {
  const held = await reserver({ origin, present() {} })('http://localhost/callback');
  for (const host of ['127.0.0.1', '::1'])
    await assert.rejects(new Promise((resolve, reject) => createServer().on('error', reject).listen(held.port, host, resolve)), { code: 'EADDRINUSE' });
  await held.close();
});

test('the address goes to the system browser, or to the terminal for a remote computer', async () => {
  const lines = [], calls = [];
  const start = (...args) => { calls.push(args); return { on() {}, unref() {} }; };
  const shared = { say: line => lines.push(line), start, registered: 'http://127.0.0.1/callback' };
  const url = address('http://127.0.0.1:50000/callback');
  presenter({ ...shared, open: true, platform: 'darwin' })(url, { port: 50000 });
  presenter({ ...shared, open: true, platform: 'linux' })(url, { port: 50000 });
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['/usr/bin/open', [url]], ['/usr/bin/xdg-open', [url]]]);
  lines.length = 0;
  presenter({ ...shared, open: false })(url, { port: 50000 });
  assert.equal(calls.length, 2);
  assert.match(lines.join('\n'), /ssh -L 50000:127\.0\.0\.1:50000 /);
  assert.ok(lines.join('\n').includes(url));
  assert.throws(() => presenter({ ...shared, open: true })('file:///etc/passwd', { port: 1 }));
  const failed = presenter({ ...shared, open: true, platform: 'linux', start: () => ({ unref() {}, on: (_, f) => f() }) });
  failed(url, { port: 50000 });
  assert.match(lines.at(-1), /Couldn’t open/);
});
