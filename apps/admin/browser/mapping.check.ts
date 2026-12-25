import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pages } from '../example/site.ts';
import { example, more, open as openExample, shot, visit } from './open.ts';

/** A rendered date range leads to Opens and Closes by field ID, however the template prints it and however it is chosen. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('mapping-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Mapping</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

async function open(template = 'original', size: object = { viewport: { width: 1440, height: 900 } }) {
  const context = await browser.newContext(size), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${url}?template=${template}`);
  await page.getByRole('heading', { name: 'Tides', level: 1 }).waitFor();
  const frame = page.frameLocator('iframe'), dates = frame.locator('.when');
  return {
    page, frame, dates, errors, close: () => context.close(),
    change: (to: string) => page.evaluate((to: string) => (window as any).change(to), to),
    in: (id: string) => page.waitForFunction((id: string) => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === id, id),
    end: (id: string) => dates.locator(`[data-wb-part=${id}]`),
    field: (name: string) => page.getByRole('textbox', { name, exact: true }),
    reads: async (text: RegExp) => { await dates.getByText(/2027/).first().waitFor(); assert.match(await dates.innerText(), text); },
  };
}
/** Tab from the page’s first area to the element that has focus once `count` more presses are done. */
const walk = async (page: any, frame: any, count: number) => {
  const seen: string[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    seen.push(await frame.locator('html').evaluate((h: Element) => { const e = h.ownerDocument.activeElement as HTMLElement; return e.dataset.wbPart ?? e.dataset.wbOccurrence?.split(':')[0] ?? e.tagName; }));
  }
  return seen;
};

test('a range stays tied to Opens and Closes when its template prints them the other way round', async () => {
  const { page, frame, dates, reads, change, in: into, end, field, errors, close } = await open();
  await reads(/^5 February – 4 April 2027$/);
  await end('closes').click(); await into('closes');
  await change('reversed'); await frame.getByText(/^4 April 2027$/).waitFor(); await page.waitForFunction(() => document.querySelector('[data-template=reversed]'));
  await dates.locator('time').first().getByText('4 April 2027').waitFor();
  assert.equal(await end('closes').getAttribute('data-wb-on'), '', 'what was chosen is still marked, in its new place');
  assert.equal(await end('opens').getAttribute('data-wb-on'), null);
  await dates.locator('time').first().click(); await into('closes');
  await field('Closes').fill('11 apr 2027'); await page.keyboard.press('Enter');
  await dates.locator('time').first().getByText('11 April 2027').waitFor();
  await dates.locator('time').last().click(); await into('opens');
  await field('Opens').fill('12 feb 2027'); await page.keyboard.press('Enter');
  await dates.locator('time').last().getByText('12 February').waitFor(); await page.waitForTimeout(800);
  const { opens, closes } = await page.evaluate(() => (window as any).drafts.current('tides').body);
  assert.deepEqual([opens, closes], ['2027-02-12', '2027-04-11']);
  assert.deepEqual(errors, []);
  await close();
});

test('each end of a range can be chosen by keyboard, in the order the page prints them', async () => {
  const { page, frame, end, change, in: into, close } = await open('reversed');
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Hide fields' }).click();
  await frame.locator('.by').focus();
  assert.deepEqual(await walk(page, frame, 3), ['closes', 'opens', 'summary']);
  assert.equal(await end('closes').getAttribute('aria-description'), 'Press Enter to edit Closes');
  await end('closes').focus(); await shot(page, 'range-keyboard'); await page.keyboard.press('Enter'); await into('closes');
  await page.keyboard.press('Escape'); await frame.locator('[data-wb-part=closes]:focus').waitFor();
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await into('opens');
  await page.keyboard.press('Escape'); await frame.locator('[data-wb-part=opens]:focus').waitFor();
  await change('original'); await frame.locator('.when time').first().getByText('5 February').waitFor();
  await frame.locator('[data-wb-part=opens]:focus').waitFor(); // Focus follows the field, not the place.
  await close();
});

test('an area of another record is not offered, and a part that isn’t in its area’s list leads nowhere of its own', async () => {
  const { page, frame, in: into, change, close } = await open();
  await page.getByLabel('Page to show').selectOption('/exhibitions'); await frame.getByRole('heading', { name: 'Banks' }).waitFor();
  const banks = frame.locator('li', { hasText: 'Banks' });
  assert.equal(await banks.locator('[tabindex], [aria-description]').count(), 0);
  await banks.getByText('14 March 2027').click(); await page.waitForTimeout(200);
  assert.equal(await page.locator('.wb-cell[data-current]').count(), 0, 'and pressing it chooses nothing'); await page.getByText('This part belongs to something that you can’t change here.', { exact: false }).waitFor();
  assert.equal(await frame.locator('li', { hasText: 'Tides' }).locator('time[tabindex]').count(), 2);
  await page.getByLabel('Page to show').selectOption('/exhibitions/tides'); await change('mistaken');
  await frame.locator('.when').getByText('4 April 2027').click(); await into('opens');
  assert.equal(await page.locator('[data-field=summary][data-current]').count(), 0);
  assert.equal(await frame.locator('[data-wb-part=summary]').count(), 0);
  await close();
});

test('keyboard focus on the page stays with its area when something above it goes', async () => {
  const { page, frame, end, close } = await open();
  await end('closes').focus();
  await page.evaluate(async () => {
    const { drafts, look } = window as any, now = drafts.current('tides');
    await drafts.as('Kit').save({ draftId: 'tides', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, cover: null } });
    await look();
  });
  await frame.locator('img').waitFor({ state: 'detached' });
  await frame.locator('[data-wb-part=closes]:focus').waitFor();
  await close();
});

