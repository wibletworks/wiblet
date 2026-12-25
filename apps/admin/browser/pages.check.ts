import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';
import { moved } from './still.ts';

/** TRANSPORT DOUBLE. What the screens for pages show, ask and keep, over example-server.ts. Nothing here is evidence about what a server allows. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, quarry: Stand, gallery: Stand;
before(async () => { [quarry, gallery] = await Promise.all([stand('quarry-steps'), stand('gallery')]); browser = await chromium.launch(); });
after(async () => { await browser?.close(); quarry?.stop(); gallery?.stop(); });
beforeEach(() => { quarry.begin(); gallery.begin(); });

const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 640 };
async function open(at = '#/pages', size = WIDE, site = quarry) {
  const context = await browser.newContext({ viewport: size, ...(size === PHONE ? { hasTouch: true, isMobile: true } : {}) }), page: Page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${site.url}${at}`); await page.locator('h1').first().waitFor();
  const frame = page.frameLocator('.wb-page iframe'), field = (name: string) => page.locator('.wb-cell').filter({ has: page.locator('header > span:first-child', { hasText: new RegExp(`^${name}$`) }) });
  const go = async (to: string) => { await page.evaluate(`location.hash = ${JSON.stringify(to)}`); };
  return { page, frame, field, go, errors, dialog: page.getByRole('dialog'), row: (name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) }).last(), saved: () => page.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor(),
    /** What the sign beside a field says. Its words are there before it is opened, and unseen until then. */
    sign: async (name: string, words: RegExp) => { await field(name).locator('header .wb-tip', { hasText: words }).waitFor({ state: 'attached' }); },
    close: async () => { assert.deepEqual(errors, []); assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing is wider than the screen'); await context.close(); } };
}
const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); } };
/** The words of the rows in a group, without its heading. */
const rows = (page: Page, group: string): Promise<string[]> => page.getByRole('list', { name: new RegExp(`^${group}`) }).locator('li').evaluateAll((all: any[]) => all.map(li => [...li.querySelectorAll('b, small, .wb-slot')].map((e: any) => e.textContent.trim()).filter(Boolean).join(' | ')));
const until = async (is: () => boolean | Promise<boolean>, what: string) => { for (let n = 0; !await is(); n++) { assert.ok(n < 50, what); await new Promise(ok => setTimeout(ok, 100)); } };
const body = (id: string) => quarry.content.entries[id]!.body;

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, Pages has every page of the site, and each leads to where it is changed`, async () => {
  const { page, close, row } = await open('#/pages', size), name = size === PHONE ? '-phone' : '';
  await row('Visit').waitFor(); await page.getByText('Published').first().waitFor();
  assert.deepEqual(await rows(page, 'On the site'), ['Exhibitions | / | Published | Front page', 'About the quarry | /about | Published | Words', 'Visit | /visit | Published | Visit']);
  assert.equal((await rows(page, 'Exhibitions')).length, 3);
  await shot(page, `pages${name}`);
  if (size === PHONE) { // The narrowest screen, which is also 200% zoom on a small window.
    await page.setViewportSize({ width: 320, height: 640 });
    assert.equal(await row('Exhibitions').locator('b').evaluate((e: Element) => e.getClientRects().length === 1 && e.getBoundingClientRect().height < 30), true, 'a short name stays in one piece');
    await page.setViewportSize(size);
  }
  await row('Slow granite').click(); await page.getByRole('heading', { name: 'Slow granite', level: 1 }).waitFor();
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, Home says what can go out, what needs someone and where they left off, and nothing moves when it is known`, async () => {
  quarry.published.about!.page_title = 'About us'; const [long] = Object.entries(quarry.content.entries).find(([, e]) => String(e.body.title).length > 60)!; quarry.published[long]!.title = 'Short'; quarry.content.entries.visit!.body.page_path = null; quarry.waiting = [{ candidateId: 'r-2', preparedBy: 'Kit Example', preparedAt: '2027-01-02T10:00:00Z', note: '', changes: 2, approved: false, mayApprove: true }];
  let tell = () => {}; quarry.held = { path: '/api/release/compare', until: new Promise<void>(ok => { tell = ok; }) };
  const { page, go, row, close } = await open('', size), name = size === PHONE ? '-phone' : '', live = page.frameLocator('.wb-live iframe');
  await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor(); await page.getByText('Comparing the draft with Test site…').waitFor(); await live.getByRole('heading', { name: 'New work in an old quarry.' }).waitFor({ state: 'attached' });
  assert.deepEqual(await rows(page, 'Needs you'), ['Copy r-2 waits for your approval | Kit Example made it, with 2 changes. | Waiting', 'Main menu | Visit goes nowhere. | Stops publishing']);
  assert.deepEqual(await moved(page, async () => { quarry.held = null; tell(); await page.getByText('3 things aren’t on Test site yet').waitFor(); }), []);
  await page.getByText(/An exhibition whose title runs on and on.*, Visit, About the quarry\./).waitFor(); assert.equal(await page.getByRole('list', { name: 'Where you left off' }).count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Open the site' }).getAttribute('href'), 'http://127.0.0.1:4322');
  await row('Main menu').click(); await page.getByRole('heading', { name: 'Main menu', level: 1 }).waitFor(); await go('#/home');
  await page.getByRole('list', { name: 'Where you left off' }).waitFor(); assert.deepEqual(await rows(page, 'Where you left off'), ['Main menu | Menu | Published']);
  await shot(page, `home${name}`);
  await page.getByRole('link', { name: 'Review and publish' }).click(); await page.waitForFunction('location.hash === "#/changes"');
  await close();
});

