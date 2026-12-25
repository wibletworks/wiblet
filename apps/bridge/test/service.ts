// A made-up service at https://service.example.test, on this computer alone. It stands in for a real one: it knows one key, and does what the address says.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const HOST = 'service.example.test';
/** Every way to write a value that an answer is looked through for. */
export const WAYS: { [how: string]: (value: string) => string } = {
  plain: v => `Hello ${v}!`, loud: v => v.toUpperCase(),
  base64: v => Buffer.from(v).toString('base64'), base64url: v => Buffer.from(v).toString('base64url'),
  'inside base64': v => Buffer.from(`user:${v}`).toString('base64'), 'later in base64': v => Buffer.from(`{"a":"${v}", and more}`).toString('base64'),
  'base64 in lines': v => Buffer.from(`${'x'.repeat(50)}${v}`).toString('base64').replace(/.{19}/g, '$&\r\n'),
  hex: v => Buffer.from(v).toString('hex'), 'loud hex': v => Buffer.from(v).toString('hex').toUpperCase(),
  percent: v => encodeURIComponent(v), 'all percent': v => [...Buffer.from(v)].map(b => `%${b.toString(16)}`).join(''),
  json: v => JSON.stringify({ said: `"${v}"` }), 'json in numbers': v => `{"said":"${[...v].map(c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}"}`, 'json with slashes': v => JSON.stringify(v).replaceAll('/', '\\/'),
  'base64 in percent': v => encodeURIComponent(Buffer.from(v).toString('base64')), 'percent in json': v => JSON.stringify([...Buffer.from(v)].map(b => `%${b.toString(16)}`).join('')).replaceAll('%', '\\u0025'),
  'base64 twice': v => Buffer.from(Buffer.from(v).toString('base64')).toString('base64'), 'base64 of hex': v => Buffer.from(Buffer.from(v).toString('hex')).toString('base64'), 'hex in an address in base64': v => `/a/b/${Buffer.from(`{"x":"${Buffer.from(v).toString('hex')}"}`).toString('base64url')}`,
  'json in base64': v => Buffer.from(JSON.stringify({ said: `"${v}"` })).toString('base64'), 'percent in base64': v => Buffer.from(`a=1&b=${encodeURIComponent(v)}`).toString('base64'),
  html: v => v.replace(/[&<>"'+/ ]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? `&#${c.charCodeAt(0)};`), 'html in numbers': v => [...v].map(c => `&#x${c.codePointAt(0)!.toString(16)};`).join(''), 'html twice': v => v.replace(/["'+/]/g, c => `&amp;#${c.charCodeAt(0)};`),
  'percent twice': v => encodeURIComponent(encodeURIComponent(v)), 'a form': v => new URLSearchParams({ said: v }).toString(), 'json in json': v => JSON.stringify(JSON.stringify({ said: v })), 'json in json in json': v => JSON.stringify(JSON.stringify(JSON.stringify({ said: v })).replaceAll('/', '\\u002f')),
  'hex with colons': v => Buffer.from(v).toString('hex').replace(/..(?=.)/g, '$&:'), 'hex with spaces': v => Buffer.from(v).toString('hex').replace(/..(?=.)/g, '$& '), 'hex behind x': v => [...Buffer.from(v)].map(b => `\\x${b.toString(16).padStart(2, '0')}`).join(''), 'hex behind 0x': v => [...Buffer.from(v)].map(b => `0x${b.toString(16)}`).join(', '),
  'as Node writes bytes': v => JSON.stringify(Buffer.from(v)), 'utf-16': v => Buffer.from(v, 'utf16le').toString('latin1'), 'utf-16, the other way': v => Buffer.from(v, 'utf16le').swap16().toString('latin1'),
};

export async function service() {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-service-')), file = (name: string) => join(at, name);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=A made-up service', '-addext', `subjectAltName=DNS:${HOST},IP:127.0.0.1`, '-keyout', file('key'), '-out', file('cert')], { stdio: 'ignore' });
  const key = readFileSync(file('key'), 'utf8'), ca = readFileSync(file('cert'), 'utf8'); rmSync(at, { recursive: true });
  /** What came, as it came. */
  const came: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [], held: (() => void)[] = [];
  const on = { right: 'nothing yet', status: 0 };
  const server = createServer({ key, cert: ca }, (req, res) => {
    void (async () => {
      let body = ''; for await (const part of req) body += part;
      came.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const { pathname, searchParams } = new URL(req.url!, `https://${HOST}`), sent = String(req.headers.authorization ?? req.headers['x-made-up-key'] ?? '').replace(/^\w+ /, '');
      if (on.status) return void res.writeHead(on.status).end();
      switch (pathname) {
        case '/v1/me': return void res.writeHead(sent === on.right ? 200 : 401).end(sent === on.right ? 'you' : 'who?');
        case '/v1/away': return void res.writeHead(302, { location: `https://elsewhere.example.test:${port}/v1/me` }).end();
        case '/v1/echo': { const how = searchParams.get('how')!; return void res.writeHead(200, { 'content-type': 'text/plain' }).end(WAYS[how]!(sent), how.startsWith('utf-16') ? 'latin1' : 'utf8'); }
        case '/v1/echo-head': return void res.writeHead(200, { 'x-you-said': sent }).end();
        case '/v1/echo-word': return void res.writeHead(200, `Hello ${sent}`).end();
        case '/v1/squeezed': return void res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(sent));
        case '/v1/squeezed-quietly': return void res.writeHead(200).end(gzipSync(sent));
        case '/v1/squeezed-on-the-way': return void res.writeHead(200, { 'transfer-encoding': 'gzip, chunked' }).end(gzipSync(sent));
        case '/v1/odd-heads': return void res.writeHead(200, ['constructor', 'one', '__proto__', 'two']).end();
        case '/v1/long-run': return void res.writeHead(200).end('\\u0041'.repeat(166_000));
        case '/v1/long': return void res.writeHead(200).end('x'.repeat(1_000_001));
        case '/v1/never': return;
        case '/v1/wait': await new Promise<void>(go => held.push(go)); return void res.writeHead(200).end(sent === on.right ? 'you' : 'who?');
        case '/v1/broken': res.writeHead(200, { 'content-length': 100 }).write('a'); return void setTimeout(() => res.destroy(), 20);
        default: res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'] }).end(JSON.stringify({ got: body, by: req.method }));
      }
    })().catch(() => res.destroy());
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { came, held, on, ca, port, origin: `https://${HOST}:${port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}
