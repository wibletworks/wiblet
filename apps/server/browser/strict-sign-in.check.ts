import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beginRecovery } from '../src/authenticator-recovery.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { codeFor, makeStrict, nextStep, wrongCode } from '../test/strict-kit.ts';

// Where every sign-in needs an authenticator: joining by link, a new password and replacing a lost authenticator in the real Workbench, on the real server and PostgreSQL. Everyone is invented.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to the folder that holds node_modules/playwright, with its Chromium installed.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url)), work = mkdtempSync(join(tmpdir(), 'wiblet-strict-'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic words for bo' };
let state: Installation, on: Running, browser: any, page: any, owner: string, used = '', keys: { [email: string]: string };
const codes: { [what: string]: string } = {};
const problems: string[] = [], asked: string[] = [];
before(async () => {
  const entry = file('apps/admin/connected/installed.tsx');
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/gallery'));
  await on.stop(); keys = await makeStrict(state); on = await run(state, entry); await nextStep(on, ada.email);
  const r = await on.http('POST', '/api/auth/sign-in/email', { body: { email: ada.email, password: ada.password, authenticator: await codeFor(keys[ada.email]!) }, from: '127.0.8.1' });
  assert.equal(r.status, 200, r.text); owner = String(r.headers['set-cookie'][0]).split(';')[0]!;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const fill = (label: string, text: string) => page.getByLabel(label, { exact: true }).fill(text);
const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const fits = async (what: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what} is wider than the screen`);
const shot = async (name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };

test('someone invited sets up an authenticator on a phone, by keyboard, and signs in with the next code', async () => {
  const made = await on.http('POST', '/api/people', { cookie: owner, body: { operationId: randomUUID(), change: { do: 'invite', name: bo.name, email: bo.email, jobs: ['editor'] } } });
  page = await (await browser.newContext({ viewport: { width: 320, height: 800 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('request', (r: any) => asked.push(r.url()));
  await page.goto(`${on.origin}/workbench/#/join/${made.json.link.code}`);
  await heading('Join Ninefold Yard'); await heading('Set up your authenticator', 2); await fits('joining');
  const key = keys[bo.email] = (await page.locator('pre').innerText()).replaceAll(' ', '');
  assert.equal(new URL(await page.getByRole('link', { name: 'Add it to an app on this device' }).getAttribute('href')).searchParams.get('secret'), key);
  await shot('strict-join');
  await fill('Password', bo.password); await fill('Authenticator code', await wrongCode(key)); await page.keyboard.press('Enter');
  await page.getByText('That code wasn’t accepted. Nothing was changed.').waitFor(); await fits('a refused code');
  assert.deepEqual([await page.getByLabel('Authenticator code').inputValue(), await page.getByLabel('Password', { exact: true }).inputValue(), (await page.locator('pre').innerText()).replaceAll(' ', '')], ['', bo.password, key], 'only the code has to be typed again');
  await fill('Authenticator code', await codeFor(key)); await page.keyboard.press('Enter');
  await heading('Sign in to Wiblet'); await page.getByText('Wait until your app shows a new code. Then sign in.').waitFor(); await shot('strict-joined');
  await nextStep(on, bo.email);
  await fill('Email', bo.email); await fill('Password', bo.password); await fill('Authenticator code', used = await codeFor(key)); await press('Sign in');
  await heading('Home');
});

test('a new password asks for a code, and says so when it was used', async () => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${on.origin}/workbench/#/account`); await heading('Your account');
  await page.getByText('This one').waitFor(); await press('Change password'); const dialog = page.getByRole('dialog', { name: 'Change your password' });
  const type = async (code: string) => { await dialog.getByLabel('Authenticator code').fill(code); await dialog.getByRole('button', { name: 'Change password' }).click(); };
  await dialog.getByLabel('Current password').fill(bo.password); await dialog.getByLabel('New password').fill('other synthetic words');
  await type(used); await dialog.getByText('That code wasn’t accepted. Nothing was changed.').waitFor(); await fits('changing a password'); await shot('strict-password');
  assert.equal(await dialog.getByLabel('Authenticator code').inputValue(), '');
  await nextStep(on, bo.email); await type(await codeFor(keys[bo.email]!)); await page.getByText('Your password is changed').waitFor();
});

test('someone who lost their authenticator replaces it with a code from the operator, and nothing else does', async () => {
  let said = ''; await beginRecovery(state.database, bo.email, { interactive: true, ask: async () => bo.email, say: text => { said += `${text}\n`; } });
  const code = codes.recovery = /^(?:[A-Z2-7]{4}-){5}[A-Z2-7]{4}$/m.exec(said)![0], now = 'other synthetic words', old = keys[bo.email]!;
  page = await (await browser.newContext({ viewport: { width: 320, height: 800 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('request', (r: any) => asked.push(r.url()));
  await page.goto(`${on.origin}/workbench/`); await heading('Sign in to Wiblet'); await page.getByText('Lost your authenticator?').click(); await fits('the way there'); await press('I have a recovery code');
  await heading('Replace a lost authenticator'); await fits('asking for the code'); assert.equal(await page.locator(':focus').getAttribute('name'), 'email');
  await fill('Email', bo.email); await fill('Password', 'not it at all, no'); await fill('Recovery code', code); await page.keyboard.press('Enter');
  await page.getByText('Those three don’t go together').waitFor(); await fits('a refusal'); await shot('strict-recover');
  await fill('Password', now); await fill('Recovery code', code.toLowerCase()); await page.keyboard.press('Enter');
  await heading('Set up a new authenticator'); await fits('the new key'); await shot('strict-recover-key');
  const key = (await page.locator('pre').innerText()).replaceAll(' ', ''); assert.notEqual(key, old);
  assert.equal(await page.locator(':focus').getAttribute('name'), 'authenticator');
  await fill('Authenticator code', await wrongCode(key)); await page.keyboard.press('Enter'); await page.getByText('That code wasn’t accepted. Nothing was changed.').waitFor();
  // Its answer is lost, and it was done.
  await page.route('**/api/recover', async (route: any) => { await route.fetch(); await route.abort(); }, { times: 1 });
  await fill('Authenticator code', await codeFor(key)); await page.keyboard.press('Enter'); await page.getByText('this may be done').waitFor();
  await fill('Authenticator code', await codeFor(key)); await page.keyboard.press('Enter');
  await heading('Sign in to Wiblet'); await page.getByText('Your recovery code was used').waitFor(); keys.lost = old; keys[bo.email] = key; await nextStep(on, bo.email);
  await fill('Email', bo.email); await fill('Password', now); await fill('Authenticator code', await codeFor(old)); await press('Sign in'); await page.getByText('Try a fresh code').waitFor();
  await nextStep(on, bo.email); await fill('Password', now); await fill('Authenticator code', await codeFor(key)); await press('Sign in'); await heading('Home');
  await page.goto('about:blank'); page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); page.setDefaultTimeout(10_000);
  await page.goto(`${on.origin}/workbench/`); await page.getByText('Lost your authenticator?').click(); await press('I have a recovery code'); await heading('Replace a lost authenticator'); await fits('a wider phone'); await shot('strict-recover-390');
  await press('Back to sign-in'); await heading('Sign in to Wiblet');
});

test('nothing went wrong unseen, and no key or code was in an address', () => {
  assert.deepEqual(problems, []);
  for (const key of [...Object.values(keys), ...Object.values(codes)]) assert.ok(!asked.some(url => url.includes(key)));
});
