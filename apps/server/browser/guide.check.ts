import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { colleagueLogin, compose, fixtureLogin, freePort, localState } from '../src/local.ts';
import { png } from '../test/picture-kit.ts';
import { more, says, sign, state, saved as stored } from './editor.ts';

// Follows docs/user-guide.md, in nearly the order it is written, on the real server, PostgreSQL, Workbench and test site.
// Every word the guide prints in bold must have been on a screen on the way, so a renamed button fails here until the guide says it too.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), copy = `guide-${process.pid}`, dir = join(root, `.wiblet-local/${copy}/`);
const PORT = String(await freePort()), SITE_PORT = String(await freePort()), env = { ...process.env, WIBLET_LOCAL_COPY: copy, PORT, SITE_PORT };
const workbench = `http://127.0.0.1:${PORT}/workbench/`, said: string[] = [], problems: string[] = [], asked: string[] = [], seen = new Set<string>();
let server: ChildProcess | undefined, site: ChildProcess | undefined, browser: any;

// It holds the words and the steps. Whether each sentence is true, and clear, still takes a reader.
/** Bold in the guide, but not met below. Each needs something this walk doesn’t arrange, and is shown by the check named, for another release than t-1. */
const ELSEWHERE: { [words: string]: string } = {
  'The site’s code asks for': 'apps/admin/browser/structure.check.ts',
  ...Object.fromEntries(['Full screen preview', 'Full screen preview, in a new tab', 'Back to', 'Also on this page', 'Open it in the editor'].map(words => [words, 'apps/server/browser/full-screen.check.ts'])),
  ...Object.fromEntries(['Expand sidebar', 'Sign out and source code'].map(words => [words, 'apps/admin/browser/sidebar.check.ts'])),
  'Fill in Opens': 'apps/admin/browser/pages.check.ts',
  // An installation shows someone new round, and the local copy this walks through doesn’t.
  ...Object.fromEntries(['Help', 'Installation manual', 'Take a look round?', 'Show me round', 'Not now', 'Next', 'Back', 'Finish', 'Carry on', 'Take it again', 'Start the tour', 'Practise on a made-up page', 'A page to practise on', 'Practice', 'Back to the tour', 'Done practising'].map(words => [words, 'apps/server/browser/tour.check.ts'])),
  'Use the new page design': 'apps/admin/browser/releases.check.ts',
  'Use only the page design of t-1': 'apps/admin/browser/releases.check.ts',
  'Not available to you': 'apps/server/browser/journey.check.ts',
  'Save again': 'apps/admin/browser/editor.check.ts',
  'Choose between the two values': 'apps/server/browser/editor.ts',
  '… may or may not have been created': 'apps/admin/browser/connected.check.ts',
  'Try again': 'apps/server/browser/journey.check.ts',
  'Don’t know if it was published': 'apps/server/browser/publish.check.ts',
  'Review and publish': 'apps/server/browser/setup.check.ts',
  'Publish 1': 'apps/server/browser/publish.check.ts',
  'Look at the copy before publishing': 'apps/admin/browser/release.check.ts',
  'Find out': 'apps/admin/browser/release.check.ts',
  ...Object.fromEntries(['End the old one', 'Full Owner', 'How much it may do', 'Never expires'].map(words => [words, 'apps/admin/browser/agents.check.ts'])),
  'Published, but …': 'apps/admin/browser/release.check.ts',
  'Your session has ended': 'apps/server/browser/sessions.check.ts',
  'No name yet': 'apps/server/test/collections.test.ts',
  'Sign out everywhere else': 'apps/server/browser/sessions.check.ts',
  // This walk has one place, and these need several stages.
  ...Object.fromEntries(['Open this copy', 'The whole copy', 'Approve both', 'What is wrong with its pages', 'Stops it', 'There already', 'Beside Production', 'Bring to Production', 'Needs a choice', 'Goes', 'Kept', 'What Production loses', 'Make a copy for Production']
    .map(words => [words, 'apps/admin/browser/stages.check.ts'])),
  // An installation has these, and the local copy this walks through doesn’t.
  ...Object.fromEntries(['People', 'Who has access', 'Invite someone', 'Their name', 'Their email address', 'What they may do', 'Editor', 'Reviewer', 'Owner', 'Make the invitation link', 'Copy link', 'Open invitations', 'Take it back', 'Save', 'Make a sign-in link', 'Take it away', 'What was changed here', 'Other access',
    'General', 'This installation', 'Publishing', 'Who may approve a change', 'The owner alone', 'Someone who didn’t work on the change', 'Change who approves', 'Sign someone out everywhere', 'Who signed in and out']
    .map(words => [words, 'apps/server/browser/people.check.ts'])),
  ...Object.fromEntries(['What to do', 'Last change', 'Needs a look', 'To publish', 'Not shown to you', 'Search']
    .map(words => [words, 'apps/admin/browser/entries.check.ts'])),
  'Needs you': 'apps/admin/browser/pages.check.ts',
  'Not used yet': 'apps/admin/browser/agents.check.ts',
  ...Object.fromEntries(['Hide this', 'Look for changes', 'Bring them in', 'In use', 'Try it, and use it', 'Servers you agreed to', 'Forget', 'Yes, it’s the same', 'Wiblet doesn’t know which one', 'On its way to visitors', 'Look at the pages'].map(words => [words, 'apps/admin/browser/first-launch.check.ts'])),
  'Source': 'apps/server/browser/first-launch.check.ts',
  'Where you left off': 'apps/admin/browser/pages.check.ts',
  'In the site’s code': 'apps/admin/browser/pages.check.ts',
  ...Object.fromEntries(['Look at it', 'Remove from Media', 'Remove document', 'This can’t be undone.'].map(words => [words, 'apps/server/browser/documents.check.ts'])),
  ...Object.fromEntries(['Choose or add a document', 'What the link says', 'Title, which visitors see before it plays', 'Look at it on YouTube'].map(words => [words, 'apps/server/browser/media-fields.check.ts'])),
  'New page': 'apps/admin/browser/pages.check.ts',
  'Menus': 'apps/admin/browser/pages.check.ts',
  'Site details': 'apps/admin/browser/pages.check.ts',
  'Design': 'apps/admin/browser/pages.check.ts',
  'Open it': 'apps/admin/browser/pages.check.ts',
  'Make the page': 'apps/admin/browser/pages.check.ts',
  'Add an item': 'apps/admin/browser/pages.check.ts',
  'Change': 'apps/admin/browser/pages.check.ts',
  'Use Words': 'apps/admin/browser/pages.check.ts',
  'Take off the site': 'apps/admin/browser/pages.check.ts',
  'Off the site': 'apps/admin/browser/pages.check.ts',
  '1 item goes nowhere': 'apps/admin/browser/pages.check.ts',
  'Move this page on Test site?': 'apps/server/browser/pages.check.ts',
  'Publish the move': 'apps/server/browser/pages.check.ts',
  'Take this page off Test site?': 'apps/admin/browser/releases.check.ts',
  'Publish without it': 'apps/admin/browser/releases.check.ts',
  'Template': 'apps/admin/browser/pages.check.ts',
  'Address': 'apps/admin/browser/pages.check.ts',
  'Pages': 'apps/admin/browser/pages.check.ts',
  // This copy has no services asking for keys. The real three-stage keys journey shows these.
  ...Object.fromEntries(['Keys', 'Enter', 'Allow this and save', 'On', 'Ask the service again', 'Works', 'Replace',
    'Allow what it is for now', 'Remove it', 'What was done', 'Reuse a Production service key on Development',
    'Off', 'Stored keys', 'New address', 'No longer needed', 'Remove'].map(words => [words, 'apps/server/browser/secrets.check.ts'])),
  // What visitors have comes from the site’s template, and this copy has none.
  ...Object.fromEntries(['Has pages', 'Bring them back', 'Still on the site', 'What visitors see'].map(words => [words, 'apps/admin/browser/structure.check.ts'])),
};
/** Printed as a part of something longer, such as the field’s name before it or a full stop after it. Everything else has to match whole. */
const PARTS = ['No answer from the server', 'has two values', 'Locked', 'This includes work by', 'Both edits were put together here.', 'Start again'];