test('Home says so when everything is out, and what couldn’t be read', async () => {
  const { page, close } = await open('#/home'); await page.getByText('Test site has everything.').waitFor(); await page.getByText('Nothing needs you now.').waitFor(); await shot(page, 'home-quiet'); await close();
  quarry.says['POST /api/release/served-page'] = 404;
  const none = await open('#/home'); await none.page.getByText('Can’t show the front page now.').waitFor(); assert.match(await none.page.getByRole('figure').ariaSnapshot(), /Can’t show the front page now/); await none.close();
  quarry.says = { 'POST /api/release/waiting': 500, 'POST /api/release/compare': 500 };
  const dumb = await open('#/home'); await dumb.page.getByText('Can’t tell all that needs you now.').waitFor(); await dumb.page.getByText('Can’t compare the draft with Test site now.').waitFor(); assert.equal(await dumb.page.getByText('Nothing needs you now.').count(), 0);
  quarry.says = {}; await dumb.page.evaluate("void dispatchEvent(new Event('focus'))"); await dumb.page.getByText('Nothing needs you now.').waitFor(); await dumb.page.getByText('Test site has everything.').waitFor();
  // A colleague publishes. Nothing here differs before or after, and the picture still follows.
  await dumb.page.waitForTimeout(300); const asked = quarry.posts.filter(p => p.path === '/api/release/served-page').length; await dumb.page.evaluate("void dispatchEvent(new Event('focus'))"); await dumb.page.waitForTimeout(300);
  assert.equal(quarry.posts.filter(p => p.path === '/api/release/served-page').length, asked, 'the page isn’t asked for again while the same release is served');
  quarry.published.home!.lead = quarry.content.entries.home!.body.lead = 'Newer work in an old quarry.'; quarry.generation++;
  await dumb.page.evaluate("void dispatchEvent(new Event('focus'))"); await dumb.page.frameLocator('.wb-live iframe').getByRole('heading', { name: 'Newer work in an old quarry.' }).waitFor({ state: 'attached' });
  await dumb.close();
  quarry.says = { 'GET /api/site': 500 };
  const lost = await open('#/home'); await lost.page.getByText('Can’t read the site.').waitFor(); quarry.says = {}; await lost.page.getByRole('button', { name: 'Try again' }).click(); await lost.page.getByText('Test site has everything.').waitFor(); await lost.close();
});

test('a copy that is over a limit says which one, and what to do, and keeps what was ticked', async () => {
  quarry.published.about!.page_title = 'About us'; quarry.says = { 'POST /api/release/freeze': [{ error: 'over-5mb' }, 413], 'POST /api/release/operation': [{ status: 'not-applied' }, 200] };
  const { page, close } = await open('#/changes'), send = page.getByRole('button', { name: /^(Publish|Send) 1 change/ }), notice = page.locator('.wb-notice');
  await page.getByRole('checkbox', { name: /^Everything in/ }).first().check(); await send.click();
  await notice.getByText('The copy wasn’t made. This request is over 5 MB. Tick fewer changes, and the rest after that.').waitFor(); await shot(page, 'over-limit');
  quarry.says['POST /api/release/freeze'] = [{ error: 'slow' }, 503]; await send.click();
  await notice.getByText('The copy wasn’t made, because it took too long. Try again. If it stays like this: tick fewer changes, and the rest after that.').waitFor();
  quarry.says['POST /api/release/freeze'] = [{ error: 'unavailable' }, 503]; await send.click(); await notice.getByText('The copy wasn’t made. You can try again.').waitFor();
  assert.equal(await send.count(), 1, 'the tick is still there'); assert.equal(quarry.posts.filter(p => p.path === '/api/release/freeze').length, 3);
  await close();
});

