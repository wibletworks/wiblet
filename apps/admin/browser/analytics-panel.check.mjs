// Run from apps/admin with the repository's local browser test tools.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const { build } = createRequire(import.meta.url)('esbuild');
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT, 'package.json'))('playwright');

test('keyboard preview and apply against a scoped local client, including a narrow screen', async () => {
  const bundle = await build({ stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import { createRoot } from 'react-dom/client';
    import { AnalyticsPanel } from './src/ui/AnalyticsPanel.tsx';
    import { mock } from '../../plugins/posthog/reference.mts';
    const id = n => String(n).repeat(32);
    const stage = mock({ installation:id(1), site:id(2), instance:id(3), stage:'test' },
      { page:id(4), release:id(5), templateVersion:id(6), contentRevision:id(7) });
    let c = stage.grant('operator', ['inspect','plan','configure'], 100);
    const root = createRoot(document.querySelector('main'));
    function draw(request) {
      root.render(<AnalyticsPanel view={c.admin(request).model} onChange={draw} />);
    }
    window.readOnly = () => {
      c = stage.grant('operator', ['inspect'], 10);
      draw({operation:'inspect'});
    };
    window.revoke = () => {
      stage.revoke('operator');
      draw({operation:'inspect'});
    };
    draw({operation:'inspect'});
  ` }, bundle: true, write: false, jsx: 'automatic', platform: 'browser' });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 375, height: 780 } });
    page.setDefaultTimeout(3000);
    await page.setContent('<main class="wb-app"></main>');
    for (const file of ['src/ui/admin.css', 'connected/plugins.css']) {
      await page.addStyleTag({ content: readFileSync(file, 'utf8') });
    }
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByRole('region', { name: 'Analytics' }).waitFor();
    const cdp = await page.context().newCDPSession(page);
    const tree = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n => !n.ignored);
    const has = (nodes, role, name) => nodes.some(n => n.role.value === role && n.name?.value === name);
    const before = await tree();
    assert.ok(has(before, 'region', 'Analytics'));
    assert.ok(has(before, 'group', 'Test'));
    assert.ok(has(before, 'button', 'Preview change'));
    assert.ok(before.some(n => n.role.value === 'status' && n.properties.some(
      p => p.name === 'live' && p.value.value === 'polite')));
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'Preview change');
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Preview only. Proposed mode capture at generation 2. Current generation 1.' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'Start capture');
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Stop capture' }).waitFor();
    assert.equal(await page.locator(':focus').innerText(), 'Stop capture');
    assert.equal(await page.getByText('Conversions').count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Capture is off' }).waitFor();
    assert.equal(await page.getByText('Conversions').count(), 0);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Stop capture' }).waitFor();
    await page.evaluate(() => window.readOnly());
    await page.getByRole('button').first().waitFor({ state: 'detached' });
    const readOnly = await tree();
    assert.ok(has(readOnly, 'StaticText', 'Conversions'));
    assert.ok(has(readOnly, 'StaticText', '0'));
    assert.ok(!readOnly.some(n => n.role.value === 'button'));
    await page.evaluate(() => window.revoke());
    await page.getByRole('region', { name: 'Analytics' }).waitFor({ state: 'detached' });
    const revoked = await tree();
    assert.ok(!has(revoked, 'region', 'Analytics') && !has(revoked, 'StaticText', 'Conversions'));
  } finally { await browser.close(); }
});