const run = async (file: string, ...args: string[]) => { await promisify(execFile)('node', [join(root, file), ...args], { cwd: root, env }); };
async function program(ready: RegExp, ...args: string[]): Promise<ChildProcess> {
  const child = spawn('node', args, { cwd: root, env });
  let now = '';
  child.stderr!.on('data', d => said.push(String(d)));
  await new Promise<void>((ok, no) => { child.once('close', code => no(new Error(`${args.at(-1)} ended with ${code}: ${said.join('')}`))); child.stdout!.on('data', d => { now += d; if (ready.test(now)) ok(); }); });
  return child;
}
const startServer = async () => { server = await program(/Local Workbench/, 'apps/server/src/local.ts', 'start'); };
async function end(child: ChildProcess | undefined) { if (!child || child.exitCode !== null || child.signalCode !== null) return; const closed = once(child, 'close'); child.kill('SIGINT'); await closed; }

before(async () => {
  await run('apps/server/src/local.ts', 'fixture');
  await run('apps/server/src/local.ts', 'make-owner');
  await run('apps/server/src/releases/local.ts', 'team', 'example');
  [, site] = await Promise.all([startServer(), program(/Test site:/, 'apps/site/src/serve.ts')]);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close(); await Promise.all([end(server), end(site)]);
  compose(await localState(dir), 'down', '--volumes'); // This run's own database and files. Yours are elsewhere.
  rmSync(dir, { recursive: true });
});

