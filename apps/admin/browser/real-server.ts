import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The real thing, with synthetic data: Better Auth, the local server, PostgreSQL and Chromium, through a full restart.
 * Uses the checkout’s own private database and writes to its one exhibition. Not part of `test:browser`: run it on purpose,
 * after `pnpm local:fixture`. WIBLET_CHECKOUT points at another checkout that has `apps/server`.
 */
const root = process.env.WIBLET_CHECKOUT ?? fileURLToPath(new URL('../../../', import.meta.url));
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const login = JSON.parse(readFileSync(join(root, '.wiblet-local/fixture-login.json'), 'utf8')) as { email: string; password: string };
const PORT = process.env.PORT ?? '4329', url = `http://127.0.0.1:${PORT}/workbench/`;
let server: ChildProcess | null = null, browser: any;

async function start() {
  server = spawn(process.execPath, ['apps/server/src/local.ts', 'start'], { cwd: root, env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
  let said = '';
  server.stdout!.on('data', d => { said += d; });
  for (let i = 0; i < 900 && !said.includes('Local Workbench'); i++) {
    if (server.exitCode !== null) throw new Error('The server stopped while starting');
    await new Promise(r => setTimeout(r, 100));
  }
  assert.match(said, /Local Workbench/); assert.doesNotMatch(said, /no connected Workbench/);
}
/** Stops the server and its database. The volume stays. */
async function stop() { if (server?.exitCode === null) { const gone = once(server, 'exit'); server.kill('SIGTERM'); await gone; } server = null; }
before(async () => { await start(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await stop(); });

const visit = async (size = { width: 1440, height: 900 }) => {
  const context = await browser.newContext({ viewport: size }), page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url);
  return { context, page, errors, frame: page.frameLocator('iframe') };
};
const signIn = async (page: any, password = login.password) => {
  await page.getByLabel('Email').fill(login.email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
};
/** A server with a list gets a new exhibition through the screen. One without opens its only draft. Returns which it was. */
const begin = async (page: any, title: string) => {
  const create = page.getByRole('button', { name: 'New exhibition' });
  await create.or(field(page, 'Title')).first().waitFor();
  const list = await create.isVisible();
  if (list) { await create.click(); await page.getByLabel('Title of the new exhibition').fill(title); await page.getByRole('button', { name: 'Create exhibition' }).click(); }
  await field(page, 'Title').waitFor();
  return list;
};
const field = (page: any, name: string) => page.getByRole('textbox', { name, exact: true });
/** Settled, with nothing newer waiting. The line says “Saved” for a moment before an edit is noticed. */
const saved = async (page: any) => { await page.waitForTimeout(700); await page.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor(); };
const shot = (page: any, name: string) => process.env.WIBLET_SHOTS && page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) });

test('sign in, save, restart everything, and reopen the same draft and page', async () => {
  const stamp = new Date().toISOString(), title = `Low water ${stamp}`;
  const words = `Synthetic run ${stamp}`, later = `${words}, continued`;
  const { page, frame, errors, context } = await visit();
  await signIn(page, 'not the password');
  await page.getByText('Check your email, password and any required code.').waitFor();
  await signIn(page);
  const list = await begin(page, title);
  if (list) assert.equal(await field(page, 'Title').inputValue(), title, 'the stored title came back');
  console.log(list ? 'Server with a list: created an exhibition' : 'Server with one draft');
  await field(page, 'Title').fill(title);
  await field(page, 'Opens').fill('12 feb 2027'); await page.keyboard.press('Enter');
  await field(page, 'Closes').fill('4 apr 2027'); await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Artist' }).selectOption('alex-lee');
  await page.locator('[data-field=cover] select').selectOption('tide-lines');
  await field(page, 'Description').fill(words);
  await frame.getByText(words).waitFor(); await saved(page);

  // The server and its database go away with an edit on screen. It is kept, not called saved, and settles afterwards.
  await stop();
  await field(page, 'Description').fill(later);
  await page.locator('.wb-notice').getByText(/No answer from the server/).waitFor();
  await start();
  await page.getByRole('button', { name: 'Try now' }).click().catch(() => {}); // It may have asked again by itself.
  await saved(page);

  const other = await visit();
  await signIn(other.page);
  if (list) await other.page.locator('.wb-entries').getByRole('link', { name: title }).click();
  await other.frame.getByRole('heading', { name: title }).waitFor();
  await other.frame.getByText('12 February').waitFor(); await other.frame.getByText('Alex Lee').waitFor();
  await other.frame.getByText(later).waitFor(); await other.frame.locator('img').waitFor();
  assert.equal(await field(other.page, 'Description').inputValue(), later);
  await shot(other.page, 'real-reopened');

  await other.page.getByRole('button', { name: 'Sign out' }).click();
  await other.page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  assert.doesNotMatch(await other.page.evaluate(() => document.documentElement.innerText + JSON.stringify({ ...sessionStorage })), /Low water|Synthetic run/);
  assert.equal(await other.page.evaluate(() => fetch('/api/draft').then(r => r.status)), 401);
  // One person’s other browser is a separate session.
  await field(page, 'Title').fill('Low water again'); await saved(page);
  assert.deepEqual([...errors, ...other.errors], []);
  await context.close(); await other.context.close();
});

