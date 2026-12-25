import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Collection } from '../connected/connection.ts';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';
import { recode } from './site-code.ts';
import { moved } from './still.ts';

/** TRANSPORT DOUBLE. What the list of a collection shows, over example-server.ts. Nothing here is evidence about what a server allows. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('gallery'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });

const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 640 }, SIZES = [WIDE, PHONE];
const shot = async (page: Page, name: string, size = WIDE) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}${size === WIDE ? '' : size === PHONE ? '-phone' : '-small'}.png`) }); } };
const made = (id: string, label: string, plural: string): Collection => ({ id, label, plural, nameField: `${id}_name`, mayAdd: true, owner: 'site', revision: 1, fields: [{ id: `${id}_name`, label: 'Name', type: 'text', owner: 'site' }] } as Collection);
let paper: string, light: string, long: string;
/** Two collections an owner made: venues, which exhibitions lead to, and portfolios, which no page shows. */
beforeEach(() => {
  site.begin(); site.owns = true;
  const { entries } = site.content, id = (title: RegExp) => Object.keys(entries).find(id => title.test(String(entries[id]!.body.title)))!;
  [paper, light, long] = [id(/^Paper weather/), id(/^Second-hand light/), id(/^Everything/)];
  site.collections.find(c => c.main)!.fields.push({ id: 'venue', label: 'Venue', type: 'choice', target: 'venue', owner: 'site' });
  site.collections.push(made('venue', 'Venue', 'Venues'), made('portfolio', 'Portfolio', 'Portfolios'));
  for (const [id, collection, name] of [['hall', 'venue', 'Long hall'], ['shed', 'venue', 'Boat shed'], ['works', 'portfolio', 'Works on paper'], ['glass', 'portfolio', 'Glass and rope']] as const) entries[id] = { collection, revision: 1, body: { [`${collection}_name`]: name } };
  for (const id of [paper, light, long]) entries[id]!.body.venue = null;
  entries[paper]!.body.venue = 'hall'; for (const id of [light, long, 'hall']) site.published[id] = structuredClone(entries[id]!.body); // This one isn’t published yet.
  entries[light]!.body.room = 'Upper loft';
  site.content.names.venue = {}; delete site.published[paper]; site.content.mayChange = Object.keys(entries);
  site.last = { [paper]: { at: new Date().toISOString(), by: 'Jo Example', mine: true }, [light]: { at: '2026-12-03T10:00:00Z', by: 'Kit Example' }, [long]: { at: '2025-06-09T10:00:00Z', by: 'Jo Example', mine: true, agent: 'Tidy' }, hall: { at: '2026-12-03T10:00:00Z', by: 'Kit Example' } };
});
async function open(at: string, size = WIDE) {
  const context = await browser.newContext({ viewport: size, ...(size === WIDE ? {} : { hasTouch: true, isMobile: true }) }), page: Page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message)); await page.goto(`${site.url}${at}`); await page.locator('h1').first().waitFor();
  return { page, go: async (to: string) => { await page.evaluate(`location.hash = ${JSON.stringify(to)}`); }, row: (name: string) => page.locator('.wb-entries tbody tr').filter({ hasText: new RegExp(`^${name}`) }),
    /** The names in the order they stand in. */ names: (): Promise<string[]> => page.locator('.wb-entries tbody a').allTextContents().then((all: string[]) => all.map(t => t.split(' ')[0]!)),
    /** They stand in this order, now or in a moment. */
    are: async (...names: string[]) => { const now = () => page.locator('.wb-entries tbody a').allTextContents().then((all: string[]) => all.map(t => t.split(' ')[0]!).join()); for (let n = 0; n < 30 && await now() !== names.join(); n++) await page.waitForTimeout(50); assert.equal(await now(), names.join()); },
    close: async () => { assert.deepEqual(errors, []); assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".wb-body,.wb-about,.wb-sift")].every(e => e.scrollWidth <= e.clientWidth)'), true, 'nothing is wider than the screen'); await context.close(); } };
}
/** Holds what starts with this, until it is let go. */
const hold = (path: string) => { let tell = () => {}; site.held = { path, until: new Promise<void>(ok => { tell = ok; }) }; return () => { site.held = null; tell(); }; };

