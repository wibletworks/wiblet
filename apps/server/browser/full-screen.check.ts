import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { saved } from './editor.ts';

// The draft in a whole window, in Chromium, beside the editor in another tab and the test site that visitors get. The real server and
// a new database. The site’s own template is only made to stop in the one test that is about that.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-full-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic words for kit' };
const WIDE = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }, problems: string[] = [];
let here: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, browser: any, cookie = '', shows: string[] = [], context: any, editor: any, full: any;

before(async () => {
  browser = await chromium.launch(); site = await serveSite(join(folders.delivery, 'test'), await freePort());
  here = await bare(); on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, file('projects/quarry-steps'));
  await openPublishing(here.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  cookie = await on.signIn(ada);
  for (const body of (Object.values(JSON.parse(readFileSync(file('projects/quarry-steps/fixtures.json'), 'utf8'))) as { title: string }[]).slice(0, 2)) {
    const { id } = (await on.http('POST', '/api/collections/exhibition/entries', { cookie, body: { title: body.title, operationId: randomUUID() } })).json;
    shows.push(id); await put(id, body);
  }
});
after(async () => { await browser?.close(); await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

/** Saves some fields as someone would from another computer. */
async function put(entry: string, body: object, as = cookie) {
  const { draft } = (await on.http('GET', `/api/entries/${entry}/draft`, { cookie: as })).json;
  assert.equal((await on.http('POST', `/api/entries/${entry}/draft`, { cookie: as, body: { draftId: entry, operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, ...body } } })).json.status, 'saved');
}
const watched = (page: any) => { page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); }); return page; };
async function signIn(page: any, who: { email: string; password: string }) { await page.getByLabel('Email').fill(who.email); await page.getByLabel('Password').fill(who.password); await page.getByRole('button', { name: 'Sign in' }).click(); }
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const row = (page: any, name: string) => page.locator('main').getByRole('link', { name: new RegExp(`^${name}`) }).first();
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const field = (page: any, name: string) => page.locator('.wb-cell').filter({ has: page.locator('header > span:first-child', { hasText: new RegExp(`^${name}$`) }) });
const site_ = (page: any) => page.frameLocator('iframe');
const inside = (page: any) => page.frames().find((f: any) => f !== page.mainFrame());
const at = (page: any) => new URL(page.url()).hash;
const until = (page: any, hash: string) => page.waitForFunction((h: string) => (globalThis as any).location.hash === h, hash);
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `full-${name}.png`) }); } };
/** What opens in a tab of its own when this is pressed. */
const opens = async (page: any, link: any) => { const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()]); return watched(tab); };
const openLink = (page: any) => page.getByRole('link', { name: 'Full screen preview, in a new tab' });
/** Makes the site’s template stop when this is so of what it is asked to draw, or of what it lists its pages from. */
const stops = (context: any, drawing: string, listing = 'false') => context.route(/\/workbench\/site\/[0-9a-f]+\.js\?\d+$/, (r: any) => { const real = `${new URL(r.request().url()).pathname}?real`; return r.fulfill({ contentType: 'text/javascript', body: `import * as t from '${real}'; export const pages = (records, site) => { if (${listing}) throw new Error('stopped'); return t.pages(records, site); }; export const render = r => { if (${drawing}) throw new Error('stopped'); return t.render(r); };` }); });
const bubble = (page: any) => page.getByRole('complementary', { name: 'This preview' });
/** The word of state in the bubble. */
const word = (page: any, is: string) => bubble(page).locator('.wb-words > :not([data-off])').getByText(is, { exact: true }).waitFor();
/** Waits until the stored draft says this, and until the bubble does. */
const kept = async (page: any, entry: string, is: (body: any) => boolean) => { let body: any; for (let n = 0; !is(body = await stored(entry)); n++) { assert.ok(n < 60, `${entry} has ${JSON.stringify(body)}`); await new Promise(ok => setTimeout(ok, 100)); } await word(page, 'Saved'); };
const stored = async (entry: string) => (await on.http('GET', `/api/entries/${entry}/draft`, { cookie })).json.draft.body;
/** Every word on a page, and where each part of it is. */
const LAID = `[...document.body.querySelectorAll('*')].filter(e => !['SCRIPT', 'STYLE'].includes(e.nodeName)).map(e => { const r = e.getBoundingClientRect(); return [e.localName, ...[r.x, r.y + scrollY, r.width, r.height].map(Math.round)].join(' '); }).concat(document.body.innerText, document.title)`;