for (const template of ['reversed', 'original']) test(`on a phone, either end of a range (${template}) brings up both dates at the one chosen`, async () => {
  const { page, frame, end, in: into, field, close } = await open(template, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const [id, name] of [['closes', 'Closes'], ['opens', 'Opens']] as const) {
    assert.equal(await field(name).isVisible(), false);
    await end(id).tap(); await into(id);
    assert.deepEqual(await Promise.all(['Opens', 'Closes', 'Title'].map(n => field(n).isVisible())), [true, true, false]);
    await shot(page, `range-phone-${template}-${id}`);
    await page.getByRole('button', { name: 'Done' }).click(); await field(name).waitFor({ state: 'hidden' });
    await frame.locator(`[data-wb-part=${id}]:focus`).waitFor();
  }
  await close();
});

test('on a phone, entering one of all the fields keeps the others there', async () => {
  const { page, end, in: into, field, close } = await open('original', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const show = page.getByRole('button', { name: /Show fields/ }), seen = () => Promise.all(['Title', 'Opens', 'Closes'].map(n => field(n).isVisible()));
  await show.tap(); await field('Opens').tap(); await into('opens'); await page.waitForTimeout(100);
  assert.deepEqual(await seen(), [true, true, true]);
  await page.getByRole('button', { name: 'Done' }).tap();
  await end('closes').tap(); await into('closes');
  assert.deepEqual(await seen(), [false, true, true], 'an area chosen on the page still brings only its own fields');
  await page.getByRole('button', { name: 'Done' }).tap(); await show.tap();
  assert.deepEqual(await seen(), [true, true, true], 'and Show fields brings them all back');
  await close();
});

for (const key of ['Enter', 'Escape']) test(`${key} in one date never pulls the keyboard back from the other`, async () => {
  const { page, field, close } = await open();
  await field('Opens').fill('12 feb 2027');
  // Both in one frame, as a quick hand or a busy computer does it.
  await page.evaluate(async (key: string) => {
    document.querySelector('[data-field=opens] [data-focus]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await Promise.resolve(); // React draws the change before the next key, as it does for real ones.
    document.querySelector<HTMLElement>('[data-field=closes] [data-focus]')!.focus();
    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  }, key);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field')), 'closes');
  await page.keyboard.type('11 apr 2027'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).drafts.current('tides').body.closes === '2027-04-11');
  assert.equal(await page.evaluate(() => (window as any).drafts.current('tides').body.opens), key === 'Enter' ? '2027-02-12' : '2027-02-05');
  await close();
});

for (const width of [1440, 390]) test(`at ${width}px both dates can still be corrected when the page offers nothing, fails, or isn’t there`, async () => {
  for (const template of ['unmarked', 'broken', 'none']) {
    const { page, frame, field, close } = await open(template, { viewport: { width, height: 844 } });
    if (template === 'unmarked') { await frame.getByRole('heading', { name: 'Tides' }).waitFor(); await page.getByText('Nothing on this page can be chosen. Use the fields instead.').waitFor(); }
    if (template === 'broken') await page.getByText(/The preview couldn’t be drawn/).waitFor();
    await shot(page, `range-${template}-${width}`);
    const show = page.getByRole('button', { name: /Show fields/ });
    if (!await field('Opens').isVisible()) { await show.focus(); await page.keyboard.press('Enter'); }
    for (const [name, typed] of [['Opens', '12 feb 2027'], ['Closes', '11 apr 2027']] as const) { await field(name).focus(); await page.keyboard.type(typed); await page.keyboard.press('Enter'); }
    await page.waitForTimeout(800);
    const { opens, closes } = await page.evaluate(() => (window as any).drafts.current('tides').body);
    assert.deepEqual([opens, closes], ['2027-02-12', '2027-04-11'], template);
    await close();
  }
});

test('what the editor says about a page follows what is marked on it, not what was listed for it', async () => {
  const { page, frame, end, in: into, change, close } = await open();
  const nothing = page.getByText('Nothing on this page can be chosen. Use the fields instead.'), notHere = page.getByText(/This page doesn’t show/);
  await end('opens').click(); await into('opens');
  assert.deepEqual([await nothing.count(), await notHere.count()], [0, 0]);
  await change('unprinted'); await nothing.waitFor(); assert.equal(await notHere.count(), 0);
  await page.getByRole('button', { name: 'Browse' }).click(); await nothing.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); await nothing.waitFor();
  await change('undated'); await notHere.waitFor(); assert.equal(await nothing.count(), 0);
  await frame.locator('[data-wb-occurrence]').first().waitFor();
  await change('original'); await notHere.waitFor({ state: 'detached' }); assert.equal(await nothing.count(), 0);
  await close();
});

test('nothing the test site serves carries the mapping', async () => {
  const { close } = await openExample(); // Resets the example, so its site serves its first release.
  for (const { path } of pages) {
    const html = await visit(path);
    assert.match(html, /<h1/, path);
    assert.doesNotMatch(html, /data-wb|<script|occurrence|tabindex|aria-description|\b(card-)?(dates|cover|title|artist|summary):/i, path);
    assert.doesNotMatch(html, /\b(opens|closes)\b/, `${path} names no field ID`);
  }
  assert.ok((await example('example/edits', { draftId: 'tides' })).length, 'while the draft it comes from has them');
  await close();
});
