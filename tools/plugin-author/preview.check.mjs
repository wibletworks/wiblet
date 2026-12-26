// Opens the made file as an author does, from disk and without a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { moved } from '../../apps/admin/browser/still.ts';

const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT, 'package.json'))('playwright');

test('an author sees their pages as a reader, as someone who may move, and as nobody', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-preview-'));
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); rmSync(dir, { recursive: true, force: true }); });
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', import.meta.url)), join(dir, 'made')]);
  const run = (...args) => execFileSync(process.execPath, [join(dir, 'made/cli.mjs'), ...args], { cwd: dir });
  run('new', 'guest-notes', '--publisher', 'sample');
  const manifest = join(dir, 'guest-notes/package/plugin.json');
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"Guest Notes"', '"Guest <img src=x> Notes"'));
  run('preview', 'guest-notes');

  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const wrong = [], address = pathToFileURL(join(dir, 'guest-notes/preview.html')).href;
  page.on('pageerror', error => wrong.push(error.message));
  page.on('console', message => wrong.push(message.text()));
  page.on('request', request => { if (request.url().split('#')[0] !== address) wrong.push('Asked for ' + request.url()); });
  await page.goto(address);
  const role = (type, name) => page.getByRole(type, { name, exact: true });
  const choose = (label, value) => role('combobox', label).selectOption({ label: value });

  await role('table', 'Messages').waitFor();
  assert.equal(await role('table', 'Messages').getByRole('row').count(), 21); // The size in pages.json, and the headings.
  await page.getByText('Guest <img src=x> Notes').first().waitFor();
  assert.equal(await page.locator('main b, img').count(), 0);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1280, 640, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('html,main,.wb-body,.wb-sift,.wb-about')].every(e => e.scrollWidth <= e.clientWidth)), true, colorScheme + width);
      if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, 'plugin-preview-' + colorScheme + width + '.png') });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });

  // A reader opens one by keyboard and finds nothing to move it with.
  const first = role('table', 'Messages').getByRole('link').first();
  await first.focus(); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Back to list' }).waitFor();
  assert.equal(await role('button', 'Move').count(), 0);
  await choose('Person', 'May read and move');
  await page.getByLabel('Move to').selectOption('spam');
  await role('button', 'Move').press('Enter');
  await page.locator('dd').filter({ hasText: 'Spam' }).waitFor();
  await role('button', 'Back to list').press('Enter');

  // The site's own view shows the same entries and was never given the move.
  await role('link', 'Inbox').click();
  await page.getByRole('heading', { name: 'Inbox' }).waitFor();
  await page.locator('.wb-entries a').first().click();
  await role('button', 'Back to list').waitFor();
  assert.equal(await role('button', 'Move').count(), 0);
  await role('link', 'Messages').click();
  await role('table', 'Messages').waitFor();

  for (const [list, words] of [['Empty', 'No messages yet'], ['Can’t be read', 'Can’t read the list'], ['Still reading', 'Reading the list…']]) {
    assert.deepEqual(await moved(page, () => choose('List', list)), []);
    await page.getByText(words).first().waitFor({ state: 'attached' });
    await choose('List', 'Full');
    await role('table', 'Messages').waitFor();
  }
  await choose('Person', 'May do nothing');
  await page.getByText('Page unavailable').waitFor();
  assert.equal(await role('link', 'Messages').count() + await role('link', 'Inbox').count(), 0);
  assert.deepEqual(wrong, []);
});