test('it opens from the page someone is on, in a tab of its own, and the site has all of the window', { timeout: 60_000 }, async () => {
  context = await browser.newContext({ viewport: WIDE }); editor = watched(await context.newPage());
  await editor.goto(`${on.origin}/workbench/`); await signIn(editor, ada); await nav(editor, 'Pages').click(); await row(editor, 'About the quarry').click(); await heading(editor, 'About the quarry');
  await shot(editor, 'way-in');
  full = await opens(editor, openLink(editor)); await site_(full).getByRole('heading', { name: 'About the quarry' }).waitFor();
  await until(full, '#/draft/about'); assert.equal(await full.title(), 'Draft · About the quarry'); assert.equal(await full.evaluate('window.opener'), null);
  assert.equal(await full.getByRole('navigation').count(), 0, 'nothing of the admin is around it');
  assert.deepEqual(await full.locator('iframe').evaluate((e: any) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }), [0, 0, WIDE.width, WIDE.height]);
  await shot(full, 'bubble');
  // The keyboard is on the page from the start, without a click.
  await full.waitForFunction(() => (globalThis as any).document.activeElement.localName === 'iframe'); await full.setViewportSize({ width: 1440, height: 300 }); await inside(full).waitForFunction(() => (globalThis as any).document.documentElement.scrollHeight > (globalThis as any).innerHeight + 50); await full.keyboard.press('End'); await inside(full).waitForFunction(() => (globalThis as any).scrollY > 0); await full.keyboard.press('Home'); await inside(full).waitForFunction(() => (globalThis as any).scrollY === 0); await full.setViewportSize(WIDE);
  // The bubble stays until Escape hides it. It comes back the same way, and gives the keyboard back to the page.
  const edit = bubble(full).getByRole('button', { name: 'Edit this page here' }); await edit.waitFor(); assert.match(await bubble(full).innerText(), /^Draft\s+Edit$/);
  await site_(full).getByRole('heading', { name: 'About the quarry' }).click(); await full.keyboard.press('Escape'); await edit.waitFor({ state: 'detached' }); await full.keyboard.press('Escape'); await edit.waitFor(); await full.waitForFunction(() => (globalThis as any).document.activeElement.textContent === 'Edit');
  await full.keyboard.press('Escape'); await edit.waitFor({ state: 'detached' }); await full.waitForFunction(() => (globalThis as any).document.activeElement.localName === 'iframe');
  await shot(full, 'page'); await full.keyboard.press('Escape'); await edit.waitFor();
  assert.deepEqual(problems, []);
});

