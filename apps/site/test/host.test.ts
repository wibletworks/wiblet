import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadStream } from 'node:fs';
import { digestOf, sha256, writeDelivery, type Manifest } from '../../../internal/publishing/delivery.ts';
import { finds } from '../../../internal/publishing/search.ts';
import { exportLive, type Export } from '../src/export.ts';
import { checkHost, nginx } from '../src/host.ts';
import { checkShipment, planShipment, Refused, signShipment } from '../src/shipment.ts';

// An exported site on other servers, and on its way to one.
const work = mkdtempSync(join(tmpdir(), 'wiblet-host-')), out = join(work, 'out'), servers: Server[] = [];
let record: Export;
before(async () => {
  const files = new Map<string, Buffer>(), keep = (words: string) => { const b = Buffer.from(words); files.set(sha256(b), b); return sha256(b); };
  const pages = { '/': '<h1>Home</h1>', '/tides/high': '<h1>High tide</h1>', '/caf%C3%A9': '<h1>Café</h1>', '/search': '<form action="/search"><input name="q"></form><div data-wiblet-results></div>' }, large = [Buffer.alloc(100_000, 'pdf '), Buffer.alloc(100_000, 'word ')];
  const documents = [['pdf', 'application/pdf'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']].map(([end, type], i) => ({ path: `/files/x/Price%20list.${end}`, type: type!, file: sha256(large[i]!), size: large[i]!.length, name: 'Price list' }));
  const manifest: Manifest = { format: 1, content: sha256('c'), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: path, file: keep(html), ...(finds(html) ? { finds: true as const } : {}) })), media: [{ path: '/media/a.svg', type: 'image/svg+xml', file: keep('<svg xmlns="http://www.w3.org/2000/svg"/>') }, ...documents], missing: keep('<h1>Not found</h1>') };
  const bundle = { digest: digestOf(manifest), manifest, files, large: { open: async (hash: string) => { const data = large.find(l => sha256(l) === hash)!; return { size: data.length, read: () => Readable.from([data]) as ReadStream, close: async () => {} }; } } }, to = writeDelivery(join(work, 'delivery'));
  await to.prepare(bundle); await to.activate(bundle, { expected: -1, bundle: bundle.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-27T09:00:00Z' }, async () => {});
  ({ record } = await exportLive(join(work, 'delivery'), out));
});
after(() => { for (const s of servers) s.close(); rmSync(work, { recursive: true }); });

/** A server that does what the record says, but for what `odd` takes over. */
async function host(odd: (path: string, res: ServerResponse, url: URL) => boolean | void = () => {}): Promise<string> {
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x'), path = url.pathname;
    if (odd(path, res, url)) return;
    const its = record.files.find(f => f.path === path || f.headers === 'page' && f.path !== '/' && `${f.path}/` === path) ?? record.files.find(f => f.file === '404.html')!;
    if (its.path === path && its.headers === 'page' && path !== '/') { res.writeHead(301, { location: `${path}/${url.search}` }).end(); return; }
    res.writeHead(its.file === '404.html' ? 404 : 200, { 'content-type': its.type, ...record.headers[its.headers] }).end(readFileSync(join(out, 'site', its.file)));
  });
  servers.push(server); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

test('a server that does all of it passes, and each thing it gets wrong is named', async () => {
  assert.deepEqual(await checkHost(await host(), record), { wrong: [], headers: [] });
  const page = record.files.find(f => f.path === '/tides/high')!, body = readFileSync(join(out, 'site', page.file));
  const say = async (odd: Parameters<typeof host>[0]) => checkHost(await host(odd), record);
  assert.deepEqual((await say((path, res) => path === '/media/a.svg' && !!res.writeHead(200, { 'content-type': 'image/svg+xml', ...record.headers.media }).end('<svg/>'))).wrong, ['/media/a.svg isn’t what was exported.']);
  assert.deepEqual(await say((path, res) => path === '/tides/high/' && !!res.writeHead(200, { 'content-type': page.type, ...record.headers.page, 'content-security-policy': "frame-ancestors *" }).end(body)), { wrong: [], headers: ['/tides/high: content-security-policy is frame-ancestors *.'] });
  assert.deepEqual((await say((path, res) => path === '/tides/high' && !!res.writeHead(301, { location: '/tides/high/' }).end())).wrong, ['/tides/high leads somewhere else.'], 'it lost the question');
  assert.deepEqual((await say((path, res) => path === '/tides/high' && !!res.writeHead(302, { location: 'http://127.0.0.2/tides/high/' }).end())).wrong, ['/tides/high leads somewhere else.']);
  assert.deepEqual((await say((path, res) => /^\/[0-9a-f-]{36}$/.test(path) && !!res.writeHead(200, { 'content-type': page.type }).end(body))).wrong, ['A wrong address gave 200.']);
  assert.deepEqual((await say((path, res) => path === '/files/x/Price%20list.pdf' && !!res.destroy())).wrong, ['/files/x/Price%20list.pdf gave no answer.']);
  for (const no of ['ftp://127.0.0.1/', 'http://127.0.0.1/site/', 'http://a:b@127.0.0.1/', 'http://127.0.0.1/?x']) await assert.rejects(checkHost(no, record), /top of an address/, no);
});