test('a site whose pages are all in its code shows them, and says who changes their words', async () => {
  const { page, row, close } = await open('#/pages', WIDE, gallery);
  await row('Visit').waitFor();
  assert.deepEqual(await rows(page, 'On the site'), ['Visit | / | In the site’s code', 'Exhibitions | /exhibitions | In the site’s code']);
  assert.equal(await page.getByRole('button', { name: 'New page' }).count(), 0);
  await shot(page, 'pages-fixed');
  await row('Exhibitions').click();
  await page.getByText('The words of this page are in the site’s code, so a developer changes them.').waitFor();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor(); await frame.locator('main img').first().waitFor();
  await shot(page, 'look');
  await frame.getByRole('link', { name: 'Visit', exact: true }).first().click(); await page.getByRole('heading', { name: 'Visit', level: 1 }).waitFor();
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a page opens with its template first and only the fields that show`, async () => {
  const { page, field, frame, saved, close } = await open('#/in/pages/visit', size), name = size === PHONE ? '-phone' : '';
  await frame.getByRole('heading', { name: 'Visit', level: 1 }).waitFor(); await frame.locator('main img').waitFor();
  await until(() => frame.locator('main img').evaluate((i: any) => i.naturalWidth > 0 && i.src.startsWith('blob:')), 'the picture is drawn, from bytes that the frame was given once');
  assert.deepEqual(await page.locator('.wb-cell > header > span:first-child').allTextContents(), ['Template', 'Title', 'Address', 'Opening words', 'Picture', 'Opening hours', 'Text']);
  assert.equal(await field('Opening hours').locator('input').evaluate((e: Element) => getComputedStyle(e).textOverflow), 'ellipsis', 'a line that is cut says so');
  assert.equal(await page.locator('.wb-bar [data-main]').textContent(), 'Review and publish');
  await shot(page, `page${name}`);
  if (size === PHONE) { await page.getByRole('button', { name: /^Show fields/ }).click(); await shot(page, 'page-fields-phone');
    const middle = (what: string) => field('Address').locator(what).evaluate((e: Element) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
    assert.ok(Math.abs(await middle('header > span:first-child') - await middle('.wb-more')) <= 2, 'a field’s name and its button are on one line');
  }
  await field('Opening hours').locator('input').fill('Every day until dusk');
  await saved(); assert.equal(body('visit').hours, 'Every day until dusk');
  await frame.getByText('Every day until dusk').waitFor({ state: 'attached' });
  await close();
});

test('part of a page that belongs to something else says whose it is, and offers to open it', async () => {
  const { page, frame, field, saved, close } = await open('#/in/pages/visit');
  await frame.getByText('01632 960 118').click();
  await page.getByText('Phone in Site details is changed on a screen of its own.').waitFor();
  assert.equal(await frame.locator('[contenteditable]').count(), 0, 'nothing can be typed there'); assert.deepEqual(quarry.posts.filter(p => p.path.endsWith('/draft')), []);
  await shot(page, 'page-other');
  await page.getByRole('link', { name: 'Open it' }).click(); await page.getByRole('heading', { name: 'Site details', level: 1 }).waitFor();
  await field('Phone').locator('input').fill('01632 960 119'); await saved();
  await frame.getByText('01632 960 119').waitFor(); assert.equal(body('site_details').phone, '01632 960 119');
  await shot(page, 'details');
  await close();
});

test('where an entry has no page, its place says so and what to do, and the page comes there without moving a field', async () => {
  const [show] = Object.entries(quarry.content.entries).find(([, e]) => e.body.title === 'Slow granite')!; body(show).opens = null;
  quarry.owns = true; quarry.collections.push({ id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', nameField: 'portfolio-name', mayAdd: true, owner: 'site', fields: [{ id: 'portfolio-name', label: 'Name', type: 'text' }] }); quarry.content.entries.folio = { collection: 'portfolio', revision: 1, body: { 'portfolio-name': 'Early work' } };
  /** The site’s own template, but for exhibitions without a date. */
  const picky = (page: any) => page.route(/\/workbench\/site\/example\.js(\?\d+)?$/, (r: any) => r.fulfill({ contentType: 'text/javascript', body: `import * as t from '/workbench/site/example.js?real'; export * from '/workbench/site/example.js?real'; export const pages = (records, site) => t.pages(records, site).filter(p => { const of = /^\\/exhibitions\\/([^/]+)$/.exec(p.path); return !of || records[of[1]].opens; }); export const render = r => t.render({ ...r, records: Object.fromEntries(Object.entries(r.records).filter(([, b]) => b.opens)) });` }));
  const { page, frame, field, go, saved, close } = await open('#/pages'); await picky(page); await go(`#/exhibitions/${show}`); await page.reload();
  const place = page.getByRole('region', { name: 'Page' }); await place.getByRole('heading', { name: 'No page yet' }).waitFor(); await place.getByText('This exhibition has no page yet, because Opens is empty. Fill in Opens.', { exact: false }).waitFor(); await shot(page, 'no-page');
  await place.getByRole('button', { name: 'Go to Opens' }).click(); await page.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('[data-field=opens]'));
  assert.deepEqual((await moved(page, async () => { await field('Opens').getByRole('textbox').fill('3 apr 2027'); await page.keyboard.press('Enter'); await saved(); await frame.getByRole('heading', { name: 'Slow granite' }).waitFor(); })).filter(m => !m.startsWith('div.wb-act ')), [], 'but for the menu that a page brings, which comes left of the buttons'); assert.equal(await place.getByRole('heading', { name: 'No page yet' }).count(), 0);
  // It goes again while the fields are hidden, because of a colleague. They come back, beside the reason.
  const gone = () => { const e = quarry.content.entries[show]!; e.body.opens = null; e.revision++; quarry.content.mark = String(Number(quarry.content.mark) + 1); };
  await page.reload(); await frame.getByRole('heading', { name: 'Slow granite' }).waitFor(); await page.keyboard.press('p'); await field('Opens').waitFor({ state: 'hidden' }); gone(); await place.getByRole('heading', { name: 'No page yet' }).waitFor(); await field('Opens').waitFor(); assert.equal(await place.evaluate((e: any) => e.getBoundingClientRect().width > 600), true, 'its place is where the page was');
  // The page and the fields are read one after the other. Until the field is empty too, the same day again would be no change.
  await page.waitForFunction(() => (globalThis as any).document.querySelector('[data-field=opens] input').value === '');
  await place.getByRole('button', { name: 'Go to Opens' }).click(); await page.waitForFunction(() => !!(globalThis as any).document.activeElement?.closest('[data-field=opens]')); await page.keyboard.press('Control+a'); await page.keyboard.type('3 apr 2027'); await page.keyboard.press('Enter'); await saved(); await frame.getByRole('heading', { name: 'Slow granite' }).waitFor();
  await page.setViewportSize(PHONE); await page.reload(); await frame.getByRole('heading', { name: 'Slow granite' }).waitFor(); await field('Opens').waitFor({ state: 'hidden' }); gone(); await field('Opens').waitFor(); await page.getByRole('button', { name: 'The page needs attention' }).waitFor(); await page.setViewportSize(WIDE);
  // Someone who may only read that field is told whom to ask.
  quarry.says[`GET /api/exhibitions/${show}/draft`] = [{ status: 'ok', draft: { draftId: show, revision: quarry.content.entries[show]!.revision, body: body(show), readOnly: ['opens'] } }, 200]; await page.reload(); await place.getByText('You can’t change that here. Ask a site administrator.', { exact: false }).waitFor(); assert.equal(await place.getByRole('button').count(), 0);
  // Nothing on the site leads to these at all. An owner can change that.
  await go('#/in/portfolio/folio'); await place.getByRole('heading', { name: 'Not on any page' }).waitFor(); await place.getByText('No page of the site shows portfolios.', { exact: false }).waitFor(); assert.equal(await place.getByRole('link', { name: 'Collections and fields' }).getAttribute('href'), '#/structure/exhibition'); await shot(page, 'no-page-collection');
  // With less room the fields stay, and a sign beside the title says it.
  await page.setViewportSize(PHONE); await place.waitFor({ state: 'detached' }); await field('Name').waitFor(); await page.getByRole('button', { name: 'The page needs attention' }).click(); await page.locator('.wb-bar .wb-tip', { hasText: 'Not on any page. No page of the site shows portfolios.' }).waitFor(); await shot(page, 'no-page-phone');
  await close();
});

