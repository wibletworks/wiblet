import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** A label is only a name for a field. Changing one changes no exhibition’s values, and nothing on a page leads anywhere else. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('labels-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Labels</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

for (const width of [1440, 390]) test(`at ${width}px, new names for Cover image, Opens and Closes change neither exhibition’s values nor what its page leads to`, async () => {
  const context = await browser.newContext({ viewport: { width, height: 844 } }), page = await context.newPage(), frame = page.frameLocator('iframe');
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url);
  const stored = () => page.evaluate(() => (window as any).stored()), mapped = () => page.evaluate(() => JSON.stringify((window as any).mapped));
  const show = async (id: string, title: string) => { await page.evaluate((id: string) => (window as any).show(id), id); await frame.getByRole('heading', { name: title }).waitFor(); };
  const into = (id: string) => page.waitForFunction((id: string) => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === id, id);
  /** What each area leads to when chosen by keyboard, and what that field is then called. */
  const leads = async () => {
    const all: [string, string, string][] = [];
    for (const area of ['.frame, article img', '[data-wb-part=opens]', '[data-wb-part=closes]']) {
      await frame.locator(area).focus(); await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement?.closest('[data-field]'));
      all.push(await page.evaluate(() => { const c = document.activeElement!.closest<HTMLElement>('[data-field]')!; return [c.dataset.field, c.querySelector('header span')!.textContent, (c.querySelector('[data-focus]') as HTMLInputElement).value]; }) as [string, string, string]);
      await page.keyboard.press('Escape'); await frame.locator(area).and(frame.locator(':focus')).waitFor();
    }
    return all;
  };
  await show('banks', 'Banks'); const banks = await leads();
  await show('tides', 'Tides'); const tides = await leads();
  assert.deepEqual(tides.map(t => t.slice(0, 2)), [['cover', 'Cover image'], ['opens', 'Opens'], ['closes', 'Closes']]);
  const values = await stored(), marks = await mapped();

  // Closes takes the name Opens had, so anything that went by name would now find the wrong date.
  const labels = { cover: 'Poster', opens: 'First day', closes: 'Opens' } as const;
  await page.evaluate((labels: object) => (window as any).relabel(labels), labels);
  await page.locator('[data-field=closes] header', { hasText: 'Opens' }).waitFor({ state: 'attached' }); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  const renamed = (was: typeof tides) => was.map(([id, , value]) => [id, labels[id as keyof typeof labels], value]);
  assert.deepEqual(await leads(), renamed(tides));
  assert.equal(await frame.locator('[data-wb-part=closes]').getAttribute('aria-description'), 'Press Enter to edit Opens');
  await show('banks', 'Banks'); assert.deepEqual(await leads(), renamed(banks));
  await page.waitForTimeout(700); // Longer than a change waits before it is sent.
  assert.deepEqual([await stored(), await mapped()], [values, marks], 'nothing was saved, and the same areas lead to the same fields');

  // An edit under the new name lands in the same field, of this exhibition only.
  await frame.locator('[data-wb-part=closes]').focus(); await page.keyboard.press('Enter'); await into('closes');
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('21 mar 2027'); await page.keyboard.press('Enter');
  await frame.getByText('21 March 2027').waitFor();
  await page.waitForFunction(() => (window as any).stored()[1].revision === 1);
  const now = await stored(); assert.deepEqual(now[0], values[0]);
  assert.deepEqual(JSON.parse(now[1].body), { ...JSON.parse(values[1].body), closes: '2027-03-21' });
  assert.deepEqual(errors, []);
  await context.close();
});