/** Notes every word on screen, one element at a time, with the choices of a list and the names only a screen reader hears. */
const look = async (page: any) => {
  for (const text of await page.evaluate(() => {
    const d = (globalThis as any).document, out = new Set<string>();
    for (const e of d.querySelectorAll('#root *')) {
      if (!(e.localName === 'option' ? e.parentElement : e).checkVisibility({ visibilityProperty: true })) continue;
      out.add([...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join('')); out.add(e.getAttribute('aria-label') ?? '');
    }
    return [...out];
  }) as string[]) if (text.trim()) seen.add(text.trim());
};
const shot = async (page: any, name: string) => { await look(page); if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
async function person(who: { email: string; password: string }, size = { width: 1440, height: 900 }) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('dialog', (d: any) => { asked.push(d.message()); d.accept().catch(() => {}); });
  await page.goto(workbench);
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password).catch(() => { throw new Error('the password could not be typed'); });
  await button(page, 'Sign in').click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  return page;
}
const button = (page: any, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const box = (page: any, name: string) => page.getByRole('textbox', { name, exact: true });
const headline = (page: any, name: string) => page.getByRole('heading', { level: 2, name, exact: true }).waitFor();
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
/** Opens a menu, notes what is in it and chooses one. */
const choose = async (page: any, menu: string, item: string) => { const open = await more(page, menu); await look(page); await open.getByRole('button', { name: item, exact: true }).click(); };
/** Points at the sign beside a field, so that its words are on the screen. */
const point = async (page: any, field: string, text: string | RegExp) => { await sign(page, field, text); const cell = page.locator(`[data-field=${field}]`); await cell.locator('.wb-sign').hover(); await cell.locator('.wb-tip').waitFor(); await look(page); };
/** To a place on the left. The settings have a list of their own, with the way back. */
const to = async (page: any, name: string) => { const back = nav(page, 'Back to the site'); if (await back.count()) await back.click(); await nav(page, name).click(); };
/** Opens an entry as the guide says: its place on the left, then its line in the list. */
const entry = async (page: any, title: string, list = 'Exhibitions') => { await to(page, list); await page.locator('.wb-entries').getByRole('link', { name: title }).first().click(); await opened(page, title); };
const opened = (page: any, title: string) => page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
/** Types a value and waits until it is stored. The word is “Saving” at once, so an older “Saved” can’t count. */
const saved = async (page: any, change: () => Promise<unknown>) => { await change(); await state(page, /^(Saving|Saved|Not saved)$/); await page.waitForTimeout(700); await stored(page); };
const visitors = async () => (await fetch(`http://127.0.0.1:${SITE_PORT}/exhibitions/tides`)).text();

test('someone who follows the guide adds, edits, frames, shares, sends, approves, publishes and goes back', { timeout: 200_000 }, async () => {
  // Add an exhibition
  const jo = await person(fixtureLogin(dir)), page = jo.frameLocator('iframe');
  await nav(jo, 'Exhibitions').click(); await look(jo);
  await jo.getByRole('button', { name: 'New exhibition' }).click(); await jo.getByLabel('Title of the new exhibition').fill('Salt paper'); await look(jo); await button(jo, 'Create exhibition').click(); await opened(jo, 'Salt paper');
  await jo.getByRole('combobox', { name: 'Artist' }).selectOption({ label: 'Alex Lee' });
  await box(jo, 'Opens').fill('14 aug 2027'); await look(jo); await jo.keyboard.press('Enter');
  assert.equal(await box(jo, 'Opens').inputValue(), 'Sat 14 Aug 2027', 'the day can be read back');
  await box(jo, 'Closes').fill('3 oct 2027'); await jo.keyboard.press('Enter');
  const cover = jo.locator('[data-field=cover]');
  await cover.locator('select').selectOption('tide-lines'); await cover.getByLabel('Description for people who can’t see it').fill('Two dark lines above a blue sea.');
  await saved(jo, () => box(jo, 'Description').fill('Prints made with sea water.'));
  for (const words of ['Alex Lee', '14 August', 'Prints made with sea water.']) await page.getByText(words, { exact: true }).first().waitFor();
  await shot(jo, 'guide-added');

  // Change something
  await page.getByText('14 August', { exact: true }).first().click(); await jo.locator('[data-field=opens] :focus').waitFor();
  await saved(jo, async () => { await box(jo, 'Opens').fill('15 aug 2027'); await jo.keyboard.press('Enter'); });
  await look(jo); await choose(jo, 'Opens', 'Undo my change'); await page.getByText('14 August', { exact: true }).first().waitFor(); await stored(jo);
  await box(jo, 'Opens').fill('14 au'); await state(jo, 'Not saved'); await look(jo); await jo.keyboard.press('Escape');
  const name = await box(jo, 'Title').inputValue(); // Typed on the page itself.
  const beside = (words: string) => jo.waitForFunction((v: string) => (globalThis as any).document.querySelector('[data-field=title] input').value === v, words);
  await page.locator('h1').click(); await page.locator('h1[contenteditable]').waitFor(); await page.getByText('Title, also on 1 other page', { exact: true }).waitFor();
  await saved(jo, async () => { await jo.keyboard.press('End'); await jo.keyboard.type(' again'); await beside(`${name} again`); await jo.keyboard.press('Enter'); });
  await page.locator('h1:focus').getByText(`${name} again`, { exact: true }).waitFor();
  await saved(jo, async () => { await page.locator('h1').click(); await page.locator('h1[contenteditable]').fill(name); await beside(name); await jo.keyboard.press('Escape'); });
  await choose(jo, 'this exhibition', 'Hide fields'); await box(jo, 'Opens').waitFor({ state: 'hidden' }); await choose(jo, 'this exhibition', 'Show fields'); await box(jo, 'Opens').waitFor();
  const fieldsFirst = async () => { const [field, shown] = await Promise.all([box(jo, 'Opens'), jo.locator('iframe')].map(at => at.boundingBox())); return field.x < shown.x; };
  await choose(jo, 'this exhibition', 'Put the fields first'); assert.equal(await fieldsFirst(), true); await choose(jo, 'this exhibition', 'Put the page first'); assert.equal(await fieldsFirst(), false);
  await button(jo, 'Browse').click(); await button(jo, 'Edit').click();
  await jo.context().setOffline(true);
  await box(jo, 'Description').fill('Prints made with sea water and light.'); await says(jo, 'No answer from the server'); await look(jo);
  await nav(jo, 'Media').click(); await button(jo, 'Leave anyway').waitFor(); await look(jo); await button(jo, 'Stay here').click();
  await jo.context().setOffline(false); // If the connection drops: nothing is pressed, and it saves by itself.
  await stored(jo, { timeout: 65_000 });
  await page.getByText('Prints made with sea water and light.', { exact: true }).waitFor();

  // See it on a phone
  const size = (name: string) => jo.getByRole('group', { name: 'Page size' }).getByRole('button', { name, exact: true }), wide = () => page.locator('html').evaluate((e: any) => e.clientWidth);
  assert.equal(await size('Desktop').getAttribute('aria-pressed'), 'true'); assert.ok(await wide() > 430); await size('Phone').click(); await jo.waitForTimeout(200); // The frame hears of its new size a moment later.
  assert.ok(await wide() <= 430, 'as narrow as a phone'); await size('Desktop').click();

  // Frame the cover
  await page.getByRole('img', { name: 'Two dark lines above a blue sea.' }).click(); await jo.locator('[data-field=cover] :focus').waitFor(); await jo.getByRole('heading', { name: 'Framing here' }).waitFor();
  await saved(jo, async () => { for (const [name, key] of [['Zoom', 'ArrowRight'], ['Horizontal', 'End'], ['Vertical', 'End']]) { await jo.getByRole('slider', { name, exact: true }).focus(); await jo.keyboard.press(key!); } });
  const framed = () => page.getByRole('img', { name: 'Two dark lines above a blue sea.' }).evaluate((e: any) => e.style.transform);
  assert.equal(await framed(), 'scale(1.01)'); await shot(jo, 'guide-framed');
  await saved(jo, () => button(jo, 'Reset framing').click()); assert.equal(await framed(), '');

  // On a phone
  const phone = await person(fixtureLogin(dir), { width: 390, height: 844 });
  await look(phone); await phone.locator('.wb-entries').getByRole('link', { name: 'Salt paper' }).click(); await opened(phone, 'Salt paper');
  await phone.frameLocator('iframe').getByText('Alex Lee', { exact: true }).first().click(); await button(phone, 'Done').waitFor(); await look(phone); await button(phone, 'Done').click();
  await button(phone, /^Show fields/).click(); await box(phone, 'Description').waitFor(); await button(phone, 'Done').click();
  await button(phone, 'Menu').click(); await look(phone); await button(phone, 'Sign out').click(); await phone.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();

  // Without a mouse
  await entry(jo, 'Tides'); await page.getByText('5 February').first().waitFor();
  await jo.locator('iframe').focus(); const field = jo.locator('[data-field] :focus');
  for (let i = 0; !await field.count(); i++) { assert.ok(i < 15, 'no part of the page opened a field'); await jo.keyboard.press('Tab'); await jo.keyboard.press('Enter'); await jo.waitForTimeout(150); }
  await jo.keyboard.press('Escape'); assert.equal(await jo.evaluate('document.activeElement.localName'), 'iframe', 'back on the page');
  await page.locator('[data-wb-occurrence]:focus, [data-wb-part]:focus').waitFor(); // The part itself hears of it a moment later.
  await box(jo, 'Opens').focus(); await jo.keyboard.press('ArrowDown'); await jo.getByRole('dialog', { name: /^Opens/ }).waitFor(); await jo.keyboard.press('Escape'); await jo.keyboard.press('Escape');
  await jo.keyboard.press('p'); await box(jo, 'Opens').waitFor({ state: 'hidden' }); await jo.keyboard.press('p'); await box(jo, 'Opens').waitFor();

  // Send a change for approval
  const unfold = async () => { const shut = jo.getByRole('button', { name: /^Show changes/, expanded: false }); await button(jo, /^Show changes/).first().waitFor(); while (await shut.count()) await shut.first().click(); };
  const ticks = (name: string) => jo.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name, exact: true }); // Other exhibitions are listed too.
  const before = await visitors(); assert.match(before, /5 February/);
  await saved(jo, async () => { await box(jo, 'Opens').fill('12 feb 2027'); await jo.keyboard.press('Enter'); });
  await look(jo); await choose(jo, 'Opens', 'Review just this change'); await headline(jo, 'Choose what goes in'); await look(jo); await unfold();
  assert.equal(await ticks('Opens').isChecked(), true); assert.equal(await ticks('Description').isChecked(), false);
  await look(jo); for (const words of ['Send a different date, and keep the draft’s', 'Use the draft’s date']) { await jo.getByRole('region', { name: 'Tides' }).getByRole('button', { name: 'More for Opens' }).click(); await look(jo); await button(jo, words).click(); }
  await jo.getByLabel('Note for the reviewer (optional)').fill('The date was wrong.');
  await button(jo, 'Send 1 change for approval').click(); await headline(jo, 'Waiting for approval');
  await entry(jo, 'Tides'); await jo.getByRole('link', { name: 'Review changes' }).click(); await unfold(); await ticks('Description').check(); await look(jo);
  await entry(jo, 'Tides'); await jo.getByRole('link', { name: 'Review changes' }).click(); await unfold();
  assert.equal(await ticks('Description').isChecked(), true, 'the tick waited'); // A second copy, which the first will overtake.
  assert.equal(await ticks('Opens').isChecked(), true, 'Jo’s own change was ticked for them');
  await button(jo, 'Send 2 changes for approval').click(); await headline(jo, 'Waiting for approval');

  // Approve and publish
  const kit = await person(colleagueLogin(dir));
  await entry(kit, 'Tides'); await point(kit, 'opens', /^Locked\./);
  await nav(kit, 'Releases').click(); await kit.getByRole('heading', { name: 'Waiting to go out' }).waitFor(); await shot(kit, 'guide-waiting');
  await kit.locator('.wb-setting').filter({ hasText: 'The date was wrong.' }).getByRole('link').click(); await headline(kit, 'Waiting for approval');
  await button(kit, 'Phone size').click(); await button(kit, 't-1').click(); await kit.frameLocator('iframe').getByText('5 February').first().waitFor();
  await button(kit, 'This copy').click(); await kit.frameLocator('iframe').getByText('12 February').first().waitFor(); await look(kit);
  await button(kit, 'Approve this copy for Test site').click(); await headline(kit, 'Approved, not published'); await look(kit); assert.equal(await visitors(), before, 'visitors still see the old page');
  await button(kit, 'Publish to Test site').click(); await headline(kit, 'Published and checked'); await kit.getByRole('link', { name: 'Open Test site' }).waitFor(); await shot(kit, 'guide-published');
  assert.match(await visitors(), /12 February/);
  await headline(jo, 'Out of date'); await look(jo); await button(jo, 'Start again from t-2').click(); await headline(jo, 'Choose what goes in');

  // Go back to an earlier release
  await nav(jo, 'Releases').click(); await headline(jo, 'Test site serves t-2'); await look(jo); await button(jo, 'Bring back t-1').click(); await look(jo);
  await button(jo, 'Make a fixed copy for approval').click(); await headline(jo, 'Waiting for approval');
  await kit.evaluate(`location.hash = ${JSON.stringify(new URL(jo.url()).hash)}`);
  await button(kit, 'Approve this copy for Test site').click(); await button(kit, 'Publish to Test site').click(); await headline(kit, 'Published and checked');
  assert.equal(await visitors(), before); await entry(jo, 'Tides'); await page.getByText('12 February').first().waitFor(); // The draft is as it was.

  // Work on it together. Kit may only read so far, so this comes last.
  await run('apps/server/src/local.ts', 'add-colleague');
  await entry(jo, 'Banks'); await entry(kit, 'Banks');
  const words = await box(jo, 'Description').inputValue(); assert.ok(words);
  await jo.context().setOffline(true); await box(jo, 'Description').fill(`${words} Free entry.`); await says(jo, 'No answer from the server');
  await saved(kit, () => box(kit, 'Description').fill(`New. ${words}`));
  await jo.context().setOffline(false); await jo.locator('[data-field=summary]').getByRole('status').getByText(/Both edits were put together here\./).waitFor({ timeout: 65_000 }); await point(jo, 'summary', /Both edits were put together here\./);
  assert.equal(await box(jo, 'Description').inputValue(), `New. ${words} Free entry.`);
  await stored(jo, { timeout: 65_000 });
  await jo.context().setOffline(true); await box(jo, 'Title').fill('Banks and beds'); await says(jo, 'No answer from the server');
  await saved(kit, () => box(kit, 'Title').fill('Two banks'));
  await jo.context().setOffline(false); await jo.getByRole('group', { name: 'Two values for Title' }).waitFor({ timeout: 65_000 }); await shot(jo, 'guide-two-values');
  await button(jo, /Use yours/).click(); await box(jo, 'Title').waitFor(); await kit.locator('.wb-bar h1').getByText('Banks and beds').waitFor();

  // Keep something that several exhibitions share, and add a collection or a field
  await nav(jo, 'Settings').click(); await look(jo); await nav(jo, 'Collections and fields').click(); await look(jo); await button(jo, 'New collection').click(); await jo.getByLabel('What one is called').fill('Venue'); await look(jo); await button(jo, 'Make the collection').click(); await jo.getByRole('heading', { name: 'Venues', level: 1, exact: true }).waitFor(); await look(jo);
  await jo.getByRole('link', { name: 'Collections and fields' }).last().click(); await look(jo); await jo.locator('.wb-rows').getByRole('link', { name: /^Exhibitions/ }).click(); await look(jo); await button(jo, 'Add a field').click();
  const adding = jo.getByRole('dialog', { name: 'Add a field to exhibitions' }); await adding.getByLabel('Name of the field').fill('Venue'); await adding.getByRole('radio', { name: 'A link' }).check(); await adding.getByLabel('What it links to').selectOption({ label: 'Venues' });
  await adding.getByText('The page design has no place for this', { exact: false }).waitFor(); await look(jo); await button(jo, 'Add the field').click(); await jo.getByRole('status').filter({ hasText: 'Venue is now a field of exhibitions.' }).waitFor(); await look(jo); await jo.locator('.wb-rows').getByRole('link', { name: /^Venue/ }).click(); await button(jo, 'Close Venue').or(jo.getByRole('link', { name: 'Close Venue' })).waitFor(); await look(jo);
  const chosen = jo.getByRole('complementary', { name: 'The chosen field' }); await chosen.getByRole('button', { name: 'Put away' }).click(); await jo.getByRole('dialog').getByText('Nothing shows it.').waitFor(); await look(jo); await jo.getByRole('dialog').getByRole('button', { name: 'Put away' }).click();
  await chosen.getByRole('button', { name: 'Bring back' }).waitFor(); await jo.getByText('Not on the site').first().waitFor(); await look(jo); await chosen.getByRole('button', { name: 'Bring back' }).click(); await look(jo); await jo.getByRole('dialog').getByRole('button', { name: 'Bring back' }).click(); await chosen.getByRole('button', { name: 'Change its name or help' }).waitFor();
  await to(jo, 'Venues'); await look(jo); await button(jo, 'New venue').click(); await jo.getByLabel('Name of the new venue').fill('Upper loft'); await shot(jo, 'guide-venues'); await look(jo); await button(jo, 'Create venue').click(); await opened(jo, 'Upper loft');
  await entry(jo, 'Tides'); await saved(jo, () => jo.getByRole('combobox', { name: 'Venue', exact: true }).selectOption({ label: 'Upper loft' })); await look(jo);
  await entry(jo, 'Upper loft', 'Venues'); await jo.getByRole('region', { name: 'Where this venue is used' }).getByRole('link', { name: 'Tides' }).waitFor(); await look(jo);

  // Media
  const picture = (name: string) => jo.locator('.wb-shots a', { hasText: name });
  await nav(jo, 'Media').click(); await button(jo, 'Add media').click(); await look(jo); await jo.getByLabel('Files to add').setInputFiles({ name: 'Harbour.png', mimeType: 'image/png', buffer: png(60, 40) });
  await jo.getByRole('link', { name: 'Describe it Harbour' }).waitFor(); await shot(jo, 'guide-pictures'); await jo.getByRole('link', { name: 'Describe it Harbour' }).click(); await headline(jo, 'Harbour');
  await jo.getByRole('navigation', { name: 'Which media' }).getByRole('link', { name: /^No description/ }).click(); await picture('Harbour').click(); await look(jo);
  await box(jo, 'Name').fill('Low water'); await box(jo, 'Suggested description').fill('Boats at low water.'); await jo.keyboard.press('Tab'); await jo.locator('.wb-bar').getByRole('status').getByText('Saved', { exact: true }).waitFor(); await headline(jo, 'Low water'); await look(jo);
  for (const title of ['Salt paper', 'Banks and beds']) { await entry(jo, title); await saved(jo, async () => { await look(jo); await button(jo, 'Choose or add a picture').click(); await jo.getByRole('dialog').getByRole('button', { name: 'Low water' }).click(); }); }
  await nav(jo, 'Media').click(); await picture('Low water').click(); await button(jo, 'Put another in its place').waitFor(); await look(jo); await button(jo, 'Put another in its place').click(); await button(jo, 'Add a new picture').waitFor(); await look(jo);
  await jo.getByRole('dialog').getByRole('button', { name: 'tide-lines.svg' }).click(); await button(jo, 'Replace in 2 places').waitFor(); await look(jo); await button(jo, 'Replace in 2 places').click();
  await jo.getByRole('status').filter({ hasText: 'Replaced in 2 of 2.' }).waitFor(); await shot(jo, 'guide-replaced'); await button(jo, 'Close').click();

  // Your account
  await jo.getByRole('link', { name: 'Jo Example, your account' }).click(); await jo.getByRole('heading', { name: 'Your account', level: 1 }).waitFor(); await jo.getByText('This one', { exact: true }).waitFor(); await shot(jo, 'guide-account');

  // Let an agent work on the site
  await nav(jo, 'Agents').click(); await look(jo); await button(jo, 'Let an agent in').click(); await jo.getByLabel('Name of the agent').fill('Example agent'); await look(jo);
  await jo.getByLabel('Only some of it').check(); await jo.getByLabel('Find a single entry').fill('tides'); await jo.getByRole('checkbox', { name: 'Tides' }).check(); await jo.getByLabel('Only read').check(); await look(jo); await jo.getByLabel('Read and change drafts').check(); await shot(jo, 'guide-agent');
  await button(jo, 'Make its token').click(); await button(jo, 'Copy token').waitFor(); await button(jo, 'End Example agent').waitFor(); await look(jo); // Never a picture: it shows the token.
  await button(jo, 'I’ve kept it, hide it now').click(); await button(jo, 'More for Example agent').click(); await look(jo); await jo.keyboard.press('Escape'); await button(jo, 'More time for Example agent').click(); await jo.getByLabel('From now, for').selectOption({ label: '7 days' }); await look(jo); await button(jo, 'Change when it ends').click(); await jo.getByText('It keeps its token.', { exact: false }).last().waitFor(); await button(jo, 'End Example agent').click(); await look(jo); await button(jo, 'End it').click(); await jo.getByText('Example agent has ended.', { exact: false }).waitFor();
  await jo.getByRole('combobox', { name: 'Show', exact: true }).selectOption('Everyone, people too'); await jo.getByText(/ended Example agent/).waitFor(); await look(jo);

  // Finish. Something half typed isn’t saved, so it asks.
  await entry(jo, 'Banks and beds'); await box(jo, 'Opens').fill('14 au'); await state(jo, 'Not saved');
  await button(jo, 'Sign out').click(); await jo.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  assert.match(asked.at(-1)!, /aren’t saved yet\. Sign out and lose them/);
  assert.deepEqual(problems, []);
});

test('every word the guide prints in bold was on a screen', () => {
  const guide = readFileSync(join(root, 'docs/user-guide.md'), 'utf8'), bold = new Set([...guide.matchAll(/\*\*(.+?)\*\*/g)].flatMap(m => m[1]!.split(' → '))), all = [...seen];
  assert.ok(bold.size > 50);
  const unseen = [...bold].filter(words => !all.some(text => text === words || (PARTS.includes(words) && text.includes(words))));
  // A list of choices says Try again too, if reading its names came due while the network was off.
  assert.deepEqual(unseen.sort(), Object.keys(ELSEWHERE).filter(words => words !== 'Try again' || unseen.includes(words)).sort(), 'correct the guide, or say which other check shows it');
  for (const [words, file] of Object.entries(ELSEWHERE)) assert.ok(readFileSync(join(root, file), 'utf8').includes(words.replace(/…|t-1$/g, '').trim()), `${file} shows ${words}`);
});
