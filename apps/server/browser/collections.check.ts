import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { colleagueLogin } from '../src/local.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { moved } from '../../admin/browser/still.ts';
import { saved } from './editor.ts';

// The whole journey in Chromium, on an imported site that has no artists: its owner makes them while everything runs. The
// real server, a new database and the test site as it is served. Nothing is a double but one lost answer.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-collections-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = colleagueLogin(work);
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, browser: any, owner: any;
const problems: string[] = [];
before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/quarry-steps'));
  await openPublishing(state.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await on?.stop(); await site?.stop().catch(() => {}); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

async function enter(who: { email: string; password: string }, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  await page.goto(`${on.origin}/workbench/`);
  for (const [label, text] of [['Email', who.email], ['Password', who.password]] as const) await page.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor(); await page.evaluate("location.hash = '#/exhibitions'"); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).click();
const status = (page: any, words: string | RegExp) => page.getByRole('status').filter({ hasText: words }).first().waitFor();
const visit = async (path: string) => (await fetch(new URL(path, site.origin))).text();
/** To a place in the site’s own list. The settings have another list, with the way back. */
const to = async (page: any, name: string) => { const back = nav(page, 'Back to the site'); if (await back.count()) await back.click(); await nav(page, name).click(); };
const added = async (page: any, kind: string, first: string, title: string) => {
  await to(page, `${kind[0]!.toUpperCase()}${kind.slice(1)}s`); await press(page, `New ${kind}`); await page.getByLabel(`${first} of the new ${kind}`).fill(title); await press(page, `Create ${kind}`); await heading(page, title);
  return new URL(page.url()).hash.split('/').at(-1)!;
};
/** Opens an entry through its list. */
const open = async (page: any, list: string, title: string) => { await to(page, list); await page.locator('.wb-entries').getByRole('link', { name: title }).click(); await heading(page, title); };
const structure = async (page: any) => { await to(page, 'Settings'); await nav(page, 'Collections and fields').click(); await heading(page, 'Collections and fields'); };
/** One collection’s own screen among those. */
const fields = async (page: any, plural: string) => { await structure(page); await page.locator('.wb-rows').getByRole('link', { name: new RegExp(`^${plural}`) }).click(); await heading(page, plural); };
const pick = async (page: any, exhibition: string, label: string) => { await open(page, 'Exhibitions', exhibition); await page.getByRole('combobox', { name: 'Artist', exact: true }).selectOption({ label }); await saved(page); };
let slow = '', rain = '', iris = '';

test('the owner makes Artist, links it, adds one and picks them in two exhibitions, with nothing restarted', async () => {
  owner = await enter(ada);
  for (const title of ['Slow granite', 'A ladder for rain']) {
    const id = await added(owner, 'exhibition', 'Title', title); if (slow) rain = id; else slow = id;
    for (const [name, words] of [['Opens', '14 aug 2027'], ['Closes', '3 oct 2027']]) { await owner.getByRole('textbox', { name, exact: true }).fill(words); await owner.keyboard.press('Enter'); }
    await owner.locator('[data-field=cover] select').selectOption('cut-stone');
    await owner.locator('[data-field=cover]').getByLabel('Description for people who can’t see it').fill('Stone, cut in steps.');
    await owner.getByRole('textbox', { name: 'Description', exact: true }).fill('Work made slowly.'); await saved(owner);
  }
  await addColleague(state.database, state.secret, 'quarry-steps', kit);

  await structure(owner);
  await press(owner, 'New collection');
  assert.deepEqual(await moved(owner, async () => { await press(owner, 'Make the collection'); await owner.locator('.wb-dialog .wb-said').getByText(/\w/).waitFor(); }), [], 'a refusal has its own room');
  await owner.getByLabel('What its first field is called').fill('Full name'); await owner.getByLabel('Who can add and correct them').selectOption('owners');
  await press(owner, 'Cancel'); await press(owner, 'New collection');
  assert.deepEqual([await owner.getByLabel('What its first field is called').inputValue(), await owner.getByLabel('Who can add and correct them').inputValue()], ['Full name', 'owners'], 'closing the window keeps every choice');
  await owner.getByLabel('What its first field is called').fill('Name'); await owner.getByLabel('Who can add and correct them').selectOption('creators');
  await owner.getByLabel('What one is called').fill('Artist');
  assert.equal(await owner.getByLabel('What several are called').inputValue(), 'Artists');
  // The answer is lost on its way. Trying again can't make a second one.
  let lose = 1;
  await owner.route('**/api/schema', async (route: any) => {
    if (route.request().method() !== 'POST' || !lose) return route.continue();
    lose--; assert.equal((await route.fetch()).status(), 200); await route.abort('connectionreset');
  });
  await press(owner, 'Make the collection');
  // Closing the window doesn’t hide that nobody knows.
  await owner.getByRole('dialog').getByRole('alert').getByText('may or may not have been done').waitFor(); await press(owner, 'Cancel');
  await owner.locator('.wb-notice').filter({ hasText: '“New collection” may or may not have been done' }).getByRole('button', { name: 'Open it again' }).click();
  await press(owner, 'Cancel'); assert.equal(await owner.evaluate('document.activeElement.textContent'), 'New collection', 'the keyboard has somewhere to be');
  await owner.getByRole('button', { name: 'Open it again' }).click();
  await owner.getByRole('dialog').getByRole('alert').filter({ hasText: 'may or may not have been done' }).getByRole('button', { name: 'Try again' }).click();
  await status(owner, 'Artists is made, and is under Content back at the site.'); await owner.unroute('**/api/schema');
  await heading(owner, 'Artists'); await owner.getByText('Not on the site').first().waitFor(); // It opens on its own screen, and no page shows any yet.
  await structure(owner); assert.equal(await owner.locator('.wb-rows').getByRole('link', { name: /^Artists/ }).count(), 1, 'one, not two');

  await fields(owner, 'Exhibitions'); await press(owner, 'Add a field');
  const form = owner.getByRole('dialog', { name: 'Add a field to exhibitions' });
  // The page's one place for an artist isn't given to just any link.
  const place = form.getByLabel('Where the page shows it'), shows = () => place.evaluate((s: any) => s.selectedOptions[0].text);
  await form.getByLabel('Name of the field').fill('Venue'); await form.getByRole('radio', { name: 'A link' }).check(); await form.getByLabel('What it links to').selectOption({ label: 'Artists' }); assert.equal(await shows(), 'Nowhere yet');
  await form.getByLabel('Name of the field').fill('Artist'); assert.equal(await shows(), 'As “Artist”'); await shot(owner, 'structure');
  await press(owner, 'Add the field'); await status(owner, 'Artist is now a field of exhibitions.');
  assert.equal(await owner.evaluate('document.activeElement.textContent'), 'Add a field', 'the keyboard is where it was');
  await owner.locator('.wb-rows li').filter({ hasText: 'A link to artists' }).getByText('On the site', { exact: true }).waitFor();

  iris = await added(owner, 'artist', 'Name', 'Iris Calloway');
  await owner.getByText('Nothing you can see uses this yet.').waitFor();
  assert.equal(await owner.locator('iframe').count(), 0, 'an artist has no page of its own');
  for (const exhibition of ['Slow granite', 'A ladder for rain']) { await pick(owner, exhibition, 'Iris Calloway'); await owner.frameLocator('iframe').getByText('Iris Calloway', { exact: true }).waitFor(); }
  await open(owner, 'Artists', 'Iris Calloway');
  const used = owner.getByRole('region', { name: 'Where this artist is used' });
  await used.getByRole('link', { name: 'Slow granite' }).waitFor(); await used.getByRole('link', { name: 'A ladder for rain' }).waitFor(); await shot(owner, 'artist');
  // More than fit on its line wait behind a button. The titles are invented here, and two are alike.
  await owner.route('**/uses', async (route: any) => { const said = await (await route.fetch()).json(); await route.fulfill({ json: { ...said, uses: ['Slow granite', 'A ladder for rain', 'Salt paper', 'Twins', 'Twins'].map((title, n) => ({ ...said.uses[0], id: `use-${n}`, title })) } }); });
  await used.getByRole('button', { name: '2 more' }).click(); assert.equal(await used.getByRole('group').getByRole('button', { name: 'Twins' }).count(), 2);
  await owner.keyboard.press('Escape'); await owner.unroute('**/uses'); await used.getByRole('button', { name: '2 more' }).waitFor({ state: 'detached' });
  await used.getByRole('link', { name: 'Slow granite' }).click(); await heading(owner, 'Slow granite'); assert.equal(await owner.locator('.wb-uses').count(), 0, 'that was about the artist');
  await added(owner, 'artist', 'Name', 'Oona Blyth'); await owner.getByText('Nothing you can see uses this yet.').waitFor();
  await open(owner, 'Artists', 'Iris Calloway'); await used.getByRole('link', { name: 'Slow granite' }).waitFor(); assert.equal(await owner.locator('.wb-uses').count(), 1, 'one entry’s places at a time');
  assert.deepEqual(problems, []);
});

test('both pages go out with the artist, a corrected name waits for its own release, and an earlier one brings the old name back', async () => {
  const send = async (exhibition: string, ticks: 'all' | string[]) => {
    await open(owner, 'Exhibitions', exhibition); await owner.getByRole('link', { name: 'Review and publish' }).click(); await heading(owner, 'Review changes');
    const boxes = owner.getByRole('checkbox'); await boxes.first().waitFor();
    for (const box of await boxes.all()) { const name = await box.evaluate((b: any) => b.closest('label')?.innerText ?? b.getAttribute('aria-label') ?? ''); if (ticks === 'all' ? true : ticks.some(t => name.includes(t))) await box.check(); }
    await owner.getByRole('button', { name: /^Publish \d+ changes? to Test site$/ }).click(); await published();
  };
  const publish = async () => { await press(owner, 'Approve this copy for Test site'); await press(owner, 'Publish to Test site'); await published(); };
  const published = () => owner.getByText('Published and checked').first().waitFor({ timeout: 20_000 });
  await send('Slow granite', 'all');
  for (const id of [slow, rain]) assert.match(await visit(`/exhibitions/${id}`), /Iris Calloway/);

  await open(owner, 'Artists', 'Iris Calloway'); await owner.getByRole('textbox', { name: 'Name', exact: true }).fill('Iris Galloway'); await saved(owner);
  for (const id of [slow, rain]) assert.match(await visit(`/exhibitions/${id}`), /Iris Calloway/, 'visitors keep the name that was approved');
  await send('A ladder for rain', 'all');
  for (const path of ['/', `/exhibitions/${slow}`, `/exhibitions/${rain}`]) assert.match(await visit(path), /Iris Galloway/, path);

  await to(owner, 'Releases'); await press(owner, 'Bring back t-1'); await press(owner, 'Make a fixed copy for approval'); await publish();
  for (const id of [slow, rain]) assert.match(await visit(`/exhibitions/${id}`), /Iris Calloway/);
  await open(owner, 'Artists', 'Iris Galloway'); // The draft keeps the correction.
  assert.deepEqual(problems, []);
});

test('a second person has the same collections, sees a rename and a new field while they work, and can’t change either', async () => {
  const page = await enter(kit, 390);
  await page.getByRole('button', { name: 'Menu' }).click(); await nav(page, 'Artists').waitFor();
  await nav(page, 'Settings').click(); await heading(page, 'Your account'); await page.getByRole('button', { name: 'Menu' }).click(); assert.equal(await nav(page, 'Collections and fields').count(), 0, 'only an owner has that');
  await nav(page, 'Back to the site').click(); await page.getByRole('button', { name: 'Menu' }).click(); await open(page, 'Artists', 'Iris Galloway');
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'it fits a phone');
  const [words, button] = await Promise.all([page.locator('.wb-uses>div'), page.getByRole('button', { name: 'Menu' })].map(at => at.boundingBox()));
  assert.ok(words.x >= button.x + button.width, 'Menu covers no words'); await shot(page, 'artist-phone');

  await fields(owner, 'Exhibitions'); await press(owner, 'More for Artist'); await press(owner, 'Change its name or help');
  await owner.getByLabel('Name of the field').fill('Made by'); await press(owner, 'Save the words'); await status(owner, 'Artist is now called Made by.');
  await fields(owner, 'Artists'); await press(owner, 'Add a field');
  const form = owner.getByRole('dialog', { name: 'Add a field to artists' }); await form.getByLabel('Name of the field').fill('Born in'); await form.getByRole('button', { name: 'Add the field' }).click(); await status(owner, 'Born in is now a field of artists.');
  // On a tablet the confirmation stays in sight at the foot of the sheet while the list scrolls, until it is closed.
  await owner.setViewportSize({ width: 760, height: 900 }); await owner.locator('.wb-kindin').evaluate((l: any) => { l.scrollTop = 300; });
  const [line, sheet] = await Promise.all([owner.getByRole('status').filter({ hasText: 'Born in is now' }), owner.getByRole('main')].map(at => at.boundingBox()));
  assert.ok(line.y > sheet.y + sheet.height - 90 && line.y + line.height <= sheet.y + sheet.height, `at ${line.y}, in a sheet that ends at ${sheet.y + sheet.height}`);
  await press(owner, 'Close'); await owner.getByRole('status').filter({ hasText: 'Born in is now' }).waitFor({ state: 'detached' });
  await page.getByRole('textbox', { name: 'Born in', exact: true }).fill('Hull'); await saved(page);
  // The order is the server’s too, and the second person has it without asking.
  await press(owner, 'Add a field'); await owner.getByLabel('Name of the field').fill('Lives in'); await press(owner, 'Add the field'); await status(owner, 'Lives in is now a field of artists.');
  await press(owner, 'More for Lives in'); await press(owner, 'Move up'); await owner.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor();
  const shown = async (): Promise<string> => (await page.locator('[data-field]').evaluateAll((all: any[]) => all.map(e => e.innerText.split('\n')[0].trim()))).join();
  for (let n = 0; !(await shown()).includes('Lives in,Born in'); n++) { assert.ok(n < 60, `the new order reaches them: ${await shown()}`); await page.waitForTimeout(500); }
  await owner.evaluate("location.hash = '#/structure'"); await heading(owner, 'Collections and fields');
  for (const width of [390, 320]) { await owner.setViewportSize({ width, height: 900 }); assert.ok(await owner.getByRole('heading', { name: 'Collections and fields', level: 1 }).evaluate((h: any) => h.scrollWidth <= h.clientWidth), `the whole title at ${width}`); }
  await owner.setViewportSize({ width: 390, height: 900 }); await owner.locator('.wb-rows').getByRole('link', { name: /^Exhibitions/ }).click(); await press(owner, 'Add a field');
  assert.ok(await owner.evaluate('[".wb-kindin", ".wb-dialog"].every(s => (l => l.scrollWidth <= l.clientWidth)(document.querySelector(s)))'), 'Structure fits a phone, with a form open'); await shot(owner, 'structure-phone');
  assert.deepEqual(problems, []);
});

