import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** When the tour’s card takes the keyboard, where its steps are known late. The whole tour is in apps/server/browser/tour.check.ts. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('tour-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning', loader: { '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' } });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Tour</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

/** Someone asks for a step, does something, and only then the card comes. Gives what has the keyboard. */
async function meanwhile(what: (page: any) => Promise<unknown>) {
  const page = await browser.newPage(), errors: string[] = []; page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('button', { name: 'Begin' }).click(); await what(page); await page.evaluate('know(true)'); await page.getByRole('heading', { name: 'Media' }).waitFor(); await page.waitForTimeout(100);
  const at = await page.evaluate('document.activeElement.localName + (document.activeElement.closest(".wb-tour") ? " of the card" : "")'), words = await page.frameLocator('iframe').locator('h1').textContent(); assert.deepEqual(errors, []);
  return { page, at, words };
}

test('a card that comes late takes the keyboard from nobody who went on to write, in a field or in the preview', async () => {
  const waits = await meanwhile(async () => {}); assert.equal(waits.at, 'h2 of the card'); await waits.page.close();
  const field = await meanwhile(page => page.getByLabel('Title').pressSequentially('Low')); assert.equal(field.at, 'input'); await field.page.close();
  const page = await meanwhile(async page => { const h = page.frameLocator('iframe').locator('h1'); await h.click(); await page.keyboard.press('End'); await page.keyboard.type(' at noon'); }); assert.equal(page.at, 'iframe'); await page.page.keyboard.type(' today'); assert.equal(await page.page.frameLocator('iframe').locator('h1').textContent(), 'Tides at noon today'); await page.page.close();
});

test('and after 3 seconds it takes it from nobody at all', async () => {
  const late = await meanwhile(page => page.waitForTimeout(3100)); assert.equal(late.at, 'button'); await late.page.close();
});
