import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { holds, isBy, isPublic, send, sign, type Sent, type Way } from '../src/gate.ts';
import { addressOf, areConnections, digestOf, goesTo, isNeed, type Need } from '../../../internal/bridge/need.ts';
import type { Refusal } from '../../../internal/bridge/link.ts';
import { HOST, service, WAYS } from './service.ts';

// The one way out for a secret, against a made-up service on this computer. No database.
const s = await service(); after(() => s.stop());
const VALUE = 'made+up/key"0123\\456789', value = Buffer.from(VALUE);
const near = (address: string) => address === '127.0.0.1', names = async () => [{ address: '127.0.0.1', family: 4 }], way: Way = { ca: s.ca, near, names };
const call: NonNullable<Need['call']> = { as: { basic: 'someone' }, to: [`${s.origin}/v1/`, `${s.origin}/v2/only`] };
const go = (sent: Partial<Sent> = {}, more: Way = {}, as = call) => send(value, as, { method: 'GET', address: `${s.origin}/v1/any`, ...sent }, { ...way, ...more });
const refused = (word: string) => (e: Refusal) => { assert.equal(e.refused, word, e.message); assert.ok(!holds(Buffer.from(`${e.message} ${e.stack} ${JSON.stringify(e)}`), value)); return true; };

test('it is put in as a bearer token, a password or a header, and nowhere else', async () => {
  s.came.length = 0;
  for (const as of ['bearer', { basic: 'someone' }, { header: 'x-made-up-key' }] as const) await go({ method: 'POST', body: 'hello', headers: { 'content-type': 'text/plain', accept: 'text/html' } }, {}, { ...call, as });
  assert.deepEqual(s.came.map(c => c.headers.authorization ?? c.headers['x-made-up-key']), [`Bearer ${VALUE}`, `Basic ${Buffer.from(`someone:${VALUE}`).toString('base64')}`, VALUE]);
  for (const c of s.came) { assert.deepEqual([c.method, c.url, c.body, c.headers['content-type'], c.headers.accept, c.headers.host], ['POST', '/v1/any', 'hello', 'text/plain', 'text/html', `${HOST}:${s.port}`]); assert.ok(!c.url.includes('made')); }
  const got = await go({ method: 'DELETE', address: `${s.origin}/v2/only?of=1` });
  assert.deepEqual([got.status, got.body.toString(), got.headers['set-cookie'], got.echo], [200, '{"got":"","by":"DELETE"}', 'a=1, b=2', false]);
});

test('only an address that was allowed is asked', async () => {
  s.came.length = 0;
  for (const address of [`${s.origin}/v2/only/more`, `${s.origin}/v2/`, `${s.origin}/v1`, `${s.origin}/v10/`, `${s.origin}/V1/`, `http://${HOST}:${s.port}/v1/`, `https://${HOST}/v1/`, `https://other.example.test:${s.port}/v1/`, `https://${HOST}.example:${s.port}/v1/`,
    `https://a@${HOST}:${s.port}/v1/`, `https://${HOST}:${s.port}@other.example.test/v1/`, `${s.origin}/v1/../v3`, `${s.origin}/v1/%2e%2e/v3`, `${s.origin}/v1/..%2fv3`, `${s.origin}/v1/%2E%2E%5Cv3`, `${s.origin}/v1/%252e%252e%252fv3`, `${s.origin}/v1/..\\v3`, `${s.origin}/v1//other`, `${s.origin}/v1/#x`, `${s.origin}/v1/..;/v3`, `${s.origin}/v1/.;a=b/v3`, `${s.origin}/v1/%2e.;/v3`, `${s.origin}/v1/..%3b/v3`, `${s.origin}/v1/%ef%bc%8e%ef%bc%8e/v3`, `${s.origin}/v1/a%ef%bc%8fb`, `${s.origin}/v1/%c0%ae%c0%ae/v3`, `${s.origin}/v1/%00/x`, `${s.origin}/v1/x%0a`, `${s.origin}/v1/%zz`, `${s.origin}/v1/%`, `${s.origin}/v1/%2500`, `${s.origin}/v1/%25ef%25bc%258e%2e;`, ` ${s.origin}/v1/`, `${s.origin}/v1/\n`, '//x', '', 7 as unknown as string])
    await assert.rejects(go({ address }), refused('address'), String(address));
  assert.equal(s.came.length, 0, 'nothing went out');
  assert.equal(addressOf(`${s.origin}/v1/a/../b`)!.pathname, '/v1/b'); for (const fine of ['/v1/a;b=c/d', '/v1/100%25', '/v1/caf%C3%A9', '/v1/é', '/v1/v1.2/...', '/v1/a%20b']) assert.ok(addressOf(s.origin + fine), fine); assert.ok(goesTo(new URL(`${s.origin}/v1/b`), call.to));
});

