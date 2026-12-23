import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// No doubles: the documented commands, the real server, Better Auth, PostgreSQL and the Workbench.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url));
const command = join(root, 'apps/server/src/local.ts');
const env = { ...process.env, WIBLET_LOCAL_COPY: '1' };
const said: string[] = [];
let server: ChildProcess | undefined, browser: any;

async function start(port: string): Promise<string> {
  server = spawn('node', [command, 'start'], { cwd: root, env: { ...env, PORT: port } });
  server.stderr!.on('data', d => said.push(String(d)));
  return new Promise((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${said.join('')}`)));
    server!.stdout!.on('data', d => { said.push(String(d)); const url = /http:\/\/\S+/.exec(said.join('').split('Local Workbench').at(-1)!); if (url) ok(url[0]); });
  });
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const closed = once(server, 'close');
  server.kill('SIGINT');
  await closed;
}
after(async () => { await browser?.close(); await stop(); });
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };

test('sign in, edit, stop everything, start again and find the page as it was left', { timeout: 170_000 }, async () => {
  said.push((await promisify(execFile)('node', [command, 'fixture'], { cwd: root, env })).stdout);
  const login = JSON.parse(readFileSync(join(root, '.wiblet-local/journey/fixture-login.json'), 'utf8'));
  const url = await start('0'), title = `Low water ${Date.now()}`;

  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems: string[] = [];
  page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  const preview = page.frameLocator('iframe');
  const signIn = async (p: any, password: string) => {
    await p.getByLabel('Email').fill(login.email);
    await p.getByLabel('Password').fill(password);
    await p.getByRole('button', { name: 'Sign in' }).click();
  };
  const stored = (p: any) => p.evaluate(() => fetch('/api/draft').then(async r => ({ status: r.status, draft: (await r.json() as any).draft })));

  await page.goto(url);
  await signIn(page, 'not the password at all');
  await page.getByText('That email and password don’t match an account.').waitFor();
  assert.equal((await stored(page)).status, 401);
  await signIn(page, login.password);

  await page.getByRole('textbox', { name: 'Title' }).fill(title);
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Written before the restart.');
  await page.getByRole('combobox', { name: 'Artist' }).selectOption('alex-lee');
  await page.locator('.wb-status').getByText('Saved to draft').first().waitFor();
  await preview.getByRole('heading', { name: title }).waitFor();
  const kept = await stored(page);
  assert.equal(kept.draft.body.title, title);
  await shot(page, 'connected-saved');

  // Both the server and PostgreSQL stop here.
  await stop();
  assert.equal(await start(new URL(url).port), url);
  await page.reload();
  await preview.getByRole('heading', { name: title }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), 'Written before the restart.');
  assert.deepEqual(await stored(page), kept);

  // Another browser has nothing kept locally, so what it shows came from the database.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(url);
  await signIn(phone, login.password);
  await phone.locator('.wb-status').waitFor();
  assert.deepEqual(await stored(phone), kept);
  await shot(phone, 'connected-phone');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  assert.equal((await stored(page)).status, 401);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  assert.equal((await stored(phone)).status, 200, 'signing out ends this session, not the other one');
  assert.deepEqual(problems, []);
  assert.ok(!said.join('').includes(login.password), 'sign-in details are never printed');
});
