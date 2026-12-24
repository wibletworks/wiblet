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
  'Use the new page design': 'apps/admin/browser/releases.check.ts',
  'Use only the page design of t-1': 'apps/admin/browser/releases.check.ts',
  'Not available to you': 'apps/server/browser/journey.check.ts',
  'Save again': 'apps/admin/browser/editor.check.ts',
  '… may or may not have been created': 'apps/admin/browser/connected.check.ts',
  'Try again': 'apps/server/browser/journey.check.ts',
  'Don’t know if it was published': 'apps/server/browser/publish.check.ts',
  'Review and publish': 'apps/server/browser/setup.check.ts',
  'Publish 1 change to Test site': 'apps/server/browser/publish.check.ts',
  'Look at the copy before publishing': 'apps/admin/browser/release.check.ts',
  'Find out': 'apps/admin/browser/release.check.ts',
  'Published, but …': 'apps/admin/browser/release.check.ts',
  'Your session has ended': 'apps/server/browser/sessions.check.ts',
  'Where the page shows it': 'apps/server/browser/collections.check.ts',
  'No name yet': 'apps/server/test/collections.test.ts',
  // An installation has these, and the local copy this walks through doesn’t.
  ...Object.fromEntries(['People', 'Who has access', 'Invite someone', 'Their name', 'Their email address', 'What they may do', 'Editor', 'Reviewer', 'Owner', 'Make the invitation link', 'Copy link', 'Open invitations', 'Take it back', 'Save', 'Make a sign-in link', 'Take it away', 'What was changed here', 'Other access', 'Sign out everywhere else',
    'General', 'This installation', 'Publishing', 'Who may approve a change', 'The owner alone', 'Someone who didn’t work on the change', 'Change who approves', 'Sign someone out everywhere', 'Who signed in and out']
    .map(words => [words, 'apps/server/browser/people.check.ts'])),
};
/** Printed as a part of something longer, such as a revision after it. Everything else has to match whole. */
const PARTS = ['Saved to draft', 'This includes work by', 'Both edits were put together here.', 'Start again'];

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
/** To a place on the left. The settings have a list of their own, with the way back. */
const to = async (page: any, name: string) => { const back = nav(page, 'Back to the site'); if (await back.count()) await back.click(); await nav(page, name).click(); };
/** Opens an entry as the guide says: its place on the left, then its line in the list. */
const entry = async (page: any, title: string, list = 'Exhibitions') => { await to(page, list); await page.locator('.wb-list').getByRole('link', { name: title }).first().click(); await opened(page, title); };
const status = (page: any, text: string | RegExp) => page.locator('.wb-status').getByText(text).first().waitFor();
const opened = (page: any, title: string) => page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
/** Types a value and waits until it is stored. The line says “Not saved yet” at once, so an older “Saved” can’t count. */
const saved = async (page: any, change: () => Promise<unknown>) => { await change(); await status(page, /Not saved yet|Saving to draft|Saved to draft/); await page.waitForTimeout(700); await status(page, /Saved to draft/); };
const visitors = async () => (await fetch(`http://127.0.0.1:${SITE_PORT}/exhibitions/tides`)).text();