test('a record that was changed puts nothing of its own into settings', () => {
  for (const [name, value] of [['x-a', '"; proxy_pass http://127.0.0.1'], ['x-a', 'a\nb'], ['x-a', '$request_uri'], ['x a;', 'b']] as const) assert.throws(() => nginx({ ...record, headers: { ...record.headers, page: { [name]: value } } }), /can’t go into settings/);
});

test('nginx with these settings does all of it', { skip: process.env.WIBLET_NGINX ? false : 'set WIBLET_NGINX to an nginx image' }, async () => {
  const conf = join(work, 'nginx.conf'), name = `wiblet-nginx-${process.pid}`, docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' });
  writeFileSync(conf, `server { listen 80; absolute_redirect off; root /site;\n${nginx(record)}}\n`); chmodSync(work, 0o755);
  docker('run', '--detach', '--rm', '--name', name, '--publish', '127.0.0.1::80', '--volume', `${join(out, 'site')}:/site:ro`, '--volume', `${conf}:/etc/nginx/conf.d/default.conf:ro`, process.env.WIBLET_NGINX!);
  try {
    const at = `http://${docker('port', name, '80').trim()}`;
    for (let n = 0; n < 50 && !await fetch(at).then(r => r.body?.cancel().then(() => true), () => false); n++) await new Promise(done => setTimeout(done, 100));
    assert.deepEqual(await checkHost(at, record), { wrong: [], headers: [] });
    const open = await fetch(`${at}/tides/high/index.html`); assert.equal(open.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal((await fetch(`${at}/files/x/gone.pdf`)).status, 404);
  } finally { docker('stop', '--time', '1', name); }
});

test('a shipment proves which site was approved for which place, and nothing else passes', async () => {
  const mine = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519'), its = { site: 'tide-yard', destination: 'https://example.test' }, copy = (name: string) => { const to = join(work, name); cpSync(out, to, { recursive: true }); return to; };
  const one = copy('one'), { digest, shipment } = await planShipment(one, its);
  assert.equal(shipment.release, record.release);
  await assert.rejects(signShipment(one, its, sha256('other'), mine.privateKey), Refused); await assert.rejects(signShipment(one, { ...its, site: 'other' }, digest, mine.privateKey), Refused);
  await signShipment(one, its, digest, mine.privateKey);
  assert.deepEqual(await checkShipment(one, its, digest, mine.publicKey), record);
  await assert.rejects(signShipment(one, its, digest, mine.privateKey), /EEXIST/);
  const elsewhere = { ...its, destination: 'https://other.test' };
  await assert.rejects(checkShipment(one, its, digest, other.publicKey), Refused); await assert.rejects(checkShipment(one, elsewhere, (await planShipment(one, elsewhere)).digest, mine.publicKey), Refused); await assert.rejects(checkShipment(one, its, sha256('other'), mine.publicKey), Refused);
  const signed = readFileSync(join(one, 'shipment.json'), 'utf8'), harm: ((at: string) => void)[] = [
    at => writeFileSync(join(at, 'site/index.html'), 'other'), at => writeFileSync(join(at, 'site/extra.html'), 'x'), at => rmSync(join(at, 'site/404.html')), at => rmSync(join(at, 'shipment.json')), at => writeFileSync(join(at, 'nginx.conf'), 'x'), at => { cpSync(join(at, 'site'), join(at, 'elsewhere'), { recursive: true }); rmSync(join(at, 'site'), { recursive: true }); symlinkSync('elsewhere', join(at, 'site')); },
    at => writeFileSync(join(at, 'shipment.json'), `${signed} `), at => writeFileSync(join(at, 'shipment.json'), signed.replace('tide-yard', 'tide-yarn')), at => writeFileSync(join(at, 'shipment.json'), 'x'.repeat(5000)),
    at => writeFileSync(join(at, 'export.json'), JSON.stringify({ ...record, headers: { ...record.headers, page: {} } })),
  ];
  for (const [i, hurt] of harm.entries()) { const at = join(work, `hurt-${i}`); cpSync(one, at, { recursive: true }); hurt(at); await assert.rejects(checkShipment(at, its, digest, mine.publicKey), Refused, String(i)); }
  for (const destination of ['http://example.test', 'https://example.test/', 'https://example.test/a', 'https://a@example.test', 'example.test']) await assert.rejects(planShipment(out, { ...its, destination }), Refused, destination);
});
