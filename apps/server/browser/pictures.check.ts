import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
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
import { MEDIA } from '../../site/src/serve.ts';
import { moved } from '../../admin/browser/still.ts';
import { saved } from './editor.ts';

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
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
  await page.evaluate("location.hash = '#/exhibitions'"); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const press = (page: any, name: string | RegExp) => page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }).click();
const status = (page: any, words: string | RegExp) => page.getByRole('status').filter({ hasText: words }).first().waitFor();
const focused = (page: any) => page.evaluate('document.activeElement.textContent') as Promise<string>;
const fits = (page: any) => page.evaluate('(l => document.documentElement.scrollWidth <= innerWidth && l.scrollWidth <= l.clientWidth)(document.querySelector(".wb-library, .wb-editor"))') as Promise<boolean>;
/** The pictures in the grid, one of them, and the name of the one beside it. */
const tiles = (page: any) => page.locator('.wb-library .wb-shots a'), tile = (page: any, name: string) => tiles(page).filter({ hasText: name });
const shown = (page: any, words: string) => page.getByRole('status').getByText(words, { exact: true }).waitFor({ state: 'attached' });
const tells = (page: any, words: string) => page.locator('.wb-bar').getByRole('status').getByText(words, { exact: true }).waitFor();
const filter = (page: any, name: string) => page.getByRole('navigation', { name: 'Which media' }).getByRole('link', { name: new RegExp(`^${name}`) });
const asked = async (path: string) => owner.evaluate((path: string) => fetch(path).then(r => r.json()), path) as Promise<any>;
const listed = async (label: string) => (await asked('/api/pictures')).pictures.find((p: any) => p.label === label);
const until = async (yes: () => Promise<boolean>) => { for (let n = 0; !await yes(); n++) { if (n > 100) throw new Error('it never came to that'); await new Promise(r => setTimeout(r, 100)); } };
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
  // The grid is as it will be before a picture has come, and they fall into their places.
  await owner.route('**/api/pictures/*', async (route: any) => { await new Promise(r => setTimeout(r, 400)); await route.continue(); });
  await nav(owner, 'Media').click(); await heading(owner, 'Media'); await tiles(owner).first().waitFor(); assert.equal(await tiles(owner).count(), 3);
  assert.deepEqual(await moved(owner, () => tiles(owner).locator('img').nth(2).waitFor()), [], 'pictures arrive without moving anything'); await owner.unroute('**/api/pictures/*');
  // The answer about the first is lost on its way. Trying again can't add it twice.
  let lose = 1;
  await owner.route('**/api/pictures?*', async (route: any) => { if (!lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 201); await route.abort('connectionreset'); });
  assert.deepEqual(await moved(owner, async () => { await press(owner, 'Add media'); await owner.getByRole('dialog', { name: 'Add media' }).waitFor(); }), []);
  await owner.getByLabel('Files to add').setInputFiles([{ name: 'Wide wall.png', mimeType: 'image/png', buffer: png(3000, 300) }, { name: 'Harbour.jpg', mimeType: 'image/jpeg', buffer: await photograph() },
    { name: 'plan.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>alert(1)</script></svg>') }, { name: 'holiday.png', mimeType: 'image/png', buffer: Buffer.from('MZ not a picture') }]);
  await status(owner, '1 of 4 added. The rest say why.');
  for (const words of ['has code in it', 'can’t open it as a picture', 'may or may not have been added']) await owner.getByRole('alert').filter({ hasText: words }).waitFor();
  await press(owner, 'Try again'); await status(owner, '2 of 4 added.'); await owner.unroute('**/api/pictures?*'); await shot(owner, 'pictures-adding');
  await press(owner, 'Close'); await shown(owner, '5 of 5 shown'); assert.equal(await focused(owner), 'Add media');
  const wide = await listed('Wide wall'), harbour = await listed('Harbour');
  assert.deepEqual([wide.width, wide.height, wide.type], [2400, 240, 'image/webp']); assert.deepEqual([harbour.width, harbour.height], [40, 80], 'the right way up');
  const bytes = Buffer.from((await asked(`/api/pictures/${harbour.id}`)).src.split(',')[1], 'base64');
  assert.ok(!bytes.includes('INVENTED PLACE') && !bytes.includes('Exif'));
  const harbours = tile(owner, 'Harbour').locator('img'); await harbours.waitFor(); assert.ok(await drawn(harbours));
  await owner.getByRole('button', { name: 'Harbour needs attention' }).waitFor(); await shot(owner, 'pictures');
  // Dropped anywhere on the pictures, it is the same, and the list of the last time is gone.
  let go = () => {}; const sent = new Promise<void>(ok => { go = ok; }); await owner.route('**/api/pictures?*', async (route: any) => { await sent; await route.continue(); });
  await owner.locator('.wb-library .wb-shots-in').evaluate((box: any, data: number[]) => { const page: any = globalThis, d = new page.DataTransfer(); d.items.add(new File([new Uint8Array(data)], 'Dropped.png', { type: 'image/png' })); box.dispatchEvent(new page.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); }, [...png(30, 20)]);
  const names = () => owner.locator('.wb-library .wb-shots b').allTextContents(), order = owner.getByLabel('Order', { exact: true }), byName = ['Dropped', 'Harbour', 'Kite over a field', 'Lamp in a window', 'Stacked bowls', 'Wide wall'];
  // One that arrives after the box was closed moves nothing, so it is at the end. What was just added comes first once they close the box on it. Another order is kept in this tab.
  await status(owner, 'Adding 1 of 1.'); await press(owner, 'Close'); await until(async () => (await names()).slice(0, 2).join() === 'Harbour,Wide wall');
  assert.deepEqual(await moved(owner, async () => { go(); await shown(owner, '6 of 6 shown'); }), []); assert.equal((await names())[5], 'Dropped'); await owner.unroute('**/api/pictures?*');
  await press(owner, 'Add media'); await status(owner, '1 of 1 added.'); await press(owner, 'Close'); await until(async () => (await names()).slice(0, 3).join() === 'Dropped,Harbour,Wide wall');
  await order.selectOption({ label: 'By name' }); assert.deepEqual(await names(), byName); await shot(owner, 'media-by-name');
  await owner.reload(); await tiles(owner).first().waitFor(); assert.deepEqual(await names(), byName); await order.selectOption({ label: 'Newest first' }); assert.equal((await names())[0], 'Dropped'); assert.deepEqual(problems, []);
});