test('links, Back and an address without a page work as on the site, and a link out of it leaves the preview there', { timeout: 60_000 }, async () => {
  const page = site_(full); await context.route('https://example.org/**', (r: any) => r.fulfill({ contentType: 'text/html', body: '<title>Elsewhere</title>' }));
  await page.getByRole('navigation').getByRole('link', { name: 'Visit' }).click(); await page.getByRole('heading', { name: 'Visit' }).waitFor(); assert.equal(at(full), '#/draft/visit'); await full.waitForFunction(() => (globalThis as any).document.title === 'Draft · Visit');
  await page.locator('header > a').click(); await page.getByRole('heading', { name: 'Slow granite' }).waitFor(); assert.equal(at(full), '#/draft/');
  await full.setViewportSize({ width: 1440, height: 400 }); await page.getByRole('heading', { name: 'A ladder for rain' }).scrollIntoViewIfNeeded(); const y = await inside(full).evaluate('Math.round(scrollY)'); assert.ok(y > 50);
  await page.getByRole('link', { name: 'A ladder for rain' }).click(); await page.locator('article h1').getByText('A ladder for rain').waitFor(); assert.match(at(full), /^#\/draft\/exhibitions\//); assert.equal(await inside(full).evaluate('scrollY'), 0);
  await full.goBack(); await page.getByRole('heading', { name: 'Slow granite' }).waitFor(); await inside(full).waitForFunction((y: number) => Math.abs((globalThis as any).scrollY - y) < 2, y); assert.equal(at(full), '#/draft/');
  await full.goBack(); await page.getByRole('heading', { name: 'Visit' }).waitFor(); await full.goForward(); await page.getByRole('heading', { name: 'Slow granite' }).waitFor();
  await full.setViewportSize(WIDE);
  await full.evaluate("location.hash = '#/draft/nowhere'"); await page.getByRole('heading', { name: 'Page not found' }).waitFor(); assert.equal(await bubble(full).innerText(), 'Draft', 'there is nothing to edit on it'); await page.getByRole('navigation').getByRole('link', { name: 'Visit' }).waitFor(); // The site’s own words for that, with its menu.
  await put('menu_main', { menu_items: [{ label: 'Exhibitions', entry: 'home' }, { label: 'Visit', entry: 'visit' }, { label: 'About', entry: 'about' }, { label: 'Friends', href: 'https://example.org/friends' }, { label: 'Odd', href: '/visit#hours' }] });
  const out = await opens(full, page.getByRole('link', { name: 'Friends' })); await out.waitForURL('https://example.org/friends'); assert.equal(await out.evaluate('window.opener'), null); assert.equal(await out.evaluate('document.referrer'), ''); await out.close();
  await page.getByRole('link', { name: 'Odd' }).click(); await until(full, '#/draft/visit#hours'); await full.reload(); await page.getByRole('heading', { name: 'Visit' }).waitFor();
  assert.deepEqual(problems, []);
});

test('each letter typed in the editor is there before it is saved, and the page and its place stay', { timeout: 60_000 }, async () => {
  const page = site_(full), lead = field(editor, 'Opening words').locator('input'); let let_go = () => {}; const held = new Promise<void>(ok => { let_go = ok; });
  await full.evaluate("location.hash = '#/draft/about'"); await page.getByRole('heading', { name: 'About the quarry' }).waitFor(); await full.setViewportSize({ width: 1440, height: 300 });
  await inside(full).waitForFunction(() => (globalThis as any).document.documentElement.scrollHeight > (globalThis as any).innerHeight + 130);
  await inside(full).evaluate("scrollTo(0, 120); window.kept = [...document.querySelectorAll('header, main, article, h1, footer')]"); const y = await inside(full).evaluate('Math.round(scrollY)'); assert.ok(y > 0);
  await context.route('**/api/entries/about/draft', async (r: any) => { if (r.request().method() === 'POST') await held; await r.continue(); });
  await editor.bringToFront(); await lead.click(); await lead.fill('');
  await lead.pressSequentially('Cut by hand', { delay: 30 }); const began = Date.now(); await page.getByText('Cut by hand', { exact: true }).waitFor({ state: 'attached' }); console.log(`# a typed line was in the other tab ${Date.now() - began} ms after its last letter`);
  assert.equal((await on.http('GET', '/api/entries/about/draft', { cookie })).json.draft.body.lead !== 'Cut by hand', true, 'nothing is saved yet');
  let_go(); await saved(editor); await context.unroute('**/api/entries/about/draft'); await full.waitForTimeout(2500); await page.getByText('Cut by hand', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await inside(full).evaluate('Math.round(scrollY)'), y); assert.equal(await inside(full).evaluate("window.kept.every((e, i) => e === [...document.querySelectorAll('header, main, article, h1, footer')][i])"), true);
  // Words that never reach the draft go with the tab they were typed in.
  await context.route('**/api/entries/about/draft', (r: any) => r.request().method() === 'POST' ? r.abort() : r.continue());
  await lead.fill('Never saved'); await page.getByText('Never saved', { exact: true }).waitFor({ state: 'attached' }); await editor.close({ runBeforeUnload: false }); await page.getByText('Cut by hand', { exact: true }).waitFor({ state: 'attached' }); await context.unroute('**/api/entries/about/draft');
  await full.setViewportSize(WIDE);
  assert.deepEqual(problems, []);
});

test('what is saved elsewhere comes by itself, and a page is followed to its new address', { timeout: 60_000 }, async () => {
  const page = site_(full), began = Date.now(); await put('site_details', { phone: '01632 960 555' }); await page.getByText('01632 960 555').waitFor(); console.log(`# a change saved elsewhere was there after ${Date.now() - began} ms`);
  const steps = await full.evaluate('history.length'); await put('about', { page_path: '/the-quarry' }); await until(full, '#/draft/the-quarry'); await page.getByRole('heading', { name: 'About the quarry' }).waitFor(); assert.equal(await full.evaluate('history.length'), steps);
  await put('about', { page_path: null }); await page.getByRole('heading', { name: 'Page not found' }).waitFor();
  // Whoever is editing it can still see it, off the site as it is.
  const own = watched(await context.newPage()); await own.goto(`${on.origin}/workbench/#/draft-of/about`); await site_(own).getByRole('heading', { name: 'About the quarry' }).waitFor(); assert.equal(at(own), '#/draft-of/about');
  await put('about', { page_path: '/about' }); await until(own, '#/draft/about'); await until(full, '#/draft/about'); await page.getByRole('heading', { name: 'About the quarry' }).waitFor(); await own.close();
  assert.deepEqual(problems, []);
});

test('a page is what visitors get once the draft is published, to the pixel, and has no words for an editor before that', { timeout: 120_000 }, async () => {
  const page = site_(full), { id } = (await on.http('POST', '/api/collections/exhibition/entries', { cookie, body: { title: 'Nothing but a name', operationId: randomUUID() } })).json;
  await full.evaluate(`location.hash = '#/draft/exhibitions/${id}'`); await page.getByRole('heading', { name: 'Nothing but a name' }).waitFor(); assert.equal(await page.getByText(/ yet$/).count(), 0); assert.equal(await inside(full).evaluate("document.querySelectorAll('[data-wb-occurrence], [data-wb-part]').length"), 0);
  await put(id, { ...Object.values(JSON.parse(readFileSync(file('projects/quarry-steps/fixtures.json'), 'utf8')) as { [id: string]: object })[0], title: 'Nothing but a name' });
  editor = watched(await context.newPage()); await editor.goto(`${on.origin}/workbench/#/changes`);
  const all = editor.getByRole('checkbox', { name: 'Everything listed' }).or(editor.getByRole('checkbox', { name: /^Everything in / })).first(); await all.waitFor(); if (!await all.isChecked()) await all.click();
  await editor.getByRole('button', { name: /^Publish \d+ changes? to Test site$/ }).click(); await heading(editor, 'Published and checked', 2);
  const visitor = await (await browser.newContext({ viewport: WIDE })).newPage();
  for (const size of [WIDE, PHONE]) for (const path of ['/', '/visit', '/about', `/exhibitions/${id}`, `/exhibitions/${shows[1]}`, '/nowhere']) {
    await visitor.setViewportSize(size); await full.setViewportSize(size); await visitor.goto(site.origin + path); await full.goto(`${on.origin}/workbench/#/draft${path}`); await full.reload();
    await page.locator('main h1').waitFor(); for (const p of [visitor, inside(full)]) await p.evaluate("document.fonts.ready.then(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))))");
    assert.deepEqual(await inside(full).evaluate(LAID), await visitor.evaluate(LAID), `${path} at ${size.width}`);
    if (path === '/') await shot(full, `front-${size.width}`);
  }
  await visitor.context().close(); await full.setViewportSize(WIDE);
  assert.deepEqual(problems, []);
});

test('from Pages it opens the front page, and on a touch screen the way back stays in the corner', { timeout: 60_000 }, async () => {
  await nav(editor, 'Pages').click(); await row(editor, 'Visit').waitFor(); await shot(editor, 'pages'); const tab = await opens(editor, openLink(editor)); await site_(tab).getByRole('heading', { name: 'Slow granite' }).waitFor(); assert.equal(at(tab), '#/draft/'); await tab.close();
  const phone = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true, storageState: await context.storageState() }), page = watched(await phone.newPage()); await page.goto(`${on.origin}/workbench/#/draft/visit`); await site_(page).getByRole('heading', { name: 'Visit' }).waitFor(); await shot(page, 'phone-bar');
  const edit = page.getByRole('button', { name: 'Edit this page here' }), box = await edit.boundingBox(); assert.ok(box.height >= 44 && box.x + box.width <= 390 && box.y + box.height <= 844, JSON.stringify(box));
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')); const before = await inside(page).evaluate(LAID); await edit.tap(); await bubble(page).getByRole('button', { name: 'Done' }).waitFor(); await site_(page).locator('[data-wb-occurrence^="hours"][tabindex="0"]').waitFor(); assert.deepEqual(await inside(page).evaluate(LAID), before, 'nothing moves');
  // A tap on a text starts typing there, and one on a picture opens its field over the page.
  await site_(page).locator('[data-wb-occurrence^="hours"][tabindex="0"]').tap(); await inside(page).locator('[contenteditable]').waitFor(); await page.keyboard.press('End'); await page.keyboard.type('!'); await kept(page, 'visit', b => /!/.test(b.hours)); await shot(page, 'phone-typing');
  await site_(page).locator('.cover').tap(); const panel = page.locator('.wb-above'); await panel.waitFor(); const at_ = await panel.boundingBox(); assert.ok(at_.x >= 0 && at_.x + at_.width <= 390 && at_.y >= 0 && at_.y + at_.height <= 844, JSON.stringify(at_)); await shot(page, 'phone-picture');
  // Its field lies over the bubble there. A tap on the page beside it closes it.
  await site_(page).locator('body').tap({ position: { x: 385, y: 130 } }); await panel.waitFor({ state: 'detached' });
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')); await bubble(page).getByRole('link', { name: 'All fields' }).tap(); await heading(page, 'Visit'); assert.equal(await page.title(), 'Wiblet'); await shot(page, 'phone-way-in'); await phone.close();
  assert.deepEqual(problems, []);
});