test('someone who follows the guide adds, edits, frames, shares, sends, approves, publishes and goes back', { timeout: 200_000 }, async () => {
  // Add an exhibition
  const jo = await person(fixtureLogin(dir)), page = jo.frameLocator('iframe');
  await nav(jo, 'Exhibitions').click(); await look(jo);
  await jo.getByLabel('Title of the new exhibition').fill('Salt paper'); await button(jo, 'Create exhibition').click(); await opened(jo, 'Salt paper');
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
  await look(jo); await button(jo, 'Undo my change').click(); await page.getByText('14 August', { exact: true }).first().waitFor(); await status(jo, /Saved to draft/);
  await box(jo, 'Opens').fill('14 au'); await status(jo, 'Not saved yet'); await look(jo); await jo.keyboard.press('Escape');
  await button(jo, /^Hide fields/).click(); await box(jo, 'Opens').waitFor({ state: 'hidden' }); await look(jo); await button(jo, /^Show fields/).click();
  await button(jo, 'Sheet').click(); await box(jo, 'Opens').waitFor(); await button(jo, 'Page').click();
  await button(jo, 'Browse').click(); await button(jo, 'Edit').click();
  await jo.context().setOffline(true);
  await box(jo, 'Description').fill('Prints made with sea water and light.'); await status(jo, 'No answer from the server'); await look(jo);
  await nav(jo, 'Pictures').click(); await button(jo, 'Leave anyway').waitFor(); await look(jo); await button(jo, 'Stay here').click();
  await jo.context().setOffline(false); // If the connection drops: nothing is pressed, and it saves by itself.
  await jo.locator('.wb-status').getByText(/Saved to draft/).waitFor({ timeout: 65_000 });
  await page.getByText('Prints made with sea water and light.', { exact: true }).waitFor();

  // See it on a phone
  const size = jo.getByRole('combobox', { name: 'Page size' });
  assert.equal(await size.evaluate((e: any) => e.selectedOptions[0].text), 'Desktop, fit'); await size.selectOption({ label: 'Phone' });
  assert.ok(await page.locator('html').evaluate((e: any) => e.clientWidth) <= 430, 'as narrow as a phone'); await size.selectOption({ label: 'Desktop, fit' });

  // Frame the cover
  await page.getByRole('img', { name: 'Two dark lines above a blue sea.' }).click(); await jo.getByRole('heading', { name: 'Framing here' }).waitFor();
  await saved(jo, async () => { for (const [name, key] of [['Zoom', 'ArrowRight'], ['Horizontal', 'End'], ['Vertical', 'End']]) { await jo.getByRole('slider', { name, exact: true }).focus(); await jo.keyboard.press(key!); } });
  const framed = () => page.getByRole('img', { name: 'Two dark lines above a blue sea.' }).evaluate((e: any) => e.style.transform);
  assert.equal(await framed(), 'scale(1.01)'); await shot(jo, 'guide-framed');
  await saved(jo, () => button(jo, 'Reset framing').click()); assert.equal(await framed(), '');

  // On a phone
  const phone = await person(fixtureLogin(dir), { width: 390, height: 844 });
  await look(phone); await phone.locator('.wb-list').getByRole('link', { name: 'Salt paper' }).click(); await opened(phone, 'Salt paper');
  await phone.frameLocator('iframe').getByText('Alex Lee', { exact: true }).first().click(); await button(phone, 'Done').waitFor(); await look(phone); await button(phone, 'Done').click();
  await button(phone, /^Show fields/).click(); await box(phone, 'Description').waitFor(); await button(phone, 'Done').click();
  await button(phone, 'Menu').click(); await look(phone); await button(phone, 'Sign out').click(); await phone.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();

  // Without a mouse
  await entry(jo, 'Tides'); await page.getByText('5 February').first().waitFor();
  await jo.locator('iframe').focus(); const field = jo.locator('[data-field] :focus');
  for (let i = 0; !await field.count(); i++) { assert.ok(i < 15, 'no part of the page opened a field'); await jo.keyboard.press('Tab'); await jo.keyboard.press('Enter'); await jo.waitForTimeout(150); }
  await jo.keyboard.press('Escape'); assert.equal(await jo.evaluate('document.activeElement.localName'), 'iframe', 'back on the page'); await page.locator(':focus').waitFor(); // Before anything else asks for the keyboard.
  await box(jo, 'Opens').focus(); await jo.keyboard.press('ArrowDown'); await jo.getByRole('dialog', { name: /^Opens/ }).waitFor(); await jo.keyboard.press('Escape'); await jo.keyboard.press('Escape');
  await jo.keyboard.press('p'); await box(jo, 'Opens').waitFor({ state: 'hidden' }); await jo.keyboard.press('p'); await box(jo, 'Opens').waitFor();

  // Send a change for approval
  const unfold = async () => { const shut = button(jo, /^Show changes/); await button(jo, /^(Show|Hide) changes/).first().waitFor(); while (await shut.count()) await shut.first().click(); };
  const ticks = (name: string) => jo.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name, exact: true }); // Other exhibitions are listed too.
  const before = await visitors(); assert.match(before, /5 February/);
  await saved(jo, async () => { await box(jo, 'Opens').fill('12 feb 2027'); await jo.keyboard.press('Enter'); });
  await look(jo); await button(jo, 'Review just this change').click(); await headline(jo, 'Choose what goes in'); await look(jo); await unfold();
  assert.equal(await ticks('Opens').isChecked(), true); assert.equal(await ticks('Description').isChecked(), false);
  await look(jo); await button(jo, 'Send a different date, and keep the draft’s').click(); await button(jo, 'Use the draft’s date').click();
  await jo.getByLabel('Note for the reviewer (optional)').fill('The date was wrong.');
  await button(jo, 'Send 1 change for approval').click(); await headline(jo, 'Waiting for approval');
  await entry(jo, 'Tides'); await jo.getByRole('link', { name: 'Review changes' }).click(); await unfold(); await ticks('Description').check(); await look(jo);
  await entry(jo, 'Tides'); await jo.getByRole('link', { name: 'Review changes' }).click(); await unfold();
  assert.equal(await ticks('Description').isChecked(), true, 'the tick waited'); // A second copy, which the first will overtake.
  assert.equal(await ticks('Opens').isChecked(), true, 'Jo’s own change was ticked for them');
  await button(jo, 'Send 2 changes for approval').click(); await headline(jo, 'Waiting for approval');

  // Approve and publish
  const kit = await person(colleagueLogin(dir));
  await entry(kit, 'Tides'); await kit.locator('[data-field=opens]').getByText('Locked').waitFor(); await look(kit);
  await nav(kit, 'Releases').click(); await kit.getByRole('heading', { name: 'Waiting to go out' }).waitFor(); await shot(kit, 'guide-waiting');
  await kit.getByRole('listitem').filter({ hasText: 'The date was wrong.' }).getByRole('link').click(); await headline(kit, 'Waiting for approval');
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
  await jo.context().setOffline(true); await box(jo, 'Description').fill(`${words} Free entry.`); await status(jo, 'No answer from the server');
  await saved(kit, () => box(kit, 'Description').fill(`New. ${words}`));
  await jo.context().setOffline(false); await jo.getByText(/Both edits were put together here\./).waitFor({ timeout: 65_000 }); await look(jo);
  assert.equal(await box(jo, 'Description').inputValue(), `New. ${words} Free entry.`);
  await jo.locator('.wb-status').getByText(/Saved to draft/).waitFor({ timeout: 65_000 });
  await jo.context().setOffline(true); await box(jo, 'Title').fill('Banks and beds'); await status(jo, 'No answer from the server');
  await saved(kit, () => box(kit, 'Title').fill('Two banks'));
  await jo.context().setOffline(false); await jo.getByRole('group', { name: 'Two values for Title' }).waitFor({ timeout: 65_000 }); await shot(jo, 'guide-two-values');
  await button(jo, /Use yours/).click(); await box(jo, 'Title').waitFor(); await kit.locator('.wb-bar h1').getByText('Banks and beds').waitFor();

  // Keep something that several exhibitions share, and add a collection or a field
  await nav(jo, 'Settings').click(); await look(jo); await nav(jo, 'Collections and fields').click(); await jo.getByLabel('What one is called').fill('Venue'); await look(jo); await button(jo, 'Make the collection').click(); await nav(jo, 'Back to the site').click(); await nav(jo, 'Venues').waitFor(); await nav(jo, 'Settings').click(); await nav(jo, 'Collections and fields').click();
  await jo.getByText('Add a field to exhibitions', { exact: true }).click();
  const adding = jo.getByRole('region', { name: 'Exhibitions' }); await adding.getByLabel('Name of the field').fill('Venue'); await adding.getByLabel('What it holds').selectOption({ label: 'A link to venues' });
  await adding.getByText('The page design has no place for this', { exact: false }).waitFor(); await look(jo); await button(jo, 'Add the field').click(); await jo.getByRole('status').filter({ hasText: 'Venue is now a field of exhibitions.' }).waitFor(); await look(jo);
  await to(jo, 'Venues'); await jo.getByLabel('Name of the new venue').fill('Upper loft'); await shot(jo, 'guide-venues'); await button(jo, 'Create venue').click(); await opened(jo, 'Upper loft');
  await entry(jo, 'Tides'); await saved(jo, () => jo.getByRole('combobox', { name: 'Venue', exact: true }).selectOption({ label: 'Upper loft' })); await look(jo);
  await entry(jo, 'Upper loft', 'Venues'); await jo.getByRole('region', { name: 'Where this venue is used' }).getByRole('link', { name: 'Tides' }).waitFor(); await look(jo);

  // Pictures
  const picture = (name: string) => jo.locator('.wb-shots a', { hasText: name });
  await nav(jo, 'Pictures').click(); await button(jo, 'Add pictures').click(); await look(jo); await jo.getByLabel('Pictures to add').setInputFiles({ name: 'Harbour.png', mimeType: 'image/png', buffer: png(60, 40) });
  await jo.getByRole('link', { name: 'Describe it Harbour' }).waitFor(); await shot(jo, 'guide-pictures'); await jo.getByRole('link', { name: 'Describe it Harbour' }).click(); await headline(jo, 'Harbour');
  await jo.getByRole('navigation', { name: 'Which pictures' }).getByRole('link', { name: /^No description/ }).click(); await picture('Harbour').click(); await look(jo);
  await box(jo, 'Name').fill('Low water'); await box(jo, 'Suggested description').fill('Boats at low water.'); await jo.keyboard.press('Tab'); await jo.locator('.wb-bar').getByRole('status').getByText('Saved', { exact: true }).waitFor(); await headline(jo, 'Low water'); await look(jo);
  for (const title of ['Salt paper', 'Banks and beds']) { await entry(jo, title); await saved(jo, async () => { await look(jo); await button(jo, 'Choose or add a picture').click(); await jo.getByRole('dialog').getByRole('button', { name: 'Low water' }).click(); }); }
  await nav(jo, 'Pictures').click(); await picture('Low water').click(); await button(jo, 'Put another in its place').waitFor(); await look(jo); await button(jo, 'Put another in its place').click(); await button(jo, 'Add a new picture').waitFor(); await look(jo);
  await jo.getByRole('dialog').getByRole('button', { name: 'tide-lines.svg' }).click(); await button(jo, 'Replace in 2 places').waitFor(); await look(jo); await button(jo, 'Replace in 2 places').click();
  await jo.getByRole('status').filter({ hasText: 'Replaced in 2 of 2.' }).waitFor(); await shot(jo, 'guide-replaced'); await button(jo, 'Close').click();

  // Your account
  await jo.getByRole('link', { name: 'Jo Example, your account' }).click(); await jo.getByRole('heading', { name: 'Your account', level: 1 }).waitFor(); await jo.getByText('This one', { exact: true }).waitFor(); await shot(jo, 'guide-account');

  // Let a program change a draft
  await nav(jo, 'Agents').click(); await jo.getByLabel('Name of the agent').fill('Example agent'); await jo.getByRole('combobox', { name: 'Exhibition' }).selectOption('tides');
  await jo.getByRole('group', { name: 'It may change' }).getByRole('checkbox', { name: 'Artist' }).check(); assert.equal(await jo.getByRole('checkbox', { name: 'Cover image' }).count(), 0);
  await jo.getByRole('group', { name: 'For Artist it may choose' }).getByRole('checkbox', { name: 'Sam Ray' }).check(); await look(jo);
  await button(jo, 'Make its token').click(); await button(jo, 'Copy token').waitFor(); await button(jo, 'End Example agent').waitFor(); await look(jo); // Never a picture: it shows the token.
  await button(jo, 'I’ve kept it, hide it now').click(); await button(jo, 'End Example agent').click(); await jo.getByText('Example agent has ended.', { exact: false }).waitFor();
  await jo.getByRole('combobox', { name: 'Show for' }).selectOption('tides'); await jo.getByText(/ended Example agent/).waitFor(); await look(jo);

  // Finish. Something half typed isn’t saved, so it asks.
  await entry(jo, 'Banks and beds'); await box(jo, 'Opens').fill('14 au'); await status(jo, 'Not saved yet');
  await button(jo, 'Sign out').click(); await jo.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  assert.match(asked.at(-1)!, /aren’t saved yet\. Sign out and lose them/);
  assert.deepEqual(problems, []);
});

test('every word the guide prints in bold was on a screen', () => {
  const guide = readFileSync(join(root, 'docs/user-guide.md'), 'utf8'), bold = new Set([...guide.matchAll(/\*\*(.+?)\*\*/g)].map(m => m[1]!)), all = [...seen];
  assert.ok(bold.size > 50);
  const unseen = [...bold].filter(words => !all.some(text => text === words || (PARTS.includes(words) && text.includes(words))));
  // A list of choices says Try again too, if reading its names came due while the network was off.
  assert.deepEqual(unseen.sort(), Object.keys(ELSEWHERE).filter(words => words !== 'Try again' || unseen.includes(words)).sort(), 'correct the guide, or say which other check shows it');
  for (const [words, file] of Object.entries(ELSEWHERE)) assert.ok(readFileSync(join(root, file), 'utf8').includes(words.replace(/…|t-1$/g, '').trim()), `${file} shows ${words}`);
});
