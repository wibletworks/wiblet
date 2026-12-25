import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { moved } from './still.ts';

const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');

test('Forms and its site view in an offline, synthetic shell', async t => {
  const bundle = await build({ entryPoints: ['browser/plugin-pages.tsx'], bundle: true, write: false, jsx: 'automatic' });
  const css = ['src/ui/admin', 'connected/connected', 'connected/site', 'connected/entries']
    .map(path => readFileSync(path + '.css', 'utf8')).join('\n');
  if (process.env.WIBLET_SHOTS) {
    const app = bundle.outputFiles[0]!.text.replaceAll('</script', '<\\/script');
    writeFileSync(join(process.env.WIBLET_SHOTS, 'forms.html'),
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Forms practice</title><style>${css}</style><body><div id="root"></div><script>${app}</script></body></html>`);
  }
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  const errors: string[] = [];
  page.on('pageerror', (error: Error) => errors.push(error.message));
  page.on('request', () => errors.push('Unexpected request'));
  await page.setContent('<!doctype html><html lang="en"><body><div id="root"></div></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
  const mode = (name: string) => page.evaluate((detail: string) => {
    dispatchEvent(new CustomEvent('fixture', { detail }));
  }, name);
  const role = (type: string, name: string) => page.getByRole(type, { name, exact: true });
  const table = role('table', 'Enquiries');
  await table.waitFor();
  const fit = async () => assert.equal(await page.evaluate(() =>
    [...document.querySelectorAll('html,main,.wb-body,.wb-sift,.wb-about')].every(el => el.scrollWidth <= el.clientWidth)), true);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1280, 390, 320, 640]) {
      await page.setViewportSize({ width, height: 800 });
      await fit();
      if (width < 640) await role('combobox', 'Order').waitFor();
      if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, 'forms-' + colorScheme + width + '.png') });
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const search = role('searchbox', 'Search Enquiries');
  const still = async (act: () => Promise<unknown>) => assert.deepEqual(await moved(page, act), []);
  await still(async () => { await mode('loading'); await page.getByText('Reading the list…').waitFor({ state: 'attached' }); });
  await still(() => mode('full'));
  await still(() => role('button', 'Name').press('Enter'));
  await still(() => search.fill('workshop'));
  await role('link', 'Sample One').waitFor();
  await still(() => mode('error'));
  await still(() => role('button', 'Try again').press('Enter'));
  assert.equal(await search.inputValue(), 'workshop');
  await search.fill('missing');
  await role('button', 'Show all').press('Enter');
  await mode('empty');
  await role('button', 'Check again').press('Enter');
  await role('link', 'New').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  await role('link', 'Sample One').press('Enter');
  assert.equal(await role('button', 'Move').count(), 0);
  await mode('handler');
  await role('combobox', 'Move to').selectOption('open');
  await role('button', 'Move').press('Enter');
  await page.locator('.wb-word').filter({ hasText: 'Open' }).waitFor();
  await role('button', 'Back to list').press('Enter');
  await role('link', 'All').press('Enter');
  await still(() => role('button', 'Next').press('Enter'));
  assert.equal(await page.locator('tbody tr').count(), 1);
  await role('link', 'Questions').press('Enter');
  await role('heading', 'By form').waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  await page.getByText(/<script>test/).waitFor();
  await page.setViewportSize({ width: 320, height: 700 });
  await fit();
  if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, 'questions.png') });
  await page.getByRole('link', { name: /<script>test/ }).press('Enter');
  await role('button', 'Back to list').waitFor();
  await fit();
  // Hold workbench frames scheduled during the Back activation, then restore
  // normal frames before choosing the next record. Releasing the delayed frame
  // must not steal focus from that new keyboard choice.
  await page.evaluate(() => {
    const original = window.requestAnimationFrame, held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = callback => (held.push(callback), -held.length);
    addEventListener('restore-back-frame', () => { window.requestAnimationFrame = original; }, { once: true });
    addEventListener('release-back-frame', () => {
      for (const callback of held) callback(performance.now());
    }, { once: true });
  });
  await role('button', 'Back to list').press('Enter');
  await page.evaluate(() => dispatchEvent(new Event('restore-back-frame')));
  assert.equal(await role('searchbox', 'Search Questions').evaluate((input: Element) => document.activeElement === input), true);
  const workshop = page.getByRole('link', { name: /workshop open/i });
  await workshop.focus();
  await page.evaluate(() => dispatchEvent(new Event('release-back-frame')));
  assert.equal(await workshop.evaluate((a: Element) => document.activeElement === a), true, 'return focus must not steal a later keyboard choice');
  await page.keyboard.press('Enter');
  await role('button', 'Back to list').waitFor();
  assert.equal(await role('button', 'Back to list').evaluate((button: Element) => document.activeElement === button), true);
  assert.equal(await role('button', 'Move').count(), 0);
  for (const state of ['off', 'refused']) {
    await mode(state);
    await page.getByText('Page unavailable').waitFor();
    assert.equal(await page.getByText(/workshop open/i).count(), 0);
    // Revocation removes every plugin destination, not the permanent Workbench home.
    // Check the hidden mobile sidebar's DOM too, so a stale link cannot survive off-screen.
    assert.equal(await page.locator('.wb-side nav a').count(), 0);
    assert.deepEqual(await page.locator('.wb-side a').evaluateAll(links => links.map(link => ({
      href: link.getAttribute('href'), name: link.getAttribute('aria-label')
    }))), [{ href: '#/', name: 'Wiblet, home' }]);
    await mode('full');
    await role('heading', 'By form').waitFor();
  }
  assert.deepEqual(errors, []);
});