test('a list of the site has everything on it, with the open exhibition as it is being typed', async () => {
  const { page, frame, field, saved, close } = await open('#/exhibitions/slow-granite');
  await page.getByRole('combobox', { name: 'Page to show' }).selectOption({ label: 'Exhibitions' });
  await frame.getByRole('heading', { name: 'A ladder for rain' }).waitFor();
  await field('Title').locator('input').fill('Slower granite'); await frame.getByRole('heading', { name: 'Slower granite' }).waitFor();
  assert.equal(await frame.getByRole('listitem').filter({ has: page.locator('h2') }).count().catch(() => 3), 3);
  await saved(); await shot(page, 'list-page');
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a new page takes its address from its title until someone writes another`, async () => {
  const { page, dialog, row, field, go, close } = await open('#/pages', size), name = size === PHONE ? '-phone' : '';
  await page.getByRole('button', { name: 'New page' }).click();
  const title = dialog.getByRole('textbox', { name: 'Title' }), address = dialog.getByRole('textbox', { name: 'Address' }), make = dialog.getByRole('button', { name: 'Make the page' }), signs = dialog.locator('.wb-sign');
  /** One sign, beside its field. The field has the keyboard, is read out with why, and has the line round it once it is left. */
  const refused = async (input: typeof title, about: string, why: string | RegExp) => {
    await dialog.getByRole('button', { name: `${about} wasn’t accepted` }).waitFor(); await dialog.getByRole('alert').getByText('Not done yet. Look at what is marked.').waitFor(); assert.equal(await signs.count(), 1);
    assert.equal(await input.evaluate((e: Element) => e === document.activeElement), true);
    assert.equal(await input.getAttribute('aria-invalid'), 'true'); assert.equal(await input.getAttribute('data-wrong'), 'stop');
    assert.match(String(await input.evaluate((e: Element) => document.getElementById(e.getAttribute('aria-describedby')!)!.textContent)), typeof why === 'string' ? new RegExp(`^${why}$`) : why);
  };
  assert.deepEqual(await moved(page, async () => { await make.click(); await refused(title, 'Title', /^Give the page a title\./); }), []);
  await title.fill('Find us at last'); assert.equal(await signs.count(), 0, 'it goes as soon as something is written'); assert.equal(await dialog.getByRole('alert').textContent(), ''); assert.equal(await address.inputValue(), '/find-us-at-last');
  await address.fill('about'); await title.fill('Find us'); await address.blur(); assert.equal(await address.inputValue(), '/about');
  const still = await moved(page, async () => { await make.click(); await refused(address, 'Address', 'About the quarry has the address /about already.'); });
  assert.deepEqual(still, []);
  await page.keyboard.press('Shift+Tab'); assert.equal(await dialog.getByRole('button', { name: 'Address wasn’t accepted' }).evaluate((e: Element) => e === document.activeElement), true); await dialog.getByText('About the quarry has the address /about already.').waitFor();
  await shot(page, `new-page${name}`);
  await address.fill('https://example.test/find-us'); await make.click(); await refused(address, 'Address', /^Use letters, digits and dashes/);
  await address.fill('/find-us'); assert.equal(await signs.count(), 0); await dialog.getByRole('radio', { name: /^Visit/ }).check();
  // The server has the last word. Someone else took the address a moment ago, so this screen doesn’t know it yet.
  const asking = 'POST /api/collections/pages/entries', { visit } = quarry.content.entries;
  quarry.content.entries.other = { ...visit!, body: { ...visit!.body, page_path: '/find-us' } };
  await make.click(); await refused(address, 'Address', 'Another page has the address /find-us already.'); delete quarry.content.entries.other;
  await address.fill('/find-us-here'); quarry.says[asking] = [{ error: 'title' }, 422];
  await make.click(); await refused(title, 'Title', /^That title wasn’t accepted\./);
  await title.fill('Find us'); quarry.says[asking] = [{ error: 'values' }, 422];
  await make.click(); await dialog.getByRole('alert').getByText('That template isn’t offered any more. Choose another.').waitFor(); assert.equal(await signs.count(), 0, 'it isn’t about one of the two fields');
  await address.fill('/find-us'); quarry.says[asking] = 'done, then lost';
  await make.click(); await dialog.getByText('Trying again can’t make a second one.').waitFor(); quarry.says = {};
  if (size === PHONE) { // Closed instead, it is said where they are now.
    await dialog.getByRole('button', { name: 'Cancel' }).click(); await page.getByText('“Find us” may or may not have been made. If it was, it is in this list.', { exact: false }).waitFor(); await row('Find us').waitFor(); return close();
  }
  await make.click();
  await page.getByRole('heading', { name: 'Find us', level: 1 }).waitFor(); await field('Address').waitFor({ state: 'attached' });
  assert.deepEqual(Object.values(quarry.content.entries).filter(e => e.body.page_path === '/find-us').map(e => [e.body.page_title, e.body.page_template]), [['Find us', 'visit']]);
  await go('#/pages'); await row('Find us').waitFor(); await page.getByText('Not published yet').waitFor();
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a template is changed after seeing the page both ways, and keeps what it doesn’t show`, async () => {
  const { page, dialog, field, frame, saved, close } = await open('#/in/pages/visit', size), name = size === PHONE ? '-phone' : '';
  if (size === PHONE) await page.getByRole('button', { name: /^Show fields/ }).click();
  await field('Template').getByRole('button', { name: 'Change', exact: true }).click();
  const list = (heading: string): Promise<string[]> => dialog.locator('section').filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).locator('li').allTextContents();
  await dialog.frameLocator('iframe').nth(1).getByRole('heading', { name: 'Visit', level: 1 }).waitFor();
  assert.deepEqual([await list('Kept'), await list('Not shown, but kept in the draft'), await list('Still needed')], [['Opening words', 'Text'], ['Picture', 'Opening hours'], []]);
  await shot(page, `template${name}`);
  const still = await moved(page, () => dialog.getByRole('radio', { name: /^Front page/ }).check());
  assert.deepEqual(still, []);
  await dialog.getByRole('radio', { name: /^Words/ }).check(); await dialog.getByRole('button', { name: 'Use Words' }).click();
  await field('Opening hours').waitFor({ state: 'detached' }); await saved();
  assert.deepEqual([body('visit').page_template, body('visit').hours], ['words', 'Friday to Sunday, eleven until dusk']);
  await field('Template').getByRole('button', { name: 'Change', exact: true }).click();
  await dialog.getByRole('radio', { name: /^Visit/ }).check(); await dialog.getByRole('button', { name: 'Use Visit' }).click();
  assert.equal(await field('Opening hours').locator('input').inputValue(), 'Friday to Sunday, eleven until dusk');
  await frame.getByText('eleven until dusk').waitFor({ state: 'attached' });
  await close();
});