for (const size of SIZES) test(`at ${size.width}px, the list of a collection says what shows it and tells its entries apart`, async () => {
  const { page, row, names, close } = await open('#/exhibitions', size), about = page.getByRole('region', { name: 'About exhibitions' });
  await row('Paper weather').getByText('Not published yet').waitFor(); await row('Second-hand light').getByText('Changed').waitFor(); await row('Everything').getByText('Published', { exact: true }).waitFor(); await row('Paper weather').getByText(/^You, \d\d:\d\d$/).waitFor();
  assert.deepEqual(await names(), ['Everything', 'Paper', 'Second-hand']);
  for (const name of ['Template', 'Address', 'Entries', 'Fields']) await about.locator('dt', { hasText: new RegExp(`^${name}`) }).waitFor();
  await about.getByText('The site’s own, for exhibitions').waitFor(); await about.locator('.wb-tip', { hasText: /^No page seems to show Venue/ }).waitFor({ state: 'attached' }); await about.getByText('3, 1 not published, 1 changed').waitFor(); await about.getByText('Each exhibition has a page of its own.').waitFor();
  assert.match((await about.getByRole('link', { name: /^\/exhibitions\// }).getAttribute('href'))!, /^#\/draft\/exhibitions\//); assert.equal(await about.getByRole('link', { name: 'Settings of exhibitions' }).getAttribute('href'), '#/structure/exhibition');
  if (size === WIDE) { await row('Paper weather').getByText('Long hall').waitFor(); await row('Paper weather').getByText('6 Mar to 16 May 2027').waitFor(); }
  assert.deepEqual(await page.locator('.wb-table .wb-slot, .wb-table [data-long], .wb-table [data-col=last]').evaluateAll((all: any[]) => all.filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth).map(e => e.textContent)), [], 'nothing is cut off');
  await row('Paper weather').getByText('Iris Calloway').waitFor(); await page.locator('.wb-table img').first().waitFor(); await shot(page, 'exhibitions', size);
  // All of a row opens it, and its name is a link.
  await row('Paper weather').locator('[data-col=state]').click(); await page.getByRole('heading', { name: 'Paper weather', level: 1 }).waitFor(); await close();
});

for (const size of [WIDE, PHONE, SMALL]) test(`at ${size.width}px, nothing moves when the rest of a list is known`, async () => {
  site.content.entries[light]!.body.closes = '2020-01-01';
  for (const [path, seen] of [['/api/site', 'page of its own'], ['/api/release/compare', 'Not published yet'], ['/api/collections/exhibition/changes', 'You, ']] as const) {
    const tell = hold(path), { page, close } = await open('#/exhibitions', size); await page.locator('.wb-entries tbody tr').nth(2).waitFor(); await page.waitForTimeout(600);
    assert.equal(await page.locator('main').getByText(seen).count(), 0, `${path} is still out`);
    assert.deepEqual(await moved(page, async () => { tell(); await page.locator('main').getByText(seen).first().waitFor(); }), [], path); await close();
  }
});

for (const size of SIZES) test(`at ${size.width}px, with several stages nothing moves either, and each state is there in full`, async () => {
  site.stages = { production: { label: 'Production', published: {} } };
  for (const path of ['/api/release/destinations', '/api/release/compare']) {
    const tell = hold(path), { page, row, close } = await open('#/exhibitions', size); await page.waitForTimeout(700);
    assert.deepEqual(await moved(page, async () => { tell(); await row('Paper weather').getByText('Not on Test site yet').waitFor(); }), [], path);
    assert.deepEqual(await page.locator('.wb-table .wb-slot, .wb-table [data-long], .wb-table [data-col=last]').evaluateAll((all: any[]) => all.filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth).map(e => e.textContent)), [], 'nothing is cut off'); await shot(page, 'exhibitions-stages', size); await close();
  }
});

for (const size of SIZES) test(`at ${size.width}px, a collection that no page shows says so, and what to do`, async () => {
  const { page, go, row, close } = await open('#/in/portfolio', size), about = page.getByRole('region', { name: 'About portfolios' });
  await about.getByText(/^No page of the site shows portfolios\./).last().waitFor(); assert.equal(await about.getByText('None', { exact: true }).count(), 2); await row('Works on paper').getByText('Not in use').waitFor(); await shot(page, 'no-page', size);
  assert.deepEqual(await moved(page, async () => { await about.getByRole('button', { name: 'What to do' }).click(); await page.getByRole('dialog').getByText(/Add a field to Exhibitions that links to Portfolios/).waitFor(); }), []); await shot(page, 'no-page-what', size);
  assert.equal(await page.getByRole('dialog').getByRole('link', { name: 'Open settings of exhibitions' }).getAttribute('href'), '#/structure/exhibition'); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'What to do', 'the keyboard is where it was');
  // Its entry says why there is nothing to publish, where the button for it would be.
  await row('Works on paper').getByRole('link').click(); await page.getByRole('heading', { name: 'Works on paper', level: 1 }).waitFor(); await page.getByRole('button', { name: 'Publishing' }).click(); await page.getByRole('dialog', { name: 'No page shows portfolios' }).waitFor(); await shot(page, 'no-page-entry', size); await page.keyboard.press('Escape');
  await go('#/in/venue'); await row('Long hall').getByText('Paper weather').waitFor(); if (size === WIDE) await page.getByRole('columnheader', { name: 'Used in' }).waitFor(); await shot(page, 'venues', size); await go('#/in/venue/hall'); await page.getByRole('heading', { name: 'Long hall', level: 1 }).waitFor(); await page.getByRole('button', { name: 'Publishing' }).click(); await page.getByRole('dialog', { name: 'No page shows venues' }).getByText(/make the template show the field “Venue”/).waitFor(); await page.keyboard.press('Escape');
  await close();
  // The template has a place for an artist, so this time the venues are those.
  site.collections.find(c => c.main)!.fields.find(f => f.id === 'artist')!.target = 'venue'; site.content.entries[paper]!.body.artist = 'hall';
  const shown = await open('#/in/venue/hall', size); await shown.page.getByRole('button', { name: 'Publishing' }).click(); await shown.page.getByRole('dialog', { name: 'How a venue is published' }).getByText(/This venue is used in Paper weather\./).waitFor(); await shot(shown.page, 'venue-publishing', size); await shown.page.keyboard.press('Escape'); await shown.close();
});

test('two portfolio drafts at one address keep their own entry behind the wall', async () => {
  site.draws = [{ id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', path: '/work', fields: [] }];
  site.content.entries.glass!.body.portfolio_name = 'Works on paper';
  const context = await browser.newContext(), page = await context.newPage();
  page.setDefaultTimeout(6000);
  try {
    await recode(context, `
      export const pages = t.pages;
      export function render(r) {
        if (!r.entry) return t.render(r);
        return { html: '<!doctype html><h1>' + typeof document + ' ' + r.entry.id + '</h1>', occurrences: [] };
      }
    `);
    for (const id of ['works', 'glass', 'works']) {
      await page.goto(`${site.url}#/draft-of/${id}`);
      await page.frameLocator('iframe').getByRole('heading', { name: 'undefined ' + id }).waitFor();
    }
  } finally { await context.close(); }
});

for (const size of SIZES) test(`at ${size.width}px, a collection that the site’s code draws is worked on and published like the site’s own`, async () => {
  site.draws = [{ id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', path: '/work', fields: [{ id: 'client', label: 'Client', type: 'text' }] }]; site.published.glass = structuredClone(site.content.entries.glass!.body);
  const { page, go, row, close } = await open('#/in/portfolio', size), about = page.getByRole('region', { name: 'About portfolios' });
  await about.getByText('Each portfolio has a page of its own, at an address made from its name.').waitFor(); await about.getByText('The site’s own, for portfolios').waitFor(); assert.equal(await about.getByRole('link', { name: '/work/works-on-paper' }).getAttribute('href'), '#/draft/work/works-on-paper');
  await row('Works on paper').getByText('Not published yet').waitFor(); await row('Glass and rope').getByText('Published', { exact: true }).waitFor(); await shot(page, 'drawn', size);
  await row('Works on paper').getByRole('link').click(); await page.getByRole('heading', { name: 'Works on paper', level: 1 }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Publishing' }).count(), 0); assert.equal(await page.getByRole('link', { name: 'Review and publish' }).getAttribute('href'), '#/review/works'); await shot(page, 'drawn-entry', size);
  await go('#/structure'); await page.getByRole('link', { name: /^Portfolios/ }).getByText('Has pages').waitFor(); await go('#/structure/portfolio'); await page.getByText('/work/…', { exact: true }).waitFor(); await shot(page, 'drawn-settings', size);
  await page.getByRole('button', { name: 'Add a field' }).click(); await page.getByRole('dialog').getByText('Visitors see it if the site’s code asks for it, unless only owners get it. It asks for Client already. To add that, close this and choose Add it.').waitFor(); await page.keyboard.press('Escape');
  // Another with the same name gets the same address, and only one of them can have it.
  site.content.entries.glass!.body.portfolio_name = 'Works on paper'; await close();
  const twice = await open('#/in/portfolio', size); await twice.page.getByRole('button', { name: 'Works on paper needs attention' }).nth(1).waitFor(); await twice.go('#/home'); await twice.page.getByText('Another page has the address /work/works-on-paper too.').nth(1).waitFor(); await twice.go('#/pages'); await twice.page.getByText('Address used twice').nth(1).waitFor(); await shot(twice.page, 'drawn-twice', size); await twice.close();
});

for (const size of SIZES) test(`at ${size.width}px, what needs a look has a sign, a list of its own and a place on Home`, async () => {
  Object.assign(site.content.entries[light]!.body, { closes: '2020-01-01' }); site.content.entries[long]!.body.cover = { asset: Object.keys(site.pictures)[0]!, alt: '' };
  const { page, go, row, are, close } = await open('#/exhibitions', size), sign = row('Second-hand light').getByRole('button', { name: 'Second-hand light needs attention' }), of = page.getByRole('navigation', { name: 'Which exhibitions' });
  await sign.waitFor(); await sign.click(); await page.getByRole('tooltip').getByText(/^Closes is before Opens\./).waitFor(); assert.equal(await page.evaluate('location.hash'), '#/exhibitions', 'the sign doesn’t open the entry'); await shot(page, 'needs-a-look', size); await page.keyboard.press('Escape');
  await of.getByRole('link', { name: 'Needs a look 2' }).click(); await are('Everything', 'Second-hand'); assert.equal(await page.evaluate('location.hash'), '#/exhibitions/~attention');
  await of.getByRole('link', { name: 'To publish 3' }).click(); await are('Everything', 'Paper', 'Second-hand');
  await go('#/home'); await page.getByText('Closes is before Opens.').waitFor(); await page.getByText('Cover image has no description.').waitFor(); await page.getByText(/^No page of the site shows portfolios\.$/).waitFor(); await shot(page, 'home', size); await page.getByRole('link', { name: /^Portfolios No page/ }).click(); await page.getByRole('heading', { name: 'Portfolios', level: 1 }).waitFor();
  await close();
});

for (const size of SIZES) test(`at ${size.width}px, a list is put in order and searched, and keeps that while they are elsewhere`, async () => {
  const { page, go, names, close } = await open('#/exhibitions', size); await page.getByText(/^You, /).waitFor();
  if (size === WIDE) {
    const head = page.getByRole('columnheader', { name: 'Last change' }); await head.getByRole('button').click(); assert.deepEqual(await names(), ['Paper', 'Second-hand', 'Everything']); assert.equal(await head.getAttribute('aria-sort'), 'descending');
    await head.getByRole('button').press('Enter'); assert.deepEqual(await names(), ['Everything', 'Second-hand', 'Paper']);
  } else { await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Last change, oldest first' }); assert.deepEqual(await names(), ['Everything', 'Second-hand', 'Paper']); }
  const look = page.getByRole('searchbox', { name: 'Search exhibitions' }); await look.fill('iris'); assert.deepEqual(await names(), ['Paper'], 'by an artist'); await page.getByRole('status').getByText('1 found').waitFor({ state: 'attached' });
  await go(`#/exhibitions/${paper}`); await page.getByRole('heading', { name: 'Paper weather', level: 1 }).waitFor(); await go('#/exhibitions'); await page.locator('.wb-table').waitFor(); assert.equal(await look.inputValue(), 'iris');
  await look.fill('zebra'); await page.getByRole('heading', { name: 'No exhibitions have “zebra”.' }).waitFor(); await shot(page, 'not-found', size); await page.getByRole('button', { name: 'Clear the search' }).click(); assert.deepEqual(await names(), ['Everything', 'Second-hand', 'Paper']); assert.equal(await look.evaluate((e: Element) => e === document.activeElement), true);
  await close();
});

for (const size of SIZES) test(`at ${size.width}px, a list with nothing in it, one that can’t be read and a template that stops each say so`, async () => {
  for (const id of ['works', 'glass']) delete site.content.entries[id];
  const empty = await open('#/in/portfolio', size); await empty.page.getByRole('heading', { name: 'There are no portfolios yet.' }).waitFor(); await empty.page.getByRole('button', { name: 'What to do' }).waitFor(); await shot(empty.page, 'nothing-yet', size); await empty.close();
  site.says['GET /api/exhibitions'] = 500; const lost = await open('#/exhibitions', size); await lost.page.getByText('Can’t read what is here.').waitFor(); await shot(lost.page, 'cant-read', size); site.says = {}; await lost.page.getByRole('button', { name: 'Try again' }).click(); await lost.row('Paper weather').waitFor(); await lost.close();
  site.says['GET /api/site'] = 500; const half = await open('#/exhibitions', size); await half.page.getByText(/^Can’t read what is in the exhibitions\. Their names are here/).waitFor(); await half.row('Paper weather').waitFor(); await half.close(); site.says = {};
});

test('a list with nothing in it stays where it is when the stages are known', async () => {
  for (const id of ['works', 'glass']) delete site.content.entries[id];
  const tell = hold('/api/release/destinations'), { page, close } = await open('#/in/portfolio'); await page.getByRole('heading', { name: 'There are no portfolios yet.' }).waitFor();
  assert.deepEqual(await moved(page, async () => { tell(); await page.getByRole('link', { name: 'Releases' }).waitFor(); }), []); await close();
});

test('someone who can only read sees no warning, no settings and nothing about what they can’t open', async () => {
  site.owns = false; site.content.mayChange = []; Object.assign(site.content.entries[light]!.body, { closes: '2020-01-01', venue: 'attic' }); delete site.content.entries.hall; delete site.content.entries.shed;
  site.collections = site.collections.map(({ owner: _, ...c }) => ({ ...c, mayAdd: false }));
  const { page, go, row, close } = await open('#/exhibitions'); await row('Second-hand light').getByText('Not shown to you').waitFor();
  assert.equal(await page.getByRole('button', { name: /needs attention/ }).count(), 0); assert.equal(await page.getByRole('link', { name: /^Settings of/ }).count(), 0); assert.doesNotMatch(await page.locator('main').innerText(), /Long hall|attic/); await shot(page, 'reader');
  await go('#/in/portfolio'); await row('Works on paper').waitFor(); assert.equal(await page.getByRole('button', { name: 'What to do' }).count(), 0); assert.equal(await page.getByText('Not in use').count(), 0); await close();
});

test('a list of 1,000 is there quickly, and stays quick while someone searches it', async () => {
  for (let n = 0; n < 1000; n++) { site.content.entries[`x-${n}`] = { collection: 'exhibition', revision: 1, body: { ...site.content.entries[paper]!.body, title: `Exhibition ${String(n).padStart(4, '0')}` } }; site.published[`x-${n}`] = site.content.entries[`x-${n}`]!.body; }
  const begun = Date.now(), { page, names, close } = await open('#/exhibitions'); await page.getByText('1003, 1 not published, 1 changed').waitFor(); const there = Date.now() - begun;
  assert.equal(await page.locator('.wb-entries tbody tr').count(), 200);
  const typing = await page.evaluate(`(async () => { const box = document.querySelector('.wb-look-for'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; let worst = 0; for (const text of ['0', '09', '099', '0999', '099', '']) { const from = performance.now(); set.call(box, text); box.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(ok => requestAnimationFrame(() => setTimeout(ok))); worst = Math.max(worst, performance.now() - from); } return worst; })()`) as number;
  console.log(`# 1,003 entries: there after ${there} ms, a letter takes at most ${Math.round(typing)} ms`); assert.ok(there < 6000, `${there} ms`); assert.ok(typing < 500, `${typing} ms`);
  await page.getByRole('button', { name: 'Show 803 more' }).click(); assert.equal((await names()).length, 1003); assert.equal(await page.evaluate('document.activeElement === document.querySelectorAll(".wb-table tbody a")[200]'), true, 'the keyboard is at the first new one'); await shot(page, 'many'); await close();
});
