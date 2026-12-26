import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { nameOf, newClaimCode, type Installation } from '../src/installation.ts';
import { colleagueLogin } from '../src/local.ts';
import { origins } from '../src/origin/origin.ts';
import { allowOn, installedPublishing, openStages } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { moved } from '../../admin/browser/still.ts';

// The first look round, in Chromium, with the real server and a new database: an owner before and after publishing is on, an editor, a
// reviewer, someone with a few entries only, someone with nothing, and a server without a site. Nothing is a double but one lost answer.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-tour-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const person = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` });
const ada = person('Ada'), bo = person('Bo'), cy = person('Cy'), di = person('Di'), kit = { name: 'Kit Example', ...colleagueLogin(work) };
let here: Installation, on: Running, browser: any, source: ReturnType<typeof origins>;
const problems: string[] = [], outside: string[] = [];
before(async () => {
  here = await bare(); const own = (name: string) => join(work, name);
  source = origins({ installation: nameOf(here), database: here.database, dir: own('private'), builds: folders.builds, projects: file('projects'), place: '/home/ada/wiblet', env: { WIBLET_SECRETS: own('secrets'), WIBLET_AGENTS: own('agents'), WIBLET_PROJECTS: file('projects') } });
  on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders), origins: source });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await on?.stop(); await source?.end(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const COMPUTER = { width: 1280, height: 860 }, PHONE = { width: 390, height: 844 };
/** Signed in as this person, at Home unless told otherwise. */
async function as(who: { email: string; password: string }, viewport = COMPUTER, hash = '', more: object = {}) {
  const [name, ...value] = (await on.signIn(who)).split('='), context = await browser.newContext({ viewport, hasTouch: viewport === PHONE, ...more });
  await context.addCookies([{ name, value: value.join('='), url: on.origin }]);
  const page = await context.newPage(); page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('request', (r: any) => { if (!r.url().startsWith(on.origin) && !/^(data|blob|about):/.test(r.url())) outside.push(r.url()); });
  await page.goto(`${on.origin}/workbench/${hash}`);
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); } };
const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: any, name: string, level = 1) => page.getByRole('heading', { name, level, exact: true }).waitFor();
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
const asks = (page: any) => page.getByRole('complementary', { name: 'Take a look round?' }), tour = (page: any) => page.getByRole('complementary', { name: 'Tour' });
const at = (page: any) => page.evaluate('location.hash') as Promise<string>;
/** What a step says, and where it stands: its count, its name, its words and the place that is marked. */
const step = async (page: any) => ({ count: await tour(page).locator('header span').textContent(), title: await tour(page).getByRole('heading').textContent(), says: await tour(page).locator('p:visible').innerText(), marked: await page.locator('.wb-side a[data-toured] .wb-place > span:first-child').allTextContents(), at: await at(page) });
/** Goes on until the end and gives every step, without ending it. */
async function walk(page: any, name?: string) {
  const all = [];
  for (;;) {
    await page.waitForTimeout(150); const now = await step(page); all.push(now); await soon(() => focused(page), now.title); await page.waitForTimeout(250); assert.equal(await focused(page), now.title, 'the keyboard is at the step’s words, wherever it led'); if (name) await shot(page, `${name}-${all.length}`);
    if (!await tour(page).getByRole('button', { name: 'Next' }).count()) return all;
    await press(page, 'Next'); await page.waitForFunction((was: string) => (globalThis as any).document.querySelector('.wb-tour header span')?.textContent !== was, now.count);
  }
}
const kept = async (who: { email: string }) => (await on.admin.query('SELECT t.state, t.step FROM installation.tours t JOIN identity."user" u ON u.id = t.person WHERE u.email = $1', [who.email])).rows[0];
/** What every table holds, so that it can be seen which one something wrote in. */
async function tables(): Promise<{ [table: string]: string }> {
  const { rows } = await on.admin.query("SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1"), held: { [table: string]: string } = {};
  for (const { name } of rows) held[name] = (await on.admin.query(`SELECT count(*) || ' ' || md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS sum FROM ${name} t`)).rows[0].sum;
  return held;
}
const changed = (was: object, is: { [table: string]: string }) => Object.keys(is).filter(t => is[t] !== (was as { [t: string]: string })[t]);
const focused = (page: any) => page.evaluate('document.activeElement.textContent') as Promise<string>;
const fits = async (page: any, what: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what} is wider than the screen`);
/** Until all of the screen is there and has stopped growing. */
async function whole(page: any) {
  let was = ''; for (let same = 0; same < 3;) { await page.waitForTimeout(120); const is = await page.evaluate("document.querySelector('main [aria-busy=true], main .wb-waiting') ? 'waiting' + Math.random() : document.getElementById('wb-main').innerHTML.length + location.hash") as string; same = is === was ? same + 1 : 0; was = is; }
}
/** Everything that the keyboard reaches in the work comes clear of the panel, in both directions, and so does the end of what scrolls. */
async function clear(page: any, what: string) {
  const under = () => page.evaluate(`(() => { const p = document.querySelector('.wb-tour').getBoundingClientRect(), it = document.activeElement, r = it.getBoundingClientRect(), main = document.getElementById('wb-main');
    return { inside: it !== main && main.contains(it), frame: it.tagName === 'IFRAME', name: it.tagName + ' ' + (it.getAttribute('aria-label') || it.textContent || it.id).slice(0, 40), first: it === globalThis.firstStop, covered: Math.min(r.right, p.right) - Math.max(r.left, p.left) > 1 && Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 1 }; })()`);
  const seen: string[] = [];
  for (const key of ['Tab', 'Shift+Tab']) {
    if (key === 'Tab') await page.evaluate("document.getElementById('wb-main').focus()"); let now;
    for (let n = 0; n < 90; n++) { await page.keyboard.press(key); now = await under(); if (!now.inside) break; seen.push(now.name); for (let t = 0; now.covered && !now.frame && t < 10; t++) /* What came meanwhile may have pushed it. */ { await page.waitForTimeout(50); await page.evaluate('(() => { const it = document.activeElement; it.blur(); it.focus(); })()'); now = await under(); } if (!now.frame) assert.equal(now.covered, false, `${what}: ${now.name} is under the panel after ${key}`); }
    if (key === 'Tab' && now!.inside === false) await page.evaluate("(() => { const all = [...document.querySelectorAll('#wb-main :is(a[href],button,input,textarea,select)')].filter(e => e.checkVisibility() && !e.disabled); all.at(-1)?.focus(); })()");
  }
  const left = await page.evaluate(`(() => { const p = document.querySelector('.wb-tour').getBoundingClientRect(), out = [];
    for (const box of document.querySelectorAll('#wb-main *')) { if (box.scrollHeight - box.clientHeight < 2 || !['auto', 'scroll'].includes(getComputedStyle(box).overflowY)) continue; box.scrollTop = 1e6; }
    for (const e of document.querySelectorAll('#wb-main *')) { if (e.children.length || !(e.textContent.trim() || e.tagName === 'IFRAME') || !e.checkVisibility({ visibilityProperty: true })) continue; const r = e.getBoundingClientRect(); if (r.width > 1 && Math.min(r.right, p.right) - Math.max(r.left, p.left) > 1 && Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 1) out.push(e.textContent.slice(0, 40) || e.tagName); }
    return out; })()`);
  assert.deepEqual(left, [], `${what}: covered at its end`); return seen.length;
}
const go = (page: any, hash: string) => page.evaluate(`location.hash = ${JSON.stringify(hash)}`);
/** A press shows at once, and is sent meanwhile. So before a test ends or empties what is kept, it waits until the server has the last one: on a busy computer that comes later than the next test begins. */
const soon = async (what: () => Promise<unknown>, want: unknown, tries = 40) => { for (let n = 0; ; n++) { const is = await what(); try { assert.deepEqual(is, want); return; } catch (e) { if (n > tries) throw e; await new Promise(r => setTimeout(r, 50)); } } };


test('without a site there is Help and no tour, and setting up stays as it is', async () => {
  const page = await as(ada); await heading(page, 'Where does your site come from?'); assert.equal(await page.locator('.wb-tour').count(), 0); await shot(page, 'no-site-setup');
  await go(page, '#/help'); await heading(page, 'Help'); await page.getByText('It begins once a site is in.').waitFor(); await page.getByText('Installation manual', { exact: true }).waitFor(); assert.equal(await page.locator('main button, .wb-tour').count(), 0); await shot(page, 'no-site-help');
  await nav(page, 'General').click(); await heading(page, 'General'); assert.equal(await kept(ada), undefined, 'nothing was asked, so nothing is kept');
  await page.context().close(); await importSite(here.database, file('projects/quarry-steps')); await addColleague(here.database, here.secret, 'quarry-steps', kit);
});

test('an owner goes round by keyboard, and nothing is written but how far they are', async () => {
  const page = await as(ada); await asks(page).waitFor(); await page.getByRole('region', { name: 'Quarry Steps is in' }).waitFor(); await shot(page, 'owner-new-asks');
  assert.equal(await page.locator('picture:visible .wb-worker').count(), 1, 'one Wiblet to a screen');
  // The question is before the work for the keyboard, and takes it from nobody.
  assert.equal(await page.evaluate('document.activeElement.id'), 'wb-main'); for (let n = 0; n < 2; n++) await page.keyboard.press('Shift+Tab'); assert.equal(await focused(page), 'Show me round');
  const was = await tables(), sent: string[] = []; page.on('request', (r: any) => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname); });
  await page.keyboard.press('Enter'); await tour(page).getByRole('heading', { name: 'Home' }).waitFor(); assert.equal(await focused(page), 'Home', 'the words are read out');
  const all = [await step(page)]; await shot(page, 'owner-new-1');
  for (const title of ['Pages', 'Media', 'Publishing', 'Help']) {
    await tour(page).getByRole('button', { name: 'Next' }).focus(); await page.keyboard.press('Enter'); await tour(page).getByRole('heading', { name: title }).waitFor(); await page.waitForTimeout(350);
    assert.equal(await focused(page), title, 'also once the place itself is there'); all.push(await step(page)); await shot(page, `owner-new-${all.length}`);
  }
  assert.deepEqual(all.map(s => [s.count, s.title, s.marked.join(), s.at]), [['1 of 5', 'Home', 'Home', '#/home'], ['2 of 5', 'Pages', 'Pages', '#/pages'], ['3 of 5', 'Media', 'Media', '#/media'], ['4 of 5', 'Publishing', 'General', '#/installation'], ['5 of 5', 'Help', 'Help', '#/help']]);
  assert.match(all[3]!.says, /Visitors can’t see your changes until publishing is turned on\. General has the command, under Publishing\. It starts with Test site, on the computer where Wiblet runs\. Production can be added later\. Neither puts the site on the internet\./); assert.doesNotMatch(all.map(s => s.says).join(), /Menu/, 'only where the list is behind it');
  await press(page, 'Back'); await tour(page).getByRole('heading', { name: 'Publishing' }).waitFor(); await press(page, 'Next'); await tour(page).getByRole('heading', { name: 'Help' }).waitFor();
  await press(page, 'Finish'); await tour(page).waitFor({ state: 'detached' }); assert.equal(await page.evaluate('document.activeElement.id'), 'wb-main'); await soon(() => kept(ada), { state: 'done', step: null });
  assert.deepEqual(changed(was, await tables()), ['installation.tours']); assert.deepEqual([...new Set(sent.filter(p => p !== '/api/release/destinations'))].filter(p => !p.startsWith('/api/release/')), ['/api/tour']);
  await page.reload(); await nav(page, 'Home').click(); await heading(page, 'Home'); await page.waitForTimeout(400); assert.equal(await page.locator('.wb-tour').count(), 0, 'and nobody asks again'); await nav(page, 'Help').click(); await page.getByRole('button', { name: 'Take it again', exact: true }).waitFor(); await page.getByRole('link', { name: 'Open it', exact: true }).click(); await page.getByRole('link', { name: 'Done practising', exact: true }).click(); await heading(page, 'Help'); await page.context().close();
});

test('someone who says no isn’t asked again, and one who leaves goes on where they were, in another browser too', async () => {
  await on.admin.query('DELETE FROM installation.tours');
  let page = await as(ada); await asks(page).waitFor(); await go(page, '#/pages'); await heading(page, 'Pages'); assert.equal(await asks(page).count(), 0, 'only on Home'); await go(page, '#/home'); await asks(page).waitFor();
  assert.deepEqual(await moved(page, () => press(page, 'Not now')), [], 'nothing takes its place'); await soon(() => kept(ada), { state: 'left', step: null });
  await page.reload(); await heading(page, 'Home'); await page.waitForTimeout(500); assert.equal(await page.locator('.wb-tour').count(), 0);
  await nav(page, 'Help').click(); await press(page, 'Start the tour'); await tour(page).getByRole('heading', { name: 'Home' }).waitFor(); await press(page, 'Next'); await tour(page).getByRole('heading', { name: 'Pages' }).waitFor(); await soon(() => kept(ada), { state: 'going', step: 'content' });
  // It goes on where they are, also after a reload, and work is as always meanwhile.
  await page.reload(); await tour(page).getByRole('heading', { name: 'Pages' }).waitFor(); assert.equal(await page.evaluate('document.activeElement.id'), 'wb-main', 'without taking the keyboard'); await page.locator('main .wb-row a').first().click(); await page.locator('.wb-editor').waitFor(); assert.equal((await step(page)).title, 'Pages');
  await page.locator('[data-field] input, [data-field] textarea').first().focus(); await page.keyboard.press('Escape'); assert.equal(await tour(page).count(), 1, 'Escape in the work isn’t for it'); await shot(page, 'owner-editing');
  await tour(page).getByRole('button', { name: 'Next' }).focus(); await page.keyboard.press('Escape'); await tour(page).waitFor({ state: 'detached' }); await soon(() => kept(ada), { state: 'left', step: 'content' }); await page.context().close();
  page = await as(ada, COMPUTER, '#/help'); await page.getByText('You left at step 2 of 5, Pages.').waitFor(); await page.getByText('A page to practise on', { exact: true }).waitFor(); await page.getByRole('button', { name: 'Start again', exact: true }).waitFor(); assert.equal(await page.locator('.wb-tour').count(), 0); await shot(page, 'help-left'); await press(page, 'Carry on'); await tour(page).getByRole('heading', { name: 'Pages' }).waitFor(); await page.waitForTimeout(350); assert.equal(await focused(page), 'Pages', 'the keyboard goes along from Help too'); assert.equal(await at(page), '#/pages'); await soon(() => kept(ada), { state: 'going', step: 'content' }); await page.context().close();
});

test('the practice page is the real editor, and nothing of it leaves the tab', async () => {
  const page = await as(ada); await tour(page).waitFor(); const was = await tables(), sent: string[] = []; await tour(page).getByRole('link', { name: 'Practise on a made-up page' }).click(); await heading(page, 'Paper boat race');
  page.on('request', (r: any) => { if (r.method() !== 'GET') sent.push(r.url()); }); const stores = 'JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])', held = await page.evaluate(stores);
  await page.getByText('Nothing here is stored, sent or published.').waitFor(); assert.equal(await tour(page).count(), 0, 'it has the screen');
  const title = page.locator('[data-field=title] :is(input,textarea)'); await title.fill('Kite race'); await page.frameLocator('iframe').getByRole('heading', { name: 'Kite race' }).waitFor(); assert.equal(await page.locator('.wb-bar .wb-state').textContent(), 'Practice'); assert.equal(await page.getByText(/^(Saved|Saving|Not saved)$/).count(), 0, 'nothing says that it is stored'); await shot(page, 'practice');
  await press(page, 'More for this practice page'); await press(page, 'Show what Example site serves'); await page.frameLocator('iframe').getByRole('heading', { name: 'Paper boat race' }).waitFor();
  assert.deepEqual([sent, changed(was, await tables())], [[], []]); assert.equal(await page.evaluate(stores), held);
  await page.getByRole('link', { name: 'Back to the tour' }).click(); await tour(page).getByRole('heading', { name: 'Pages' }).waitFor(); assert.equal(await at(page), '#/pages');
  await go(page, '#/help/practice'); await heading(page, 'Paper boat race'); await page.context().close();
});

test('someone whose session ends in the middle of it types on undisturbed once they are back', async () => {
  for (const slow of [5000, 1200]) {
    const page = await as(ada, COMPUTER, '#/pages'); await tour(page).waitFor(); await page.locator('main .wb-row a').first().click(); await page.locator('[data-field] :is(input,textarea)').first().waitFor();
    await tour(page).getByRole('button', { name: 'Next' }).focus(); await page.context().clearCookies(); await page.evaluate("fetch('/api/tour')"); await page.evaluate("dispatchEvent(new Event('focus'))");
    const words = page.getByLabel('Password'); await words.waitFor({ timeout: 30_000 }); assert.equal(await tour(page).count(), 0);
    // The server is slow to say what this person may do, so the card comes when they are already at work.
    await page.route('**/api/release/destinations', async (r: any) => { await new Promise(ok => setTimeout(ok, slow)); await r.continue().catch(() => {}); });
    await page.getByLabel('Email').fill(ada.email); await words.fill(ada.password); await press(page, 'Sign in'); const field = page.locator('[data-field] :is(input,textarea)').first(); await field.waitFor(); await field.focus();
    await tour(page).waitFor(); await page.waitForTimeout(400); assert.equal(await field.evaluate((e: any) => e === e.ownerDocument.activeElement), true, 'the keyboard is still in the field'); await page.context().close();
  }
});

test('what someone has to decide stands above it and moves nothing, and a lost answer is made good', async () => {
  const page = await as(ada, COMPUTER, '#/pages'); await tour(page).waitFor(); const box = await tour(page).boundingBox();
  let lost = () => {}; const none = new Promise<void>(ok => { lost = ok; }); await page.route('**/api/tour', async (r: any) => { await r.abort(); lost(); }); await press(page, 'Next'); await none; await tour(page).getByRole('heading', { name: 'Media' }).waitFor(); assert.deepEqual(await kept(ada), { state: 'going', step: 'content' }, 'the tour goes on without the server');
  await page.unroute('**/api/tour'); await soon(() => kept(ada), { state: 'going', step: 'media' }, 240);
  // Leaving something that isn’t saved is asked about above the card, and neither pushes the other.
  await go(page, '#/pages'); await page.locator('main .wb-row a').first().click(); await page.locator('.wb-editor').waitFor(); await page.route('**/api/**', (r: any) => r.request().method() === 'POST' ? r.abort() : r.continue());
  await page.locator('[data-field] input, [data-field] textarea').first().fill('Not saved yet'); await page.waitForTimeout(300); await nav(page, 'Media').click(); const asked = page.locator('.wb-notices .wb-notice').filter({ has: page.getByRole('button', { name: 'Leave anyway' }) }); await asked.waitFor(); await page.waitForTimeout(300);
  const notice = await asked.boundingBox(); assert.deepEqual(await tour(page).boundingBox(), box); assert.ok(notice.y + notice.height <= box.y, 'both can be read');
  // Where there is no room for both, what has to be decided is on top.
  for (const [width, height] of [[844, 390], [667, 375], [568, 320], [320, 480], [320, 256], [375, 553]]) { await page.setViewportSize({ width, height }); await page.waitForTimeout(250); for (const name of ['Stay here', 'Leave anyway']) { const b = page.getByRole('button', { name, exact: true }); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); assert.equal(await page.evaluate(`document.elementFromPoint(${r.x + r.width / 2}, ${r.y + r.height / 2})?.closest('button')?.textContent`), name, `${name} can be pressed at ${width} by ${height}`); } }
  await page.setViewportSize(COMPUTER); await press(page, 'Leave anyway'); await heading(page, 'Media');
  await page.context().close();
});

/** Its address alone doesn’t open the page to practise on, for someone whom nothing offers it to. */
async function cannotPractise(page: any) { await go(page, '#/help/practice'); await heading(page, 'Help'); await page.waitForTimeout(300); assert.deepEqual([await page.locator('.wb-editor').count(), await page.getByText('A page to practise on').count(), await page.getByText('Nothing here is stored, sent or published.').count()], [0, 0, 0]); }
test('with stages on, an owner, an editor, a reviewer and someone with a few entries each have their own', async () => {
  // An owner who is at the step about publishing turns it on, as it says, and comes back. Where they take part is known later than that it is on.
  await on.admin.query(`UPDATE installation.tours SET state = 'going', step = 'changes' WHERE person = (SELECT id FROM identity."user" WHERE email = $1)`, [ada.email]); const back = await as(ada, COMPUTER, '#/installation'); await tour(back).getByRole('heading', { name: 'Publishing' }).waitFor();
  await back.route('**/api/release/destinations', async (r: any) => { await new Promise(ok => setTimeout(ok, 1500)); await r.continue().catch(() => {}); }); await back.evaluate("window.counts = new Set(); new MutationObserver(() => counts.add(document.querySelector('.wb-tour header span')?.textContent + ' ' + document.querySelector('.wb-tour h2[tabindex]')?.textContent)).observe(document.body, { childList: true, subtree: true, characterData: true })");
  await openStages(here.database, folders, { dev: 'http://127.0.0.1:7', test: 'http://127.0.0.1:9', production: 'http://127.0.0.1:8' }, 'solo', () => { throw new Error('nobody is made up here'); });
  await back.evaluate("dispatchEvent(new Event('focus'))"); await tour(back).getByRole('heading', { name: 'Changes' }).waitFor(); assert.deepEqual(await back.evaluate("[...counts].filter(c => c !== '4 of 5 Publishing')"), ['4 of 5 Changes'], 'from the one step to the other, and nowhere in between'); await back.context().close();
  const owner = await on.signIn(ada);
  for (const [who, job] of [[bo, 'editor'], [cy, 'reviewer']] as const) {
    const said = (await on.http('POST', '/api/people', { cookie: owner, body: { operationId: randomUUID(), change: { do: 'invite', name: who.name, email: who.email, jobs: [job] } } })).json;
    assert.equal((await on.http('POST', '/api/join', { body: { code: said.link.code, password: who.password } })).status, 201);
  }
  const people = identityPool(here.database); await addPerson(people, here.secret, di); await people.end(); await on.admin.query('DELETE FROM installation.tours');
  const was = await tables(), seen: { [name: string]: Awaited<ReturnType<typeof walk>> } = {};
  // At the same time, each on their own computer.
  await Promise.all(([['owner', ada], ['editor', bo], ['reviewer', cy], ['limited', kit]] as const).map(async ([name, who]) => { const page = await as(who); await asks(page).waitFor(); await shot(page, `${name}-asks`); await press(page, 'Show me round'); seen[name] = await walk(page, name); await press(page, 'Finish'); await soon(() => kept(who), { state: 'done', step: null }); await page.context().close(); }));
  assert.deepEqual(changed(was, await tables()).filter(t => !['identity.session', 'drafts.sign_ins'].includes(t)), ['installation.tours'], 'signing in is written, and nothing else of anyone');
  const names = (name: string) => seen[name]!.map(s => { assert.equal(s.marked.join(), s.title); return s.title; }), changes = (name: string) => seen[name]!.find(s => s.title === 'Changes' || s.title === 'Releases')?.says;
  assert.deepEqual([names('owner'), names('editor'), names('reviewer'), names('limited')], [['Home', 'Pages', 'Media', 'Changes', 'Help'], ['Home', 'Pages', 'Media', 'Changes', 'Help'], ['Home', 'Pages', 'Media', 'Releases', 'Help'], ['Home', 'Pages', 'Media', 'Help']]);
  for (const name of ['owner', 'editor', 'reviewer']) assert.match(changes(name)!, /Visitors see Production\. Development and Test site are private, for checking\.$/); assert.match(changes('owner')!, /publish it yourself/); assert.match(changes('editor')!, /someone else approves it/);
  assert.match(seen.owner!.at(-1)!.says, /People, where you invite others/); for (const name of ['editor', 'reviewer', 'limited']) assert.doesNotMatch(seen[name]!.map(s => s.says).join(), /People|publishing is turned on|agent/, `${name} isn’t told of what they don’t have`);
  const page = await as(di); await page.getByText('Nobody has shared anything on this site with you.').waitFor(); await page.waitForTimeout(400); assert.equal(await page.locator('.wb-tour').count(), 0); await nav(page, 'Help').click(); await page.getByText('It begins once somebody has shared something on this site with you.').waitFor(); await shot(page, 'nothing-help'); await cannotPractise(page);
  const reader = await as(cy); await heading(reader, 'Home'); await cannotPractise(reader); await reader.context().close(); await page.context().close();
});

test('nothing it lies over is out of reach: every place, by keyboard and scrolled to its end, large and small', async () => {
  await on.admin.query('DELETE FROM installation.tours'); await on.admin.query(`INSERT INTO installation.tours SELECT id, 'going', 'changes' FROM identity."user"`);
  await Promise.all(Object.entries({ computer: COMPUTER, 'small window': { width: 900, height: 620 }, phone: PHONE }).map(async ([size, viewport]) => {
    const page = await as(ada, viewport); await tour(page).waitFor(); await heading(page, 'Home');
    const places: string[] = [...new Set(await page.evaluate("[...document.querySelectorAll('.wb-side nav a, .wb-side a[href^=\"#/\"]')].map(a => a.getAttribute('href'))") as string[])]; assert.ok(places.length >= 9, places.join());
    for (const place of [...places, '#/people', '#/structure', '#/installation', '#/keys', '#/agents']) {
      await go(page, place); if (place === '#/changes') await page.locator('main input[type=checkbox]').nth(5).waitFor(); await whole(page); const n = await clear(page, `${place} on a ${size}`); if (place === '#/changes') { assert.ok(n > 10, 'it went through the changes'); await shot(page, `clear-changes-${size.split(' ')[0]}`); }
      if (place === '#/pages') { await page.locator('main .wb-row a').first().click(); await page.locator('.wb-editor').waitFor(); await whole(page); await clear(page, `the editor on a ${size}`); await shot(page, `clear-editor-${size.split(' ')[0]}`); }
    }
    await page.context().close();
  }));
});

test('while the server is slow to say what someone may do, nobody is led to the wrong step', async () => {
  await on.admin.query('DELETE FROM installation.tours'); await on.admin.query(`INSERT INTO installation.tours SELECT id, 'going', 'changes' FROM identity."user"`);
  const page = await as(bo, COMPUTER, '#/help'); await tour(page).waitFor(); let let_ = () => {}; const held = new Promise<void>(ok => { let_ = ok; });
  await page.route('**/api/release/destinations', async (r: any) => { await held; await r.continue().catch(() => {}); }); await page.reload(); await heading(page, 'Help'); await page.getByText('Reading what you may do here…').waitFor(); await page.waitForTimeout(600);
  assert.equal(await page.locator('.wb-tour').count(), 0); let_(); await tour(page).getByRole('heading', { name: 'Changes' }).waitFor(); assert.equal((await step(page)).count, '4 of 5'); assert.deepEqual(await kept(bo), { state: 'going', step: 'changes' });
  // The same when the site itself can’t be read.
  await page.route('**/api/site', (r: any) => r.abort()); await page.reload(); await heading(page, 'Help'); await page.waitForTimeout(4000); assert.equal(await page.locator('.wb-tour').count(), 0); await page.unroute('**/api/site'); await tour(page).getByRole('heading', { name: 'Changes' }).waitFor({ timeout: 20_000 });
  // A computer’s window at 400%, where what is in the card has to scroll.
  await page.setViewportSize({ width: 320, height: 256 }); await page.waitForTimeout(300); const inside = async (name: string) => { const b = await tour(page).getByRole('button', { name, exact: true }); await b.scrollIntoViewIfNeeded(); const { x, y, width, height } = await b.boundingBox(); assert.ok(y >= 0 && x >= 0 && y + height <= 256 && x + width <= 320, `${name} is on the screen`); assert.equal(await page.evaluate(`document.elementFromPoint(${x + width / 2}, ${y + height / 2}).closest('button')?.closest('.wb-tour') !== undefined && !!document.elementFromPoint(${x + width / 2}, ${y + height / 2}).closest('.wb-tour')`), true, `${name} is on top`); };
  await page.setViewportSize({ width: 400, height: 300 }); await press(page, 'Back'); await tour(page).getByRole('heading', { name: 'Media' }).waitFor(); await page.waitForTimeout(400); const words = await tour(page).getByRole('heading').boundingBox(), over = await tour(page).locator('header').boundingBox(); assert.ok(words.y >= over.y + over.height - 1, 'its title isn’t under the first line'); await press(page, 'Next'); await tour(page).getByRole('heading', { name: 'Changes' }).waitFor(); await page.setViewportSize({ width: 320, height: 256 }); await page.waitForTimeout(300);
  await inside('Next'); const top = await tour(page).boundingBox(), bar = await tour(page).locator('header').boundingBox(); assert.ok(Math.abs(bar.y - top.y) < 2, 'nothing shows above its first line'); await inside('Leave the tour'); await shot(page, 'tiny'); await press(page, 'Leave the tour'); await tour(page).waitFor({ state: 'detached' }); await soon(() => kept(bo), { state: 'left', step: 'changes' }); await page.context().close();
  await on.admin.query('DELETE FROM installation.tours'); const small = await as(bo, { width: 320, height: 256 }); await asks(small).waitFor(); await small.waitForTimeout(400); const card = await asks(small).boundingBox(), first = await asks(small).getByRole('heading').boundingBox(); assert.ok(first.y >= card.y && card.y >= 0, 'the question can be read from its first line'); await asks(small).getByRole('button', { name: 'Not now' }).scrollIntoViewIfNeeded(); await shot(small, 'tiny-asks'); await press(small, 'Not now'); await asks(small).waitFor({ state: 'detached' }); await soon(() => kept(bo), { state: 'left', step: null }); await small.context().close();
});

test('a tour that was finished in one tab stays finished, whatever another tab still has to send', async () => {
  const done = { state: 'done', step: null }, anew = () => on.admin.query('DELETE FROM installation.tours'), finish = async () => { const other = await as(bo); await asks(other).waitFor(); await press(other, 'Show me round'); await walk(other); await press(other, 'Finish'); await soon(() => kept(bo), done); await other.context().close(); };
  // Its first look at the server failed, or is still on its way, while the other one finishes.
  for (const hold of [false, true]) {
    await anew(); const page = await as(bo, COMPUTER, '#/help'), start = page.getByRole('button', { name: 'Start the tour', exact: true }); await start.waitFor(); let free = () => {}; const held = new Promise<void>(ok => { free = ok; });
    await page.route('**/api/tour', async (r: any) => { if (!hold || r.request().method() === 'POST') return r.abort(); await held; await r.continue().catch(() => {}); }); await page.reload(); await start.waitFor(); await page.waitForTimeout(300); await start.click({ force: true }); await page.waitForTimeout(300);
    await finish(); free(); await page.unroute('**/api/tour'); await page.evaluate("dispatchEvent(new Event('focus'))"); await page.waitForTimeout(1500); assert.deepEqual(await kept(bo), done, hold ? 'the look was on its way' : 'the look failed'); await page.goto(`${on.origin}/workbench/#/help`); await page.getByRole('button', { name: 'Take it again' }).waitFor(); await page.context().close();
  }
  // It knows how far the person was, and its press is on its way when the other one finishes.
  await anew(); const page = await as(bo); await asks(page).waitFor(); let free = () => {}, sent = () => {}; const held = new Promise<void>(ok => { free = ok; }), under = new Promise<void>(ok => { sent = ok; });
  await page.route('**/api/tour', async (r: any) => { if (r.request().method() === 'POST') { sent(); await held; } await r.continue().catch(() => {}); }); await press(page, 'Show me round'); await under; await finish(); await tour(page).getByRole('button', { name: 'Next' }).focus(); free();
  await tour(page).waitFor({ state: 'detached' }); assert.deepEqual(await kept(bo), done); assert.equal(await page.evaluate('document.activeElement.id'), 'wb-main', 'the keyboard isn’t lost with the card'); await page.context().close();
});