test('a field that is put away leaves every form at once, says where visitors still have it, goes when that is published, and comes back whole', async () => {
  const page = await enter(kit); await open(page, 'Exhibitions', 'A ladder for rain'); await page.getByRole('combobox', { name: 'Made by', exact: true }).waitFor();
  const send = async () => { await open(owner, 'Exhibitions', 'A ladder for rain'); await owner.getByRole('link', { name: 'Review and publish' }).click(); await heading(owner, 'Review changes'); await owner.getByRole('checkbox', { name: 'Everything in A ladder for rain' }).waitFor();
    if (await owner.getByRole('button', { name: 'Show changes in A ladder for rain' }).getAttribute('aria-expanded') === 'false') await press(owner, 'Show changes in A ladder for rain'); assert.equal(await owner.getByRole('checkbox', { name: /Made by/ }).isChecked(), true, 'it starts ticked, with no choice to make'); await shot(owner, 'put-away-review');
    await owner.getByRole('button', { name: /^Publish \d+ changes? to Test site$/ }).click(); await owner.getByText('Published and checked').first().waitFor({ timeout: 20_000 }); };
  const window = owner.getByRole('dialog'), about = owner.getByRole('complementary', { name: 'The chosen field' }), title = () => owner.locator('.wb-rows').getByRole('link', { name: /^Made by/ });
  await owner.setViewportSize({ width: 1440, height: 900 }); await owner.keyboard.press('Escape'); await fields(owner, 'Exhibitions'); await press(owner, 'More for Made by'); await press(owner, 'Put away');
  await window.getByText('In 2 of 2 exhibitions').waitFor(); await window.getByText('On 2 exhibitions.').waitFor(); await window.getByText('A ladder for rain and Slow granite').waitFor(); await window.getByRole('button', { name: 'Put away' }).click();
  await status(owner, 'Made by is put away. Test site still has it, until you publish that under Changes.'); await owner.getByText('Still on the site').waitFor();
  await page.getByRole('combobox', { name: 'Made by', exact: true }).waitFor({ state: 'detached', timeout: 20_000 }); assert.equal(await page.getByText('Put away').count(), 0, 'nobody else is told of it');
  for (const id of [slow, rain]) assert.match(await visit(`/exhibitions/${id}`), /Iris Calloway/, 'the site stays as it is');
  await send(); assert.doesNotMatch(await visit(`/exhibitions/${rain}`), /Iris Calloway/); assert.match(await visit(`/exhibitions/${slow}`), /Iris Calloway/);
  await fields(owner, 'Exhibitions'); await title().click(); await about.getByText('On 1 exhibition.').waitFor(); await about.getByText('Slow granite').waitFor();
  await about.getByRole('button', { name: 'Bring back' }).click(); await window.getByRole('button', { name: 'Bring back' }).click(); await status(owner, 'Made by is back, with everything in it.');
  await page.getByRole('combobox', { name: 'Made by', exact: true }).waitFor({ timeout: 20_000 }); assert.equal(await page.getByRole('combobox', { name: 'Made by', exact: true }).evaluate((s: any) => s.selectedOptions[0].text), 'Iris Galloway', 'with what was in it');
  await send(); assert.match(await visit(`/exhibitions/${rain}`), /Iris Calloway/);
  assert.deepEqual(problems, []);
});

test('with management stopped, visitors still have both pages', async () => {
  await on.stop();
  for (const id of [slow, rain]) assert.match(await visit(`/exhibitions/${id}`), /Iris Calloway/);
  await on.stop().catch(() => {}); on = undefined!;
});
