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
  const create = page.getByRole('button', { name: 'Create exhibition' });
  await create.or(field(page, 'Title')).first().waitFor();
  const list = await create.isVisible();
  if (list) { await page.getByLabel('Title of the new exhibition').fill(title); await create.click(); }
  await field(page, 'Title').waitFor();
  return list;
};
const field = (page: any, name: string) => page.getByRole('textbox', { name, exact: true });
/** Settled, with nothing newer waiting. The line says “Saved” for a moment before an edit is noticed. */
const saved = async (page: any) => { await page.waitForTimeout(700); await page.locator('.wb-status').getByText(/Saved to draft/).waitFor(); };
const shot = (page: any, name: string) => process.env.WIBLET_SHOTS && page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) });

test('sign in, save, restart everything, and reopen the same draft and page', async () => {
  const stamp = new Date().toISOString(), title = `Low water ${stamp}`;
  const words = `Synthetic run ${stamp}`, later = `${words}, continued`;
  const { page, frame, errors, context } = await visit();
  await signIn(page, 'not the password');
  await page.getByText('That email and password don’t match an account.').waitFor();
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
  await page.locator('.wb-status').getByText(/No answer from the server/).waitFor();
  await start();
  await page.getByRole('button', { name: 'Try now' }).click().catch(() => {}); // It may have asked again by itself.
  await saved(page);

  const other = await visit();
  await signIn(other.page);
  if (list) await other.page.locator('.wb-list').getByRole('link', { name: title }).click();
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
