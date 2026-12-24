import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { colleagueLogin } from '../src/local.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { png } from '../test/picture-kit.ts';

// Pictures in Chromium, on an imported site: added from files, described, found, chosen in an entry and replaced. The real
// server and a new database. Nothing is a double but one lost answer.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-pictures-')), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = colleagueLogin(work);
let state: Installation, on: Running, browser: any, owner: any;
const problems: string[] = [];
before(async () => {
  state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'));
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/gallery'));
  browser = await chromium.launch(); owner = await enter(ada);
});
after(async () => { await browser?.close(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

async function enter(who: { email: string; password: string }, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${on.origin}/workbench/`);
  for (const [label, text] of [['Email', who.email], ['Password', who.password]] as const) await page.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const press = (page: any, name: string | RegExp) => page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }).click();
const status = (page: any, words: string | RegExp) => page.getByRole('status').filter({ hasText: words }).first().waitFor();
const saved = (page: any) => page.locator('.wb-status').getByText(/Saved to draft/).waitFor();
const focused = (page: any) => page.evaluate('document.activeElement.textContent') as Promise<string>;
const fits = (page: any) => page.evaluate('(l => document.documentElement.scrollWidth <= innerWidth && l.scrollWidth <= l.clientWidth)(document.querySelector(".wb-list, .wb-editor"))') as Promise<boolean>;
const asked = async (path: string) => owner.evaluate((path: string) => fetch(path).then(r => r.json()), path) as Promise<any>;
const listed = async (label: string) => (await asked('/api/pictures')).pictures.find((p: any) => p.label === label);
const drawn = (at: any) => at.evaluate((i: any) => i.complete && i.naturalWidth > 0);

/** A photograph as a phone keeps it: on its side, with a mark that says so and a place in its details. */
async function photograph() {
  const plain = Buffer.from(await owner.evaluate(async () => {
    const page: any = globalThis, canvas = page.document.createElement('canvas'); canvas.width = 80; canvas.height = 40;
    const pen = canvas.getContext('2d'); pen.fillStyle = '#f00'; pen.fillRect(0, 0, 40, 40); pen.fillStyle = '#00f'; pen.fillRect(40, 0, 40, 40);
    return canvas.toDataURL('image/jpeg', .95).split(',')[1];
  }) as string, 'base64');
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]), details = Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from('INVENTED PLACE')]);
  return Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, details.length + 2 >> 8, details.length + 2 & 255]), details, plain.subarray(2)]);
}

test('several files are added at once: turned upright, made smaller, without the camera’s details, and each with its own answer', async () => {
  await nav(owner, 'All pictures').click(); await heading(owner, 'Pictures'); await status(owner, '3 pictures');
  // The answer about the first is lost on its way. Trying again can't add it twice.
  let lose = 1;
  await owner.route('**/api/pictures?*', async (route: any) => { if (!lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 201); await route.abort('connectionreset'); });
  await owner.getByLabel('Pictures to add').setInputFiles([{ name: 'Wide wall.png', mimeType: 'image/png', buffer: png(3000, 300) }, { name: 'Harbour.jpg', mimeType: 'image/jpeg', buffer: await photograph() },
    { name: 'plan.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }, { name: 'holiday.png', mimeType: 'image/png', buffer: Buffer.from('MZ not a picture') }]);
  await status(owner, '1 of 4 added. See below for the rest.');
  for (const words of ['can hold a program', 'can’t open it as a picture', 'may or may not have been added']) await owner.getByRole('alert').filter({ hasText: words }).waitFor();
  await press(owner, 'Try again'); await status(owner, '2 of 4 added.'); await owner.unroute('**/api/pictures?*'); await status(owner, '5 pictures');
  const wide = await listed('Wide wall'), harbour = await listed('Harbour');
  assert.deepEqual([wide.width, wide.height, wide.type], [2400, 240, 'image/webp']); assert.deepEqual([harbour.width, harbour.height], [40, 80], 'the right way up');
  const bytes = Buffer.from((await asked(`/api/pictures/${harbour.id}`)).src.split(',')[1], 'base64');
  assert.ok(!bytes.includes('INVENTED PLACE') && !bytes.includes('Exif'));
  const tile = owner.locator('.wb-pictures a', { hasText: 'Harbour' }); await tile.locator('img').waitFor(); assert.ok(await drawn(tile.locator('img')));
  await press(owner, 'Clear this list'); assert.equal(await focused(owner), 'Add pictures'); await shot(owner, 'pictures');
  // Dropped on the box, it is the same.
  await owner.locator('.wb-drop').evaluate((box: any, data: number[]) => { const page: any = globalThis, d = new page.DataTransfer(); d.items.add(new File([new Uint8Array(data)], 'Dropped.png', { type: 'image/png' })); box.dispatchEvent(new page.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); }, [...png(30, 20)]);
  await status(owner, '6 pictures'); assert.deepEqual(problems, []);
});

test('its words are corrected, and search finds it by them', async () => {
  await press(owner, 'Clear this list'); await owner.locator('.wb-pictures a', { hasText: 'Harbour' }).click(); await heading(owner, 'Harbour'); await owner.getByText(/40 × 80 pixels/).waitFor();
  await owner.getByLabel('Name', { exact: true }).fill('Port'); await owner.getByLabel('Credit').fill('Iris Calloway'); await owner.getByLabel('Suggested description').fill('Red above blue.'); await press(owner, 'Save the words');
  await status(owner, 'Saved. Lists of pictures have these words now.'); await heading(owner, 'Port'); await shot(owner, 'picture');
  await owner.getByRole('main').getByRole('link', { name: 'All pictures' }).click(); await heading(owner, 'Pictures');
  await owner.waitForFunction('document.activeElement.textContent.startsWith("Port")', undefined, { timeout: 5000 }); // The keyboard is where it was.
  await owner.getByLabel('Search by name, credit or description').fill('calloway'); await status(owner, '1 of 6 pictures'); await owner.getByLabel('Search by name, credit or description').fill('');
});

const cover = (page: any) => page.locator('[data-field=cover]');
const ids: { [title: string]: string } = {};
test('in an entry a picture is chosen by how it looks, by keyboard, with its suggested description, and the list still works', async () => {
  for (const title of ['Slow granite', 'A ladder for rain']) {
    await nav(owner, 'All exhibitions').click(); await owner.getByLabel('Title of the new exhibition').fill(title); await press(owner, 'Create exhibition'); await heading(owner, title);
    ids[title] = new URL(owner.url()).hash.split('/').at(-1)!;
    const open = cover(owner).getByRole('button', { name: 'Choose or add a picture' }); await open.focus(); await owner.keyboard.press('Enter');
    const dialog = owner.getByRole('dialog', { name: 'Choose a picture' }); await dialog.getByLabel('Search by name, credit or description').fill('port'); await dialog.getByRole('status').filter({ hasText: '1 of 6 pictures' }).waitFor();
    await dialog.locator('.wb-pictures button').focus(); await owner.keyboard.press('Enter'); await dialog.waitFor({ state: 'hidden' });
    assert.equal(await focused(owner), 'Choose or add a picture', 'the keyboard is back where it was');
    assert.equal(await cover(owner).getByLabel('Description for people who can’t see it').inputValue(), 'Red above blue.');
    await owner.frameLocator('iframe').getByRole('img', { name: 'Red above blue.' }).waitFor(); await saved(owner);
  }
  await cover(owner).getByLabel('Description for people who can’t see it').fill('Two colours, for this page.'); await cover(owner).getByRole('slider', { name: 'Zoom' }).fill('150'); await owner.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith('/draft')); await saved(owner);
  // Escape closes the library and nothing else.
  await press(owner, 'Choose or add a picture'); await owner.keyboard.press('Escape'); await owner.getByRole('dialog').waitFor({ state: 'hidden' }); assert.equal(await focused(owner), 'Choose or add a picture');
  assert.equal(await cover(owner).locator('select').inputValue(), (await listed('Port')).id); assert.deepEqual(problems, []);
});

test('it is replaced where someone wants it, with each description kept, and a colleague adds one on a phone without leaving the entry', async () => {
  await nav(owner, 'All pictures').click(); await owner.locator('.wb-pictures a', { hasText: 'Port' }).click(); await heading(owner, 'Port');
  await owner.getByRole('list', { name: 'Where it is used' }).getByRole('link', { name: 'Slow granite' }).waitFor();
  await press(owner, 'Choose the new picture'); await owner.getByRole('dialog').getByRole('button', { name: 'Wide wall' }).click();
  await owner.getByRole('checkbox', { name: /Slow granite/ }).uncheck(); await press(owner, 'Replace in 1 place'); await status(owner, 'Replaced in 1 of 1.'); await shot(owner, 'replace');
  const body = async (title: string) => (await asked(`/api/entries/${ids[title]}/draft`)).draft.body, wide = (await listed('Wide wall')).id, port = (await listed('Port')).id;
  assert.deepEqual((await body('A ladder for rain')).cover, { asset: wide, alt: 'Two colours, for this page.' }, 'the words stay and the framing goes');
  assert.equal((await body('Slow granite')).cover.asset, port, 'the one that was unticked is as it was');

  await addColleague(state.database, state.secret, 'ninefold-yard', kit); const phone = await enter(kit, 390);
  await phone.goto(`${on.origin}/workbench/#/pictures`); await heading(phone, 'Pictures'); await status(phone, '6 pictures'); assert.ok(await fits(phone), 'the grid fits a phone'); await shot(phone, 'pictures-phone');
  await phone.locator('.wb-pictures a', { hasText: 'Port' }).click(); await heading(phone, 'Port'); assert.ok(await fits(phone), 'and so does one picture'); await shot(phone, 'picture-phone');
  for (const target of await phone.getByRole('main').locator('button, .wb-tick').all()) assert.ok((await target.boundingBox()).height >= 43.5, 'large enough to touch');
  await phone.goto(`${on.origin}/workbench/#/exhibitions/${ids['Slow granite']}`); await heading(phone, 'Slow granite'); await press(phone, /Show fields/);
  await press(phone, 'Choose or add a picture'); const dialog = phone.getByRole('dialog'); await dialog.locator('.wb-pictures button').first().waitFor();
  const box = await dialog.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390); await shot(phone, 'choose-phone');
  await dialog.getByLabel('Picture to add').setInputFiles({ name: 'From a phone.png', mimeType: 'image/png', buffer: png(60, 40) }); await dialog.waitFor({ state: 'hidden' });
  const fresh = await listed('From a phone'); assert.equal(await cover(phone).locator('select').inputValue(), fresh.id); assert.equal(await cover(phone).getByText('isn’t available to you').count(), 0);
  await cover(phone).locator('.wb-thumb img').waitFor(); await saved(phone);
  assert.equal(fresh.by, 'Kit Example'); assert.deepEqual(problems, []);
});
