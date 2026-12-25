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
  const table = role('table', 'Submissions');
  const group = role('combobox', 'Form');
  const search = role('searchbox', 'Search Submissions');
  const still = async (act: () => Promise<unknown>) => assert.deepEqual(await moved(page, act), []);
  const fit = async () => assert.deepEqual(await page.evaluate(() =>
    [...document.querySelectorAll('html,main,.wb-body,.wb-sift,.wb-about,.wb-row,.wb-column')]
      .filter(el => el.scrollWidth > el.clientWidth).map(el => el.className)), []);
  const capture = async (name: string) => {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(160);
      for (const width of [1280, 390, 320, 640]) {
        await page.setViewportSize({ width, height: 800 });
        await fit();
        if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, name + '-' + colorScheme + width + '.png') });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  const workshop = page.getByRole('link', { name: /Workshop enquiry.*3 submissions/ });
  await workshop.waitFor();
  await page.getByRole('link', { name: /Quick question.*4 submissions/ }).waitFor();
  await capture('overview');
  await workshop.press('Enter');
  await table.waitFor();
  assert.equal(await group.inputValue(), 'enquiry');
  assert.equal(await page.locator('tbody tr').count(), 3);
  await capture('enquiry');
  await role('link', 'Is the workshop open?').press('Enter');
  await page.getByText('Your name').waitFor();
  await page.getByText('Sample One').waitFor();
  await capture('enquiry-detail');
  await role('button', 'Back to list').press('Enter');
  await still(() => group.selectOption('question'));
  await role('link', 'Can I bring a sketchbook?').press('Enter');
  await page.getByText('What would you like to know?').waitFor();
  assert.equal(await page.getByText('Your name').count(), 0);
  assert.doesNotMatch(await page.locator('main').innerText(), /Which day|example.invalid|Sample One/);
  await capture('question-detail');
  for (const state of ['off', 'refused', 'site', 'stage', 'pin', 'revision']) {
    await mode(state);
    await page.getByText('Page unavailable').waitFor();
    assert.equal(await page.locator('.wb-side a,dl,table,.wb-row').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /example.invalid|submission|sketchbook/i);
    await mode('full');
    await table.waitFor();
  }
  await role('link', 'Open').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  await role('link', 'Are materials included?').waitFor();
  assert.equal(await group.inputValue(), 'question');
  await role('link', 'All').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4);
  await still(() => group.selectOption(''));
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 7);
  await role('columnheader', 'Form').waitFor();
  await capture('submissions');
  await page.setViewportSize({ width: 390, height: 800 });
  await role('combobox', 'Order').selectOption('1');
  await fit();
  await page.setViewportSize({ width: 1280, height: 800 });
  await still(async () => { await mode('loading'); await page.getByText('Reading the list…').waitFor({ state: 'attached' }); });
  await still(() => mode('full'));
  await still(() => role('button', 'Message').press('Enter'));
  await still(() => search.fill('workshop'));
  await role('link', 'Is the workshop open?').waitFor();
  await still(() => mode('error'));
  await still(() => role('button', 'Try again').press('Enter'));
  assert.equal(await search.inputValue(), 'workshop');
  await search.fill('missing');
  await role('button', 'Show all').press('Enter');
  await mode('empty');
  await role('button', 'Check again').press('Enter');
  await role('link', 'New').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  await role('link', 'Is the workshop open?').press('Enter');
  assert.equal(await role('button', 'Move').count(), 0);
  await mode('handler');
  await role('combobox', 'Move to').selectOption('open');
  await role('button', 'Move').press('Enter');
  await page.locator('.wb-word').filter({ hasText: 'Open' }).waitFor();
  await role('button', 'Back to list').press('Enter');
  await role('link', 'All').press('Enter');
  await role('link', 'All').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 7);
  await mode('many');
  await role('button', 'Next').waitFor();
  await still(() => role('button', 'Next').press('Enter'));
  assert.equal(await page.locator('tbody tr').count(), 1);
  await mode('long');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole('link', { name: /<script>test/ }).first().press('Enter');
  await role('button', 'Back to list').waitFor();
  await fit();
  await mode('full');
  await role('button', 'Menu').press('Enter');
  await role('link', 'Workshop follow-up').press('Enter');
  await page.getByText('New and open submissions by form.').waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  assert.doesNotMatch(await page.locator('main').innerText(), /example.invalid|Sample One|materials included/i);
  await capture('project');
  await page.getByRole('link', { name: /Quick question/ }).press('Enter');
  await role('button', 'Back to list').waitFor();
  assert.equal(await role('button', 'Move').count(), 0);
  assert.deepEqual(errors, []);
});