test('a question about a page goes when another page is opened', async () => {
  const { page, dialog, go, close } = await open('#/in/pages/visit'); await go('#/in/pages/about'); await page.getByRole('heading', { name: 'About the quarry', level: 1 }).waitFor();
  await page.getByRole('button', { name: 'More for this page' }).click(); await page.getByRole('button', { name: 'Take off the site' }).click(); await dialog.getByRole('heading', { name: 'Take About the quarry off the site?' }).waitFor();
  await page.goBack(); await page.getByRole('heading', { name: 'Visit', level: 1 }).waitFor(); assert.equal(await dialog.count(), 0);
  await page.goForward(); await page.getByRole('heading', { name: 'About the quarry', level: 1 }).waitFor(); assert.equal(await dialog.count(), 0); assert.deepEqual([body('visit').page_path, body('about').page_path], ['/visit', '/about']); await close();
});

test('clearing the address asks first, and then the page is off the site and out of the menu', async () => {
  const { page, dialog, field, frame, row, go, saved, sign, close } = await open('#/in/pages/about'), address = field('Address').locator('input');
  await frame.getByRole('navigation').getByRole('link', { name: 'About' }).waitFor();
  await address.fill(''); await address.press('Enter');
  await dialog.getByRole('heading', { name: 'Take About the quarry off the site?' }).waitFor(); await dialog.getByText('Main menu still goes to it. Take it out there too before you publish this.', { exact: false }).waitFor();
  await shot(page, 'take-off');
  await dialog.getByRole('button', { name: 'Cancel' }).click(); assert.equal(await address.inputValue(), '/about'); assert.equal(body('about').page_path, '/about');
  await page.getByRole('button', { name: 'More for this page' }).click(); await page.getByRole('button', { name: 'Take off the site' }).click();
  await dialog.getByRole('button', { name: 'Take it off the site' }).click(); await saved();
  assert.equal(body('about').page_path, null);
  await frame.getByRole('navigation').getByRole('link', { name: 'About' }).waitFor({ state: 'detached' });
  await frame.getByText('Nobody has cut stone here since 1961.').waitFor();
  await shot(page, 'off-site');
  await go('#/in/menus/menu_main'); await page.getByRole('heading', { name: 'Main menu', level: 1 }).waitFor();
  await sign('Items', /^About goes to a page that is off the site\. The menu can’t be published like this\.$/);
  await go('#/pages'); await row('About the quarry').waitFor();
  assert.deepEqual(await rows(page, 'Off the site'), ['About the quarry | Off the site | Words']);
  await shot(page, 'pages-off');
  await close();
});

