import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** The shared pieces of ../ui-guide.md on one page of invented words. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('parts-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Parts</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });
async function open(more: object = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...more }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('heading', { level: 1 }).waitFor();
  return { page, errors, button: (name: string) => page.getByRole('button', { name, exact: true }), on: () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute('aria-label') ?? e.textContent; }), did: (what: string) => page.locator('.wb-status').getByText(what, { exact: true }).waitFor(), close: () => context.close() };
}

test('a row’s other actions open from the keyboard, move by arrow, and give the keyboard back', async () => {
  const { page, button, on, did, errors, close } = await open();
  await button('More for Visit').focus(); await page.keyboard.press('Enter');
  assert.equal(await button('More for Visit').getAttribute('aria-expanded'), 'true'); assert.equal(await on(), 'Move up');
  await page.keyboard.press('ArrowDown'); assert.equal(await on(), 'Take off the site', 'what can’t be used now is passed over');
  await page.keyboard.press('ArrowDown'); assert.equal(await on(), 'Move up'); await page.keyboard.press('End'); assert.equal(await on(), 'Take off the site');
  await page.keyboard.press('Escape'); assert.equal(await on(), 'More for Visit'); assert.equal(await page.locator('.wb-pop').count(), 0);
  await page.keyboard.press('Enter'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await did('off'); assert.equal(await on(), 'More for Visit');
  await button('More for Visit').click(); await page.getByRole('heading', { level: 1 }).click(); assert.equal(await page.locator('.wb-pop').count(), 0, 'a press elsewhere closes it');
  await button('More for Visit').click(); await page.keyboard.press('End'); await page.keyboard.press('Tab'); await page.locator('.wb-pop').waitFor({ state: 'detached' }); // Moving on closes it too.
  await button('More for Visit').click(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Escape'); assert.equal(await page.locator('.wb-pop').count(), 0, 'Escape closes it from its own button');
  await button('More for Visit').click(); await page.evaluate("void dispatchEvent(new Event('blur'))"); await page.locator('.wb-pop').waitFor({ state: 'detached' }); // As when a press lands on the page being edited.
  assert.equal(new URL(page.url()).hash, '', 'and none of it opened the row'); assert.deepEqual(errors, []);
  await close();
});

test('a dialog holds the keyboard, closes by Escape and gives it back', async () => {
  const { page, button, on, did, close } = await open();
  await button('New page').click(); const dialog = page.getByRole('dialog', { name: 'New page' }); await dialog.waitFor(); await shot(page, 'parts-dialog');
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); assert.ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement!.closest('dialog')), 'Tab stays inside'); }
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); assert.equal(await on(), 'New page');
  await button('New page').click(); await page.getByLabel('Can’t be stopped now').check(); for (let i = 0; i < 3; i++) await page.keyboard.press('Escape'); assert.ok(await dialog.isVisible(), 'not while something can’t be stopped');
  await page.getByLabel('Can’t be stopped now').uncheck(); await page.getByLabel('Title').fill('Shop'); await page.keyboard.press('Enter'); await did('made'); assert.equal(await on(), 'New page');
  await close();
});

test('names, states and what needs attention are in words, and reach the control they are about', async () => {
  const { page, close } = await open();
  await page.getByRole('list', { name: 'Changed since publishing 1' }).getByRole('listitem').getByText('Changed', { exact: true }).waitFor();
  assert.equal(await page.getByRole('navigation', { name: 'Which pages' }).locator('[aria-current=page]').innerText(), 'All 3');
  assert.equal(await page.locator('.wb-dot:not([aria-hidden=true])').count(), 0, 'no dot speaks');
  const says = (control: any) => control.evaluate((e: Element) => e.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent).join(' '));
  assert.equal(await says(page.getByRole('combobox', { name: 'Who approves' })), 'With one person, approving and publishing are one step.');
  assert.equal(await says(page.getByRole('textbox', { name: 'Tickets' })), 'Not saved. A web address starts with https://');
  const alt = page.getByRole('textbox', { name: 'Description' });
  assert.equal(await says(alt), 'For people who can’t see it.');
  await alt.fill(''); assert.equal(await page.getByRole('button', { name: 'Description needs attention' }).count(), 0, 'not while they are in it');
  await alt.blur(); await page.getByRole('button', { name: 'Description needs attention' }).waitFor();
  assert.equal(await says(alt), 'Add a description for people who can’t see this picture. You can’t publish without it. For people who can’t see it.');
  await alt.fill('A'); assert.equal(await page.getByRole('button', { name: 'Description needs attention' }).count(), 0, 'gone as soon as it is right');
  await close();
});