test('a path still changing at the decoding limit is refused locally', () => {
  let part = '．．';
  for (let n = 0; n < 6; n++) part = encodeURIComponent(part);
  assert.equal(addressOf(`https://example.test/allow/${part}/other`), null);
});

test('what it carries beside can’t change where it goes or how it is read', async () => {
  for (const sent of [{ method: 'TRACE' }, { method: 'CONNECT' }, { method: 'get' }, { method: 'GET', body: 'x' }, { method: 'POST', body: 'x'.repeat(1_000_001) }, ...['host', 'Host', 'authorization', 'content-length', 'transfer-encoding', 'connection', 'accept-encoding', 'proxy-authorization', 'cookie', 'expect', 'x y'].map(name => ({ headers: { [name]: '1' } })), { headers: { 'x-a': 'a\r\nx-b: c' } }])
    await assert.rejects(go(sent), refused('request'), JSON.stringify(sent).slice(0, 60));
  await assert.rejects(go({ headers: { 'x-made-up-key': '1' } }, {}, { ...call, as: { header: 'x-made-up-key' } }), refused('request'));
});

test('it doesn’t go along to where an answer leads', async () => {
  s.came.length = 0; const got = await go({ address: `${s.origin}/v1/away` });
  assert.deepEqual([got.status, got.headers.location, s.came.length], [302, `https://elsewhere.example.test:${s.port}/v1/me`, 1]);
});

