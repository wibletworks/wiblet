import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digestOf, sha256, writeDelivery, type Bundle, type Manifest } from '../../../internal/publishing/delivery.ts';
import { writeStage } from '../../../internal/publishing/access.ts';
import { serveSite } from '../src/serve.ts';

const folder = mkdtempSync(join(tmpdir(), 'wiblet-site-'));
let site: Awaited<ReturnType<typeof serveSite>>;
before(async () => { site = await serveSite(folder, 0); });
after(async () => { await site.stop(); rmSync(folder, { recursive: true }); });

function release(words: string): Bundle {
  const page = Buffer.from(`<h1>${words}</h1>`), missing = Buffer.from('<h1>Not found</h1>'), picture = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const manifest: Manifest = { format: 1, content: sha256(words), design: sha256('d'), pages: [{ path: '/', label: 'Home', file: sha256(page) }], media: [{ path: '/media/a.svg', type: 'image/svg+xml', file: sha256(picture) }], missing: sha256(missing) };
  return { digest: digestOf(manifest), manifest, files: new Map([page, missing, picture].map(f => [sha256(f), f])) };
}
const publish = (b: Bundle, expected: number) => writeDelivery(folder).activate(b, { expected, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-24T09:00:00Z' }, async () => {});
const get = (path: string, { method = 'GET', host = new URL(site.origin).host } = {}) => new Promise<{ status: number; headers: Record<string, any>; text: string }>((ok, no) => {
  request(site.origin + path, { method, agent: false, headers: { host } }, res => { let text = ''; res.on('data', c => { text += c; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, text })); }).on('error', no).end();
});

test('it says that nothing is published, then serves each release as soon as it is live', async () => {
  assert.equal((await get('/')).status, 503);
  await publish(release('A'), -1);
  const first = await get('/');
  assert.deepEqual([first.status, first.text], [200, '<h1>A</h1>']);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.match(first.headers['x-robots-tag'], /noindex/);
  await publish(release('B'), 0);
  assert.equal((await get('/')).text, '<h1>B</h1>');
});

test('it serves only what the live release lists', async () => {
  const picture = await get('/media/a.svg');
  assert.deepEqual([picture.status, picture.headers['content-type']], [200, 'image/svg+xml']);
  assert.match(picture.headers['content-security-policy'], /sandbox/);
  for (const path of ['/pointer.json', '/../pointer.json', '/%2e%2e/pointer.json', '/files/', '/records/', '/writer.lock', '//', '/media/', '/nothing']) {
    const r = await get(path);
    assert.deepEqual([path, r.status, r.text], [path, 404, '<h1>Not found</h1>']);
  }
});

test('it takes no changes and no other name', async () => {
  assert.equal((await get('/', { method: 'POST' })).status, 405);
  assert.deepEqual([(await get('/', { method: 'HEAD' })).status, (await get('/', { method: 'HEAD' })).text], [200, '']);
  assert.equal((await get('/', { host: 'example.test' })).status, 403);
});

test('a private stage whose visit ended gives back what someone wrote, and says nothing else', async t => {
  const other = mkdtempSync(join(tmpdir(), 'wiblet-private-')); cpSync(folder, other, { recursive: true });
  await writeStage(other, { id: 'test', access: 'private', search: false });
  const shut = await serveSite(other, 0, { live: join(other, 'nobody.sock') }); t.after(async () => { await shut.stop(); rmSync(other, { recursive: true }); });
  const send = (path: string, origin = shut.origin) => fetch(shut.origin + path, { method: 'POST', headers: { origin }, body: new URLSearchParams({ message: 'a <long> story' }) }).then(async r => [r.status, await r.text()] as const);
  const [status, page] = await send(`/-/forms/anything/${'ab'.repeat(8)}`); assert.equal(status, 401);
  assert.match(page, /your visit has ended. Nothing was sent/); assert.match(page, /<dd>a &#60;long&#62; story<\/dd>/); assert.match(page, /name="wiblet-key"/);
  for (const [path, from] of [['/-/forms/anything', undefined], ['/-/received/x', undefined], [`/-/forms/anything/${'ab'.repeat(8)}`, 'http://elsewhere.test']] as const) { const [code, words] = await send(path, from); assert.equal(code, 401); assert.match(words, /<p>This site is private\. Open it from Wiblet\.<\/p>/); }
});

test('a damaged release is an error, never an older one or part of one', async () => {
  const pointer = readFileSync(join(folder, 'pointer.json'));
  writeFileSync(join(folder, 'pointer.json'), '{"record"');
  assert.equal((await get('/')).status, 500);
  writeFileSync(join(folder, 'pointer.json'), pointer);
  const page = join(folder, 'files', release('B').manifest.pages[0]!.file), was = readFileSync(page);
  writeFileSync(page, '<h1>Changed</h1>');
  const r = await get('/');
  assert.equal(r.status, 500);
  assert.doesNotMatch(r.text, /Changed|<h1>A/);
  writeFileSync(page, was);
  assert.equal((await get('/')).status, 200);
});

test('nothing it loads can reach a database or the drafts', () => {
  const seen = new Set<string>(), look = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\b\s*\(?\s*['"`]([^'"`]+)/g)) {
      if (name!.startsWith('node:')) continue;
      assert.match(name!, /^\.{1,2}\//, `${file} loads ${name}`);
      look(new URL(name!, `file://${file}`).pathname);
    }
  };
  for (const program of ['../src/serve.ts', '../src/copies.ts']) look(new URL(program, import.meta.url).pathname);
  assert.deepEqual([...seen].map(f => f.split('/').slice(-3).join('/')).sort(), ['internal/bridge/post.ts', 'internal/bridge/visit.ts', 'internal/publishing/access.ts', 'internal/publishing/copies.ts', 'internal/publishing/delivery.ts', 'site/src/copies.ts', 'site/src/forms.ts', 'site/src/serve.ts']);
});
