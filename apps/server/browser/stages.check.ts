import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveCopies } from '../../site/src/copies.ts';
import { serveSite } from '../../site/src/serve.ts';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { colleagueLogin, freePort } from '../src/local.ts';
import { allowOn, folderOf, installedPublishing, openStages } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { moved } from '../../admin/browser/still.ts';
import { justThis, saved } from './editor.ts';

// An owner moves work between three stages in Chromium, with the real server, a new database, the three sites and the program for whole
// copies. Nothing is a double. Each screen’s other states are in apps/admin/browser/stages.check.ts.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-stages-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ports = { dev: await freePort(), test: await freePort(), production: await freePort() }, copiesPort = await freePort();
const at = (port: number) => `http://127.0.0.1:${port}`, urls = { dev: at(ports.dev), test: at(ports.test), production: at(ports.production) };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = colleagueLogin(work);
let here: Installation, on: Running, browser: any, owner: any, id = '';
const problems: string[] = [], sites: { stop(): Promise<void> }[] = [];
before(async () => {
  here = await bare(); on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders, {}, at(copiesPort)) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, file('projects/gallery'));
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); for (const site of sites) await site.stop(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

async function visit(hash = '', width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${on.origin}/workbench/${hash}`);
  return page;
}
const fill = (page: any, label: string, text: string) => page.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
const press = (page: any, name: string | RegExp) => page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }).click();
const enter = async (page: any, who: { email: string; password: string }) => { await fill(page, 'Email', who.email); await fill(page, 'Password', who.password); await press(page, 'Sign in'); };
const heading = (page: any, name: string, level = 2) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const nav = (page: any, name: string | RegExp) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, ...(typeof name === 'string' ? { exact: true } : {}) });
const card = (page: any, name: string) => page.getByRole('region', { name, exact: true });
const go = (page: any, hash: string) => page.evaluate(`location.hash = ${JSON.stringify(hash)}`);
const to = (page: any, stage: string) => page.getByRole('group', { name: 'Where the changes go' }).getByRole('button', { name: stage, exact: true });
const copyId = (page: any) => (page.evaluate('location.hash') as Promise<string>).then(hash => /^#\/releases\/([\w-]+)$/.exec(hash)![1]!);
const fits = async (page: any, what: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main, .wb-body, .wb-scroll")].every(e => e.scrollWidth <= e.clientWidth)'), `${what} is wider than the screen`);
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
/** What anyone gets on Production, without a browser. */
const visitor = async () => { const r = await fetch(`${urls.production}/exhibitions/${id}`); return { status: r.status, text: await r.text() }; };
/** Opens something in a window of its own and gives that. */
const window = async (page: any, act: () => Promise<unknown>) => { const [shown] = await Promise.all([page.context().waitForEvent('page'), act()]); shown.setDefaultTimeout(10_000); return shown; };
const field = (page: any, name: string) => page.getByRole('textbox', { name, exact: true });
async function type(page: any, name: string, text: string) { await field(page, name).fill(text); await field(page, name).press('Enter'); await saved(page); }
/** Approves and publishes the copy on screen, each by its own button. */
async function send(page: any, stage: string) {
  await press(page, `Approve this copy for ${stage}`); await heading(page, 'Approved, not published');
  await press(page, `Publish to ${stage}`); await heading(page, 'Published and checked');
}

test('the first release goes to Test site, and from there to an empty Production exactly as it was seen', async () => {
  owner = await visit(); await enter(owner, ada); await heading(owner, 'Home', 1); await nav(owner, 'Exhibitions').click(); await heading(owner, 'Exhibitions', 1);
  await press(owner, 'New exhibition'); await fill(owner, 'Title of the new exhibition', 'Salt paper'); await press(owner, 'Create exhibition');
  await owner.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor(); id = new URL(owner.url()).hash.split('/').at(-1)!;
  await owner.getByRole('combobox', { name: 'Artist' }).selectOption({ label: 'Oona Blyth' });
  for (const [name, text] of [['Opens', '14 aug 2027'], ['Closes', '3 oct 2027']]) { await field(owner, name!).fill(text); await owner.keyboard.press('Enter'); }
  await field(owner, 'Room').fill('Rope room'); await owner.locator('[data-field=cover] select').selectOption('stacked-bowls');
  await owner.locator('[data-field=cover]').getByLabel('Description for people who can’t see it').fill('Four bowls in a stack.');
  await field(owner, 'Description').fill('Bowls, and what they carried.'); await saved(owner);

  await openStages(here.database, folders, urls, 'solo', () => { throw new Error('nobody is made up here'); });
  for (const stage of ['dev', 'test', 'production'] as const) sites.push(await serveSite(folderOf(folders, stage), ports[stage]));
  sites.push(await serveCopies(Object.fromEntries(['dev', 'test', 'production'].map(stage => [stage, folderOf(folders, stage)])), copiesPort));
  await owner.evaluate("void dispatchEvent(new Event('focus'))"); // As coming back from the terminal does.
  await owner.getByRole('link', { name: 'Review and publish' }).click(); await heading(owner, 'Choose what goes in');
  assert.equal(await to(owner, 'Test site').getAttribute('aria-pressed'), 'true');
  await owner.getByRole('checkbox', { name: 'Everything in Salt paper' }).check(); await press(owner, /^Publish \d changes to Test site$/); await heading(owner, 'Published and checked');

  await nav(owner, 'Releases').click(); await heading(owner, 'Stages');
  await card(owner, 'Test site').getByText('Serves t-1', { exact: true }).waitFor(); await card(owner, 'Test site').getByText(/Its pages were checked\.$/).waitFor(); await card(owner, 'Development').getByText('Nothing published yet').waitFor();
  await card(owner, 'Test site').getByText('Test site has 1 change that Production doesn’t.', { exact: true }).waitFor(); await shot(owner, 'stages-real');
  await owner.getByRole('link', { name: 'Bring Test site to Production' }).click();
  await owner.getByText('This makes a fixed copy of exactly what Test site serves. Nothing is published.').waitFor(); await press(owner, 'Make a copy for Production');
  await owner.getByText('This is exactly what Test site served as t-1.').waitFor(); await send(owner, 'Production');
  assert.match((await visitor()).text, /3 October 2027[\s\S]*Rope room/);
  assert.deepEqual(problems, []);
});

test('a date is corrected on Production while Test site goes on, and only what both changed is asked', async () => {
  await go(owner, `#/exhibitions/${id}`); await type(owner, 'Closes', '10 oct 2027');
  await owner.getByRole('link', { name: 'Review and publish' }).click(); await owner.getByRole('button', { name: 'Publish 1 change to Test site' }).waitFor();
  assert.deepEqual(await moved(owner, async () => { await to(owner, 'Production').press('Enter'); await owner.getByRole('button', { name: 'Publish 1 change to Production' }).waitFor(); }), []);
  assert.equal(await to(owner, 'Production').evaluate((e: any) => e === e.ownerDocument.activeElement), true, 'the keyboard stays on the choice');
  await press(owner, 'Publish 1 change to Production'); await heading(owner, 'Published and checked'); assert.match((await visitor()).text, /10 October 2027/);

  await go(owner, `#/exhibitions/${id}`); await type(owner, 'Closes', '17 oct 2027'); await type(owner, 'Room', 'Upper loft');
  // The list says what it compares with: the stage where changes go now.
  await nav(owner, 'Exhibitions').click(); await owner.getByText('1 exhibition, compared with Production', { exact: true }).waitFor(); await owner.locator('.wb-entries tbody tr').filter({ hasText: 'Salt paper' }).getByText('Changed', { exact: true }).waitFor(); await go(owner, `#/exhibitions/${id}`);
  await owner.getByRole('link', { name: 'Review and publish' }).click(); await owner.getByRole('button', { name: 'Publish 2 changes to Production' }).waitFor(); // Where they chose last.
  await to(owner, 'Test site').click(); await press(owner, 'Publish 2 changes to Test site'); await heading(owner, 'Published and checked');
  assert.match((await visitor()).text, /10 October 2027[\s\S]*Rope room/, 'Production has only its correction');
  await nav(owner, 'Releases').click(); await card(owner, 'Test site').getByText('Test site has 2 changes that Production doesn’t. 1 of them needs a choice.', { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});

test('a right that is taken away between closes the comparison', async () => {
  await addColleague(here.database, here.secret, 'ninefold-yard', kit);
  for (const stage of ['test', 'production']) await allowOn(here.database, folders, kit.email, stage, ['prepare']);
  const theirs = await visit('#/bring/test/production', 390); await enter(theirs, kit);
  await theirs.getByRole('radio', { name: 'Salt paper: Closes: Sun 10 Oct 2027, as Production has it' }).check(); await theirs.getByText('with 1 change.').waitFor(); await fits(theirs, 'bringing'); await shot(theirs, 'stages-real-bring-phone');
  await allowOn(here.database, folders, kit.email, 'production', []);
  await theirs.getByText('You can’t bring this now').waitFor({ timeout: 15_000 }); // Nobody reloads or comes back to the window.
  assert.doesNotMatch(await theirs.locator('main').innerText(), /10 Oct|17 Oct|Salt paper/); assert.equal(await theirs.getByRole('button', { name: 'Make a copy for Production' }).getAttribute('aria-disabled'), 'true');
  await theirs.context().close();
  assert.deepEqual(problems, []);
});

test('the correction is kept, the whole copy is seen before it goes out, and a private stage opens only from Wiblet', async () => {
  await owner.getByRole('link', { name: 'Bring Test site to Production' }).click(); await owner.getByText('Choose one more first.').waitFor();
  await owner.getByRole('radio', { name: 'Salt paper: Closes: Sun 10 Oct 2027, as Production has it' }).check(); await owner.getByText('with 1 change.').waitFor(); await shot(owner, 'stages-real-bring');
  await press(owner, 'Make a copy for Production'); await owner.getByText('This was brought from Test site, which served t-2.').waitFor();
  await owner.getByRole('table', { name: 'Kept on Production' }).getByText('Sun 10 Oct 2027').waitFor(); await card(owner, 'What is wrong with its pages').waitFor();

  const whole = await window(owner, () => press(owner, 'Open this copy, made for Production'));
  await whole.getByRole('heading', { name: 'Three rooms round a yard.' }).waitFor(); assert.equal(new URL(whole.url()).origin, at(copiesPort)); assert.equal(await whole.evaluate('opener'), null);
  await whole.goto(`${at(copiesPort)}/exhibitions/${id}`); for (const words of ['10 October 2027', 'Upper loft']) await whole.getByText(words, { exact: true }).first().waitFor();
  await card(owner, 'The whole copy').getByText(/^It is there until /).waitFor(); assert.match((await visitor()).text, /Rope room/, 'and visitors have none of it');
  await send(owner, 'Production'); assert.match((await visitor()).text, /10 October 2027[\s\S]*Upper loft/);
  await whole.reload(); await whole.getByText('This copy isn’t open, or not any more. Open it from Wiblet.').waitFor(); await whole.close();

  await nav(owner, 'Releases').click(); const test = await window(owner, () => owner.getByRole('link', { name: 'Open Test site' }).click());
  await test.getByRole('heading', { name: 'Three rooms round a yard.' }).waitFor(); assert.equal(new URL(test.url()).origin, urls.test);
  await test.goto(`${urls.test}/exhibitions/${id}`); await test.getByText('17 October 2027', { exact: true }).first().waitFor(); await test.close();
  const stranger = await (await browser.newContext()).newPage(); await stranger.goto(`${urls.test}/exhibitions/${id}`); await stranger.getByText('This site is private. Open it from Wiblet.').waitFor(); await stranger.context().close();
  assert.deepEqual(problems, []);
});

test('once both have the same, one approval covers the same change on both, and each is published by itself', async () => {
  // Work goes the other way too: Test site takes the date that Production kept.
  await go(owner, '#/bring/production/test'); await owner.getByText('This makes a fixed copy of exactly what Production serves. Nothing is published.').waitFor(); await press(owner, 'Make a copy for Test site');
  await owner.getByText('This is exactly what Production served as p-3.').waitFor(); await send(owner, 'Test site');

  await go(owner, `#/exhibitions/${id}`); await field(owner, 'Description').fill('Bowls, and what they carried home.'); await saved(owner);
  await justThis(owner, 'Description'); await owner.getByRole('button', { name: 'Publish 1 change to Test site' }).waitFor(); await press(owner, 'Look at the copy before publishing');
  await heading(owner, 'Waiting for approval'); const one = await copyId(owner);
  await go(owner, `#/review/to/production/${id}/summary`); await owner.getByRole('button', { name: 'Publish 1 change to Production' }).waitFor(); await press(owner, 'Look at the copy before publishing');
  await owner.getByRole('checkbox', { name: `Also approve copy ${one} for Test site`, exact: true }).waitFor(); const two = await copyId(owner);

  await go(owner, `#/releases/${one}`); await owner.getByText('There it replaces p-3, with 1 change.', { exact: false }).waitFor();
  await owner.getByRole('checkbox', { name: `Also approve copy ${two} for Production` }).check(); await shot(owner, 'stages-real-both');
  await press(owner, 'Approve for Test site and Production'); await owner.getByText(`Copy ${two} was approved in the same act.`, { exact: false }).waitFor();
  await press(owner, 'Publish to Test site'); await heading(owner, 'Published and checked'); assert.doesNotMatch((await visitor()).text, /carried home/, 'Production waits for its own');
  await owner.getByRole('link', { name: `Open copy ${two} for Production` }).click(); await heading(owner, 'Approved, not published'); await press(owner, 'Publish to Production'); await heading(owner, 'Published and checked');
  assert.match((await visitor()).text, /carried home/);
  await nav(owner, 'Releases').click(); await card(owner, 'Test site').getByText('The same as Production.', { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});

test('a field chosen on the page on a phone is still the one, at the same place, after the window grew and shrank again', async () => {
  const phone = await visit(`#/exhibitions/${id}`, 390); await enter(phone, ada);
  const frame = phone.frameLocator('iframe'), select = phone.getByLabel('Page to show'), closes = phone.locator('.wb-fields [data-field=closes][data-current]');
  await select.selectOption('/exhibitions'); await frame.getByRole('heading', { name: 'Exhibitions' }).waitFor(); await frame.getByText('17 October 2027', { exact: true }).first().click(); await closes.waitFor();
  const same = async (where: string) => { await closes.waitFor(); assert.equal(await phone.locator('.wb-fields [data-field][data-current]').count(), 1, where); assert.equal(await select.inputValue(), '/exhibitions', where); assert.equal(await field(phone, 'Closes').inputValue(), 'Sun 17 Oct 2027', where); await frame.getByRole('heading', { name: 'Exhibitions' }).waitFor(); };
  await same('on a phone'); await phone.setViewportSize({ width: 1280, height: 900 }); await same('on a desktop'); await phone.setViewportSize({ width: 390, height: 844 }); await same('and back');
  // The screens for stages at that width, with real names in them.
  for (const [hash, name] of [['#/releases', 'Stages'], ['#/changes', 'Choose what goes in'], ['#/releases/at/production', 'Production serves p-4']]) { await go(phone, hash!); await heading(phone, name!); await fits(phone, name!); }
  await phone.context().close();
  assert.deepEqual(problems, []);
});
