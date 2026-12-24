import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digestOf, sha256, writeDelivery, type Manifest } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { embedded } from '../src/embedded.ts';
import { POLICY } from '../src/preview.ts';

// What Chromium loads under the real policies of the editor's page, `wiblet preview` and the published site. It needs no database.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

// Not a plain import, because it is written for a browser and this folder is typed without one.
const { frameDocument } = await import(new URL('../../admin/src/preview-bridge.ts', import.meta.url).href) as { frameDocument(session: string): string };

const GREEN = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPj/HwAEhgKAjRjS+wAAAABJRU5ErkJggg==';
const svg = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">${inside}</svg>`, asData = (text: string) => `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`;
/** Each way to write something into a page, and whether the site loses it. */
const ways: { [what: string]: { html: string; lost?: 'picture' | 'font' } } = {
  'an image': { html: `<img src="${GREEN}">`, lost: 'picture' },
  'a set of images': { html: `<img srcset="${GREEN} 1x">`, lost: 'picture' },
  'a background in a style': { html: `<style>p{background:url(${GREEN})}</style><p>x</p>`, lost: 'picture' },
  'a background on a part': { html: `<p style="background:url('${GREEN}')">x</p>`, lost: 'picture' },
  'an image in a drawing': { html: svg(`<image href="${GREEN}" width="9" height="9"/>`), lost: 'picture' },
  'a sharper background on a part': { html: `<p style='background:image-set(url(/x.png) 9x, "${GREEN}" 1x)'>x</p>`, lost: 'picture' },
  'an address with an escape': { html: `<style>p{background:url("\\64 ${GREEN.slice(1)}")}</style><p>x</p>`, lost: 'picture' },
  'a font': { html: '<style>@font-face{font-family:Own;src:url(data:font/woff2;base64,d09GMg==)}p{font-family:Own}</style><p>x</p>', lost: 'font' },
  'a drawing': { html: svg('<path fill="green" d="M0 0h9v9H0z"/>') },
  'words about one': { html: '<style>p::after{content:"url(data:image/png;base64,AAAA)"}</style><p title="data:image/png;base64,AAAA">url(data:image/png;base64,AAAA)</p>' },
};
const page = (html: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>x</title><link rel="icon" href="data:,"></head><body>${html}</body></html>`;
/** A picture as `look` gives it: whole in the admin, a file when published. This one is a drawing with a picture inside. */
const nested = svg(`<image href="${GREEN}" width="20" height="20"/>`);

const folder = mkdtempSync(join(tmpdir(), 'wiblet-as-published-'));
let browser: any, site: Awaited<ReturnType<typeof serveSite>>, editor = '', stop = () => {};
before(async () => {
  const files = new Map<string, Buffer>(), keep = (text: string) => { const data = Buffer.from(text), hash = sha256(data); files.set(hash, data); return hash; };
  const all = [...Object.values(ways).map(w => w.html), '<img src="/media/nested.svg">'];
  const manifest: Manifest = { format: 1, content: sha256('c'), design: sha256('d'), pages: all.map((html, n) => ({ path: `/${n}`, label: 'x', file: keep(page(html)) })), media: [{ path: '/media/nested.svg', type: 'image/svg+xml', file: keep(nested) }], missing: keep(page('')) };
  await writeDelivery(folder).activate({ digest: digestOf(manifest), manifest, files }, { expected: -1, bundle: digestOf(manifest), approved: null, operationId: 'x', actor: 'x', by: 'x', at: '2026-12-24T09:00:00Z' }, async () => {});
  site = await serveSite(folder, 0);
  const [, frame] = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(frameDocument('x'))!;
  const server = createServer((req, res) => {
    const [, which, n] = req.url!.split('/');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': which === 'frame' ? frame! : POLICY }).end(page(n === String(all.length - 1) ? `<img src="${asData(nested)}">` : all[Number(n)] ?? ''));
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  editor = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await site?.stop(); stop(); rmSync(folder, { recursive: true }); });

/** What the browser says it refused, apart from the empty icon. */
async function refused(url: string): Promise<string[]> {
  const p = await browser.newPage(), said: string[] = [];
  p.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text()) && !/'data:,'/.test(m.text())) said.push(m.text()); });
  await p.goto(url, { waitUntil: 'load' }); await p.evaluate(() => (globalThis as any).document.fonts.ready.then(() => 0)); await p.waitForTimeout(100);
  await p.close();
  return said;
}

test('what is written into a page shows in both previews and is lost on the site, and check says so', { timeout: 60_000 }, async () => {
  for (const [n, [what, { html, lost }]] of Object.entries(ways).entries()) {
    for (const which of ['frame', 'preview']) assert.deepEqual(await refused(`${editor}/${which}/${n}`), [], `${what} in the ${which}`);
    assert.equal((await refused(`${site.origin}/${n}`)).length > 0, Boolean(lost), `${what} on the site`);
    assert.deepEqual([...embedded(page(html))], lost ? [lost] : [], what);
  }
});

test('a picture inside a picture of the project is the same everywhere', { timeout: 30_000 }, async () => {
  const last = Object.keys(ways).length, colour = async (url: string) => {
    const p = await browser.newPage(); await p.goto(url, { waitUntil: 'load' });
    const seen = await p.locator('img').evaluate((i: any) => { const c = (globalThis as any).document.createElement('canvas').getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(5, 5, 1, 1).data]; });
    await p.close(); return seen;
  };
  const shown = await colour(`${editor}/frame/${last}`);
  assert.equal(shown[3], 255, 'it is drawn'); assert.deepEqual(await colour(`${site.origin}/${last}`), shown);
});
