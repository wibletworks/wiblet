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
import { endSessions } from '../src/sessions.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { moved } from '../../admin/browser/still.ts';

// No doubles but the lost answer: an installation’s own Workbench in Chromium, the real server and a new database.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-sessions-'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = colleagueLogin(work);
/** With what HTML would read as its own. */
const SOURCE = 'https://code.example.test/our-wiblet?at=v7&copy=1';
let state: Installation, on: Running, browser: any;
before(async () => {
  state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'), { source: { is: 'given', address: SOURCE } });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const problems: string[] = [];
async function enter(who: { email: string; password: string }, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  await page.goto(`${on.origin}/workbench/`);
  for (const [label, text] of [['Email', who.email], ['Password', who.password]] as const) await page.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await page.getByRole('button', { name: 'Sign in' }).click();
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const told = (page: any) => page.getByRole('list', { name: 'Who signed in and out' }).getByRole('listitem').locator('div').allInnerTexts();
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
let owner: any, phone: any;

test('the owner reads who signed in before there is a site', async () => {
  // Until there is a site, the first thing an owner sees is the choice of one. Their settings have addresses of their own.
  owner = await enter(ada); await owner.getByRole('button', { name: 'Sign out' }).waitFor(); await owner.goto(`${on.origin}/workbench/#/installation`);
  await owner.getByText('Ada Example signed in').waitFor();
  assert.deepEqual(await told(owner), ['Ada Example signed in']);
  await owner.getByText('pnpm wiblet end-sessions <email>', { exact: true }).waitFor();
  await shot(owner, 'sign-ins-empty');
});

test('a creation whose answer is lost is found by trying again, and there is one', async () => {
  await importSite(state.database, file('projects/gallery'));
  await owner.getByText('Ninefold Yard').first().waitFor(); await nav(owner, 'Back to the site').click(); await nav(owner, 'Exhibitions').click();
  let lose = 1;
  await owner.route('**/api/exhibitions', async (route: any) => {
    if (route.request().method() !== 'POST' || !lose) return route.continue();
    lose--; assert.equal((await route.fetch()).status(), 201); await route.abort('connectionreset');
  });
  await owner.getByRole('button', { name: 'New exhibition' }).click(); await owner.getByLabel('Title of the new exhibition').fill('Salt paper'); await owner.getByRole('button', { name: 'Create exhibition' }).click();
  await owner.locator('.wb-notice').filter({ hasText: '“Salt paper” may or may not have been created' }).getByRole('button', { name: 'Try again' }).click();
  await owner.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor();
  assert.equal((await on.admin.query('SELECT count(*)::int AS n FROM site_drafts')).rows[0].n, 1);
});

test('ending someone’s sessions closes the Workbench they have open, and the owner reads that it did', { timeout: 60_000 }, async () => {
  await addColleague(state.database, state.secret, 'ninefold-yard', kit);
  const theirs = await enter(kit);
  await nav(theirs, 'Settings').click(); await theirs.getByRole('heading', { name: 'Your account', level: 1 }).waitFor(); assert.equal(await nav(theirs, 'General').count(), 0, 'only an owner has the rest'); await nav(theirs, 'Back to the site').click(); await nav(theirs, 'Exhibitions').click();
  await theirs.locator('.wb-entries').getByRole('link', { name: 'Salt paper' }).click();
  await theirs.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor();
  assert.deepEqual(await endSessions(state.database, kit.email), { name: 'Kit Example', ended: 1 });
  await theirs.getByText('Your session has ended. Sign in again to carry on.').waitFor(); // It asks every few seconds.
  assert.doesNotMatch(await theirs.evaluate('document.documentElement.innerText + JSON.stringify({ ...sessionStorage, ...localStorage })'), /Salt paper/);
  await theirs.context().close();

  await nav(owner, 'Settings').click(); await nav(owner, 'General').click(); await owner.getByText('Kit Example had a session ended for them').waitFor();
  assert.deepEqual(await told(owner), ['Kit Example had a session ended for them', 'Kit Example signed in', 'Ada Example signed in']);
  await shot(owner, 'sign-ins');
});

test('older ones come when asked for, and it fits a phone', async () => {
  const id = (await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', [kit.email])).rows[0].id;
  await on.admin.query("INSERT INTO sign_ins (actor, what) SELECT $1, 'signed-out' FROM generate_series(1, 130)", [id]);
  phone = await enter(ada, 390);
  await phone.getByRole('button', { name: 'Menu' }).click(); await nav(phone, 'Settings').click(); await phone.getByRole('button', { name: 'Menu' }).click(); await nav(phone, 'General').click();
  const more = phone.getByRole('button', { name: 'Show older' }); await more.waitFor();
  assert.equal((await told(phone)).length, 100);
  await more.click(); await phone.getByText('Kit Example had a session ended for them').waitFor();
  const all = await told(phone); assert.equal(all.length, 134); assert.equal(await more.count(), 0);
  // Coming back to the window reads the newest and keeps the older ones that are there.
  await on.signIn(kit); await phone.evaluate("void dispatchEvent(new Event('focus'))");
  await phone.waitForFunction(() => (globalThis as any).document.querySelectorAll('.wb-log li').length === 135);
  assert.deepEqual(await told(phone), ['Kit Example signed in', ...all]);
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth <= innerWidth'));
  await shot(phone, 'sign-ins-phone');
});

test('one’s own name, password and other sessions are changed from a phone', async () => {
  await phone.getByRole('button', { name: 'Menu' }).click(); await nav(phone, 'Back to the site').click(); await phone.getByRole('button', { name: 'Menu' }).click(); await phone.getByRole('link', { name: 'Ada Example, your account' }).click();
  await phone.getByRole('heading', { name: 'Your account', level: 1 }).waitFor(); await phone.getByRole('heading', { name: 'Where you are signed in', level: 2 }).waitFor(); await phone.getByRole('button', { name: 'Sign out everywhere else' }).waitFor();
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'it fits');
  const name = phone.getByRole('textbox', { name: 'Name', exact: true }), stored = () => phone.locator('.wb-bar').getByRole('status').getByText('Saved', { exact: true }).waitFor();
  await name.fill('Ada B. Example'); assert.deepEqual(await moved(phone, async () => { await name.press('Enter'); await stored(); }), [], 'saving moves nothing'); await shot(phone, 'account-phone');
  await name.fill(ada.name); await name.blur(); await stored();
  const change = phone.getByRole('button', { name: 'Change password' }); await change.click();
  const dialog = phone.getByRole('dialog', { name: 'Change your password' }), type = (label: string, text: string) => dialog.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await type('Current password', 'not the right words'); await type('New password', 'some other synthetic words'); await dialog.getByRole('button', { name: 'Change password' }).click();
  await dialog.getByRole('alert').filter({ hasText: 'That isn’t the password you have now.' }).waitFor(); await dialog.getByRole('button', { name: 'Cancel' }).click(); assert.equal(await phone.evaluate('document.activeElement.textContent'), 'Change password');
  await phone.getByRole('button', { name: 'Sign out everywhere else' }).click(); await phone.getByRole('status').filter({ hasText: 'You are signed out everywhere else.' }).first().waitFor();
  await phone.getByText('You are signed in nowhere else', { exact: true }).waitFor();
  await owner.getByText('Your session has ended. Sign in again to carry on.').waitFor();
  assert.deepEqual(problems, []);
});

test('the source that whoever runs it gave is one step away, before signing in and after', async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), links = page.getByRole('link', { name: 'Source code', exact: true });
  page.setDefaultTimeout(10_000); await page.context().route('https://code.example.test/**', (route: any) => route.fulfill({ body: 'The source' }));
  await page.goto(`${on.origin}/workbench/`);
  const leads = async (link: any) => { const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]); await tab.getByText('The source').waitFor(); assert.equal(tab.url(), SOURCE); await tab.close(); };
  await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor(); await page.getByText('Given by whoever runs this copy.', { exact: true }).waitFor(); await leads(links); await shot(page, 'source-sign-in');
  // Not with the form: this file has used up what one address may try.
  const [name, value] = (await on.signIn(ada)).split('=') as [string, string]; await page.context().addCookies([{ name, value, url: on.origin }]); await page.reload();
  await page.locator('.wb-person').getByText(ada.email).waitFor(); await nav(page, 'Settings').click(); await nav(page, 'General').click(); await page.getByRole('heading', { name: 'General', level: 1 }).waitFor();
  await leads(page.locator('.wb-person').getByRole('link', { name: 'Source code', exact: true }));
  await leads(page.getByRole('region', { name: 'This installation' }).getByRole('link', { name: 'Source code', exact: true })); await shot(page, 'source-inside');
  await page.getByRole('button', { name: 'Sign out' }).click(); await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor(); await page.context().close();
});