test('its words are corrected beside the others, which stay where they are, and search and the filters find it', async () => {
  await filter(owner, 'No description').click(); await shown(owner, '6 of 6 shown');
  assert.deepEqual(await moved(owner, async () => { await tile(owner, 'Harbour').click(); await owner.getByText(/^40 × 80 pixels/).waitFor(); }), [], 'opening one moves nothing');
  const [what, facts] = await Promise.all(['dt', 'dd'].map(part => owner.locator(`.wb-facts ${part}`).first().boundingBox())); assert.ok(what.x + what.width <= facts.x && Math.abs(what.y - facts.y) < 2, 'what is known of it is beside its name');
  assert.equal(await focused(owner), 'Harbour');
  const name = owner.getByRole('textbox', { name: 'Name', exact: true }), words = owner.getByRole('textbox', { name: 'Suggested description' }); await name.fill('Port'); await owner.getByRole('textbox', { name: 'Credit' }).fill('Iris Calloway');
  assert.deepEqual(await moved(owner, async () => { await words.fill('Red above blue.'); await words.blur(); await tells(owner, 'Saved'); }), [], 'and neither does saving'); await heading(owner, 'Port', 2);
  await tile(owner, 'Port').waitFor(); await shot(owner, 'picture'); // Described now, and still in the list while it is open.
  await owner.getByRole('link', { name: 'Close Port' }).click(); await shown(owner, '5 of 6 shown'); await filter(owner, 'Pictures').click(); await tile(owner, 'Port').click(); await owner.getByRole('link', { name: 'Close Port' }).click();
  await owner.locator('.wb-library .wb-shots a:focus').filter({ hasText: 'Port' }).waitFor(); // The keyboard is where it was.
  const search = owner.getByLabel('Search by name, credit, description or use'); await search.fill('calloway'); await shown(owner, '1 of 6 shown'); await search.fill('nothing like it'); await heading(owner, 'Nothing matches “nothing like it”', 2); await press(owner, 'Clear the search'); await shown(owner, '6 of 6 shown');
});

