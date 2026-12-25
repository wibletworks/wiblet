import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readInstallation } from '../src/installation.ts';
import { compose, freePort } from '../src/local.ts';
import { saved } from './editor.ts';

// No doubles: the documented commands on a new, empty database, the real server and the Workbench in Chromium.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), dir = join(root, '.wiblet-local/setup-check/');
const PORT = String(await freePort()), SITE_PORT = String(await freePort()), siteUrl = `http://127.0.0.1:${SITE_PORT}`, url = `http://127.0.0.1:${PORT}/workbench/`;
const env = { ...process.env, WIBLET_LOCAL_COPY: '1', PORT, SITE_PORT }, tool = join(root, 'apps/server/src/wiblet.ts');
const printed: string[] = [];
let server: ChildProcess | undefined, site: ChildProcess | undefined, browser: any, page: any;

const wiblet = async (...args: string[]) => (await promisify(execFile)('node', [tool, ...args], { cwd: root, env })).stdout;
async function start() {
  server = spawn('node', [tool, 'start'], { cwd: root, env });
  await new Promise<void>((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${printed.join('')}`)));
    let now = ''; // From this process only, so an earlier address never counts as this start.
    for (const from of [server!.stdout!, server!.stderr!]) from.on('data', d => { printed.push(String(d)); now += d; if (now.includes(url)) ok(); });
  });
}
async function stop() { if (server?.exitCode === null) { const gone = once(server, 'close'); server.kill('SIGINT'); await gone; } }
/** Only this check’s own copy, which nothing else uses. */
function wipe() {
  const old = readInstallation<any>(dir);
  if (old) compose(old, 'down', '--volumes');
  const bridge = join(dir, 'bridge/keeper/test/state.json');
  if (existsSync(bridge)) compose(JSON.parse(readFileSync(bridge, 'utf8')), 'down', '--volumes');
  rmSync(dir, { recursive: true, force: true });
}
before(async () => { wipe(); await start(); browser = await chromium.launch(); page = await visit(1440, 900); });
after(async () => { await browser?.close(); if (site?.exitCode === null) { const gone = once(site, 'close'); site.kill('SIGINT'); await gone; } await stop(); wipe(); });

const problems: string[] = [];
async function visit(width: number, height: number, more: object = {}) {
  const p = await (await browser.newContext({ viewport: { width, height }, ...more })).newPage();
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e: Error) => problems.push(e.message));
  p.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await p.goto(url);
  return p;
}
const shot = async (p: any, name: string) => { if (process.env.WIBLET_SHOTS) await p.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
/** Playwright’s own message about a failed `fill` quotes what was typed. */
const type = (p: any, label: string, text: string) => p.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });

const inventory = () => page.getByRole('region', { name: 'This installation' }).locator('.wb-setting').evaluateAll((rows: any[]) => rows.flatMap(r => [r.querySelector('b').textContent, r.querySelector('.wb-control').textContent])) as Promise<string[]>;
const nav = (p: any, name: string) => p.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });

test('an empty installation is claimed with a code from this computer, and is still empty', async () => {
  await page.getByRole('heading', { name: 'Welcome to Wiblet' }).waitFor();
  await page.getByText('pnpm wiblet claim', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Sign in' }).count(), 0);
  const told = await wiblet('claim'), code = /^\S+/.exec(told)![0], [which] = /installation [0-9a-f]{8}/.exec(told)!;
  await page.getByText(which, { exact: true }).waitFor(); // The page and the terminal name the same one.
  await type(page, 'Code', 'AAAA-AAAA-AAAA'); await page.getByRole('button', { name: 'Go on' }).click(); await type(page, 'Your name', ada.name); await type(page, 'Email', ada.email); await type(page, 'Password', ada.password);
  await page.getByRole('button', { name: 'Claim it' }).click();
  await page.getByText('That code isn’t right, or it has ended.').waitFor();
  await shot(page, 'setup-claim');
  await type(page, 'Code', code); await page.getByRole('button', { name: 'Go on' }).click(); await page.getByRole('button', { name: 'Claim it' }).click();
  await page.getByRole('heading', { name: 'Where does your site come from?' }).waitFor();
  await shot(page, 'setup-choose');
  // Its settings are at their own address until there is a site. The first launch itself has a check of its own.
  await page.goto(`${page.url().split('#')[0]}#/installation`);
  await page.getByRole('heading', { name: 'General', level: 1, exact: true }).waitFor();
  await page.locator('.wb-person').getByText(ada.email).waitFor();
  assert.deepEqual(await inventory(), ['Site', 'None yet', 'Plugins', 'None installed', 'Source', 'Source code']);
  await shot(page, 'setup-empty');
  // Everyone else now gets sign-in, and no second code exists.
  const other = await visit(390, 844);
  await other.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  await other.getByText(`This is ${which}, which has an owner.`).waitFor();
  await other.context().close();
  await assert.rejects(wiblet('claim'), /has an owner already/);
  assert.ok(!printed.join('').includes(code) && !printed.join('').includes(ada.password));
  assert.deepEqual(problems, []);
});

test('a broken import changes nothing, and a sound one brings the site to the open page', async () => {
  assert.equal(await page.getByRole('region', { name: 'Bring in a site' }).getByRole('link', { name: 'Choose' }).getAttribute('href'), '#/start', 'first-launch.check.ts goes on from there');
  const broken = join(dir, 'broken');
  cpSync(join(root, 'projects/gallery'), broken, { recursive: true });
  const file = join(broken, 'template/site.ts');
  writeFileSync(file, readFileSync(file, 'utf8').replace('./components/cover.ts', './components/covr.ts'));
  await assert.rejects(wiblet('import', broken), /site\.ts:1:23: There is no \.\/components\/covr\.ts beside template\/site\.ts/);
  await page.reload();
  await page.getByRole('heading', { name: 'General', level: 1, exact: true }).waitFor();
  assert.deepEqual((await inventory()).slice(0, 2), ['Site', 'None yet']);

  assert.match(await wiblet('import', 'projects/gallery'), /Ninefold Yard is imported: 7 fields, 3 pictures and what its fields can choose from: artists \(3\)\.\nIt has no exhibitions yet/);
  assert.match(await wiblet('add-colleague'), /There are none to edit yet, so run this again after the first/);
  // Without a reload.
  await page.locator('.wb-site').getByText('Ninefold Yard').waitFor();
  await nav(page, 'Back to the site').click(); await page.getByRole('link', { name: 'There are none yet.' }).click(); await page.getByText('There are no exhibitions yet.').waitFor();
  await nav(page, 'Settings').click(); await nav(page, 'General').click();
  await page.getByRole('region', { name: 'This installation' }).getByText('Ninefold Yard', { exact: true }).waitFor();
  assert.deepEqual((await inventory()).slice(2), ['Exhibitions', 'None yet', 'Plugins', 'None installed', 'Source', 'Source code']);
  await shot(page, 'setup-imported');
});

test('the owner makes the first exhibition and sees it in the imported template, on a phone too', async () => {
  await nav(page, 'Back to the site').click(); await nav(page, 'Exhibitions').click();
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Salt paper');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor();
  const frame = page.frameLocator('iframe'), box = (name: string) => page.getByRole('textbox', { name, exact: true });
  // What is still missing is said in the site's own words.
  await frame.getByText('No description yet').waitFor(); await frame.getByText('No cover yet').waitFor();
  assert.equal(await box('Room').count(), 1, 'a field only this site has');
  await page.getByRole('combobox', { name: 'Artist' }).selectOption({ label: 'Oona Blyth' });
  await box('Opens').fill('14 aug 2027'); await page.keyboard.press('Enter');
  await box('Closes').fill('3 oct 2027'); await page.keyboard.press('Enter');
  await box('Room').fill('Rope room');
  await page.locator('[data-field=cover] select').selectOption('stacked-bowls');
  await page.locator('[data-field=cover]').getByLabel('Description for people who can’t see it').fill('Four bowls in a stack.');
  await box('Description').fill('Bowls, and what they carried.');
  await saved(page);
  const reads = async (f: any) => { for (const words of ['Salt paper', 'Oona Blyth', '14 August 2027', '3 October 2027', 'Rope room', 'Bowls, and what they carried.']) await f.getByText(words, { exact: true }).first().waitFor();
    const image = f.getByRole('img', { name: 'Four bowls in a stack.' }); await image.waitFor(); assert.ok(await image.evaluate((i: any) => i.complete && i.naturalWidth > 0)); };
  await reads(frame);
  assert.equal(await frame.getByText(/Alder Street|Alex Lee/).count(), 0, 'nothing of the local example');
  // The page leads back to the site's own field, and a text it prints as it is can be typed in right there.
  await frame.getByText('3 October 2027', { exact: true }).click(); await page.locator('.wb-above [data-field=closes] :focus').waitFor(); // The page's message to the Workbench takes a moment.
  await page.keyboard.press('Escape'); await page.locator('.wb-above').waitFor({ state: 'detached' }); // The dates' fields lie over the room.
  await frame.getByText('Rope room', { exact: true }).click(); await frame.locator('.room[contenteditable]').waitFor();
  await page.keyboard.press('End'); await page.keyboard.type(' too'); await page.waitForFunction(() => (globalThis as any).document.querySelector('[data-field=room][data-current] input')?.value === 'Rope room too');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter'); await frame.locator('.room:focus').getByText('Rope room', { exact: true }).waitFor(); await page.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor();
  await shot(page, 'setup-edited');

  const phone = await visit(390, 844);
  await type(phone, 'Email', ada.email); await type(phone, 'Password', ada.password);
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await phone.getByRole('button', { name: 'Menu' }).click(); await nav(phone, 'Exhibitions').click(); await phone.locator('.wb-entries').getByRole('link', { name: 'Salt paper' }).click();
  const small = phone.frameLocator('iframe');
  await reads(small);
  const width = await small.locator('html').evaluate((e: any) => [e.scrollWidth, e.clientWidth]);
  assert.ok(width[1] <= 390 && width[0] <= width[1], `the page fits, ${width}`);
  await shot(phone, 'setup-phone');
  await phone.context().close();
  assert.deepEqual(problems, []);
});

test('it is all there after a restart', async () => {
  await stop(); await start();
  await page.reload();
  await page.frameLocator('iframe').getByText('Bowls, and what they carried.').waitFor();
  assert.match(await wiblet('import', 'projects/gallery'), /is here already/);
  // It knows where the site came from, also after an update from somewhere else in projects/.
  assert.match(await wiblet('pull'), /is here already, as it is/); await wiblet('update', 'projects/gallery'); assert.match(await wiblet('pull'), /is here already, as it is/);
  assert.deepEqual(problems, []);
});

test('a second person joins from the command and both see one edit', async () => {
  assert.match(await wiblet('add-colleague'), /They can edit the one there is now/);
  const said = await wiblet('add-colleague'), file = /Sign-in details: (.+)\n/.exec(said)![1]!, kit = JSON.parse(readFileSync(file, 'utf8'));
  assert.match(said, /invented second person/); assert.ok(!said.includes(kit.password));
  const theirs = await visit(1280, 800);
  await type(theirs, 'Email', kit.email); await type(theirs, 'Password', kit.password);
  await theirs.getByRole('button', { name: 'Sign in' }).click();
  await nav(theirs, 'Exhibitions').click(); await theirs.locator('.wb-entries').getByRole('link', { name: 'Salt paper' }).click();
  await theirs.getByRole('textbox', { name: 'Room', exact: true }).fill('Upper loft');
  await page.frameLocator('iframe').getByText('Upper loft', { exact: true }).waitFor(); // The owner’s page, left open.
  await nav(theirs, 'Settings').click(); await theirs.getByRole('heading', { name: 'Your account', level: 1 }).waitFor(); assert.equal(await nav(theirs, 'General').count(), 0, 'only an owner has the rest');
  await theirs.context().close();
  assert.deepEqual(problems, []);
});

test('the owner publishes the imported site’s pages, and they stay up when Wiblet stops', async () => {
  assert.match(await wiblet('publishing'), /The owner can now prepare, approve and publish/);
  site = spawn('node', [tool, 'site'], { cwd: root, env });
  await new Promise<void>((ok, no) => { site!.once('close', code => no(new Error(`the test site ended with ${code}`))); site!.stdout!.on('data', d => { if (String(d).includes(siteUrl)) ok(); }); });
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`${siteUrl}/exhibitions`);
  assert.equal(await visitor.getByText('Salt paper').count(), 0);

  await page.evaluate('dispatchEvent(new Event("focus"))'); // As coming back from the terminal does. No reload.
  await page.getByRole('link', { name: 'Review and publish' }).click();
  await page.getByRole('heading', { name: 'Review changes' }).waitFor();
  await page.getByRole('checkbox', { name: 'Everything in Salt paper' }).check(); // One tick for all of it.
  await page.getByText('All 7 changes go out').waitFor(); await page.getByRole('button', { name: 'Show changes in Salt paper' }).click();
  // What a field links to is named, although this site's lists are only on the server.
  for (const words of ['Oona Blyth', 'Stacked bowls, described as “Four bowls in a stack.”']) await page.getByRole('table', { name: 'Changes in Salt paper' }).getByText(words, { exact: true }).waitFor();
  await shot(page, 'setup-review');
  await page.getByRole('button', { name: /^Publish \d changes to Test site$/ }).click();
  await page.getByRole('table', { name: 'What goes out' }).getByText('Oona Blyth').waitFor();
  await page.getByRole('heading', { name: 'Published and checked' }).waitFor();
  await shot(page, 'setup-published');

  await stop(); // The server and its database.
  await visitor.goto(`${siteUrl}/exhibitions`);
  await visitor.getByRole('link', { name: 'Salt paper' }).click();
  for (const words of ['Oona Blyth', '14 August 2027', 'Upper loft', 'Bowls, and what they carried.']) await visitor.getByText(words, { exact: true }).first().waitFor();
  assert.ok(await visitor.getByRole('img', { name: 'Four bowls in a stack.' }).evaluate((i: any) => i.complete && i.naturalWidth > 0));
  await shot(visitor, 'setup-visitor');
  await visitor.context().close();
  assert.deepEqual(problems, []);
});
