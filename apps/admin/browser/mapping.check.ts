import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pages } from '../example/site.ts';
import { example, open as openExample, shot, visit } from './open.ts';

/** A rendered date range leads to Opens and Closes by field ID, however the template prints it and however it is chosen. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('mapping-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Mapping</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

async function open(template = 'original', size: object = { viewport: { width: 1440, height: 900 } }) {
  const context = await browser.newContext(size), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${url}?template=${template}`);
  await page.getByRole('heading', { name: 'Tides', level: 1 }).waitFor();
  const frame = page.frameLocator('iframe'), dates = frame.locator('.when');
  return {
    page, frame, dates, errors, close: () => context.close(),
    change: (to: string) => page.evaluate((to: string) => (window as any).change(to), to),
    in: (id: string) => page.waitForFunction((id: string) => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === id, id),
    end: (id: string) => dates.locator(`[data-wb-part=${id}]`),
    field: (name: string) => page.getByRole('textbox', { name, exact: true }),
    reads: async (text: RegExp) => { await dates.getByText(/2027/).first().waitFor(); assert.match(await dates.innerText(), text); },
  };
}

test('a range stays tied to Opens and Closes when its template prints them the other way round', async () => {
  const { page, frame, dates, reads, change, in: into, end, field, errors, close } = await open();
  await reads(/^5 February – 4 April 2027$/);
  await end('closes').click(); await into('closes');
  await change('reversed'); await frame.getByText(/^4 April 2027$/).waitFor(); await page.waitForFunction(() => document.querySelector('[data-template=reversed]'));
  await dates.locator('time').first().getByText('4 April 2027').waitFor();
  assert.equal(await end('closes').getAttribute('data-wb-on'), '', 'what was chosen is still marked, in its new place');
  assert.equal(await end('opens').getAttribute('data-wb-on'), null);
  await dates.locator('time').first().click(); await into('closes');
  await field('Closes').fill('11 apr 2027'); await page.keyboard.press('Enter');
  await dates.locator('time').first().getByText('11 April 2027').waitFor();
  await dates.locator('time').last().click(); await into('opens');
  await field('Opens').fill('12 feb 2027'); await page.keyboard.press('Enter');
  await dates.locator('time').last().getByText('12 February').waitFor(); await page.waitForTimeout(800);
  const { opens, closes } = await page.evaluate(() => (window as any).drafts.current('tides').body);
  assert.deepEqual([opens, closes], ['2027-02-12', '2027-04-11']);
  assert.deepEqual(errors, []);
  await close();
});

test('nothing the test site serves carries the mapping', async () => {
  const { close } = await openExample(); // Resets the example, so its site serves its first release.
  for (const { path } of pages) {
    const html = await visit(path);
    assert.match(html, /<h1/, path);
    assert.doesNotMatch(html, /data-wb|<script|occurrence|tabindex|aria-description|\b(card-)?(dates|cover|title|artist|summary):/i, path);
    assert.doesNotMatch(html, /\b(opens|closes)\b/, `${path} names no field ID`);
  }
  assert.ok((await example('example/edits', { draftId: 'tides' })).length, 'while the draft it comes from has them');
  await close();
});