test('two people who correct the same picture both keep their words, and settle the ones that clash', async () => {
  const port = await listed('Port'); await tile(owner, 'Port').click(); const name = owner.getByRole('textbox', { name: 'Name', exact: true }), credit = owner.getByRole('textbox', { name: 'Credit' });
  const colleague = (words: object) => owner.evaluate(([id, words]: any) => fetch(`/api/pictures/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(words) }).then(r => r.json()), [port.id, words]);
  assert.equal((await colleague({ base: port.revision, label: 'Port', credit: 'Iris Calloway', alt: 'Red above blue, at dusk.' })).status, 'saved');
  await name.fill('Old port'); await name.press('Enter'); await tells(owner, 'Saved'); let now = await listed('Old port'); assert.equal(now.alt, 'Red above blue, at dusk.', 'theirs stays, and so does the new name');
  assert.equal((await colleague({ base: now.revision, label: 'Old port', credit: 'Oona Blyth', alt: now.alt })).status, 'saved');
  assert.deepEqual(await moved(owner, async () => { await credit.fill('I. Calloway'); await credit.press('Enter'); await owner.getByRole('group', { name: 'Two values for Credit' }).waitFor(); }), [], 'the question lies over the page'); await shot(owner, 'picture-two-values');
  await owner.getByRole('button', { name: /Keep what a colleague wrote/ }).click(); await owner.getByRole('group', { name: 'Two values for Credit' }).waitFor({ state: 'detached' }); assert.equal(await credit.inputValue(), 'Oona Blyth');
  await name.fill('Port'); await credit.fill('Iris Calloway'); await owner.getByRole('textbox', { name: 'Suggested description' }).fill('Red above blue.'); await owner.keyboard.press('Tab'); await tells(owner, 'Saved'); now = await listed('Port'); assert.deepEqual([now.credit, now.alt], ['Iris Calloway', 'Red above blue.']);

  // They go on typing while their words are on the way, and a colleague's arrive before the answer has been looked at.
  let meet = true, asking = false; // An earlier save can still be reading its list, so the first one after this name is there counts.
  await owner.route('**/api/pictures', async (route: any) => {
    if (meet && !asking) {
      asking = true; const at = await listed('Old port'); asking = false;
      if (at && meet) { meet = false; await credit.fill('Oona Blyth'); assert.equal((await colleague({ base: at.revision, label: 'Old port', credit: at.credit, alt: 'Red above blue, at noon.' })).status, 'saved'); }
    }
    await route.fallback();
  });
  await name.fill('Old port'); await name.press('Enter'); await until(async () => (await listed('Old port'))?.credit === 'Oona Blyth'); await owner.unroute('**/api/pictures'); await tells(owner, 'Saved');
  now = await listed('Old port'); assert.deepEqual([meet, now.credit, now.alt], [false, 'Oona Blyth', 'Red above blue, at noon.'], 'theirs is not undone');
  await name.fill('Port'); await credit.fill('Iris Calloway'); await owner.getByRole('textbox', { name: 'Suggested description' }).fill('Red above blue.'); await owner.keyboard.press('Tab'); await tells(owner, 'Saved'); now = await listed('Port');

  // What couldn't be saved waits while they look at another, asks before they leave, and goes with what a colleague did meanwhile.
  await owner.route('**/api/pictures/*', (route: any) => route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue());
  await name.fill('Old port'); await name.press('Enter'); await owner.getByText('Your words may not be saved.').waitFor();
  await tile(owner, 'Wide wall').click(); await heading(owner, 'Wide wall', 2); await tile(owner, 'Port').getByText('Your words aren’t saved', { exact: true }).waitFor(); await shot(owner, 'pictures-not-saved');
  let question = ''; owner.once('dialog', (d: any) => { question = d.message(); void d.dismiss(); }); await press(owner, 'Sign out'); assert.match(question, /aren’t saved yet/); await heading(owner, 'Media');
  await owner.unroute('**/api/pictures/*'); assert.equal((await colleague({ base: now.revision, label: 'Harbour', credit: 'Iris Calloway', alt: 'Red above blue, at dawn.' })).status, 'saved');
  await owner.evaluate("void dispatchEvent(new Event('focus'))"); await tile(owner, 'Harbour').click(); await owner.getByRole('group', { name: 'Two values for Name' }).waitFor(); now = await listed('Harbour'); assert.equal(now.alt, 'Red above blue, at dawn.', 'nothing of theirs was undone');
  // The question is still there after looking away again.
  await tile(owner, 'Wide wall').click(); await heading(owner, 'Wide wall', 2); await tile(owner, 'Harbour').click(); await owner.getByRole('button', { name: /Use yours/ }).click(); await tells(owner, 'Saved'); now = await listed('Old port'); assert.equal(now.alt, 'Red above blue, at dawn.');
  await name.fill('Port'); await owner.getByRole('textbox', { name: 'Suggested description' }).fill('Red above blue.'); await owner.keyboard.press('Tab'); await tells(owner, 'Saved'); now = await listed('Port'); assert.equal(now.alt, 'Red above blue.');
});

const cover = (page: any) => page.locator('[data-field=cover]');
const ids: { [title: string]: string } = {};
test('in an entry a picture is chosen by how it looks, by keyboard, with its suggested description, and the list still works', async () => {
  for (const title of ['Slow granite', 'A ladder for rain']) {
    await nav(owner, 'Exhibitions').click(); await press(owner, 'New exhibition'); await owner.getByLabel('Title of the new exhibition').fill(title); await press(owner, 'Create exhibition'); await heading(owner, title);
    ids[title] = new URL(owner.url()).hash.split('/').at(-1)!;
    const open = cover(owner).getByRole('button', { name: 'Choose or add a picture' }); await open.focus(); await owner.keyboard.press('Enter');
    const dialog = owner.getByRole('dialog', { name: 'Choose a picture' }); await dialog.getByLabel('Search by name, credit, description or use').fill('port'); await dialog.getByRole('status').filter({ hasText: '1 of 6 pictures' }).waitFor();
    await dialog.locator('.wb-shots button').focus(); await owner.keyboard.press('Enter'); await dialog.waitFor({ state: 'hidden' });
    assert.equal(await focused(owner), 'Choose or add a picture', 'the keyboard is back where it was');
    assert.equal(await cover(owner).getByLabel('Description for people who can’t see it').inputValue(), 'Red above blue.');
    await owner.frameLocator('iframe').getByRole('img', { name: 'Red above blue.' }).waitFor(); await saved(owner);
  }
  await cover(owner).getByLabel('Description for people who can’t see it').fill('Two colours, for this page.'); await cover(owner).getByRole('slider', { name: 'Zoom' }).fill('150'); await owner.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith('/draft')); await saved(owner);
  // Escape closes the library and nothing else.
  await press(owner, 'Choose or add a picture'); await owner.keyboard.press('Escape'); await owner.getByRole('dialog').waitFor({ state: 'hidden' }); assert.equal(await focused(owner), 'Choose or add a picture');
  // The same from beside the picture on the page. What was opened from there comes back there.
  const panel = owner.locator('.wb-above'), dialog = owner.getByRole('dialog', { name: 'Choose a picture' }), inPanel = () => owner.waitForFunction("document.activeElement?.closest('.wb-above')?.isConnected && document.activeElement.textContent === 'Choose or add a picture'");
  await owner.frameLocator('iframe').locator('[data-wb-occurrence^="cover:"]').click(); await panel.locator('[data-field=cover] :focus').waitFor(); await shot(owner, 'choose-beside');
  await panel.getByRole('button', { name: 'Choose or add a picture' }).click(); await owner.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await inPanel();
  await panel.getByRole('button', { name: 'Choose or add a picture' }).click(); await dialog.locator('.wb-shots button[aria-pressed=false]').first().click(); await dialog.waitFor({ state: 'hidden' }); await inPanel();
  const port = (await listed('Port')).id; assert.notEqual(await panel.locator('select').inputValue(), port);
  await panel.locator('select').selectOption(port); assert.equal(await panel.getByLabel('Description for people who can’t see it').inputValue(), 'Two colours, for this page.');
  await owner.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await saved(owner);
  assert.equal(await cover(owner).locator('select').inputValue(), (await listed('Port')).id); assert.deepEqual(problems, []);
});

test('it is replaced where someone wants it, with each description kept, and a colleague adds one on a phone without leaving the entry', async () => {
  await nav(owner, 'Media').click(); await tile(owner, 'Port').click(); await heading(owner, 'Port', 2);
  await owner.getByRole('list', { name: /^Used in/ }).getByRole('link', { name: /^Slow granite/ }).waitFor();
  await press(owner, 'Put another in its place'); await owner.getByRole('dialog').getByRole('button', { name: 'Wide wall' }).click(); await owner.getByRole('dialog', { name: 'Replace Port with Wide wall' }).waitFor(); await shot(owner, 'replace-before');
  await owner.getByRole('checkbox', { name: /Slow granite/ }).uncheck(); assert.deepEqual(await moved(owner, async () => { await press(owner, 'Replace in 1 place'); await status(owner, 'Replaced in 1 of 1.'); }), []); await shot(owner, 'replace'); await press(owner, 'Close');
  const body = async (title: string) => (await asked(`/api/entries/${ids[title]}/draft`)).draft.body, wide = (await listed('Wide wall')).id, port = (await listed('Port')).id;
  assert.deepEqual((await body('A ladder for rain')).cover, { asset: wide, alt: 'Two colours, for this page.' }, 'the words stay and the framing goes');
  assert.equal((await body('Slow granite')).cover.asset, port, 'the one that was unticked is as it was');
  const search = owner.getByLabel('Search by name, credit, description or use'); await search.fill('ladder'); await shown(owner, '1 of 6 shown'); await tile(owner, 'Wide wall').getByText('Used in A ladder for rain', { exact: true }).waitFor(); await shot(owner, 'media-by-use'); await search.fill('');

  await addColleague(state.database, state.secret, 'ninefold-yard', kit); const phone = await enter(kit, 390);
  await phone.goto(`${on.origin}/workbench/#/pictures`); await heading(phone, 'Media'); assert.match(phone.url(), /#\/media$/); /* Its older address, as in a kept link. */
  await phone.evaluate("location.hash = '#/pictures/~not-used'"); await phone.waitForURL(/#\/media\/~not-used$/); await phone.goBack(); await phone.waitForURL(/#\/media$/); await shown(phone, '6 of 6 shown'); assert.ok(await fits(phone), 'the grid fits a phone'); await shot(phone, 'pictures-phone');
  assert.deepEqual(await moved(phone, async () => { await tile(phone, 'Port').click(); await heading(phone, 'Port', 2); }), [], 'it comes from below, over the grid'); assert.ok(await fits(phone), 'and so does one picture'); await shot(phone, 'picture-phone');
  for (const target of await phone.locator('.wb-one').locator('button:not(.wb-sign), input, a.wb-square').all()) assert.ok((await target.boundingBox()).height >= 43.5, 'large enough to touch');
  // A hash change keeps the last Media list. Start a fresh page to exercise the first read.
  await phone.goto('about:blank');
  await phone.goto(`${on.origin}/workbench/#/exhibitions/${ids['Slow granite']}`); await heading(phone, 'Slow granite'); await press(phone, /Show fields/);
  let go = () => {}; const read = new Promise<void>(ok => { go = ok; }); await phone.route('**/api/pictures', async (route: any) => { await read; await route.continue(); });
  await press(phone, 'Choose or add a picture'); const dialog = phone.getByRole('dialog'); await dialog.getByText('Reading the pictures…').waitFor(); assert.equal(await dialog.getByRole('button', { name: 'Add a new picture' }).count(), 0);
  assert.deepEqual(await moved(phone, async () => { go(); await dialog.getByRole('button', { name: 'Add a new picture' }).waitFor(); }), [], 'the button has its room before it is there'); await phone.unroute('**/api/pictures'); await dialog.locator('.wb-shots button').first().waitFor();
  assert.ok(await dialog.evaluate((d: any) => d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth), 'all of it is in sight');
  const box = await dialog.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390); await shot(phone, 'choose-phone');
  await dialog.getByLabel('Picture to add').setInputFiles({ name: 'From a phone.png', mimeType: 'image/png', buffer: png(60, 40) }); await dialog.waitFor({ state: 'hidden' });
  const fresh = await listed('From a phone'); assert.equal(await cover(phone).locator('select').inputValue(), fresh.id); assert.equal(await cover(phone).getByText('isn’t available to you').count(), 0);
  await cover(phone).locator('.wb-thumb img').waitFor(); await saved(phone);
  assert.equal(fresh.by, 'Kit Example'); assert.deepEqual(problems, []);
});

test('after a while in which the list can’t be read, one that was added is at the end and the others stay', async () => {
  await nav(owner, 'Exhibitions').click(); await nav(owner, 'Media').click(); const names = () => owner.locator('.wb-library .wb-shots b').allTextContents(), late = owner.getByText('What you see may be out of date.'); await shown(owner, '7 of 7 shown');
  await owner.route('**/api/pictures', (route: any) => route.abort()); await press(owner, 'Add media'); await owner.getByLabel('Files to add').setInputFiles({ name: 'Late.png', mimeType: 'image/png', buffer: png(20, 20) });
  await status(owner, '1 of 1 added.'); await late.waitFor(); await press(owner, 'Close'); await owner.unroute('**/api/pictures');
  assert.deepEqual(await moved(owner, async () => { await owner.evaluate("dispatchEvent(new Event('focus'))"); await shown(owner, '8 of 8 shown'); }), []); assert.equal((await names())[7], 'Late');
  await owner.getByLabel('Order', { exact: true }).selectOption({ label: 'By name' }); await owner.getByLabel('Order', { exact: true }).selectOption({ label: 'Newest first' }); assert.equal((await names())[0], 'Late'); assert.deepEqual(problems, []);
});

test('a drawing keeps its sharp edges and what is inside it, and even one that nobody checked runs nothing at an address of its own', async () => {
  const inner = `data:image/png;base64,${png(4, 3).toString('base64')}`, svg = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 40 20">${inside}</svg>`;
  const mark = svg(`<style>.a{fill:#0a0}</style><rect id="r" class="a" width="20" height="20"/><use xlink:href="#r" x="20"/><image width="4" height="4" xlink:href="${inner}"/><text x="4" y="12" font-size="6">Hill</text>`);
  await press(owner, 'Add media'); await owner.getByLabel('Files to add').setInputFiles({ name: 'Mark.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(mark) });
  await status(owner, '1 of 1 added.'); await owner.getByRole('note').filter({ hasText: 'turn the text into outlines' }).waitFor(); await shot(owner, 'media-svg-added'); await press(owner, 'Close'); await shown(owner, '9 of 9 shown');
  await tile(owner, 'Mark').click(); await heading(owner, 'Mark', 2); await owner.getByText(/^A drawing, sharp at any size/).waitFor(); await owner.locator('.wb-one img').waitFor(); await shot(owner, 'media-svg');
  const { src } = await asked(`/api/pictures/${(await listed('Mark')).id}`);
  /** Two points of it as a page shows it, four times as large: the part that is repeated, and the picture inside it. */
  const drawnAt = await owner.evaluate(async (src: string) => {
    const page: any = globalThis, img = new page.Image(); img.src = src; await img.decode();
    const canvas = page.document.createElement('canvas'); canvas.width = 160; canvas.height = 80; const pen = canvas.getContext('2d'); pen.drawImage(img, 0, 0, 160, 80);
    return [img.naturalWidth, img.naturalHeight, [...pen.getImageData(150, 70, 1, 1).data], [...pen.getImageData(4, 4, 1, 1).data].join() !== [...pen.getImageData(4, 70, 1, 1).data].join()];
  }, src);
  assert.deepEqual(drawnAt, [40, 20, [0, 170, 0, 255], true]);

  // The public site’s own headers, on what a project could bring without asking.
  let reached = 0; const hostile = svg(`<script>document.documentElement.setAttribute('data-ran', '1'); fetch('/reached')</script><image href="/reached" width="9" height="9" onload="document.documentElement.setAttribute('data-ran', '2')" onerror="document.documentElement.setAttribute('data-ran', '3')"/><style>@import "/reached";</style><rect width="40" height="20" onclick="1"/>`);
  const site = createServer((req, res) => { if (req.url === '/reached') reached++; res.writeHead(200, { ...MEDIA, 'content-type': 'image/svg+xml' }).end(req.url === '/x.svg' ? hostile : mark); }); await new Promise<void>(ok => { site.listen(0, '127.0.0.1', ok); });
  const at = `http://127.0.0.1:${(site.address() as { port: number }).port}`, visitor = await (await browser.newContext()).newPage();
  try {
    await visitor.goto(`${at}/x.svg`); await visitor.waitForTimeout(300); assert.deepEqual([await visitor.evaluate("document.documentElement.localName + document.documentElement.hasAttribute('data-ran')"), reached], ['svgfalse', 0]);
    await visitor.goto(`${at}/mark.svg`); assert.equal(await visitor.evaluate("document.querySelector('image').getBBox().width"), 4); if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'svg-by-itself.png') });
  } finally { await visitor.close(); site.closeAllConnections(); site.close(); }
  assert.deepEqual(problems, []);
});