test('someone sees only what they may read, and what is taken from them goes at once with the old page', { timeout: 60_000 }, async () => {
  const accounts = identityPool(here.database); let id = ''; try { id = await addPerson(accounts, here.secret, kit); } finally { await accounts.end(); }
  await on.admin.query(`INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT e.site, e.name, $1, 'read', f.id FROM drafts.entry_collections e JOIN drafts.collection_fields f ON f.site = e.site AND f.collection = e.collection WHERE f.id <> 'phone'`, [id]);
  await on.admin.query("INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $1 FROM drafts.link_targets", [id]);
  const theirs = await browser.newContext({ viewport: WIDE }), page = watched(await theirs.newPage()); await page.goto(`${on.origin}/workbench/#/draft/about`); await signIn(page, kit);
  await site_(page).getByText('Cut by hand', { exact: true }).waitFor(); assert.equal(await site_(page).getByText('01632 960 555').count(), 0); await site_(full).getByText('01632 960 555').waitFor();
  // They may change nothing yet, so nothing is offered. Once they may change one page, it is offered there and only there.
  assert.equal(await bubble(page).innerText(), 'Draft'); const edit = bubble(page).getByRole('button', { name: 'Edit this page here' }); await on.admin.query("INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT site, name, actor, 'save', field FROM drafts.draft_grants WHERE actor = $1 AND name = 'about' AND field = 'text'", [id]);
  await edit.click(); await site_(page).locator('[data-wb-occurrence^="text"][tabindex="0"]').click(); await inside(page).waitForFunction(() => !!(globalThis as any).document.activeElement?.isContentEditable); await page.keyboard.press('Escape'); assert.equal(await site_(page).locator('footer [data-wb-occurrence]').count(), 0, 'what they may not change has no outline');
  await bubble(page).getByRole('button', { name: 'Done' }).click();
  // The right ends while the caret is in the text: the page stays, and is a visitor’s again.
  await edit.click(); await site_(page).locator('[data-wb-occurrence^="text"][tabindex="0"]').click(); await inside(page).waitForFunction(() => !!(globalThis as any).document.activeElement?.isContentEditable); const grant = await on.admin.query("DELETE FROM drafts.draft_grants WHERE actor = $1 AND name = 'about' AND action = 'save' RETURNING site, name, actor, action, field", [id]); await edit.waitFor({ state: 'detached' }); await bubble(page).getByRole('button', { name: 'Done' }).waitFor({ state: 'detached' }); await site_(page).getByText('Cut by hand', { exact: true }).waitFor(); assert.equal(await site_(page).locator('[contenteditable]').count(), 0);
  await on.admin.query('INSERT INTO drafts.draft_grants (site, name, actor, action, field) VALUES ($1, $2, $3, $4, $5)', Object.values(grant.rows[0])); await edit.waitFor();
  await site_(page).getByRole('link', { name: 'Visit' }).click(); await site_(page).getByRole('heading', { name: 'Visit' }).waitFor(); await edit.waitFor({ state: 'detached' }); await page.goBack(); await edit.waitFor();
  // With a template that can’t do without what they lose, nothing of the page before may stay either, nor be spoken of.
  await stops(theirs, `r.page && r.page.id === 'about' && !r.page.values.lead`); const strict = watched(await theirs.newPage()); await strict.goto(`${on.origin}/workbench/#/draft/about`); await site_(strict).getByText('Cut by hand', { exact: true }).waitFor(); await page.bringToFront();
  await inside(page).evaluate('window.old = true'); await on.admin.query("DELETE FROM drafts.draft_grants WHERE actor = $1 AND field = 'lead' AND name = 'about'", [id]);
  await site_(page).getByText('Cut by hand', { exact: true }).waitFor({ state: 'detached' }); await site_(page).getByRole('heading', { name: 'About the quarry' }).waitFor(); assert.equal(await inside(page).evaluate('window.old'), undefined, 'nothing of the old page is left');
  await strict.bringToFront(); await site_(strict).getByText('This page can’t be drawn.', { exact: false }).waitFor(); assert.equal(await strict.getByText('The newest change', { exact: false }).count(), 0); await strict.close(); await page.bringToFront();
  // When the session ends, so does the page.
  await theirs.clearCookies(); await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor(); assert.equal(await page.locator('iframe').count(), 0); await theirs.close();
  assert.deepEqual(problems, []);
});