test('two exhibitions keep their own cover and artist, and the server refuses one that isn’t on its list', async t => {
  const { page, frame, errors, context } = await visit();
  await signIn(page);
  await page.getByRole('button', { name: 'New exhibition' }).or(field(page, 'Title')).first().waitFor();
  const lists = await page.evaluate(() => Promise.all(['cover', 'artist'].map(f => fetch(`/api/exhibitions/tides/choices/${f}`).then(async r => r.ok ? (await r.json()).choices : null))));
  const [covers, artists] = lists;
  // The list has names. Each picture comes by itself.
  for (const c of covers ?? []) c.src ??= (await page.evaluate((id: string) => fetch(`/api/pictures/${id}`).then(r => r.json()), c.value)).src;
  if (!covers && !artists) { await context.close(); return t.skip('This server has no lists'); }
  assert.ok(covers?.length > 1 && artists?.length > 1, 'this person needs the example’s covers and artists');
  const stamp = new Date().toISOString(), cover = page.locator('[data-field=cover]'), artist = page.getByRole('combobox', { name: 'Artist', exact: true });
  const nav = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click();
  const open = async (title: string) => { await nav('Exhibitions'); await page.locator('.wb-entries').getByRole('link', { name: title }).click(); };
  const image = (value: string) => covers.find((c: any) => c.value === value).src as string;
  const shows = async (asset: string, name: string) => { await frame.locator(`img[src="${image(asset)}"]`).waitFor(); await frame.locator('.by').getByText(name, { exact: true }).waitFor(); };
  const make = async (title: string, asset: string, who: string, name: string) => {
    if (await page.locator('.wb-entries').count() === 0) await nav('Exhibitions');
    await page.locator('.wb-entries').waitFor(); // Leaving waits for a save, with the last exhibition still on screen.
    await begin(page, title); await frame.getByRole('heading', { name: title }).waitFor();
    await cover.locator('select').selectOption(asset); await cover.getByLabel('Description for people who can’t see it').fill(`Synthetic, ${title}`);
    await artist.selectOption(who); await shows(asset, name); await saved(page);
    return new URL(page.url()).hash.split('/').at(-1)!;
  };
  const one = `Flood ${stamp}`, two = `Ebb ${stamp}`;
  const first = await make(one, 'tide-lines-red', 'alex-lee', 'Alex Lee'), second = await make(two, 'river-banks', 'sam-ray', 'Sam Ray');
  assert.notEqual(first, second); assert.equal(await page.getByText(/built-in examples/).count(), 0, 'these came from the server');
  await open(one); await shows('tide-lines-red', 'Alex Lee'); await open(two); await shows('river-banks', 'Sam Ray');
  const stored = (id: string) => page.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(r => r.json()), id);
  const before = await stored(first);

  // Only the list is made out of date here. The refusal is the server’s own.
  await page.route('**/choices/cover', async (route: any) => {
    const said = await (await route.fetch()).json(); said.choices.push({ value: 'withdrawn', label: 'withdrawn.svg', src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>' });
    await route.fulfill({ json: said });
  });
  await open(one); await cover.locator('option', { hasText: 'withdrawn.svg' }).waitFor({ state: 'attached' });
  await page.unroute('**/choices/cover');
  await field(page, 'Description').fill('Typed beside it.'); await cover.locator('select').selectOption('withdrawn');
  await cover.getByText(/isn’t available to you/).waitFor(); await frame.getByText('This cover image isn’t available to you').waitFor(); await shot(page, 'real-refused');
  assert.deepEqual(await stored(first), before, 'nothing was stored');
  await cover.locator('select').selectOption('tide-lines-red'); await saved(page);
  assert.deepEqual((await stored(first)).draft.body, { ...before.draft.body, summary: 'Typed beside it.' });
  assert.deepEqual([(await stored(second)).draft.body.cover.asset, (await stored(second)).draft.body.artist], ['river-banks', 'sam-ray']);
  assert.deepEqual(errors, []);
  await context.close();
});
