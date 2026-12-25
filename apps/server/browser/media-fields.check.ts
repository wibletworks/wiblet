import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moved } from '../../admin/browser/still.ts';
import { PDF } from '../test/documents-kit.ts';
import { ada, bring, coded, entry, on, site } from '../test/entry-pages-kit.ts';
import { saved, sign } from './editor.ts';

// A document and a film on a page in Chromium: an owner adds the fields, a template shows them, an editor fills them, and a
// visitor gets both. The real server and a new database. The players’ own servers are doubles that count who asks.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
writeFileSync(entry, `import ${JSON.stringify(fileURLToPath(new URL('../../admin/connected/installed.tsx', import.meta.url)))};`);
const CODE = "export const desk = page('desk', '/desk', 'Downloads', html`<h1>${title}</h1><p>${document('prices')}</p>${video('tour')}`);";
let ends = 0, browser: any, owner: any; const problems: string[] = [], asked: string[] = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
afterEach(async () => { if (owner) { await shot(owner, `end-${++ends}`); if (problems.length) console.error(problems.join('\n')); } });

async function look(width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage(); page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.stack ?? e.message)); page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.route(/youtube|vimeo|ytimg/, (route: any) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '<h1>The player</h1>' }); });
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).first().click();
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const cell = (page: any, id: string) => page.locator(`[data-field="${id}"]`), film = (page: any) => cell(page, 'tour').locator('input').first();

test('an owner adds both kinds of field, and the form says what each holds', { timeout: 60_000 }, async () => {
  owner = await look(); await owner.goto(`${on.origin}/workbench/`); for (const [label, text] of [['Email', ada.email], ['Password', ada.password]] as const) await owner.getByLabel(label).fill(text);
  await press(owner, 'Sign in'); await nav(owner, 'Settings').click(); await nav(owner, 'Collections and fields').click(); await owner.locator('.wb-rows').getByRole('link', { name: /^Exhibitions/ }).click(); await press(owner, 'Add a field');
  const form = owner.getByRole('dialog', { name: 'Add a field to exhibitions' }); await form.getByLabel('Name of the field').fill('Leaflet'); await form.getByRole('radio', { name: 'A film' }).check(); await form.getByRole('radio', { name: 'A document' }).check(); await shot(owner, 'field-kinds');
  await form.getByRole('button', { name: 'Add the field' }).click(); await owner.getByRole('status').filter({ hasText: 'Leaflet is now a field of exhibitions.' }).first().waitFor();
  assert.match(await bring(coded(CODE, 'desk')), /Downloads/);
});

test('a document is added from its field, and the preview shows the link', async () => {
  await owner.goto(`${on.origin}/workbench/#/pages`); await owner.reload(); await owner.locator('main').getByRole('link', { name: /^Downloads/ }).first().click(); await owner.getByRole('heading', { name: 'Downloads', level: 1 }).waitFor();
  await cell(owner, 'prices').getByRole('button', { name: 'Choose or add a document' }).click(); const dialog = owner.getByRole('dialog', { name: 'Choose a document' }); await dialog.getByText('There are no documents for you to use yet.').waitFor();
  await dialog.locator('input[type=file]').setInputFiles({ name: 'Price list.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF) }); await dialog.waitFor({ state: 'hidden' }); await saved(owner);
  const frame = owner.frameLocator('.wb-page iframe'); await frame.getByText('Price list (PDF, 1 kB)').waitFor(); assert.equal(await cell(owner, 'prices').getByRole('combobox').evaluate((s: any) => s.selectedOptions[0].textContent), 'Price list (PDF, 1 kB)');
  assert.deepEqual(await moved(owner, async () => { await cell(owner, 'prices').getByLabel('What the link says').fill('What we charge'); await saved(owner); await frame.getByText('What we charge (PDF, 1 kB)').waitFor(); }), []);
});

test('an ordinary address becomes a film, one from elsewhere is refused in words, and nothing is asked of anybody', async () => {
  await film(owner).fill('https://example.test/film'); await film(owner).press('Tab'); await sign(owner, 'tour', /Paste the address of a film on YouTube or Vimeo/); await shot(owner, 'film-wrong');
  assert.deepEqual(await moved(owner, async () => { await film(owner).fill('https://youtu.be/abc_DEF-123?si=share&t=4'); await film(owner).press('Enter'); await cell(owner, 'prices').getByLabel('What the link says').focus(); await sign(owner, 'tour', /Give this film a title/); }), []);
  assert.equal(await film(owner).inputValue(), 'https://www.youtube.com/watch?v=abc_DEF-123'); await cell(owner, 'tour').getByLabel('Title, which visitors see before it plays').fill('Round the yard'); await saved(owner);
  await cell(owner, 'tour').getByRole('link', { name: /Look at it on YouTube/ }).waitFor();
  const still = owner.frameLocator('.wb-page iframe').getByRole('img', { name: 'Round the yard' }); await still.waitFor(); const box = await still.boundingBox(); assert.ok(Math.abs(box.width / box.height - 16 / 9) < .02, JSON.stringify(box)); await still.scrollIntoViewIfNeeded(); await shot(owner, 'media-fields');
  await owner.setViewportSize({ width: 390, height: 844 }); await owner.waitForTimeout(400); assert.ok(await owner.evaluate('document.documentElement.scrollWidth <= innerWidth')); await film(owner).scrollIntoViewIfNeeded(); await shot(owner, 'media-fields-phone'); await owner.setViewportSize({ width: 1280, height: 860 }); assert.deepEqual([asked, problems], [[], []]);
});

test('a visitor opens the document, and only pressing the film asks YouTube', async () => {
  await owner.getByRole('link', { name: 'Review and publish' }).click(); const all = owner.getByRole('checkbox', { name: /^Everything/ }).first(); await all.waitFor(); if (!await all.isChecked()) await all.click(); await owner.getByRole('checkbox', { name: 'Use the new page design' }).check(); await shot(owner, 'media-review');
  await owner.getByRole('button', { name: /^Publish \d+ changes? to Test site$/ }).click(); await owner.getByRole('heading', { name: 'Published and checked', level: 2 }).waitFor();
  const visitor = await look(); await visitor.goto(`${site.origin}/desk`); const link = visitor.getByRole('link', { name: 'What we charge (PDF, 1 kB)' });
  // A document is a navigation. The public site's policy intentionally blocks scripted fetches.
  const address = new URL(await link.getAttribute('href'), site.origin);
  assert.equal(address.origin, site.origin);
  const got = await visitor.request.get(address.href, { maxRedirects: 0 });
  assert.deepEqual([got.status(), got.headers()['content-type'], await got.text()], [200, 'application/pdf', PDF]);
  await visitor.frameLocator('iframe').getByRole('link').waitFor(); await shot(visitor, 'media-visitor'); assert.deepEqual(asked, []);
  await link.focus(); await visitor.keyboard.press('Tab'); await visitor.keyboard.press('Enter'); await visitor.frameLocator('iframe').getByRole('heading', { name: 'The player' }).waitFor(); assert.match(asked.join(), /^https:\/\/www\.youtube-nocookie\.com\/embed\/abc_DEF-123\?/); assert.deepEqual(problems, []);
  const [opened] = await Promise.all([visitor.waitForResponse(address.href), link.click()]);
  assert.equal(opened.status(), 200);
  assert.equal(opened.request().isNavigationRequest(), true);
});
