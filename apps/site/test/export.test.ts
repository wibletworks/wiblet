import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, type ReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { writeStage } from '../../../internal/publishing/access.ts';
import { digestOf, sha256, writeDelivery, type Bundle, type Manifest, type Page } from '../../../internal/publishing/delivery.ts';
import { folderOf } from '../../../internal/publishing/search-files.ts';
import { finds } from '../../../internal/publishing/search.ts';
import { checkExport, exportLive, exportRelease, fileFor } from '../src/export.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-export-'));
after(() => rmSync(work, { recursive: true }));
const FORM = '<form action="/search"><input name="q"></form>', RESULTS = `<!doctype html><html lang="en"><head><title>Search</title></head><body>${FORM}<main><h1>Search</h1><div data-wiblet-results>Type a word.</div></main></body></html>`;
const LARGE = Buffer.alloc(200_000, 'price list '), PICTURE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
function release(pages: { [path: string]: string }, more: { [path: string]: Partial<Page> } = {}, media: Manifest['media'] = [{ path: `/media/${sha256(PICTURE)}.svg`, type: 'image/svg+xml', file: sha256(PICTURE) }, { path: '/files/x/Price%20list.pdf', type: 'application/pdf', file: sha256(LARGE), size: LARGE.length, name: 'Price list' }]): Bundle {
  const files = new Map([[sha256(PICTURE), PICTURE]]), keep = (html: string) => { const b = Buffer.from(html); files.set(sha256(b), b); return sha256(b); };
  const manifest: Manifest = { format: 1, content: sha256(JSON.stringify(pages)), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: path, file: keep(html), ...(finds(html) ? { finds: true as const } : {}), ...more[path] })), media, missing: keep('<h1>Not found</h1>') };
  return { digest: digestOf(manifest), manifest, files, large: { open: async () => ({ size: LARGE.length, read: () => Readable.from([LARGE]) as ReadStream, close: async () => {} }) } };
}
let n = 0;
async function published(...bundles: Bundle[]) {
  const folder = join(work, `delivery-${n++}`), to = writeDelivery(folder);
  for (const [i, b] of bundles.entries()) {
    await to.prepare(b); await to.activate(b, { expected: i - 1, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-24T09:00:00Z' }, async () => {});
  }
  return folder;
}
const target = () => join(work, `out-${n++}`), read = (to: string, file: string) => readFileSync(join(to, 'site', file), 'utf8');
const policyIn = (html: string) => /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)![1]!;
const site = { '/': '<!doctype html>\n<html lang="en"><head><title>Home</title></head><body><h1>Home</h1></body></html>', '/tides': '<h1>High tide</h1>', '/caf%C3%A9/menu': `${FORM}<h1>Menu</h1>`, '/search': RESULTS };

test('every page keeps its own policy, and only the page with results may run one script', async () => {
  const b = release(site), from = await published(b), to = target(), { record, digest, releaseId } = await exportLive(from, to);
  assert.equal(releaseId, 't-0'); assert.equal(record.release, b.digest); assert.deepEqual(await checkExport(to, digest), record);
  const strict = "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action ";
  assert.equal(policyIn(read(to, 'index.html')), `${strict}'none'`); assert.equal(policyIn(read(to, '404.html')), `${strict}'none'`); assert.equal(policyIn(read(to, 'café/menu/index.html')), `${strict}'self'`);
  assert.match(policyIn(read(to, 'search/index.html')), /form-action 'self'; script-src 'sha256-[\w+/]+=*'; connect-src 'self'$/);
  assert.equal(record.files.filter(f => f.headers === 'page' && /<script/.test(read(to, f.file))).length, 1);
  // The page is as it was approved but for what was put in.
  assert.equal(read(to, 'index.html'), site['/'].replace('<html', () => `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${strict}'none'"><html`));
  for (const p of b.manifest.pages) assert.equal(record.files.find(f => f.path === p.path)!.approved, p.file);
  assert.deepEqual(readFileSync(join(to, 'site/files/x/Price list.pdf')), LARGE); assert.equal(read(to, `media/${sha256(PICTURE)}.svg`), PICTURE.toString());
  const pdf = record.headers[record.files.find(f => f.type === 'application/pdf')!.headers]; assert.equal(pdf['content-security-policy'], "frame-ancestors 'none'", 'as the site program sends it, or a browser wouldn’t open it');
  assert.ok(record.files.filter(f => f.headers === 'search').every(f => f.path.startsWith(folderOf(b.digest))));
});

test('the policy comes before anything a page could load or show', async () => {
  const pages: { [path: string]: [html: string, before: string] } = {
    '/': ['<!-- <head> --><!DOCTYPE html><html data-x="<head>"><!-- a --><head class=">"><script>1</script>', '<!-- <head> --><!DOCTYPE html>'],
    '/a': ['<script>1</script><head>', ''], '/b': ['words<head>', ''], '/c': ['<!--><script>1</script>--><head>', '<!-->'], '/d': ['<html><header><head>', ''], '/e': ['\ufeff\n<!doctype html>\n<!-- a --!>\t<html lang=en">', '\ufeff\n<!doctype html>\n<!-- a --!>\t'], '/f': ['', ''],
    // These look like spaces, but to a browser they are the first words of the page.
    '/g': ['<!doctype html>\u00a0<html>', '<!doctype html>'], '/h': ['<!doctype html>\v<html>', '<!doctype html>'], '/i': ['\ufeff\ufeff<html>', '\ufeff'], '/j': ['<!doctype html>\ufeff<html>', '<!doctype html>'],
  };
  const to = target(); await exportLive(await published(release(Object.fromEntries(Object.entries(pages).map(([p, [html]]) => [p, html])))), to);
  for (const [path, [, before]] of Object.entries(pages)) assert.ok(read(to, fileFor(path, true)).startsWith(`${before}<meta charset="utf-8"><meta http-equiv="Content-Security-Policy"`), path);
});

test('the same release gives the same bytes, and going back gives the search it had', async () => {
  const one = release(site), two = release({ ...site, '/banks': '<h1>River banks</h1>' }), from = await published(one, two, one), outs = [target(), target(), target()];
  const [a, b, c] = [await exportLive(from, outs[0]!), await exportRelease(from, one.digest, outs[1]!), await exportRelease(from, two.digest, outs[2]!)];
  assert.equal(a.digest, b.digest); assert.notEqual(a.digest, c.digest);
  assert.deepEqual(a.record.files.filter(f => c.record.files.some(o => o.headers === 'search' && o.path === f.path)), [], 'the search files of two releases can lie beside each other');
  assert.equal(outs.some(o => /banks/.test(a.record.files.map(f => o === outs[2] ? '' : read(o, f.file)).join())), false);
});

test('a site without a place for results gets no script and no search', async () => {
  const to = target(), { record } = await exportLive(await published(release({ '/': '<h1>Home</h1>' })), to);
  assert.equal(existsSync(join(to, 'site/-')), false); assert.doesNotMatch(record.files.map(f => read(to, f.file)).join(), /<script/);
});

test('what can’t work or isn’t for everyone is refused, and leaves nothing', async () => {
  const none = async (from: string, why: RegExp, bundle?: string) => { const to = target(), before = readdirSync(work); await assert.rejects(bundle ? exportRelease(from, bundle, to) : exportLive(from, to), why); assert.deepEqual(readdirSync(work), before); };
  const shut = await published(release(site)); await writeStage(shut, { id: 'test', access: 'private', search: false }); await none(shut, /This stage is private/);
  rmSync(join(shut, 'stage.json')); await none(shut, /./);
  await none(join(work, 'nothing'), /Nothing has been published/);
  await none(await published(release(site, { '/tides': { sends: true } })), /\/tides has a form that sends/);
  for (const [pages, why] of [[{ '/a': 'x', '/A': 'x' }, /same file/], [{ '/a': 'x', '/a/': 'x' }, /same file/], [{ '/caf%C3%A9': 'x', '/cafe%CC%81': 'x' }, /same file/], [{ '/a/../../b': 'x' }, /can’t be the name/], [{ '/%2e%2e/b': 'x' }, /can’t be the name/], [{ '/a%2Fb': 'x' }, /can’t be the name/], [{ '/a%5Cb': 'x' }, /can’t be the name/], [{ '/%zz': 'x' }, /can’t be the name/], [{ '//x': 'x' }, /can’t be the name/], [{ '/-/search/x': 'x' }, /can’t be the name/], [{ 'a': 'x' }, /can’t be the name/]] as const) await none(await published(release(pages as {})), why);
  await none(await published(release({ '/': 'x' }, {}, [{ path: '/index.html/a', type: 'image/svg+xml', file: sha256(PICTURE) }])), /a file and the folder/);
  const hurt = await published(release(site)), b = release(site); writeFileSync(join(hurt, 'files', b.manifest.pages[1]!.file), 'changed'); await none(hurt, /is not what was published/);
  const there = target(); writeFileSync(there, 'mine'); await assert.rejects(exportLive(await published(release(site)), there), /there already/); assert.equal(readFileSync(there, 'utf8'), 'mine');
});

test('a changed, lost or added file is found, also when the record was changed with it', async () => {
  const from = await published(release(site)), fresh = async () => { const to = target(); return { to, ...await exportLive(from, to) }; };
  const a = await fresh(); writeFileSync(join(a.to, 'site/tides/index.html'), 'other'); await assert.rejects(checkExport(a.to), /tides\/index\.html was changed/);
  const b = await fresh(); rmSync(join(b.to, 'site', b.record.files.find(f => f.headers === 'search')!.file)); await assert.rejects(checkExport(b.to), /is lost/);
  const c = await fresh(); writeFileSync(join(c.to, 'site/extra.html'), 'x'); await assert.rejects(checkExport(c.to), /extra\.html isn’t part/);
  const d = await fresh(); symlinkSync('/etc/hostname', join(d.to, 'site/link')); await assert.rejects(checkExport(d.to), /link isn’t part/);
  const e = await fresh(); writeFileSync(join(e.to, 'export.json'), JSON.stringify({ ...e.record, release: 'other' })); await checkExport(e.to); await assert.rejects(checkExport(e.to, e.digest), /isn’t the one/);
});

test('from the command line', async () => {
  const from = await published(release(site)), to = target(), run = (...args: string[]) => execFileSync(process.execPath, [fileURLToPath(new URL('../src/export.ts', import.meta.url)), ...args], { encoding: 'utf8', stdio: 'pipe' });
  const said = run(from, to); assert.match(said, /^t-0 is in .*\/site: \d+ files\. Its search works there\.\nDigest: [0-9a-f]{64}\n$/);
  assert.match(run('--check', to, said.trim().slice(-64)), /are as they were written\.\n$/);
  assert.throws(() => run(from, to), { status: 1, stderr: /there already/ }); assert.throws(() => run(), { status: 2 });
});