test('on a phone it lies at the foot, leaves the work in reach, and moves nothing', async () => {
  await on.admin.query('DELETE FROM installation.tours'); const page = await as(bo, PHONE); await asks(page).waitFor(); await fits(page, 'the question'); await shot(page, 'phone-asks'); await press(page, 'Show me round');
  assert.match((await step(page)).says, /Menu lists only what you can use\.$/);
  const button = async (name: string) => { const b = await tour(page).getByRole('button', { name, exact: true }).boundingBox(); assert.ok(b.height >= 44 && b.width >= 44, `${name} is large enough for a finger`); return b; }, first = await button('Next'); await button('Leave the tour');
  for (let n = 1; ; n++) {
    await page.waitForTimeout(200); await fits(page, `step ${n}`); await shot(page, `phone-${n}`);
    const last = !await tour(page).getByRole('button', { name: 'Next' }).count(), now = await button(last ? 'Finish' : 'Next'); assert.deepEqual([Math.round(now.y), Math.round(now.x + now.width)], [Math.round(first.y), Math.round(first.x + first.width)], 'the button stays under the finger');
    if (last) break; await press(page, 'Next');
  }
  await press(page, 'Menu'); assert.equal(await nav(page, 'Help').isVisible(), true); await shot(page, 'phone-menu'); await nav(page, 'Pages').click(); await heading(page, 'Pages'); assert.equal((await step(page)).title, 'Help', 'they go where they like');
  // The fields lie over the card on a phone, and the page above them isn’t squeezed away for it.
  await go(page, '#/pages'); await page.locator('main .wb-row a').first().click(); await page.locator('.wb-editor').waitFor(); await page.locator('.wb-tools .wb-button').first().click(); await page.locator('.wb-fields').waitFor(); await page.waitForTimeout(400);
  const seen = await page.locator('.wb-page iframe').boundingBox(); assert.ok(seen.height > 150, `the page is ${seen.height}px high beside its fields`); await shot(page, 'phone-fields'); await press(page, 'Done'); await tour(page).getByRole('button', { name: 'Finish' }).click({ trial: true });
  await go(page, '#/help/practice'); await heading(page, 'Paper boat race'); await fits(page, 'the practice page'); await shot(page, 'phone-practice'); await page.getByRole('link', { name: 'Back to the tour' }).click(); await press(page, 'Finish'); await tour(page).waitFor({ state: 'detached' }); await page.context().close();
  const dark = await as(ada, COMPUTER, '', { colorScheme: 'dark', reducedMotion: 'reduce' }); await asks(dark).waitFor(); await shot(dark, 'dark-asks'); await press(dark, 'Show me round'); await press(dark, 'Next'); await shot(dark, 'dark-2'); await soon(() => kept(ada), { state: 'going', step: 'content' }); await dark.context().close();
});

