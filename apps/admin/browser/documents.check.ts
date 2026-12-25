import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';

const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');

test('Look at it gives the keyboard to a new document even when Media knows an older list', async t => {
  const bundle = await build({ entryPoints: ['browser/documents-page.tsx'], bundle: true, write: false, jsx: 'automatic' });
  const css = ['src/ui/admin', 'connected/connected', 'connected/site', 'connected/entries']
    .map(path => readFileSync(path + '.css', 'utf8')).join('\n');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  const errors: string[] = [];
  page.on('pageerror', (error: Error) => errors.push(error.message));
  await page.route('http://127.0.0.1/**', (route: any) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><body><div id="root"></div></body></html>' }));
  await page.goto('http://127.0.0.1/');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
  const filter = (name: string) => page.getByRole('navigation', { name: 'Which media' }).getByRole('link', { name: new RegExp('^' + name) });
  await filter('Documents').getByText('1', { exact: true }).waitFor();
  await page.locator('.wb-library .wb-shots-in').evaluate((box: Element) => {
    const files = new DataTransfer();
    files.items.add(new File(['synthetic PDF fixture'], 'Programme.pdf', { type: 'application/pdf' }));
    box.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }));
  });
  await page.getByRole('link', { name: 'Look at it Programme' }).press('Enter');
  await page.getByText('You can’t see a document at this address.').waitFor({ exact: false });
  // Ensure the first frame after the address change has already gone by.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => dispatchEvent(new Event('shelf-ready')));
  const title = page.getByRole('heading', { name: 'Programme', level: 2, exact: true });
  await title.waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector('.wb-one h2'));
  await page.getByRole('link', { name: 'Close Programme' }).press('Enter');
  const row = page.locator('.wb-library .wb-shots-in .wb-row a').filter({ hasText: 'Programme' });
  await page.waitForFunction(() => document.activeElement?.matches('.wb-library .wb-shots-in .wb-row a') && document.activeElement.textContent?.includes('Programme'));
  assert.equal(await row.evaluate((a: Element) => a === document.activeElement), true);
  await row.press('Enter');
  await title.waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector('.wb-one h2'));
  const search = page.getByLabel('Search by name, kind or use');
  await search.focus();
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await search.evaluate((input: Element) => input === document.activeElement), true);
  assert.deepEqual(errors, []);
});
