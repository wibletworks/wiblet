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
import { installedPublishing, openPublishing, openStages } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { moved } from '../../admin/browser/still.ts';

// Who has access, in Chromium, with the real server and a new database. The owner uses the keyboard where it matters, and the
// people who are invited a phone. Nothing is a double but two lost answers.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-people-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic words for bo' }, kit = colleagueLogin(work);
let here: Installation, on: Running, browser: any, owner: any, phone: any;
const problems: string[] = [], asked: string[] = [];
before(async () => {
  here = await bare(); on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, file('projects/gallery'));
  await addColleague(here.database, here.secret, 'ninefold-yard', kit);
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
const menu = async (page: any, name: string) => { await press(page, 'Menu'); await nav(page, name).click(); };
/** One person or invitation in its list. */
const row = (page: any, name: string) => page.locator('.wb-row').filter({ has: page.getByText(name, { exact: true }) }).first();
const done = (page: any, words: string) => page.getByRole('status').filter({ hasText: words }).first().waitFor();
const state = (page: any, words: string) => page.locator('.wb-bar').getByRole('status').getByText(words, { exact: true }).waitFor();
/** Where the keyboard is, by the words there. */
const keyboard = (page: any) => page.evaluate('document.activeElement.textContent');
const fits = async (page: any, what: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what} is wider than the screen`);
/** Never of a screen with a link on it. */
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const linkOf = async (page: any) => { const link = await page.getByRole('textbox', { name: 'Link', exact: true }).inputValue(); await press(page, 'I’ve kept it, close this'); await page.getByRole('dialog').waitFor({ state: 'detached' }); return new URL(link).hash; };

test('the owner sees what a job permits, then makes a link that is shown once, and nothing moves meanwhile', async () => {
  owner = await visit(); await enter(owner, ada); await heading(owner, 'Home'); await nav(owner, 'Exhibitions').click();
  await heading(owner, 'Exhibitions'); await owner.getByRole('link', { name: 'Wiblet, home', exact: true }).click(); await heading(owner, 'Home'); await nav(owner, 'Exhibitions').click();
  await press(owner, 'New exhibition'); await fill(owner, 'Title of the new exhibition', 'Salt paper'); await press(owner, 'Create exhibition'); await owner.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor();
  await setting(owner, 'People'); await heading(owner, 'Who has access', 2); await row(owner, 'Kit Example').getByText('Other access', { exact: true }).waitFor(); await heading(owner, 'What was changed here', 2);
  await row(owner, 'Ada Example (you)').getByRole('link').click(); await heading(owner, 'Ada Example'); await owner.getByText('You can’t change your own access.', { exact: false }).waitFor();
  assert.deepEqual([await owner.getByRole('checkbox').first().isDisabled(), await owner.getByRole('button', { name: 'Save' }).count()], [true, 0], 'nobody changes their own');
  await owner.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'People' }).click(); await heading(owner, 'People');
  assert.deepEqual(await moved(owner, () => press(owner, 'Invite someone')), []);
  const form = owner.getByRole('dialog', { name: 'Invite someone' }); assert.equal(await owner.evaluate('document.activeElement.labels[0].textContent'), 'Their name');
  await fill(owner, 'Their name', bo.name);
  assert.deepEqual(await moved(owner, async () => { await press(owner, 'Make the invitation link'); await owner.getByRole('button', { name: 'What they may do wasn’t accepted' }).waitFor(); }), [], 'the signs have their places');
  await form.getByRole('alert').filter({ hasText: 'Not done yet. Look at what is marked.' }).waitFor(); await form.getByRole('button', { name: 'What they may do wasn’t accepted' }).hover(); await owner.getByRole('tooltip').getByText('Choose at least one.').waitFor(); await shot(owner, 'people-invite-refused');
  await fill(owner, 'Their email address', bo.email);
  assert.deepEqual(await moved(owner, async () => { await form.getByRole('checkbox', { name: /^Editor/ }).check(); await form.getByText('Open and change all exhibitions and everything else that is shared', { exact: false }).first().waitFor(); }), []);
  await form.getByRole('checkbox', { name: /^Owner/ }).check(); assert.equal(await form.getByRole('checkbox', { name: /^Reviewer/ }).isDisabled(), true); await form.getByRole('checkbox', { name: /^Owner/ }).uncheck();
  await form.getByText('Use Settings, apart from their own account.', { exact: true }).filter({ visible: true }).waitFor(); await shot(owner, 'people-invite');
  await press(owner, 'Make the invitation link'); await owner.getByRole('dialog', { name: 'The invitation for Bo Example' }).waitFor(); assert.equal(await keyboard(owner), 'Copy link');
  const hash = await linkOf(owner); assert.equal(await keyboard(owner), 'Invite someone'); await owner.getByRole('heading', { name: /^Open invitations/, level: 2 }).waitFor(); await row(owner, 'Bo Example').getByText('Editor', { exact: true }).waitFor();

  phone = await visit(hash, 390); await heading(phone, 'Join Ninefold Yard');
  await phone.getByText('Ada Example invited you, Bo Example, to work on Ninefold Yard as Editor.', { exact: true }).waitFor(); await fits(phone, 'the invitation'); await shot(phone, 'people-join-phone');
  let lose = 1;
  await phone.route('**/api/join', async (route: any) => { if (!lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 201); await route.abort('connectionreset'); });
  await fill(phone, 'Password', bo.password); assert.deepEqual(await moved(phone, async () => { await press(phone, 'Join'); await phone.getByRole('alert').filter({ hasText: 'No clear answer, so this may be done.' }).waitFor(); }), []);
  await turn(); await press(phone, 'Join'); await heading(phone, 'Home');
  assert.ok(!phone.url().includes('/join/'), 'the code is gone from the address'); assert.ok(asked.every(url => !url.includes(hash.split('/').at(-1)!)), 'and was never in a request’s');
  const late = await visit(hash, 390); await heading(late, 'This link doesn’t work'); await late.context().close();
});

test('an invitation is taken back by keyboard, and its link stops', async () => {
  await press(owner, 'Invite someone'); const form = owner.getByRole('dialog', { name: 'Invite someone' }); await fill(owner, 'Their name', 'Cy Example'); await fill(owner, 'Their email address', 'cy@example.test'); await form.getByRole('checkbox', { name: /^Reviewer/ }).check();
  await press(owner, 'Make the invitation link'); await owner.getByRole('dialog', { name: 'The invitation for Cy Example' }).waitFor(); const hash = await linkOf(owner);
  await owner.getByRole('button', { name: 'More for the invitation for Cy Example' }).focus(); await owner.keyboard.press('Enter'); await owner.getByRole('button', { name: 'Take it back' }).waitFor(); assert.equal(await keyboard(owner), 'Take it back');
  await owner.keyboard.press('Enter'); await owner.getByRole('dialog', { name: 'Take back the invitation for Cy Example?' }).getByRole('button', { name: 'Take it back' }).click();
  await done(owner, 'The invitation for Cy Example doesn’t work any more.'); await owner.getByRole('heading', { name: /^Open invitations/ }).waitFor({ state: 'detached' });
  const late = await visit(hash, 390); await heading(late, 'This link doesn’t work'); await late.context().close();
});

test('an editor and the owner have what the other makes, without anything being run again', async () => {
  await menu(phone, 'Exhibitions'); await phone.locator('.wb-entries').getByRole('link', { name: 'Salt paper' }).waitFor();
  await press(phone, 'New exhibition'); await fill(phone, 'Title of the new exhibition', 'Rope and tar'); await press(phone, 'Create exhibition'); await phone.locator('.wb-bar h1').getByText('Rope and tar', { exact: true }).waitFor();
  await menu(phone, 'Settings'); await heading(phone, 'Your account'); await press(phone, 'Menu');
  assert.deepEqual(await phone.getByRole('navigation', { name: 'Admin' }).getByRole('link').allTextContents(), ['Back to the site', 'Your account', 'Help'], 'an editor has nothing else to set');
  await nav(phone, 'Back to the site').click(); await phone.locator('.wb-bar h1').getByText('Rope and tar', { exact: true }).waitFor(); // Where they were.
  await nav(owner, 'Back to the site').click(); await nav(owner, 'Exhibitions').click(); await owner.evaluate("void dispatchEvent(new Event('focus'))"); await owner.locator('.wb-entries').getByRole('link', { name: 'Rope and tar' }).click();
  await owner.locator('.wb-bar h1').getByText('Rope and tar', { exact: true }).waitFor();
});

test('changing a job, a new way in and taking access away work by keyboard, and a phone holds it all', async () => {
  await setting(owner, 'People'); await row(owner, 'Kit Example').getByRole('link').focus(); await owner.keyboard.press('Enter'); await heading(owner, 'Kit Example'); await owner.getByText(/^Got access outside this screen\. Can add exhibitions/).waitFor(); await heading(owner, 'What they may do', 2);
  await owner.getByRole('checkbox', { name: /^Reviewer/ }).check(); await state(owner, 'Not saved'); await shot(owner, 'person');
  await press(owner, 'Save'); await state(owner, 'Saved'); await owner.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'People' }).click(); await row(owner, 'Kit Example').getByText('Reviewer', { exact: true }).waitFor();
  await row(owner, 'Bo Example').getByRole('link').click(); await heading(owner, 'Bo Example');
  await press(owner, 'Make a sign-in link'); await owner.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(); assert.equal(await keyboard(owner), 'Make a sign-in link');
  await press(owner, 'Make a sign-in link'); await press(owner, 'Make the link'); await owner.getByRole('dialog', { name: 'The new sign-in link for Bo Example' }).waitFor();
  const stopped = await linkOf(owner); await owner.getByText(/^For someone who lost their password\. One is open until/).waitFor(); await shot(owner, 'person-link');
  await press(owner, 'Take it back'); await owner.getByRole('dialog', { name: 'Take back the sign-in link for Bo Example?' }).getByRole('button', { name: 'Take it back' }).click(); await owner.getByText('For someone who lost their password.', { exact: true }).waitFor(); await owner.getByRole('dialog').waitFor({ state: 'detached' });
  const none = await visit(stopped, 390); await heading(none, 'This link doesn’t work'); await none.context().close();
  // The answer about a job is lost, and it was done. What is read next says so.
  let lost = 1;
  await owner.route('**/api/people', async (route: any) => { if (route.request().method() !== 'POST' || !lost) return route.continue(); lost--; assert.equal((await route.fetch()).status(), 200); await route.abort('connectionreset'); });
  await owner.getByRole('checkbox', { name: /^Reviewer/ }).check(); await press(owner, 'Save'); await state(owner, 'Saved'); assert.equal(lost, 0); assert.equal(await owner.getByRole('checkbox', { name: /^Reviewer/ }).isChecked(), true);
  await owner.getByRole('checkbox', { name: /^Reviewer/ }).uncheck(); await state(owner, 'Not saved'); await press(owner, 'Save'); await state(owner, 'Saved'); await owner.unroute('**/api/people');
  await press(owner, 'Make a sign-in link'); await press(owner, 'Make the link'); await owner.getByRole('dialog', { name: 'The new sign-in link for Bo Example' }).waitFor();
  const hash = await linkOf(owner), again = await visit(hash, 390); await heading(again, 'Choose a new password'); await fits(again, 'the new way in'); await shot(again, 'join-again-phone');
  await fill(again, 'Password', 'other synthetic words'); await turn(); await press(again, 'Save it and sign in'); await heading(again, 'Home');
  await phone.getByText('Your session has ended. Sign in again to carry on.').waitFor(); await phone.context().close(); phone = again;

  // The answer is lost, and it was done.
  let lose = 1;
  await owner.route('**/api/people', async (route: any) => { if (route.request().method() !== 'POST' || !lose) return route.continue(); lose--; assert.equal((await route.fetch()).status(), 200); await route.abort('connectionreset'); });
  assert.deepEqual(await moved(owner, async () => { await press(owner, 'Take it away'); await owner.getByRole('dialog', { name: 'Take away Bo Example’s access?' }).waitFor(); }), []); await shot(owner, 'people-remove');
  await press(owner, 'Take away Bo Example’s access');
  await done(owner, 'Bo Example has no access now.'); await heading(owner, 'People'); // The list says so, because the answer didn’t.
  await phone.getByText('Your session has ended. Sign in again to carry on.').waitFor();
  await enter(phone, { ...bo, password: 'other synthetic words' }); await phone.getByText('That email and password don’t match an account.').waitFor();
  await owner.getByRole('listitem').filter({ hasText: 'Ada Example took away Bo Example’s access' }).waitFor(); await shot(owner, 'people');

  const small = await visit('#/people', 390); await enter(small, ada); await heading(small, 'People'); await row(small, 'Kit Example').getByText('Reviewer', { exact: true }).waitFor(); await fits(small, 'People'); await shot(small, 'people-phone');
  await row(small, 'Kit Example').getByRole('link').click(); await heading(small, 'Kit Example'); await fits(small, 'one person'); await shot(small, 'person-phone');
  await small.context().close();
});

test('General says where the site goes and who approves, and an owner can change that', async () => {
  await setting(owner, 'General');
  for (const words of ['This installation', 'Publishing', 'Sign someone out everywhere', 'Who signed in and out']) await heading(owner, words, 2);
  await owner.getByText('Nothing can be published yet.', { exact: false }).waitFor();
  await openPublishing(here.database, folders, 'http://127.0.0.1:9', 'solo', () => { throw new Error('nobody else takes part here'); });
  await owner.evaluate("void dispatchEvent(new Event('focus'))");
  const who = (page: any) => page.getByRole('combobox', { name: 'Who may approve a change' }), chosen = (page: any) => who(page).evaluate((s: any) => s.selectedOptions[0].text);
  await owner.getByText('Beside you, Kit Example may approve now.', { exact: true }).waitFor(); assert.equal(await chosen(owner), 'The owner alone'); await shot(owner, 'general');
  await who(owner).selectOption({ label: 'Someone who didn’t work on the change' }); await owner.getByRole('dialog', { name: 'Let nobody approve their own work?' }).getByText('Approvals that haven’t been published yet end', { exact: false }).waitFor(); await shot(owner, 'general-approve');
  await press(owner, 'Cancel'); assert.equal(await chosen(owner), 'The owner alone');
  await who(owner).selectOption({ label: 'Someone who didn’t work on the change' }); assert.deepEqual(await moved(owner, async () => { await press(owner, 'Change who approves'); await done(owner, 'Saved. From now on someone who didn’t work on a change approves it.'); }), []);
  const small = await visit('#/installation', 390); await enter(small, ada); await heading(small, 'General'); await who(small).waitFor(); assert.equal(await chosen(small), 'Someone who didn’t work on the change');
  await fits(small, 'General'); await shot(small, 'general-phone');
  await setting(owner, 'People'); await owner.getByRole('listitem').filter({ hasText: 'Ada Example chose who approves changes: someone who didn’t work on the change' }).waitFor();
  // The site’s own list has the count now, and it has room for it.
  await nav(owner, 'Back to the site').click(); await owner.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: /^Changes ?\d+$/ }).click(); await heading(owner, 'Changes'); assert.equal(await owner.evaluate('location.hash'), '#/changes');
  // Each stage has its own place and its own rule, and a private one is opened through Wiblet.
  await openStages(here.database, folders, { dev: 'http://127.0.0.1:7', test: 'http://127.0.0.1:9', production: 'http://127.0.0.1:8' }, undefined, () => { throw new Error('nobody is made up here'); });
  await setting(owner, 'General');
  for (const stage of ['Development', 'Test site', 'Production']) await owner.getByRole('combobox', { name: `Who may approve on ${stage}`, exact: true }).waitFor();
  assert.deepEqual(await owner.getByRole('link', { name: /^http/ }).evaluateAll((all: any[]) => all.map(a => a.getAttribute('href'))), ['/open/dev', '/open/test', 'http://127.0.0.1:8']); await shot(owner, 'general-stages');
  await owner.getByRole('combobox', { name: 'Who may approve on Production' }).selectOption({ label: 'The owner alone' }); await owner.getByRole('dialog', { name: 'Let the owner approve alone on Production?' }).waitFor(); await press(owner, 'Change who approves'); await done(owner, 'Saved. From now on the owner can approve alone on Production.');
  await small.reload(); await heading(small, 'General'); await small.getByRole('combobox', { name: 'Who may approve on Production' }).waitFor(); await fits(small, 'General with stages'); await shot(small, 'general-stages-phone');
  await setting(owner, 'People'); await owner.getByRole('listitem').filter({ hasText: 'Ada Example chose who approves changes on Production: the owner alone' }).waitFor();
  assert.deepEqual(problems, []);
});