test('an owner whom someone took out of every stage isn’t told that publishing is off, by the tour or by Home', async () => {
  for (const stage of ['dev', 'test', 'production']) await allowOn(here.database, folders, ada.email, stage, []);
  await on.admin.query('DELETE FROM installation.tours'); const page = await as(ada, COMPUTER, '#/installation'); await page.getByText('Who may approve').first().waitFor(); assert.equal(await page.getByText('Nothing can be published yet.').count(), 0);
  // The tour waits until it knows, and then keeps to what is so.
  let free = () => {}; const held = new Promise<void>(ok => { free = ok; }); await page.route('**/api/settings', async (r: any) => { await held; await r.continue().catch(() => {}); }); await go(page, '#/home'); await page.reload(); await heading(page, 'Home'); await page.waitForTimeout(800); assert.equal(await page.locator('.wb-tour').count(), 0);
  const first = page.getByRole('region', { name: 'Quarry Steps is in' }); assert.equal(await first.count(), 0, 'Home waits too'); await page.getByText('Reading what is published…').waitFor(); free();
  await asks(page).getByText('Four short steps').waitFor(); await page.getByRole('list', { name: /^Needs you/ }).waitFor(); assert.equal(await first.count(), 0); await shot(page, 'owner-out-home'); await press(page, 'Show me round'); const all = await walk(page, 'owner-out'); assert.deepEqual(all.map(s => s.title), ['Home', 'Pages', 'Media', 'Help']); assert.doesNotMatch(all.map(s => s.says).join(), /turned on|command/); await press(page, 'Finish'); await tour(page).waitFor({ state: 'detached' }); await page.context().close();
});

test('nothing went wrong meanwhile, and nothing was asked of anywhere else', () => { assert.deepEqual([problems, outside], [[], []]); });
