import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moved } from '../../admin/browser/still.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { offers, saved, sign } from './editor.ts';

// An owner changes the site itself in Chromium: its pages, menu, details and colours, through the ordinary review and out to
// the test site as it is served. The real server, a new database for each site, and nothing made up but the words.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-pages-'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic words for kit' };
const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 }, problems: string[] = [];
let browser: any;
const open: (() => Promise<void>)[] = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); await Promise.all(open.map(stop => stop())); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

/** An installation with one of the example projects, its owner, its fixtures as exhibitions and a test site that the owner may publish to alone. */
async function installed(name: string) {
  const folders = { delivery: join(work, name, 'delivery'), builds: join(work, name, 'designs') }, site = await serveSite(join(folders.delivery, 'test'), await freePort());
  const state: Installation = await bare(), on: Running = await run(state, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file(`projects/${name}`));
  await openPublishing(state.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  open.push(async () => { await on.stop(); await site.stop().catch(() => {}); });
  const cookie = await on.signIn(ada), ids: string[] = [];
  for (const body of Object.values(JSON.parse(readFileSync(file(`projects/${name}/fixtures.json`), 'utf8')) as { [id: string]: { title: string } }).slice(0, 2)) {
    const made = await on.http('POST', '/api/collections/exhibition/entries', { cookie, body: { title: body.title, operationId: randomUUID() } }), { id } = made.json;
    assert.equal(made.status, 201, made.text); ids.push(id);
    const { draft } = (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json;
    assert.equal((await on.http('POST', `/api/entries/${id}/draft`, { cookie, body: { draftId: id, operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, ...body } } })).json.status, 'saved');
  }
  return { state, on, ids, site: site.origin, visit: async (path: string) => { const r = await fetch(new URL(path, site.origin)); return { status: r.status, text: await r.text() }; } };
}
type Site = Awaited<ReturnType<typeof installed>>;

async function enter({ on }: Site, who: { email: string; password: string }) {
  const page = await (await browser.newContext({ viewport: WIDE })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${on.origin}/workbench/`);
  for (const [label, text] of [['Email', who.email], ['Password', who.password]] as const) await page.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('navigation', { name: 'Admin' }).waitFor();
  return page;
}
/** What is on screen, on a computer and on a phone, and on one of them in Ink. */
async function shot(page: any, name: string, ink = false) {
  if (!process.env.WIBLET_SHOTS) return;
  for (const [size, end] of [[WIDE, ''], [PHONE, '-phone']] as const) {
    await page.setViewportSize(size); await page.waitForTimeout(400); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `real-${name}${end}.png`) });
    if (ink) { await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(200); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `real-${name}${end}-ink.png`) }); await page.emulateMedia({ colorScheme: 'light' }); }
  }
  await page.setViewportSize(WIDE); await page.waitForTimeout(300);
}
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const button = (page: any, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page: any, name: string) => page.locator('.wb-cell').filter({ has: page.locator('header > span:first-child', { hasText: new RegExp(`^${name}$`) }) });
const row = (page: any, name: string) => page.locator('main').getByRole('link', { name: new RegExp(`^${name}`) }).first();
/** A change, and the moment it is in the draft. */
const change = async (page: any, act: () => Promise<unknown>) => { const said = page.waitForResponse((r: any) => r.request().method() === 'POST' && /\/draft$/.test(r.url())); await act(); assert.equal((await (await said).json()).status, 'saved'); await saved(page); };
/** Every row of a group, in its words. */
const rows = (page: any, group: string): Promise<string[]> => page.getByRole('list', { name: new RegExp(`^${group}`) }).locator('li').evaluateAll((all: any[]) => all.map(li => [...li.querySelectorAll('b, small, .wb-slot')].map((e: any) => e.textContent.trim()).filter(Boolean).join(' | ')));
/** From the entry that is open to visitors having all that differs. `leaves` is what has to be agreed to on the way. */
async function publish(page: any, leaves?: () => Promise<void>) {
  await page.getByRole('link', { name: 'Review and publish' }).click();
  const all = page.getByRole('checkbox', { name: 'Everything listed' }).or(page.getByRole('checkbox', { name: /^Everything in / })).first();
  await all.waitFor(); if (!await all.isChecked()) await all.click();
  await button(page, /^Publish \d+ changes? to Test site$/).click();
  await leaves?.();
  await heading(page, 'Published and checked', 2);
}

let quarry: Site, owner: any;
const EVERY = ['/', '/visit', '/about', '/find-us'];
test('the owner sees every page of the site as it is, and sends all of it out', { timeout: 120_000 }, async () => {
  quarry = await installed('quarry-steps'); owner = await enter(quarry, ada);
  const page = owner, list = () => page.locator('.wb-side nav a').allTextContents();
  await heading(page, 'Home'); await page.frameLocator('.wb-live iframe').getByRole('heading', { name: 'Down the steps, mind the last one.' }).waitFor({ state: 'attached' }); await page.getByText(/^\d things aren’t on Test site yet/).waitFor();
  await nav(page, 'Pages').click(); await row(page, 'Visit').waitFor();
  assert.deepEqual((await list()).filter((x: string) => ['Pages', 'Menus', 'Site details', 'Design'].includes(x)), ['Pages', 'Menus', 'Site details', 'Design']); assert.equal((await list()).filter((x: string) => !x.startsWith('Changes')).slice(0, 2).join(), 'Home,Pages'); await page.getByText('Not published yet').nth(2).waitFor();
  assert.deepEqual(await rows(page, 'On the site'), ['Exhibitions | / | Not published yet | Front page', 'About the quarry | /about | Not published yet | Words', 'Visit | /visit | Not published yet | Visit']);
  assert.equal((await rows(page, 'Exhibitions')).length, 2);
  await shot(page, 'pages', true);
  await row(page, 'Exhibitions').click(); await heading(page, 'Exhibitions');
  const frame = page.frameLocator('.wb-page iframe');
  for (const title of ['Slow granite', 'A ladder for rain']) await frame.getByRole('heading', { name: title }).waitFor();
  await publish(page);
  for (const [path, words] of [['/', /New work in an old quarry/], ['/visit', /ninety steps/], ['/about', /1961/], [`/exhibitions/${quarry.ids[0]}`, /Slow granite/]] as const) { const { status, text } = await quarry.visit(path); assert.equal(status, 200, path); assert.match(text, words); assert.match(text, /01632 960 118/); assert.doesNotMatch(text, /data-wb-/); }
  await nav(page, 'Pages').click(); await page.getByText('Published', { exact: true }).nth(2).waitFor();
  // The gallery's own letters and mark are files of the site, and a browser takes them there.
  const visitor = await (await browser.newContext()).newPage(); await visitor.goto(quarry.site); const own = await visitor.evaluate(async () => { const d = (globalThis as any).document; await d.fonts.ready; return { fonts: [...d.fonts].map((f: any) => f.status), mark: d.querySelector('header img').naturalWidth > 0, written: /data:/.test(d.documentElement.outerHTML) }; });
  assert.deepEqual(own, { fonts: ['loaded'], mark: true, written: false }); await visitor.setViewportSize(WIDE); if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'visitor-front.png') }); await visitor.context().close();
  await nav(page, 'Home').click(); await page.getByText('Test site has everything.').waitFor(); await page.frameLocator('.wb-live iframe').getByRole('heading', { name: 'New work in an old quarry.' }).waitFor({ state: 'attached' });
  await nav(page, 'Pages').click();
  assert.deepEqual(problems, []);
});

test('they correct the front page, make a page and change its template, and put it in the menu', { timeout: 120_000 }, async () => {
  const page = owner, frame = page.frameLocator('.wb-page iframe'), dialog = page.getByRole('dialog');
  await row(page, 'Exhibitions').click(); await heading(page, 'Exhibitions');
  await frame.getByRole('heading', { name: 'New work in an old quarry.' }).click();
  const lead = field(page, 'Opening words').locator('input'); await page.locator('[data-field=lead][data-current]').waitFor(); // The caret is on the page, in the words themselves.
  await change(page, () => lead.fill('Newer work in an old quarry.')); await frame.getByRole('heading', { name: 'Newer work in an old quarry.' }).waitFor();
  await shot(page, 'front', true);

  await nav(page, 'Pages').click(); await button(page, 'New page').click();
  await dialog.getByLabel('Title').fill('Find us'); assert.equal(await dialog.getByLabel('Address').inputValue(), '/find-us'); await dialog.getByRole('radio', { name: /^Visit/ }).check();
  await shot(page, 'new-page', true);
  await dialog.getByRole('button', { name: 'Make the page' }).click(); await heading(page, 'Find us'); await frame.getByRole('heading', { name: 'Find us' }).waitFor();
  await change(page, () => field(page, 'Opening words').locator('input').fill('Behind the bus shelter.'));
  await change(page, () => field(page, 'Opening hours').locator('input').fill('Whenever the gate is open'));
  await field(page, 'Picture').locator('select').selectOption('rain-ladder'); await frame.locator('main img').waitFor(); // It has no description, and won’t be needed.
  await field(page, 'Template').getByRole('button', { name: 'Change', exact: true }).click();
  await dialog.frameLocator('iframe').nth(1).getByRole('heading', { name: 'Find us' }).waitFor(); await dialog.getByRole('radio', { name: /^Words/ }).check();
  await dialog.frameLocator('iframe').nth(1).getByText('Whenever the gate is open').waitFor({ state: 'detached' }); await dialog.frameLocator('iframe').nth(0).getByText('Whenever the gate is open').waitFor();
  await shot(page, 'template', true);
  await change(page, () => dialog.getByRole('button', { name: 'Use Words' }).click()); await field(page, 'Opening hours').waitFor({ state: 'detached' });
  await change(page, () => field(page, 'Text').locator('textarea').fill('Down the lane, past the old crusher.'));
  await shot(page, 'page');

  await nav(page, 'Menus').click(); await row(page, 'Main menu').waitFor(); await shot(page, 'menus', true);
  await row(page, 'Main menu').click(); await heading(page, 'Main menu');
  const items = field(page, 'Items'); await button(items, 'Add an item').click();
  await change(page, () => items.getByLabel('Where Item 4 goes').selectOption({ label: 'Find us' }));
  assert.equal(await items.getByLabel('What item 4 says').inputValue(), 'Find us', 'an item with no words takes the page’s');
  await frame.getByRole('navigation').getByRole('link', { name: 'Find us' }).waitFor(); await shot(page, 'menu', true);
  // Home has it all: what can go out, beside what visitors still see, and the way back to each.
  await nav(page, 'Home').click(); await page.getByText('3 things aren’t on Test site yet').waitFor(); await page.getByText('Nothing needs you now.').waitFor(); assert.deepEqual((await rows(page, 'Where you left off')).slice(0, 2), ['Main menu | Menu | Changed', 'Find us | Page | Not published yet']);
  await shot(page, 'home', true); await row(page, 'Main menu').click(); await heading(page, 'Main menu');
  assert.deepEqual(problems, []);
});

test('the phone number and the colour are changed once, and every page has them', { timeout: 120_000 }, async () => {
  const page = owner, frame = page.frameLocator('.wb-page iframe');
  await nav(page, 'Pages').click(); await row(page, 'Visit').click(); await frame.getByText('01632 960 118').click();
  await page.getByRole('link', { name: 'Open it' }).click(); await heading(page, 'Site details');
  assert.equal(await nav(page, 'Site details').getAttribute('aria-current'), 'page');
  await change(page, () => field(page, 'Phone').locator('input').fill('01632 960 119')); await frame.getByText('01632 960 119').waitFor(); await shot(page, 'details', true);
  await nav(page, 'Design').click(); await heading(page, 'Design');
  const accent = field(page, 'Accent colour').locator('input[type=text]');
  await change(page, async () => { await accent.fill('#1d4ed8'); await accent.press('Enter'); });
  await page.waitForTimeout(300); assert.equal(await frame.locator('header > a').evaluate((e: any) => (globalThis as any).getComputedStyle(e).color), 'rgb(29, 78, 216)');
  await shot(page, 'design', true);
  await page.getByRole('link', { name: 'Review and publish' }).click(); await page.getByRole('checkbox', { name: 'Everything listed' }).waitFor(); await shot(page, 'review', true);
  await page.goBack(); await heading(page, 'Design');
  assert.equal((await quarry.visit('/find-us')).status, 404); assert.match((await quarry.visit('/')).text, /01632 960 118/);
  await publish(page); await shot(page, 'published');
  for (const path of [...EVERY, `/exhibitions/${quarry.ids[0]}`]) {
    const { status, text } = await quarry.visit(path);
    assert.equal(status, 200, path); assert.match(text, /01632 960 119/, path); assert.doesNotMatch(text, /01632 960 118|#7a3b1d/, path); assert.match(text, /--accent:#1d4ed8/, path); assert.match(text, /<a href="\/find-us"[^>]*>Find us<\/a>/, path);
  }
  assert.match((await quarry.visit('/find-us')).text, /Down the lane, past the old crusher\./); assert.doesNotMatch((await quarry.visit('/find-us')).text, /Whenever the gate/);
  assert.match((await quarry.visit('/')).text, /Newer work in an old quarry/);
  assert.deepEqual(problems, []);
});

test('a page moves: the question names both addresses, and visitors have it at the new one', { timeout: 120_000 }, async () => {
  const page = owner, dialog = page.getByRole('dialog'), to = async (path: string) => { await nav(page, 'Pages').click(); await row(page, 'About the quarry').click(); await heading(page, 'About the quarry'); const address = field(page, 'Address').locator('input'); await change(page, async () => { await address.fill(path); await address.press('Enter'); }); };
  for (const [from, path] of [['/about', '/the-quarry'], ['/the-quarry', '/about']] as const) {
    await to(path);
    await publish(page, async () => {
      await dialog.getByRole('heading', { name: 'Move this page on Test site?' }).waitFor(); assert.match(await dialog.getByRole('listitem').textContent(), new RegExp(`${from} moves to ${path}$`)); if (path !== '/about') await shot(page, 'moves');
      await dialog.getByRole('button', { name: 'Publish the move' }).click();
    });
    assert.deepEqual([(await quarry.visit(from)).status, (await quarry.visit(path)).status], [404, 200]); assert.match((await quarry.visit('/')).text, new RegExp(`<a href="${path}">`));
  }
  assert.deepEqual(problems, []);
});

test('a page is taken off the site: first the menu that goes to it, then a question, and then it is gone', { timeout: 120_000 }, async () => {
  const page = owner, dialog = page.getByRole('dialog'), items = field(page, 'Items');
  await nav(page, 'Pages').click(); await row(page, 'Find us').click(); await heading(page, 'Find us');
  await button(page, 'More for this page').click(); await button(page, 'Take off the site').click();
  await dialog.getByText('visitors get “Page not found” at /find-us', { exact: false }).waitFor(); await shot(page, 'take-off', true);
  await change(page, () => dialog.getByRole('button', { name: 'Take it off the site' }).click());
  // The menu still goes there, so nothing is made, and it says what to do.
  await page.getByRole('link', { name: 'Review and publish' }).click(); await button(page, 'Publish 1 change to Test site').click();
  await page.getByRole('alert').getByText('Main menu: Find us goes to Find us, which wouldn’t be on Test site.', { exact: false }).waitFor(); await shot(page, 'menu-stops');
  assert.equal((await quarry.visit('/find-us')).status, 200);
  await nav(page, 'Menus').click(); await page.getByText('1 item goes nowhere').waitFor(); await shot(page, 'menus-lost'); await row(page, 'Main menu').click();
  await sign(page, 'menu_items', 'Find us goes to a page that is off the site. The menu can’t be published like this.');
  await change(page, () => button(items, 'Remove Find us').click());
  await publish(page, async () => {
    await dialog.getByRole('heading', { name: 'Take this page off Test site?' }).waitFor(); await dialog.getByText('/find-us').waitFor(); await shot(page, 'asks', true);
    await dialog.getByRole('button', { name: 'Cancel' }).click(); assert.equal((await quarry.visit('/find-us')).status, 200);
    assert.deepEqual(await moved(page, async () => { await button(page, /^Publish \d+ changes to Test site$/).click(); await dialog.waitFor(); }), []);
    await dialog.getByRole('button', { name: 'Publish without it' }).click();
  });
  assert.equal((await quarry.visit('/find-us')).status, 404);
  for (const path of ['/', '/visit', '/about']) assert.doesNotMatch((await quarry.visit(path)).text, /find-us/, path);
  await nav(page, 'Pages').click(); await row(page, 'Find us').waitFor(); assert.deepEqual(await rows(page, 'Off the site'), ['Find us | Off the site | Words']); await shot(page, 'pages-off', true);
  assert.deepEqual(problems, []);
});

test('the release before brings the page, the menu and the rest back, and the drafts stay', { timeout: 120_000 }, async () => {
  const page = owner;
  await nav(page, 'Releases').click(); await heading(page, 'Test site serves t-5', 2);
  await button(page, 'Bring back t-4').click(); await button(page, 'Make a fixed copy for approval').click();
  await heading(page, 'Waiting for approval', 2); await button(page, 'Approve this copy for Test site').click(); await button(page, 'Publish to Test site').click(); await heading(page, 'Published and checked', 2);
  assert.match((await quarry.visit('/find-us')).text, /Down the lane, past the old crusher\./); assert.match((await quarry.visit('/')).text, /<a href="\/find-us">Find us<\/a>/);
  await nav(page, 'Pages').click(); await row(page, 'Find us').waitFor(); assert.deepEqual(await rows(page, 'Off the site'), ['Find us | Off the site | Words']);
  assert.deepEqual(problems, []);
});

test('someone who may only read sees every page and can change none', { timeout: 60_000 }, async () => {
  const { state, on } = quarry, accounts = identityPool(state.database); let id = '';
  try { id = await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); }
  await on.admin.query(`INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT e.site, e.name, $1, 'read', f.id FROM drafts.entry_collections e JOIN drafts.collection_fields f ON f.site = e.site AND f.collection = e.collection`, [id]);
  await on.admin.query("INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $1 FROM drafts.link_targets", [id]);
  const page = await enter(quarry, kit), frame = page.frameLocator('.wb-page iframe');
  await nav(page, 'Pages').click(); await row(page, 'About the quarry').waitFor();
  assert.deepEqual(await rows(page, 'On the site'), ['Exhibitions | / | Front page', 'About the quarry | /about | Words', 'Visit | /visit | Visit']);
  assert.equal(await button(page, 'New page').count(), 0); await shot(page, 'reader-pages');
  await row(page, 'About the quarry').click(); await heading(page, 'About the quarry'); await frame.getByText('Nobody has cut stone here since 1961.').waitFor(); await frame.locator('header').getByText('Quarry Steps').waitFor();
  assert.equal(await field(page, 'Title').locator('input').getAttribute('readonly'), ''); assert.equal(await field(page, 'Template').getByRole('button', { name: 'Change', exact: true }).count(), 0); assert.equal(await offers(page, 'this page', 'Take off the site'), false); assert.equal(await page.getByRole('link', { name: /^Review/ }).count(), 0);
  await shot(page, 'reader-page');
  const theirs = await on.signIn(kit), { draft } = (await on.http('GET', '/api/entries/about/draft', { cookie: theirs })).json;
  assert.equal((await on.http('POST', '/api/entries/about/draft', { cookie: theirs, body: { draftId: 'about', operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, lead: 'Mine now.' } } })).json.status, 'denied');
  assert.equal((await on.http('POST', '/api/collections/site_pages/entries', { cookie: theirs, body: { title: 'Mine', operationId: randomUUID(), values: { page_template: 'words', page_path: '/mine' } } })).status, 403);
  for (const [name, label] of [['Site details', 'Phone'], ['Design', 'Accent colour']] as const) { await nav(page, name).click(); await heading(page, name); assert.equal(await field(page, label).locator('input[type=text]').getAttribute('readonly'), ''); }
  assert.deepEqual(problems, []);
});

test('on a site whose project keeps no pages, each fixed page is there to look at, with everything on it', { timeout: 90_000 }, async () => {
  const gallery = await installed('gallery'), page = await enter(gallery, ada), frame = page.frameLocator('iframe');
  await nav(page, 'Pages').click(); await row(page, 'Visit').waitFor();
  assert.deepEqual(await rows(page, 'On the site'), ['Visit | / | In the site’s code', 'Exhibitions | /exhibitions | In the site’s code']); assert.equal(await button(page, 'New page').count(), 0);
  for (const name of ['Menus', 'Site details', 'Design']) assert.equal(await nav(page, name).count(), 0, name);
  await shot(page, 'fixed', true);
  await page.getByRole('list', { name: /^On the site/ }).getByRole('link', { name: /^Exhibitions/ }).click();
  await page.getByText('The words of this page are in the site’s code, so a developer changes them.', { exact: false }).waitFor();
  assert.equal(await frame.locator('.shelf > li').count().then((n: number) => n || frame.locator('.shelf > li').first().waitFor().then(() => frame.locator('.shelf > li').count())), 2);
  await frame.locator('main img').nth(1).waitFor(); await shot(page, 'fixed-page', true);
  assert.deepEqual(problems, []);
});