test('what needs correcting has an outline of its own, which takes no room and goes when it is right', async () => {
  for (const more of [{}, { colorScheme: 'dark' }]) {
    const { page, close } = await open(more);
    const tickets = page.getByRole('textbox', { name: 'Tickets' }), opens = page.getByRole('textbox', { name: 'Opens' });
    const ring = (at: any) => at.evaluate((e: Element) => { const s = getComputedStyle(e), sign = e.closest('.wb-setting,.wb-cell')!.querySelector('.wb-sign'); return { drawn: s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) > 0, asSign: !!sign && s.outlineColor === getComputedStyle(sign).color, color: s.outlineColor }; });
    const wrong = await ring(tickets), odd = await ring(opens);
    assert.ok(wrong.drawn && wrong.asSign && odd.drawn && odd.asSign); assert.notEqual(wrong.color, odd.color, 'refused and only odd differ');
    assert.equal((await ring(page.getByRole('textbox', { name: 'Room' }))).drawn, false, 'help isn’t trouble');
    const sign = await page.getByRole('button', { name: 'Opens needs attention' }).boundingBox(), name = await page.locator('label[for=Opens]').boundingBox();
    assert.ok(Math.abs(sign.y + sign.height / 2 - name.y - name.height / 2) < 4 && sign.x - name.x - name.width < 12, 'the sign is right beside the name');
    await tickets.focus(); assert.equal((await ring(tickets)).asSign, false, 'the field in use looks like any other');
    assert.deepEqual(await moved(page, async () => { await tickets.fill('https://dune.example'); await tickets.blur(); }), []); assert.equal((await ring(tickets)).drawn, false);
    await tickets.fill('dune.example'); await tickets.blur(); assert.ok((await ring(tickets)).asSign); await shot(page, `parts-outline${'colorScheme' in more ? '-ink' : ''}`);
    await close();
  }
});

test('a caution’s words open for a pointer, the keyboard and a tap, and close again', async () => {
  const { page, button, on, close } = await open();
  const sign = button('Tickets wasn’t accepted'), tip = page.getByRole('tooltip').filter({ hasText: 'Not saved.' }), shown = () => tip.isVisible();
  await sign.scrollIntoViewIfNeeded(); assert.equal(await shown(), false);
  await sign.hover(); await tip.waitFor(); await shot(page, 'parts-tip'); await tip.hover(); assert.ok(await shown(), 'it can be pointed at');
  await page.keyboard.press('Escape'); await tip.waitFor({ state: 'hidden' }); // Without moving the pointer.
  await page.mouse.move(5, 5); await sign.hover(); await tip.waitFor(); await page.mouse.move(5, 5); await tip.waitFor({ state: 'hidden' });
  await page.getByRole('textbox', { name: 'Description' }).focus(); await page.keyboard.press('Tab'); assert.equal(await on(), 'Tickets wasn’t accepted'); assert.ok(await shown());
  await page.keyboard.press('Tab'); await tip.waitFor({ state: 'hidden' });
  await close();
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), there = phone.page.getByRole('tooltip').filter({ hasText: 'Not saved.' });
  const spot = phone.button('Tickets wasn’t accepted'); await spot.scrollIntoViewIfNeeded(); const box = await spot.boundingBox();
  await phone.page.touchscreen.tap(box.x + box.width / 2 + 18, box.y + box.height / 2); await there.waitFor(); // The room around it counts too.
  const at = await there.boundingBox(); assert.ok(at.x >= 0 && at.x + at.width <= 390); await shot(phone.page, 'parts-tip-phone');
  await phone.page.touchscreen.tap(20, box.y - 60); await there.waitFor({ state: 'hidden' });
  await phone.close();
});