test('a name that leads to this computer or a private network is refused, and one is looked up once', async () => {
  s.came.length = 0;
  await assert.rejects(go({}, { near: () => false }), refused('near'));
  const at = (...all: string[]) => ({ names: async () => all.map(address => ({ address, family: address.includes(':') ? 6 : 4 })) });
  for (const address of ['10.0.0.1', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1', 'fe80::1%eth0', 'fd00::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:a00:1::', '2001:db8::1', 'ff02::1', 'x']) { assert.ok(!isPublic(address), address); await assert.rejects(go({}, at(address)), refused('near'), address); }
  for (const address of ['1.1.1.1', '172.32.0.1', '192.0.1.1', '2606:4700:4700::1111', '2a00:1450::1']) assert.ok(isPublic(address), address);
  await assert.rejects(go({}, at('127.0.0.1', '10.0.0.1')), refused('near'), 'one good one doesn’t make up for another');
  await assert.rejects(go({}, at()), refused('away')); await assert.rejects(go({}, { names: async () => { throw new Error(VALUE); } }), refused('away'));
  // An address written as one, in each of the ways a browser takes.
  for (const host of ['10.1.2.3', '2130706433', '0x7f.1', '[::1]', '[::ffff:127.0.0.1]']) { const address = `https://${host}/v1/`; await assert.rejects(send(value, { as: 'bearer', to: [new URL(address).href] }, { method: 'GET', address }, { ca: s.ca }), refused('near'), host); }
  assert.equal(s.came.length, 0);
  let asked = 0; await go({}, { names: async () => { asked++; return asked === 1 ? names() : [{ address: '10.0.0.1', family: 4 }]; } }); assert.equal(asked, 1);
});

test('a service that can’t prove its name, answers too late or too long, or breaks off', async () => {
  s.came.length = 0; const { ca: _, ...unknown } = way;
  await assert.rejects(send(value, call, { method: 'GET', address: `${s.origin}/v1/` }, unknown), refused('away'));
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; try { await assert.rejects(send(value, call, { method: 'GET', address: `${s.origin}/v1/` }, unknown), refused('away')); } finally { delete process.env.NODE_TLS_REJECT_UNAUTHORIZED; }
  await assert.rejects(send(value, { as: 'bearer', to: [`https://other.example.test:${s.port}/`] }, { method: 'GET', address: `https://other.example.test:${s.port}/` }, way), refused('away'), 'a certificate for another name');
  assert.equal(s.came.length, 0, 'it never got that far');
  const began = performance.now();
  await assert.rejects(go({ address: `${s.origin}/v1/never` }, { wait: 200 }), refused('late')); await assert.rejects(go({}, { wait: 200, names: () => new Promise(() => {}) }), refused('late')); assert.ok(performance.now() - began < 2000);
  await assert.rejects(go({ address: `${s.origin}/v1/long` }), refused('long')); await assert.rejects(go({ address: `${s.origin}/v1/broken` }), refused('away'));
  await assert.rejects(go({ address: `${s.origin}/v1/squeezed` }), refused('squeezed'));
  await assert.rejects(send(value, { as: 'bearer', to: ['https://127.0.0.1:1/'] }, { method: 'GET', address: 'https://127.0.0.1:1/' }, way), (e: Error) => /ECONNREFUSED/.test(e.message) && refused('away')(e as Refusal));
});

test('a value that can’t be sent and a network that isn’t there are answers, and stop nothing', async () => {
  // Node looks at a header only when it sends it, and tells of a road that isn’t there before anyone could listen.
  s.came.length = 0; const broke: unknown[] = [], note = (e: unknown) => broke.push(e); process.on('uncaughtException', note);
  try {
    for (const as of ['bearer', { header: 'x-made-up-key' }] as const) await assert.rejects(send(Buffer.from('ключ-made-up-0123'), { ...call, as }, { method: 'GET', address: `${s.origin}/v1/x` }, { ...way, wait: 200 }), (e: Refusal) => e.refused === 'value' && !e.message.includes('ключ'));
    // Linux refuses these at once, whatever network there is, and nothing goes out.
    for (const address of ['255.255.255.255', '224.0.0.1']) await assert.rejects(go({}, { near: () => true, names: async () => [{ address, family: 4 }], wait: 300 }), refused('away'), address);
    await new Promise(ok => setTimeout(ok, 500)); assert.deepEqual([broke, s.came.length], [[], 0]);
  } finally { process.off('uncaughtException', note); }
});

test('if one of a name’s addresses isn’t there, the next is asked, and only one of them gets it', async () => {
  s.came.length = 0; const all = (...of: string[]) => ({ near: () => true, names: async () => of.map(address => ({ address, family: address.includes(':') ? 6 : 4 })) });
  for (const none of ['255.255.255.255', '127.0.0.9']) assert.equal((await go({ method: 'POST', body: 'once' }, all(none, '127.0.0.1'))).status, 200, none); assert.equal(s.came.length, 2);
});

test('an answer’s headers are told as they came, also by an odd name', async () => {
  const { headers } = await go({ address: `${s.origin}/v1/odd-heads` }); assert.equal(headers.constructor as unknown, 'one'); assert.equal(Object.getOwnPropertyDescriptor(headers, '__proto__')?.value, 'two'); assert.equal(Object.getPrototypeOf(headers), Object.prototype);
});

test('the value is found in an answer however it is written', async () => {
  for (const v of [VALUE, 'plainkey', 'sk_test_0123456789abcdef', 'p äss-wörd ✓ 12', 'ends with ===']) for (const [how, write] of Object.entries(WAYS)) assert.ok(holds(Buffer.from(write(v), how.startsWith('utf-16') ? 'latin1' : 'utf8'), Buffer.from(v)), `${how}: ${v}`);
  for (const other of ['', 'made up', VALUE.slice(1), VALUE.slice(0, -1), Buffer.from(VALUE.slice(2)).toString('base64'), '%', '%4', '\\', '\\u12', 'x'.repeat(100_000), '&#', '&#99999999999;', '&#xffffffff;', '\\ud800', '\\x']) assert.ok(!holds(Buffer.from(other), value), other.slice(0, 30));
  const bearer = { ...call, as: 'bearer' as const };
  for (const how of Object.keys(WAYS)) assert.equal((await go({ address: `${s.origin}/v1/echo?how=${encodeURIComponent(how)}` }, {}, bearer)).echo, true, how);
  for (const at of ['echo-head', 'echo-word']) assert.equal((await go({ address: `${s.origin}/v1/${at}` }, {}, bearer)).echo, true, at);
  assert.equal((await go({ address: `${s.origin}/v1/echo?how=plain` })).echo, true, 'a password that comes back as it was sent, with its user');
  for (const at of ['squeezed-quietly', 'squeezed-on-the-way']) await assert.rejects(go({ address: `${s.origin}/v1/${at}` }), refused('squeezed'), at);
  assert.equal((await go({ address: `${s.origin}/v1/long-run` })).body.length, 996_000);
  for (const long of ['%41\\u0041', '\\u0041', '%2541&amp;', Buffer.from('%41'.repeat(1000)).toString('base64'), 'a', '1,']) { const began = performance.now(); assert.ok(!holds(Buffer.from(long.repeat(990_000 / long.length)), value)); assert.ok(performance.now() - began < 1500, `the longest answer takes no time that anyone notices: ${long.slice(0, 20)}, ${performance.now() - began} ms`); }
});

test('a signature is made and checked, and two values can count at once', () => {
  const [a, b] = [Buffer.from('made-up-one'), Buffer.from('made-up-two')] as [Buffer, Buffer];
  for (const hash of ['sha256', 'sha512'] as const) for (const as of ['hex', 'base64'] as const) {
    const signed = sign(a, { hash, as }, 'words'); assert.equal(signed, createHmac(hash, a).update('words').digest(as));
    assert.deepEqual([isBy([a], { hash, as }, 'words', signed), isBy([b, a], { hash, as }, 'words', signed), isBy([b], { hash, as }, 'words', signed), isBy([a], { hash, as }, 'word', signed)], [true, true, false, false]);
  }
  // Exactly the signature, or none: nothing after it, before it or in it.
  for (const as of ['hex', 'base64'] as const) { const signed = sign(a, { hash: 'sha256', as }, 'words'); for (const bad of [`${signed}zz`, `${signed} `, ` ${signed}`, `${signed.slice(0, 10)}!!${signed.slice(10)}`, `${signed}00`, signed.slice(0, -1)]) assert.equal(isBy([a], { hash: 'sha256', as }, 'words', bad), false, bad); }
  assert.equal(isBy([a], { hash: 'sha256', as: 'hex' }, 'words', sign(a, { hash: 'sha256', as: 'hex' }, 'words').toUpperCase()), true);
  for (const bad of [undefined, null, '', 7, {}, 'zz', 'x'.repeat(1000)]) assert.equal(isBy([a], { hash: 'sha256', as: 'hex' }, 'words', bad), false);
});

test('what is asked for has to be whole, and another use is another question', () => {
  const need: Need = { plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', optional: true, test: 'test_', call: { as: 'bearer', to: ['https://mail.example.test/v1/'], try: 'https://mail.example.test/v1/me?a=b' }, signs: { hash: 'sha256', as: 'hex' } };
  assert.ok(isNeed(need));
  const { call: c, signs, ...none } = need;
  for (const [n, bad] of [null, [], {}, none, { ...need, more: 1 }, { ...need, plugin: 'Mail' }, { ...need, name: 'a_b' }, { ...need, title: '' }, { ...need, for: 'a\nb' }, { ...need, optional: false }, { ...need, signs: { hash: 'md5', as: 'hex' } },
    ...[[], ['http://mail.example.test/'], ['https://mail.example.test'], ['https://*.example.test/'], ['https://mail.example.test/?a=b'], ['https://a:b@mail.example.test/'], 'https://mail.example.test/'].map(to => ({ ...need, call: { as: 'bearer', to } })),
    { ...need, call: { ...c, try: 'https://other.example.test/' } }, ...['basic', { basic: 'a:b' }, { header: 'host' }, { header: 'Authorization' }, { header: 'cookie' }, { header: 'a', basic: 'b' }].map(as => ({ ...need, call: { ...c, as } }))].entries()) assert.ok(!isNeed(bad), `${n}: ${JSON.stringify(bad)}`);
  assert.equal(digestOf(need), digestOf({ ...need, title: 'Key', for: 'sending letters', of: 'Post' }), 'other words are no other use');
  for (const other of [{ call: { ...c!, to: [...c!.to, 'https://mail.example.test/v2/'] } }, { call: { ...c!, as: { header: 'x-key' } } }, { checks: signs! }, { name: 'other' }, { plugin: 'post' }]) assert.notEqual(digestOf(need), digestOf({ ...need, ...other }));
  assert.ok(areConnections({}) && areConnections({ mail: { as: 'separate', needs: { key: digestOf(need) } } }));
  for (const bad of [null, [], { mail: { as: 'off', needs: {} } }, { mail: { as: 'same', needs: { key: digestOf(need) } } }, { mail: { as: 'same' } }, { mail: { as: 'same', needs: { key: 'x' } } }, { Mail: { as: 'same', needs: {} } }]) assert.ok(!areConnections(bad), JSON.stringify(bad));
});