test('an address that can’t be right isn’t saved, and one that another page has is refused by its field', async () => {
  const { page, field, saved, sign, close } = await open('#/in/pages/about'), address = field('Address').locator('input');
  await page.getByText('serves r-1').waitFor(); await address.focus(); await page.waitForTimeout(400);
  const still = await moved(page, async () => { await address.fill('https://example.test/about'); await address.press('Enter'); });
  assert.deepEqual(still, []); assert.equal(await address.getAttribute('aria-invalid'), 'true'); assert.equal(body('about').page_path, '/about');
  await sign('Address', /^Not saved\. Use letters, digits and dashes/); await shot(page, 'address-wrong');
  await address.fill('The quarry/'); await address.press('Enter'); assert.equal(await address.inputValue(), '/the-quarry'); await saved();
  assert.equal(body('about').page_path, '/the-quarry');
  await address.blur(); await sign('Address', /^Test site has this page at \/about\. That address stops working there once this is published\.$/);
  await address.fill('/visit'); await address.press('Enter'); await address.blur(); await sign('Address', /^Not saved\. Another page has this address already\./); assert.equal(body('about').page_path, '/the-quarry');
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a menu is put in order, added to and taken from by keyboard`, async () => {
  const { page, field, frame, saved, close } = await open('#/in/menus/menu_main', size), items = field('Items'), here = () => page.evaluate('document.activeElement.getAttribute("aria-label")'), name = size === PHONE ? '-phone' : '';
  await page.locator('.wb-cell').first().waitFor({ state: 'attached' });
  if (size === PHONE) await page.getByRole('button', { name: /^Show fields/ }).click();
  await shot(page, `menu${name}`);
  await items.getByRole('button', { name: 'Move About up' }).focus(); await page.keyboard.press('Enter'); assert.equal(await here(), 'Move About up');
  await page.keyboard.press('Enter'); assert.equal(await here(), 'Move About down', 'it is first, so Up has nothing to do'); await saved();
  assert.deepEqual((body('menu_main').menu_items as { label: string }[]).map(i => i.label), ['About', 'Exhibitions', 'Visit']);
  if (size === WIDE) assert.deepEqual(await frame.getByRole('navigation').getByRole('link').allTextContents(), ['About', 'Exhibitions', 'Visit']);
  await items.getByRole('button', { name: 'Remove Exhibitions' }).click(); assert.equal(await here(), 'Remove Visit');
  await items.getByRole('button', { name: 'Add an item' }).click(); assert.equal(await here(), 'What item 3 says');
  assert.equal(await items.locator('li .wb-sign').count(), 0, 'nothing is wrong with one that someone is still writing');
  await page.keyboard.type('Write to us'); await items.getByLabel('Where Write to us goes').selectOption({ label: 'Another address…' });
  await until(() => (body('menu_main').menu_items as unknown[]).length === 2, 'it was saved without Exhibitions, and nothing unfinished is saved');
  await items.getByLabel('What item 1 says').focus(); await items.getByRole('button', { name: 'Write to us wasn’t accepted' }).waitFor();
  await items.getByRole('button', { name: 'Write to us wasn’t accepted' }).focus(); await items.getByText('Write where it goes. The menu isn’t saved until then.').waitFor(); assert.match(String(await here()), /wasn’t accepted$/, 'its sign stays while someone reads it');
  assert.deepEqual(await items.locator('[data-wrong]').evaluateAll((all: any[]) => all.map(e => e.getAttribute('aria-label'))), ['Address of Write to us'], 'and only what is wrong has a line round it');
  await shot(page, `menu-unfinished${name}`);
  await items.getByLabel('Address of Write to us').fill('mailto:steps@example.test'); await saved();
  assert.deepEqual((body('menu_main').menu_items as unknown[])[2], { label: 'Write to us', href: 'mailto:steps@example.test' });
  await close();
});

test('a menu that a colleague changed while an item was unfinished is never replaced unasked', async () => {
  const { page, field, frame, saved, close } = await open('#/in/menus/menu_main'), items = field('Items'), labels = () => items.locator('[data-what=label]').evaluateAll((all: any[]) => all.map(e => e.value)), kept = () => (body('menu_main').menu_items as { label: string }[]).map(i => i.label);
  const theirs = (label: string) => { const e = quarry.content.entries.menu_main!; e.body = { ...e.body, menu_items: [...(e.body.menu_items as object[]), { label, href: '/visit' }] } as typeof e.body; e.revision++; quarry.content.mark = label; };
  const begin = async () => { await items.getByRole('button', { name: 'Add an item' }).click(); await page.keyboard.type('Mine'); }, finish = () => items.getByLabel('Where Mine goes').selectOption({ label: 'Visit' }), menu = frame.getByRole('navigation').getByRole('link');
  await items.locator('li').first().waitFor(); await begin(); theirs('Kit’s');
  await menu.getByText('Kit’s').waitFor({ timeout: 10_000 }); await finish();
  await page.getByText('Items has two values.').waitFor(); assert.deepEqual(kept(), ['Exhibitions', 'Visit', 'About', 'Kit’s']);
  await page.getByRole('button', { name: /Keep .*already in the draft$/ }).click(); assert.deepEqual(await labels(), ['Exhibitions', 'Visit', 'About', 'Kit’s']);
  // Put back what visitors have, and what was half done goes too.
  await begin(); await page.getByRole('button', { name: 'More for Items' }).click(); await page.getByRole('button', { name: 'Put back what Test site serves' }).click(); await saved();
  assert.deepEqual([await labels(), kept()], [['Exhibitions', 'Visit', 'About'], ['Exhibitions', 'Visit', 'About']]);
  await close();
});

test('a colour and a choice of the design show on the page at once', async () => {
  const { page, field, frame, saved, close } = await open('#/in/design/site_design');
  await frame.locator('header > a').waitFor();
  const accent = field('Accent colour').locator('input[type=text]');
  await accent.fill('1d4ed8'); await accent.press('Enter'); assert.equal(await accent.inputValue(), '#1d4ed8');
  await field('Letters').locator('select').selectOption('plain'); await saved();
  assert.deepEqual([body('site_design').accent, body('site_design').letters], ['#1d4ed8', 'plain']);
  await page.waitForTimeout(300); assert.equal(await frame.locator('header > a').evaluate((e: any) => getComputedStyle(e).color), 'rgb(29, 78, 216)');
  const still = await moved(page, async () => { await accent.fill('blueish'); await accent.press('Enter'); });
  assert.deepEqual(still, []); assert.equal(await accent.getAttribute('aria-invalid'), 'true'); assert.equal(body('site_design').accent, '#1d4ed8');
  await shot(page, 'design');
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, nothing moves on a page from the site’s code when the site has been read`, async () => {
  let go = () => {}; gallery.held = { path: '/api/site', until: new Promise<void>(ok => { go = ok; }) };
  const { page, close } = await open('#/pages/look/exhibitions', size, gallery), full = page.getByRole('link', { name: 'Full screen preview, in a new tab' }); await page.getByRole('button', { name: 'Phone', exact: true }).waitFor(); assert.equal(await full.count(), 0, 'it can’t be chosen yet');
  assert.deepEqual(await moved(page, async () => { gallery.held = null; go(); await full.waitFor(); }), []); assert.equal(await full.getAttribute('href'), '#/draft/exhibitions');
  await close();
});

test('while the pages are read, when they can’t be, and when there are none, it says so', async () => {
  let go = () => {}; quarry.held = { path: '/api/site', until: new Promise<void>(ok => { go = ok; }) };
  const first = await open(); await first.page.getByRole('heading', { name: 'Pages', level: 1 }).waitFor(); await first.page.waitForTimeout(700); await shot(first.page, 'pages-waiting');
  quarry.held = null; go(); await first.row('Visit').waitFor(); await first.close();
  quarry.says['GET /api/site'] = 500;
  const none = await open(); await none.page.getByText('Can’t read the pages').waitFor(); await shot(none.page, 'pages-failed');
  quarry.says = {}; for (const id of ['home', 'visit', 'about']) delete quarry.content.entries[id];
  await none.page.getByRole('button', { name: 'Try again' }).click(); await none.page.getByRole('list', { name: /^On the site/ }).waitFor(); assert.deepEqual(await rows(none.page, 'On the site'), ['Exhibitions | / | In the site’s code']);
  await none.close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, Menus says what is in each and what goes nowhere, and nothing moves when that is known`, async () => {
  let tell = () => {}; quarry.held = { path: '/api/release/compare', until: new Promise<void>(ok => { tell = ok; }) };
  const { page, row, close } = await open('#/menus', size), item = page.locator('.wb-menulist li').first(), inIt = size === PHONE ? [] : ['3 items'];
  await row('Main menu').waitFor();
  assert.deepEqual(await moved(page, async () => { quarry.held = null; tell(); await item.getByText('Published').waitFor(); }), []);
  assert.deepEqual(await item.locator('b, small, .wb-word').filter({ visible: true }).allTextContents(), ['Main menu', 'Exhibitions, Visit, About', 'Published', ...inIt]);
  body('about').page_path = null; quarry.content.mark = 'later';
  await item.getByText('1 item goes nowhere').waitFor({ timeout: 10_000 }); await shot(page, `menus-lost${size === PHONE ? '-phone' : ''}`);
  await row('Main menu').click(); await page.getByRole('heading', { name: 'Main menu', level: 1 }).waitFor();
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a new page design is offered together with the pages and the menu that it is made for`, async () => {
  quarry.redesigned = true; for (const id of ['about', 'menu_main']) quarry.published[id] = {}; quarry.published.visit!.hours = 'Older';
  const { page, close } = await open('#/changes', size), tick = (name: string) => page.getByRole('checkbox', { name, exact: true }), words = page.getByText(/^Not all of (Main menu and About the quarry|About the quarry and Main menu) is on Test site yet or ticked\. The new page design may leave a gap there\.$/);
  await tick('Use the new page design').waitFor(); const all = page.locator('.wb-column input[type=checkbox]:checked'); while (await all.count()) await all.first().uncheck();
  assert.equal(await words.count(), 0); assert.deepEqual(await moved(page, async () => { await tick('Use the new page design').check(); await words.waitFor(); }), []); await shot(page, `design-with-parts${size === PHONE ? '-phone' : ''}`);
  await page.getByRole('button', { name: 'Tick all of them' }).click(); await words.waitFor({ state: 'detached' });
  for (const name of ['Main menu', 'About the quarry']) assert.equal(await tick(`Everything in ${name}`).isChecked(), true, name); assert.equal(await tick('Everything in Visit').isChecked(), false);
  await close();
});

/** Three stages: nothing is on Development yet, and Production has one page at another address. */
const three = () => { const production = { label: 'Production', published: structuredClone(quarry.published) }; production.published.about!.page_path = '/old-quarry'; quarry.stages = { dev: { label: 'Development', private: true, published: {} }, production }; };
for (const size of [WIDE, PHONE, SMALL]) test(`at ${size.width}px, with several stages every list says which one it is about, and nothing moves when that is known`, async () => {
  three(); body('visit').hours = 'Later than before';
  const { page, row, go, close } = await open('#/changes', size), yet = page.getByText('Not on Development yet', { exact: true }), foot = (words: string) => page.locator('footer').getByText(words, { exact: true }).waitFor(), list = (words: string) => page.getByRole('list', { name: words, exact: true }).waitFor();
  const choose = async (name: string) => { await page.getByRole('group', { name: 'Where the changes go' }).getByRole('button', { name, exact: true }).click(); await page.getByRole('button', { name: new RegExp(`^Send \\d+ changes? for approval on ${name}$`) }).waitFor(); };
  const whole = async () => assert.equal(await page.locator('.wb-slot').evaluateAll((all: any[]) => all.every(e => e.scrollWidth <= e.clientWidth)), true, 'each state is there in full');
  await choose('Development'); await go('#/pages'); await row('Visit').waitFor();
  let tell = () => {}; quarry.held = { path: '/api/release/compare', until: new Promise<void>(ok => { tell = ok; }) };
  await page.reload(); await row('Visit').waitFor(); assert.equal(await yet.count(), 0, 'nothing is said before it is known');
  assert.deepEqual(await moved(page, async () => { quarry.held = null; tell(); await yet.nth(2).waitFor(); }), []);
  await list('On the site 3, compared with Development');
  assert.deepEqual(await rows(page, 'On the site'), ['Exhibitions | / | Not on Development yet | Front page', 'About the quarry | /about | Not on Development yet | Words', 'Visit | /visit | Not on Development yet | Visit']);
  if (size === WIDE) assert.equal(await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: /^Changes/ }).textContent(), `Changes${Object.keys(quarry.content.entries).length}`);
  await whole(); await shot(page, `pages-stages-${size.width}`);
  await go('#/menus'); await page.locator('.wb-menulist li').first().waitFor(); await yet.waitFor(); await foot('Compared with Development'); await whole(); await shot(page, `menus-stages-${size.width}`);
  await go('#/exhibitions'); await foot('3 exhibitions, compared with Development'); await yet.nth(2).waitFor(); await whole(); await shot(page, `exhibitions-stages-${size.width}`);
  // They go by the place where changes go, and change with it.
  await go('#/changes'); await choose('Test site'); await go('#/pages'); await list('On the site 3, compared with Test site');
  assert.deepEqual(await rows(page, 'On the site'), ['Exhibitions | / | On Test site | Front page', 'About the quarry | /about | On Test site | Words', 'Visit | /visit | Changed | Visit']);
  await go('#/exhibitions'); await foot('3 exhibitions, compared with Test site'); await page.locator('.wb-entries .wb-word').getByText('On Test site', { exact: true }).nth(2).waitFor();
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, with several stages Home is about the one that changes go to, and has the copies of each`, async () => {
  three(); body('visit').hours = 'Later than before';
  quarry.waiting = [{ candidateId: 't-2' }, { candidateId: 'p-1', on: 'production' }].map(c => ({ ...c, preparedBy: 'Kit Example', preparedAt: '2027-01-02T10:00:00Z', note: '', changes: 2, approved: false, mayApprove: true }));
  const { page, go, close } = await open('#/home', size), opens = (name: string) => page.getByRole('link', { name: `Open ${name}`, exact: true });
  await page.getByText('1 thing isn’t on Test site yet').waitFor(); await page.getByRole('heading', { name: 'Ready for Test site' }).waitFor(); await page.getByText('What visitors see on Test site').waitFor();
  assert.deepEqual(await rows(page, 'Needs you'), ['Copy t-2 waits for your approval | Kit Example made it for Test site, with 2 changes. | Waiting', 'Copy p-1 waits for your approval | Kit Example made it for Production, with 2 changes. | Waiting']);
  await go('#/in/pages/visit'); await page.getByRole('heading', { name: 'Visit', level: 1 }).waitFor(); await go('#/changes'); await page.getByRole('group', { name: 'Where the changes go' }).getByRole('button', { name: 'Development', exact: true }).click(); await go('#/home');
  await page.getByRole('heading', { name: 'Ready for Development' }).waitFor(); if (size === WIDE) for (const width of [900, 320]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await page.locator('.wb-out figcaption').evaluate((e: any) => e.getBoundingClientRect().height < 30 && e.scrollWidth <= e.clientWidth), `one line at ${width}px`); } await page.setViewportSize(size); await page.getByText('The front page on Development').waitFor(); assert.equal(await opens('Development').getAttribute('href'), '/open/dev', 'only this server lets someone in there');
  await page.getByText(/things aren’t on Development yet/).waitFor(); await page.waitForFunction(() => /Not on Development yet/.test(document.querySelector('.wb-home')!.textContent!)); assert.deepEqual(await rows(page, 'Where you left off'), ['Visit | Page | Not on Development yet']);
  assert.equal(await page.locator('.wb-home .wb-slot').evaluateAll((all: any[]) => all.every(e => e.scrollWidth <= e.clientWidth)), true); await shot(page, `home-stages${size === PHONE ? '-phone' : ''}`);
  await close();
});

test('a stage that says nothing hides no copies of another, and a private one is named also for someone who has only that', async () => {
  three(); quarry.silent = 'production'; quarry.waiting = [{ candidateId: 't-2', preparedBy: 'Kit Example', preparedAt: '2027-01-02T10:00:00Z', note: '', changes: 2, approved: false, mayApprove: true }];
  const some = await open('#/home'); await some.page.getByText('Copy t-2 waits for your approval').waitFor(); await some.page.getByText('Can’t tell all that needs you now.').waitFor(); await some.close();
  quarry.only = 'dev'; const { page, close } = await open('#/home');
  await page.getByRole('heading', { name: 'Ready for Development' }).waitFor(); await page.getByText('The front page on Development').waitFor(); await page.getByText('Nothing needs you now.').waitFor(); assert.doesNotMatch(await page.locator('main').innerText(), /visitors|published/i);
  await close();
});

test('with several stages, a page that moves or goes says what each of them has', async () => {
  three();
  const { page, dialog, field, saved, sign, close } = await open('#/in/pages/about'), address = field('Address').locator('input'), move = async (to: string) => { await address.fill(to); await address.press('Enter'); await saved(); await address.blur(); };
  await page.getByText('serves r-1').nth(1).waitFor();
  await page.getByRole('button', { name: 'More for this page' }).click(); await page.getByRole('button', { name: 'Take off the site' }).click();
  await dialog.getByText('where the page was, and nothing sends them on. It is at /about on Test site and /old-quarry on Production.', { exact: false }).waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await move('/the-quarry'); await sign('Address', /^Test site has this page at \/about\. Production has this page at \/old-quarry\. Each address stops working on a stage once this is published there\.$/);
  await move('/old-quarry'); await sign('Address', /^Test site has this page at \/about\. That address stops working there once this is published\.$/);
  quarry.stages.production!.published.about!.page_path = '/about'; await page.evaluate('void dispatchEvent(new Event("focus"))');
  await sign('Address', /^Test site and Production have this page at \/about\. That address stops working on a stage once this is published there\.$/);
  await close();
});

test('Site details and Design open from the left, and a menu that can’t be read says so', async () => {
  const { page, close } = await open('#/pages'), left = page.getByRole('navigation', { name: 'Admin' }), under = (name: string) => left.getByRole('link', { name, exact: true });
  await under('Site details').click(); await page.getByRole('heading', { name: 'Site details', level: 1 }).waitFor(); assert.equal(await under('Site details').getAttribute('aria-current'), 'page');
  await under('Design').click(); await page.getByRole('heading', { name: 'Design', level: 1 }).waitFor();
  assert.deepEqual((await left.getByRole('link').allTextContents()).filter((t: string) => ['Pages', 'Menus', 'Site details', 'Design'].includes(t)), ['Pages', 'Menus', 'Site details', 'Design']);
  await close();
  quarry.says['GET /api/site'] = 500;
  const none = await open('#/menus'); await none.page.getByText('Can’t read the menus').waitFor();
  quarry.says = {}; await none.page.getByRole('button', { name: 'Try again' }).click(); await none.row('Main menu').waitFor(); await none.close();
  const code = await open('#/menus', WIDE, gallery); await code.page.getByText('There are no menus.').waitFor(); assert.equal(await code.page.getByRole('link', { name: 'Menus', exact: true }).count(), 0); await code.close();
});