test('the rest of what a field can do waits at the end of its row, next after the field, and says who changed it', async () => {
  const { page, button, on, did, close } = await open();
  const dots = button('More for Opens'), field = page.getByRole('textbox', { name: 'Opens' }), seen = () => dots.evaluate((e: Element) => getComputedStyle(e).opacity);
  await field.scrollIntoViewIfNeeded(); await page.mouse.move(5, 5); assert.equal(await seen(), '0');
  const [box, at] = [await field.boundingBox(), await dots.boundingBox()]; assert.ok(at.x >= box.x + box.width - 1 && Math.abs(at.y - box.y) < 8, 'beside it');
  assert.deepEqual(await moved(page, () => field.focus()), []); assert.equal(await seen(), '1');
  await page.keyboard.press('Tab'); assert.equal(await on(), 'More for Opens'); await page.keyboard.press('Enter');
  const menu = page.getByRole('group', { name: 'Opens' }); assert.equal(await menu.evaluate((e: Element) => document.getElementById(e.getAttribute('aria-describedby')!)!.textContent), 'Ana changed this last. Visitors have 9 May 2027.');
  await shot(page, 'parts-field-more'); await page.keyboard.press('Enter'); await did('undone');
  const words = await page.getByRole('textbox', { name: 'Words' }).boundingBox(), over = await button('More for Words').boundingBox(); assert.ok(over.y + over.height <= words.y + 1 && over.x + over.width <= words.x + words.width + 9, 'on the line of the name, for a long text');
  await close();
});

test('a row that is included says how much of it is, holds the fields that decide it, and opens only when asked', async () => {
  const { page, button, on, close } = await open(), row = page.getByRole('checkbox', { name: 'Include Salt paper' }), field = (name: string) => page.getByRole('table', { name: 'Changes in Salt paper' }).getByRole('checkbox', { name, exact: true });
  const mixed = () => row.evaluate((e: HTMLInputElement) => [e.checked, e.indeterminate]);
  await row.scrollIntoViewIfNeeded(); assert.deepEqual(await mixed(), [false, true]); assert.equal(await page.getByRole('table').count(), 0);
  await button('Show changes in Salt paper').focus(); await page.keyboard.press('Enter'); await page.getByRole('table', { name: 'Changes in Salt paper' }).waitFor(); assert.equal(await on(), 'Show changes in Salt paper'); await shot(page, 'parts-ticks');
  assert.deepEqual(await page.getByRole('columnheader').allInnerTexts(), ['Field', 'On the site', 'Yours', 'More']);
  // Some of it becomes all of it, and then none.
  assert.deepEqual(await moved(page, async () => { await row.click(); await button('Closes needs attention').waitFor(); }), [], 'a sign that comes has its place');
  assert.deepEqual([await mixed(), await field('Closes').isChecked()], [[true, false], true]);
  await row.click(); assert.deepEqual([await mixed(), await field('Description').isChecked()], [[false, false], false]);
  await field('Closes').check(); assert.deepEqual(await mixed(), [false, true]);
  assert.match(await row.evaluate((e: Element) => e.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent).join(' ')), /Closes is before Opens.*Two fields/);
  assert.equal(await button('Write it').locator('..').evaluate((e: Element) => getComputedStyle(e).overflow), 'visible', 'nothing cuts off its focus ring');
  // One that can’t be included can still be reached, and says why.
  const not = page.getByRole('checkbox', { name: 'Include Visit' }); await not.focus(); await page.keyboard.press('Space');
  assert.deepEqual(await not.evaluate((e: HTMLInputElement) => [e.checked, e.indeterminate]), [false, true], 'it looks as it did'); await page.waitForTimeout(200); assert.equal(await page.locator('.wb-status').getByText('ticked').count(), 0);
  assert.equal(await not.evaluate((e: Element) => document.getElementById(e.getAttribute('aria-describedby')!)!.textContent), 'Someone else is changing Visit.');
  await close();
});