test('the last page stays when the newest can’t be drawn or the server doesn’t answer, and a line says so', { timeout: 60_000 }, async () => {
  const own = await browser.newContext({ viewport: WIDE, storageState: await context.storageState() }), tab = watched(await own.newPage()), page = site_(tab);
  await stops(own, `JSON.stringify(r.page ? r.page.values : '').includes('STOP')`, `JSON.stringify([records, site]).includes('HALT')`);
  await tab.goto(`${on.origin}/workbench/#/draft/about`); await page.getByText('Cut by hand', { exact: true }).waitFor();
  await put('about', { lead: 'STOP here' }); await tab.getByText('The newest change can’t be drawn, so this is the page from before it.').waitFor(); await page.getByText('Cut by hand', { exact: true }).waitFor(); await shot(tab, 'stopped');
  await page.getByRole('link', { name: 'Visit' }).click(); await page.getByRole('heading', { name: 'Visit' }).waitFor(); await tab.goBack(); await page.getByText('This page can’t be drawn.', { exact: false }).waitFor();
  await put('about', { lead: 'Cut by hand' }); await page.getByText('Cut by hand', { exact: true }).waitFor(); assert.equal(await tab.getByText('can’t be drawn', { exact: false }).count(), 0);
  // The same if it stops while it lists the pages, before anything was ever drawn: no empty window, and no word of a page before.
  await put('about', { lead: 'HALT here' }); await tab.getByText('The newest change can’t be drawn, so this is the page from before it.').waitFor(); await page.getByText('Cut by hand', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Visit' }).click(); await page.getByText('This page can’t be drawn.', { exact: false }).waitFor(); assert.equal(at(tab), '#/draft/visit'); await tab.goBack();
  await tab.reload(); await page.getByText('This page can’t be drawn.', { exact: false }).waitFor(); assert.equal(await tab.getByText('The newest change', { exact: false }).count(), 0);
  await put('about', { lead: 'Cut by hand' }); await page.getByText('Cut by hand', { exact: true }).waitFor();
  await put('about', { lead: 'STOP again' }); await tab.getByText('The newest change can’t be drawn', { exact: false }).waitFor();
  await own.setOffline(true); await tab.getByText('Can’t reach Wiblet, so this may be out of date.', { exact: false }).waitFor(); await page.getByText('Cut by hand', { exact: true }).waitFor();
  assert.equal(await tab.locator('.wb-float:visible').count(), 1, 'one line at a time');
  await own.setOffline(false); await tab.getByText('Can’t reach Wiblet', { exact: false }).waitFor({ state: 'detached' }); await own.close();
  assert.deepEqual(problems, []);
});

test('the bubble turns the page into one that can be changed, moves nothing, and turns it back', { timeout: 60_000 }, async () => {
  const page = site_(full), edit = bubble(full).getByRole('button', { name: 'Edit this page here' }), done = bubble(full).getByRole('button', { name: 'Done' }), panel = full.locator('.wb-above');
  const into = (id: string) => full.waitForFunction((id: string) => (globalThis as any).document.activeElement?.closest(`.wb-above [data-field=${id}]`), id), typing = () => inside(full).waitForFunction(() => !!(globalThis as any).document.activeElement?.isContentEditable);
  await full.bringToFront(); await full.setViewportSize({ width: 1440, height: 400 }); await full.evaluate("location.hash = '#/draft/visit'"); await page.getByRole('heading', { name: 'Visit' }).waitFor(); await inside(full).evaluate("document.fonts.ready.then(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))))");
  await inside(full).evaluate("scrollTo(0, 200)"); const before = await inside(full).evaluate(LAID), y = await inside(full).evaluate('Math.round(scrollY)'); assert.ok(y > 0);
  await edit.click(); await page.locator('h1[data-wb-occurrence][tabindex="0"]').waitFor({ state: 'attached' }); await done.waitFor(); await shot(full, 'editing');
  const same = async () => { assert.deepEqual(await inside(full).evaluate(LAID), before, 'nothing moves'); assert.equal(await inside(full).evaluate('Math.round(scrollY)'), y); }; await same();
  await done.click(); await page.locator('[data-wb-occurrence]').first().waitFor({ state: 'detached' }); await same(); await edit.click(); await page.locator('h1[data-wb-occurrence][tabindex="0"]').waitFor({ state: 'attached' });
  await full.setViewportSize(WIDE);
  // Words that no field holds say so, until something that can be changed is chosen, or editing ends.
  const why = full.getByText('This part isn’t set up to be changed here.', { exact: false }), foot = async () => { const position = await page.locator('footer').evaluate((e: any) => { const r = new (globalThis as any).Range(), box = e.getBoundingClientRect(); r.selectNodeContents(e.lastChild); const [line] = r.getClientRects(); return { x: line.x - box.x + 8, y: line.y - box.y + line.height / 2 }; }); await page.locator('footer').click({ position }); await why.waitFor(); };
  await foot(); await done.click(); await why.waitFor({ state: 'detached' }); await edit.click(); await page.locator('h1[data-wb-occurrence][tabindex="0"]').waitFor({ state: 'attached' }); await foot();
  // A text, on the page itself.
  await page.getByRole('heading', { name: 'Visit' }).click(); await typing(); await why.waitFor({ state: 'detached' }); await full.keyboard.press('End'); await full.keyboard.type(' us'); await full.keyboard.press('Escape'); await page.getByRole('heading', { name: 'Visit us' }).waitFor(); await kept(full, 'visit', b => b.page_title === 'Visit us');
  await full.waitForFunction(() => (globalThis as any).document.title === 'Draft · Visit us'); assert.equal(await bubble(full).count(), 1, 'Escape ends the typing, and not the editing'); await done.waitFor();
  // Done straight from the text, with the caret still in it. Then the same with Back, which nothing on the page hears of.
  await page.getByRole('heading', { name: 'Visit us' }).click(); await typing(); await full.keyboard.press('End'); await full.keyboard.type(' a'); await done.click(); await edit.waitFor(); await page.getByRole('heading', { name: 'Visit us a' }).waitFor(); await full.evaluate("location.hash = '#/draft/about'"); await page.getByRole('heading', { name: 'About the quarry' }).waitFor(); await full.evaluate("location.hash = '#/draft/visit'"); await page.getByRole('heading', { name: 'Visit us a' }).waitFor();
  await edit.click(); await page.locator('h1[data-wb-occurrence][tabindex="0"]').click(); await typing(); await full.keyboard.press('End'); await full.keyboard.press('Backspace'); await full.keyboard.press('Backspace'); await full.goBack(); await until(full, '#/draft/about'); await done.waitFor(); await kept(full, 'visit', b => b.page_title === 'Visit us'); await full.evaluate("location.hash = '#/draft/visit'"); await page.locator('h1[data-wb-occurrence][tabindex="0"]', { hasText: 'Visit us' }).waitFor();
  // A picture, in its field beside it.
  await page.locator('.cover').click(); await into('photo'); await shot(full, 'editing-picture'); await panel.getByRole('button', { name: /^More for / }).click(); await full.getByText('Shown on 1 page.').waitFor(); await full.keyboard.press('Escape'); await panel.getByRole('textbox', { name: /^Description/ }).fill('Steps, wet with rain.'); await page.getByAltText('Steps, wet with rain.').waitFor(); await full.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await kept(full, 'visit', b => b.photo.alt === 'Steps, wet with rain.');
  // What belongs to the whole site: in a field that says so, and after that in place.
  const phone = page.locator('[data-wb-occurrence^="phone"]'); await phone.click(); await into('phone'); await panel.getByText('Site details. It changes wherever it is shown.').waitFor(); await shot(full, 'editing-shared');
  await full.keyboard.press('Control+a'); await full.keyboard.type('01632 960 777'); await phone.getByText('01632 960 777').waitFor(); await full.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await kept(full, 'site_details', b => b.phone === '01632 960 777');
  await phone.click(); await typing(); await full.keyboard.press('End'); await full.keyboard.type('0'); await kept(full, 'site_details', b => b.phone === '01632 960 7770');
  // A menu has a screen of its own, and a link chooses instead of leading away.
  await page.getByRole('link', { name: 'About' }).click(); const line = full.getByText('is changed on a screen of its own.', { exact: false }); await line.waitFor(); assert.equal(await full.getByRole('link', { name: 'Open it' }).getAttribute('href'), '#/in/site_menus/menu_main'); assert.equal(at(full), '#/draft/visit');
  await done.click(); await edit.waitFor(); await line.waitFor({ state: 'detached' }); await page.locator('[data-wb-occurrence]').first().waitFor({ state: 'detached' }); assert.ok(await page.getByText('01632 960 7770').isVisible());
  await page.getByRole('link', { name: 'About' }).click(); await page.getByRole('heading', { name: 'About the quarry' }).waitFor(); assert.equal(at(full), '#/draft/about');
  assert.deepEqual(problems, []);
});

test('on a page of the site’s list each thing opens where it is printed, and two people’s values are asked about there', { timeout: 60_000 }, async () => {
  const page = site_(full), panel = full.locator('.wb-above'), [show] = shows, card = page.locator(`[data-wb-occurrence="card-title:${show}"]`), title = (await stored(show!)).title;
  await full.evaluate("location.hash = '#/draft/'"); await page.getByRole('heading', { name: 'Slow granite' }).waitFor(); await bubble(full).getByRole('button', { name: 'Edit this page here' }).click(); await card.and(page.locator('[tabindex="0"]')).waitFor();
  await card.click(); await panel.getByText(`${title}. It changes wherever it is shown.`).waitFor(); await full.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('.wb-above [data-field=title]')); await full.keyboard.press('End'); await full.keyboard.type(' again'); await card.getByText(`${title} again`).waitFor();
  await full.keyboard.press('Escape'); await page.locator(`[data-wb-occurrence="card-opens:${show}"]`).click(); await full.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('.wb-above [data-field=opens]')); assert.equal(await panel.getAttribute('aria-label'), `Opens of ${title} again`); await shot(full, 'editing-date');
  // Half a date can’t be saved. Its field may be closed by then, so a line says it, and leads back.
  await full.keyboard.press('Control+a'); await full.keyboard.type('31 feb'); await page.locator('body').click({ position: { x: 5, y: 300 } }); await panel.waitFor({ state: 'detached' }); await full.getByText(`Opens of ${title} again isn’t saved.`).waitFor(); await word(full, 'Not saved'); await full.getByRole('button', { name: 'Go on with it' }).click(); await full.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('.wb-above [data-field=opens]')); assert.equal(await panel.getByRole('textbox').inputValue(), '31 feb'); assert.equal(await full.locator('.wb-notice').count(), 0);
  await page.locator('body').click({ position: { x: 5, y: 300 } }); await full.getByRole('button', { name: 'Drop it' }).click(); await full.locator('.wb-notice').waitFor({ state: 'detached' }); await word(full, 'Saved'); await page.locator(`[data-wb-occurrence="card-opens:${show}"]`).click(); await panel.waitFor(); assert.equal(await panel.getByRole('textbox').inputValue(), 'Sat 3 Apr 2027');
  await full.keyboard.press('Control+a'); await full.keyboard.type('4 may 2027'); await full.keyboard.press('Enter'); await page.getByText('From 4 May 2027').waitFor(); await full.keyboard.press('Escape'); await kept(full, show!, b => b.opens === '2027-05-04' && b.title === `${title} again`);
  // The front page’s own words, while the exhibition is still open. A colleague changes them at the same moment.
  let go = () => {}; const held = new Promise<void>(ok => { go = ok; }); await context.route('**/api/entries/home/draft', async (r: any) => { if (r.request().method() === 'POST') await held; await r.continue(); });
  const words = page.locator('h1[data-wb-occurrence]'); await words.click(); await inside(full).waitForFunction(() => !!(globalThis as any).document.activeElement?.isContentEditable); await full.keyboard.press('End'); await full.keyboard.type(' Mine.'); await word(full, 'Saving');
  await put('home', { lead: 'Theirs.' }); go(); await full.getByText('Opening words has two values.').waitFor(); await word(full, 'Not saved'); await shot(full, 'editing-two-values');
  const box = async (l: any) => { const b = await l.boundingBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; }, [a, b] = [await box(full.locator('.wb-notice')), await box(bubble(full).locator('> div'))]; assert.ok(a[3] <= b[1] || a[2] <= b[0], 'it doesn’t lie on the bubble');
  // It is still asked after going on to something else, with whose it is.
  await page.locator(`[data-wb-occurrence="card-opens:${show}"]`).click(); await panel.waitFor(); await full.keyboard.press('Escape'); await full.getByText(/^Opening words of .* has two values\.$/).waitFor();
  await full.getByRole('button', { name: /^Theirs\.\s*Keep/ }).click(); await full.locator('.wb-notice').waitFor({ state: 'detached' }); await word(full, 'Saved'); await words.getByText('Theirs.').waitFor(); await context.unroute('**/api/entries/home/draft');
  await bubble(full).getByRole('button', { name: 'Done' }).click(); await words.waitFor({ state: 'detached' }); await page.getByRole('heading', { name: 'Theirs.' }).waitFor();
  // Going to the editor in this tab waits until all is saved, or for a word from them.
  let on_ = () => {}; const slow = new Promise<void>(ok => { on_ = ok; }); await context.route(`**/api/entries/${show}/draft`, async (r: any) => { if (r.request().method() === 'POST') await slow; await r.continue(); });
  await bubble(full).getByRole('button', { name: 'Edit this page here' }).click(); await card.and(page.locator('[tabindex="0"]')).click(); await full.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('.wb-above [data-field=title]')); await full.keyboard.press('End'); await full.keyboard.type(', and on'); await word(full, 'Saving');
  const all = bubble(full).getByRole('link', { name: 'All fields' }); await all.click(); await full.getByText('Saving what you changed before you leave…').waitFor(); assert.equal(at(full), '#/draft/'); await full.getByRole('button', { name: 'Stay here' }).click(); await full.locator('.wb-notice').waitFor({ state: 'detached' });
  await all.click(); on_(); await until(full, '#/in/site_pages/home'); await heading(full, 'Exhibitions'); assert.equal((await stored(show!)).title, `${title} again, and on`); await context.unroute(`**/api/entries/${show}/draft`);
  // With half a date it can’t be saved, so it is theirs to say. It is there again afterwards, in a preview where nothing was chosen yet.
  const opens = page.locator(`[data-wb-occurrence$="-opens:${show}"][tabindex="0"]`), away = () => page.locator('body').click({ position: { x: 5, y: 300 } }), unsaved = full.getByText('Opens isn’t saved.'); await full.evaluate((id: string) => { (globalThis as any).location.hash = `#/draft-of/${id}`; }, show);
  await bubble(full).getByRole('button', { name: 'Edit this page here' }).click(); await opens.click(); await panel.waitFor(); await full.keyboard.press('Control+a'); await full.keyboard.type('31 feb'); await away(); await unsaved.waitFor();
  await all.click(); await full.getByText('If you leave, it is kept in this tab', { exact: false }).waitFor(); await shot(full, 'editing-leaving'); await full.getByRole('button', { name: 'Stay here' }).click(); await full.getByRole('button', { name: 'Go on with it' }).waitFor(); await all.click(); await full.getByRole('button', { name: 'Leave anyway' }).click(); await heading(full, `${title} again, and on`);
  await full.goBack(); await bubble(full).getByRole('button', { name: 'Edit this page here' }).click(); await unsaved.waitFor(); await full.getByRole('button', { name: 'Go on with it' }).click(); await panel.waitFor(); assert.equal(await panel.getByRole('textbox').inputValue(), '31 feb'); const lies = await panel.boundingBox(); assert.ok(lies.y > 0 && lies.y + lies.height <= WIDE.height, JSON.stringify(lies));
  await away(); await full.getByRole('button', { name: 'Drop it' }).click(); await full.locator('.wb-notice').waitFor({ state: 'detached' }); await word(full, 'Saved'); await full.waitForFunction(() => (globalThis as any).document.activeElement.localName === 'iframe'); await bubble(full).getByRole('button', { name: 'Done' }).click();
  assert.deepEqual(problems, []);
});
