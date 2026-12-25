import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { preview } from './resend-preview.mjs';
import { moved } from './still.ts';

test('Resend offline settings and local captures', async t => {
  const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const folder = await preview();
  t.after(() => rm(folder, { recursive: true, force: true }));
  const errors: string[] = [];
  const base = pathToFileURL(join(folder, 'index.html')).href;
  const allowed = ['index.html', 'main.js', 'main.css'].map(file => pathToFileURL(join(folder, file)).pathname);
  await Promise.all(['light', 'dark'].map(async colorScheme => {
    const context = await browser.newContext({ offline: true, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', (route: any) => {
      const url = new URL(route.request().url());
      if (url.protocol === 'file:' && allowed.includes(url.pathname)) return route.continue();
      errors.push(url.pathname);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    page.on('pageerror', (error: Error) => errors.push(error.message));
    const open = async (fixture = '') => {
      await page.goto(base + '?fixture=' + fixture);
      await page.getByRole('heading', { level: 1 }).waitFor();
    };
    const provider = page.getByRole('combobox', { name: 'Email provider' });
    const capture = page.getByRole('button', { name: 'Capture test' });
    const check = async (name: string) => {
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('html,main,h1,.wb-body,.wb-card,.wb-setting,.wb-filters')]
        .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className)), []);
      if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, 'resend-' + name + '-' + colorScheme + '.png') });
    };
    for (const width of [1280, 390, 320, 640]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await open();
      assert.equal(await provider.inputValue(), 'off');
      assert.ok(await capture.isDisabled());
      if (width === 1280) await check('unselected-' + width);
      await provider.focus();
      assert.deepEqual(await moved(page, () => provider.press('r')), []);
      assert.equal(await provider.inputValue(), 'resend');
      assert.deepEqual(await moved(page, () => capture.press('Enter')), []);
      await page.getByRole('link', { name: 'Activity (1)' }).waitFor();
      await check('settings-' + width);
      if (width === 390) {
        await page.getByText('Local capture').scrollIntoViewIfNeeded();
        await page.getByText('Example', { exact: true }).scrollIntoViewIfNeeded();
        await check('sender-' + width);
      }
      await page.getByRole('link', { name: 'Activity (1)' }).press('Enter');
      await page.getByText('Captured locally').waitFor();
      await check('activity-' + width);
      await page.getByRole('link', { name: 'Production' }).press('Enter');
      await page.getByText('No tests yet').waitFor();
      await page.goto(base + '?fixture=#/resend/production');
      await page.getByText('Installed · Off').waitFor();
      assert.ok(await capture.isDisabled());
      await check('production-' + width);
      assert.ok(await provider.isDisabled());
      await page.getByRole('link', { name: 'Dev' }).press('Enter');
      await page.getByText('Unavailable', { exact: true }).first().waitFor();
      assert.ok(await provider.isDisabled());
      await page.getByRole('link', { name: 'Test', exact: true }).press('Enter');
      await page.getByRole('link', { name: 'Activity (1)' }).waitFor();
      await page.getByRole('combobox', { name: 'From address' }).selectOption('office@example.invalid');
      assert.ok(await capture.isDisabled());
      assert.equal(await provider.inputValue(), 'off');
      await provider.selectOption('resend');
      await page.getByRole('link', { name: 'Activity (1)' }).press('Enter');
      await page.getByText('hello@example.invalid').waitFor();
      assert.equal(await page.getByText('office@example.invalid').count(), 0);
    }
    await open('denied');
    await page.getByText('Access denied').waitFor();
    assert.equal(await page.locator('input,select,.wb-setting').count(), 0);
    await open('loading');
    await page.getByText('Reading settings…').waitFor({ state: 'attached' });
    await open('failed');
    await page.getByText('Try again').press('Enter');
    await provider.waitFor();
    await open('empty');
    assert.ok(await provider.isDisabled());
    await open();
    await provider.selectOption('resend');
    for (let i = 1; i <= 30; i++) await capture.press('Enter');
    await page.getByRole('link', { name: 'Activity (30)' }).waitFor();
    assert.ok(await capture.isDisabled());
    await context.close();
  }));
  assert.deepEqual(errors, []);
});