for (const [name, more] of Object.entries({ 'on a computer': {}, 'on a narrow screen': { viewport: { width: 840, height: 700 } }, 'on a phone': { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } }))
  test(`nothing shifts ${name}: saving, a caution, a list being read, a tip, a menu, a notice and a dialog`, async () => {
    const { page, button, close } = await open(more);
    const still = async (what: string, act: () => Promise<unknown>) => assert.deepEqual(await moved(page, act), [], what);
    // First that this would see it.
    assert.notDeepEqual(await moved(page, () => page.evaluate("document.querySelector('.wb-filters').style.marginTop = '40px'")), [], 'a push of 40px is seen'); await page.evaluate("document.querySelector('.wb-filters').style.marginTop = ''"); await page.waitForTimeout(100);
    await still('the first word of state', async () => { await button('Save').click(); await page.locator('.wb-state', { hasText: 'Saving' }).waitFor(); });
    await still('the next one', () => button('Saving…').click());
    await still('a menu', async () => { await button('More for Visit').click(); await page.locator('.wb-pop').waitFor(); await page.keyboard.press('Escape'); });
    const alt = page.getByRole('textbox', { name: 'Description' }); await alt.scrollIntoViewIfNeeded(); await alt.focus();
    await still('a caution that comes and goes', async () => { await alt.fill(''); await alt.blur(); await button('Description needs attention').waitFor(); await alt.fill('A'); });
    await still('a tip', async () => { await button('Tickets wasn’t accepted').click(); await page.getByRole('tooltip').filter({ hasText: 'Not saved.' }).waitFor(); await page.keyboard.press('Escape'); });
    await still('a notice', async () => { await button('Leave').click(); await page.getByRole('alert').waitFor(); await button('Stay here').click(); });
    await still('something that worked', async () => { await button('Rename').click(); await page.getByRole('status').getByText('Visit is now called Come and see.').waitFor(); await button('Close').click(); await page.getByText('Come and see').waitFor({ state: 'detached' }); });
    await still('two values to choose from', async () => { await button('Two values').click(); await page.getByRole('group', { name: 'Two values for Title' }).waitFor(); await shot(page, `parts-choice-${name.replace(/\W+/g, '-')}`); assert.ok(await page.locator('.wb-notice').evaluate((e: Element) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })); await page.getByRole('button', { name: /Use yours/ }).click(); });
    await button('Read again').scrollIntoViewIfNeeded();
    await still('a list being read', async () => { await button('Read again').click(); await page.locator('.wb-waiting').waitFor(); await page.waitForTimeout(600); await shot(page, `parts-waiting-${name.replace(/\W+/g, '-')}`); await button('Read again').click(); await page.locator('.wb-waiting').waitFor({ state: 'detached' }); });
    await page.locator('.wb-body').evaluate((e: Element) => { e.scrollTop = 0; });
    await still('a dialog', async () => { await button('New page').click(); await page.getByRole('dialog').waitFor(); await button('Make the page').click(); await page.getByRole('alert').getByText('Give it a title first.').waitFor(); await page.keyboard.press('Escape'); });
    await close();
  });

for (const [name, more] of Object.entries({ 'at 390px': { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'at 320px': { viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true }, 'at 200% zoom': { viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 }, 'in Ink': { colorScheme: 'dark' } }))
  test(`everything fits, and can be hit, ${name}`, async () => {
    const { page, button, errors, close } = await open(more);
    const fits = async (what: string) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.wb-app *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.wb-skip') && (r.right > innerWidth + 1 || r.left < -1); }).map(e => `${e.className || e.tagName}`)), [], what);
    await fits('the screen'); await shot(page, `parts-${name.replace(/\W+/g, '-')}`);
    await button('Show changes in Salt paper').click(); await fits('the two values of each field'); const title = await page.locator('.wb-tickline label').first().boundingBox(); assert.ok(title.height < 40, 'its title has room');
    // Anywhere on the row ticks it, so that there is enough to hit.
    if (name.endsWith('px')) for (const what of ['Include Salt paper', 'Closes']) { const box = page.getByRole('checkbox', { name: what, exact: true }); await box.evaluate((e: Element) => e.scrollIntoView({ block: 'center' })); const was = await box.isChecked(), line = await box.locator('..').boundingBox(); assert.ok(line.height >= 43.5, what); await page.touchscreen.tap(line.x + line.width - 60, line.y + 4); assert.notEqual(await box.isChecked(), was, what); } await button('Show changes in Salt paper').scrollIntoViewIfNeeded(); await shot(page, `parts-ticks-${name.replace(/\W+/g, '-')}`);
    await page.locator('.wb-body').evaluate((e: Element) => { e.scrollTop = e.scrollHeight; }); await shot(page, `parts-${name.replace(/\W+/g, '-')}-below`); await page.locator('.wb-body').evaluate((e: Element) => { e.scrollTop = 0; });
    if (name.endsWith('px')) {
      const small = () => page.evaluate(() => [...document.querySelectorAll('.wb-row>a,.wb-act button,.wb-acts button,.wb-filters a,.wb-pop button,.wb-control select,.wb-control input,.wb-cell input,.wb-cell button:not(.wb-sign),.wb-menu')].filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.textContent));
      await button('More for Visit').click(); await page.locator('.wb-pop').waitFor(); await fits('the actions'); assert.deepEqual(await small(), []); await page.keyboard.press('Escape');
      const words = await page.locator('.wb-bar h1').boundingBox(), menu = await button('Menu').boundingBox(); assert.ok(words.x >= menu.x + menu.width, 'Menu covers no words');
    }
    await button('New page').click(); await page.getByRole('dialog').waitFor(); await fits('the dialog'); assert.deepEqual(errors, []);
    await close();
  });
