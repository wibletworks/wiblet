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
import { openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';

// Who has access, in Chromium, with the real server and a new database. The owner uses the keyboard where it matters, and the
// people who are invited a phone. Nothing is a double but two lost answers.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-people-'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic words for bo' }, kit = colleagueLogin(work);
let state: Installation, on: Running, browser: any, owner: any, phone: any;
const problems: string[] = [], asked: string[] = [];
before(async () => {
  state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'));
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/gallery'));
  await addColleague(state.database, state.secret, 'ninefold-yard', kit);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

async function visit(hash = '', width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('request', (r: any) => asked.push(r.url()));
  await page.goto(`${on.origin}/workbench/${hash}`);
  return page;
}
const fill = (page: any, label: string, text: string) => page.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
/** The server takes three sign-ins from one address, and more only after ten quiet seconds. Everyone here has the same one. */
let ins = 0, last = 0;
const turn = async () => { const quiet = last + 10_500 - Date.now(); if (quiet <= 0) ins = 0; else if (ins === 3) { await new Promise(r => setTimeout(r, quiet)); ins = 0; } ins++; last = Date.now(); };
const enter = async (page: any, who: { email: string; password: string }) => { await turn(); await fill(page, 'Email', who.email); await fill(page, 'Password', who.password); await press(page, 'Sign in'); };
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
/** To a place in the settings, from wherever they are. */
const setting = async (page: any, name: string) => { if (!await nav(page, name).count()) await nav(page, 'Settings').click(); await nav(page, name).click(); await heading(page, name); };
const row = (page: any, name: string) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) }).first();
const done = (page: any, words: string) => page.getByRole('status').filter({ hasText: words }).waitFor();
/** Where the keyboard is, by the words there. */
const keyboard = (page: any) => page.evaluate('document.activeElement.textContent');
const fits = async (page: any, what: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what} is wider than the screen`);
/** Never of a screen with a link on it. */
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const linkOf = async (page: any) => { const link = await page.getByRole('textbox', { name: 'Link', exact: true }).inputValue(); await press(page, 'I’ve kept it, hide it now'); return new URL(link).hash; };

test('the owner sees what a job permits, then makes a link that is shown once', async () => {
  owner = await visit(); await enter(owner, ada); await heading(owner, 'Exhibitions');
  await fill(owner, 'Title of the new exhibition', 'Salt paper'); await press(owner, 'Create exhibition'); await owner.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor();
  await setting(owner, 'People'); await heading(owner, 'Who has access', 2);
  await owner.getByText(/^Got access outside this screen\. Can add exhibitions/).waitFor();
  assert.equal(await row(owner, 'Ada Example (you)').getByRole('button').count(), 0, 'nobody changes their own');
  await fill(owner, 'Their name', bo.name); await owner.getByLabel('Their email address').fill('bo'); await owner.getByLabel('Their email address').fill(bo.email);
  await press(owner, 'Make the invitation link'); await owner.getByRole('alert').filter({ hasText: 'Choose at least one.' }).waitFor();
  const form = owner.getByRole('region', { name: 'Invite someone' });
  await form.getByText('What they may do', { exact: true }).waitFor();
  await form.getByRole('checkbox', { name: /^Editor/ }).check(); await form.getByText('Open and change all exhibitions and everything else that is shared', { exact: false }).waitFor();
  await form.getByRole('checkbox', { name: /^Owner/ }).check(); assert.equal(await form.getByRole('checkbox', { name: /^Reviewer/ }).isDisabled(), true); await form.getByRole('checkbox', { name: /^Owner/ }).uncheck();
  await form.getByText('Use Settings, apart from their own account.', { exact: true }).waitFor(); await shot(owner, 'people-invite');
  await press(owner, 'Make the invitation link'); await owner.getByRole('heading', { name: 'The invitation for Bo Example' }).waitFor();
  assert.equal(await keyboard(owner), 'The invitation for Bo Example'); await owner.getByRole('button', { name: 'Copy link' }).waitFor();
  const hash = await linkOf(owner); assert.equal(await keyboard(owner), 'Who has access'); await heading(owner, 'Open invitations', 2);

  phone = await visit(hash, 390); await heading(phone, 'Join Ninefold Yard');
  await phone.getByText('Ada Example invited you, Bo Example, to work on Ninefold Yard as Editor.', { exact: true }).waitFor(); await fits(phone, 'the invitation'); await shot(phone, 'people-join-phone');
  let lose = 1;
  await phone.route('**/api/join', async (route: any) => { if (!lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 201); await route.abort('connectionreset'); });
  await fill(phone, 'Password', bo.password); await press(phone, 'Join'); await phone.getByRole('alert').filter({ hasText: 'this may be done already' }).waitFor();
  await turn(); await press(phone, 'Join'); await heading(phone, 'Exhibitions');
  assert.ok(!phone.url().includes('/join/'), 'the code is gone from the address'); assert.ok(asked.every(url => !url.includes(hash.split('/').at(-1)!)), 'and was never in a request’s');
  const late = await visit(hash, 390); await heading(late, 'This link doesn’t work'); await late.context().close();
});

test('an editor and the owner have what the other makes, without anything being run again', async () => {
  await phone.locator('.wb-list').getByRole('link', { name: 'Salt paper' }).waitFor();
  await fill(phone, 'Title of the new exhibition', 'Rope and tar'); await press(phone, 'Create exhibition'); await phone.locator('.wb-bar h1').getByText('Rope and tar', { exact: true }).waitFor();
  await phone.getByRole('button', { name: 'Menu' }).click(); assert.deepEqual([await nav(phone, 'People').count(), await nav(phone, 'Collections and fields').count()], [0, 0]);
  await nav(owner, 'Back to the site').click(); await nav(owner, 'Exhibitions').click(); await owner.evaluate("void dispatchEvent(new Event('focus'))"); await owner.locator('.wb-list').getByRole('link', { name: 'Rope and tar' }).click();
  await owner.locator('.wb-bar h1').getByText('Rope and tar', { exact: true }).waitFor();
});

test('everyone has an account of their own, a phone too', async () => {
  const other = await visit('', 390); await enter(other, bo); await heading(other, 'Exhibitions');
  if (!await phone.getByRole('link', { name: 'Bo Example, your account' }).isVisible()) await press(phone, 'Menu');
  await phone.getByRole('link', { name: 'Bo Example, your account' }).click(); await heading(phone, 'Your account'); await fits(phone, 'the account');
  for (const words of ['Your name', 'Your password', 'Where you are signed in']) await heading(phone, words, 2);
  await phone.getByRole('textbox', { name: /^Name/ }).fill('Bo B. Example'); await press(phone, 'Save the name'); await done(phone, 'You are Bo B. Example from now on'); await shot(phone, 'account-phone');
  await phone.getByRole('textbox', { name: /^Name/ }).fill(bo.name); await press(phone, 'Save the name'); await done(phone, 'You are Bo Example from now on');
  await press(phone, 'Sign out everywhere else'); await done(phone, 'You are signed out everywhere else.'); assert.equal(await keyboard(phone), 'Where you are signed in');
  await other.getByText('Your session has ended. Sign in again to carry on.').waitFor(); await other.context().close();
});

test('changing a job, a new way in and taking access away work by keyboard, and a phone holds it all', async () => {
  await setting(owner, 'People');
  await owner.getByRole('button', { name: 'Change what Kit Example may do' }).focus(); await owner.keyboard.press('Enter'); assert.equal(await keyboard(owner), 'Change what Kit Example may do');
  await owner.getByRole('checkbox', { name: /^Reviewer/ }).first().check(); await press(owner, 'Save'); await done(owner, 'Kit Example is now Reviewer.');
  await press(owner, 'New sign-in link for Bo Example'); await owner.getByRole('button', { name: 'Cancel' }).click(); assert.equal(await keyboard(owner), 'New sign-in link for Bo Example');
  await press(owner, 'New sign-in link for Bo Example'); await press(owner, 'Make the link'); await owner.getByRole('heading', { name: 'The new sign-in link for Bo Example' }).waitFor();
  const hash = await linkOf(owner), again = await visit(hash, 390); await heading(again, 'Choose a new password'); await fits(again, 'the new way in');
  await fill(again, 'Password', 'other synthetic words'); await turn(); await press(again, 'Save it and sign in'); await heading(again, 'Exhibitions');
  await phone.getByText('Your session has ended. Sign in again to carry on.').waitFor(); await phone.context().close(); phone = again;

  // The answer is lost, and it was done.
  let lose = 1;
  await owner.route('**/api/people', async (route: any) => { if (route.request().method() !== 'POST' || !lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 200); await route.abort('connectionreset'); });
  await press(owner, 'Take away Bo Example’s access'); await owner.getByText('Everything they wrote stays, with their name on it.', { exact: false }).waitFor(); await shot(owner, 'people-remove');
  await owner.getByRole('group', { name: 'Take away Bo Example’s access' }).getByRole('button', { name: 'Take away Bo Example’s access' }).click();
  await done(owner, 'Bo Example has no access now.'); assert.equal(await keyboard(owner), 'Who has access'); // The list says so, because the answer didn’t.
  await phone.getByText('Your session has ended. Sign in again to carry on.').waitFor();
  await enter(phone, { ...bo, password: 'other synthetic words' }); await phone.getByText('That email and password don’t match an account.').waitFor();
  await owner.getByRole('listitem').filter({ hasText: 'Ada Example took away Bo Example’s access' }).waitFor();
  await heading(owner, 'What was changed here', 2); await shot(owner, 'people');

  const small = await visit('#/people', 390); await enter(small, ada); await heading(small, 'People'); await row(small, 'Kit Example').getByText('Reviewer', { exact: false }).waitFor();
  await press(small, 'Change what Kit Example may do'); await fits(small, 'People'); await shot(small, 'people-phone');
  await small.context().close();
});

test('General says where the site goes and who approves, and an owner can change that', async () => {
  await setting(owner, 'General');
  for (const words of ['This installation', 'Publishing', 'Who signed in and out']) await heading(owner, words, 2);
  await owner.getByText('Nothing can be published yet.', { exact: false }).waitFor();
  await openPublishing(state.database, { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, 'http://127.0.0.1:9', 'solo', () => { throw new Error('nobody else takes part here'); });
  await owner.evaluate("void dispatchEvent(new Event('focus'))");
  const who = owner.getByRole('group', { name: 'Who may approve a change' }), alone = who.getByRole('radio', { name: /^The owner alone/ }), other = who.getByRole('radio', { name: /^Someone who didn’t work on the change/ });
  await owner.getByText('Beside you, Kit Example may approve now.', { exact: false }).waitFor(); assert.equal(await alone.isChecked(), true);
  await other.check(); await owner.getByText('Approvals that haven’t been published yet end', { exact: false }).waitFor(); await shot(owner, 'settings');
  await press(owner, 'Cancel'); assert.deepEqual([await alone.isChecked(), await keyboard(owner)], [true, 'Save who approves']);
  await other.check(); await press(owner, 'Save who approves'); await done(owner, 'Saved. From now on someone who didn’t work on a change approves it.');
  const small = await visit('#/installation', 390); await enter(small, ada); await heading(small, 'General'); await small.getByRole('radio', { name: /^Someone who didn’t/ }).waitFor();
  await fits(small, 'Settings'); await shot(small, 'settings-phone');
  await setting(owner, 'People'); await owner.getByRole('listitem').filter({ hasText: 'Ada Example chose who approves changes: someone who didn’t work on the change' }).waitFor();
  assert.deepEqual(problems, []);
});
