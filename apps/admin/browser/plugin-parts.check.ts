import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { brandFile } from '../src/brand/files.ts';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** The pieces that plugin screens are drawn from, on two invented plugins: ../plugin-parts.md. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('plugin-parts-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, 'http://here'), ext = /\.(js|css)$/.exec(pathname)?.[0], brand = brandFile(pathname);
    if (brand) return void res.writeHead(200, { 'content-type': brand.type }).end(brand.bytes);
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Pieces</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });
const F = '#/plugins/forms';
async function open(look = '', at = F, more: object = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${url}?look=${look}${at}`); await page.locator('h1').first().waitFor({ state: 'attached' });
  return { page, row: (name: string) => page.locator('.wb-records tbody tr').filter({ has: page.getByRole('link', { name, exact: true }) }).first(), button: (name: string) => page.getByRole('button', { name, exact: true }), on: () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute('aria-label') ?? e.textContent; }), hash: () => new URL(page.url()).hash,
    close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}

test('one that is opened lies over the list, the next is a press away, and closing goes back to its line', async () => {
  const { page, row, on, hash, close } = await open(), pane = page.locator('.wb-pane');
  assert.deepEqual(await moved(page, async () => { await row('Marta Linden').locator('td').nth(1).click(); await pane.waitFor(); }), [], 'the list stays as it was'); assert.equal(hash(), `${F}/all?open=s14`); assert.equal(await on(), 'Marta Linden');
  assert.equal(await row('Marta Linden').getAttribute('aria-current'), 'true'); assert.deepEqual(await pane.locator('dt').allTextContents(), ['Message', 'Which day?', 'Form', 'Received', 'Kept'], 'in the order of the form');
  await page.getByRole('link', { name: 'The one after' }).click(); await page.waitForFunction(() => location.hash.endsWith('s15')); await page.getByRole('heading', { name: 'No name', level: 2 }).waitFor(); assert.match(await pane.innerText(), /This form doesn’t ask for an address/);
  await page.getByRole('link', { name: 'The one before' }).click(); await page.getByRole('heading', { name: 'Marta Linden', level: 2 }).waitFor(); assert.equal(await page.getByRole('link', { name: 'The one before' }).count(), 0, 'it is the first');
  await page.getByRole('link', { name: 'The one after' }).click(); await page.getByRole('heading', { name: 'No name', level: 2 }).waitFor(); await page.goBack(); await pane.waitFor({ state: 'detached' }); assert.equal(hash(), '#/plugins/forms', 'one step back, however many were read'); await page.goForward(); await pane.waitFor(); await page.getByRole('link', { name: 'The one before' }).click(); await page.getByRole('heading', { name: 'Marta Linden', level: 2 }).waitFor();
  await page.keyboard.press('Escape'); await pane.waitFor({ state: 'detached' }); assert.equal(hash(), `${F}/all`); await page.waitForFunction(() => document.activeElement?.closest('tr')?.dataset.id === 's14');
  await page.keyboard.press('Enter'); await pane.waitFor(); await close();
});

test('one that was dealt with stays where it is until the list is opened again', async () => {
  const { page, row, button, close } = await open('', `${F}/all?open=s14`); await button('Mark handled').click();
  await page.getByRole('status').getByText('Marta Linden is handled.').waitFor(); assert.match(await row('Marta Linden').innerText(), /Handled/); await button('Open it again').waitFor();
  await page.getByRole('navigation', { name: 'Which submissions' }).getByRole('link', { name: /^Handled/ }).click(); await row('Marta Linden').waitFor();
  await page.getByRole('navigation', { name: 'Which submissions' }).getByRole('link', { name: /^New/ }).click(); await row('Marta Linden').waitFor({ state: 'detached' }); await close();
});

test('what can be done with several comes over the foot, is said aloud and moves nothing', async () => {
  const { page, button, close } = await open(), all = page.getByRole('checkbox', { name: 'Pick all 5' }), said = page.locator('.wb-picked-room [role=status]');
  assert.deepEqual(await moved(page, async () => { await page.getByRole('checkbox', { name: 'Pick Marta Linden, 14 min' }).check(); await page.locator('.wb-picked').waitFor(); }), []);
  assert.equal(await said.textContent(), '1 submission picked'); assert.equal(await all.evaluate((e: any) => e.indeterminate), true); await all.click(); assert.equal(await said.textContent(), '5 submissions picked'); assert.equal(await all.isChecked(), true); await shot(page, 'plugin-parts-picked');
  await button('Pick none').click(); assert.equal(await said.textContent(), ''); assert.equal(await page.locator('.wb-picked').count(), 0);
  await all.click(); await button('Spam').click(); await page.getByRole('status').getByText('5 submissions moved to spam.').waitFor(); assert.equal(await page.locator('.wb-records tbody tr').count(), 5, 'they stay in sight'); await close();
});

test('more than the server takes at once is said before it is tried', async () => {
  const { page, button, close } = await open('many'); await page.getByRole('checkbox', { name: 'Pick all 45' }).click(); await page.locator('.wb-picked').getByText('25 can be done at a time.').waitFor();
  assert.equal(await page.locator('.wb-picked').getByRole('button').count(), 1, 'only to pick none'); assert.equal(await page.locator('.wb-picked-room [role=status]').textContent(), '45 submissions picked. 25 can be done at a time');
  await button('Pick none').click(); const more = button('Show more'), wide = (await more.boundingBox()).width; await more.click(); assert.equal(await page.locator('.wb-after .wb-button').getAttribute('aria-disabled'), 'true'); assert.equal((await page.locator('.wb-after .wb-button').boundingBox()).width, wide); await close();
});

test('someone who may only read is offered nothing that they can’t do', async () => {
  const { page, close } = await open('reader', `${F}/all?open=s14`); await page.locator('.wb-pane').waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0); assert.equal(await page.locator('.wb-pane-act').getByRole('button').count(), 0); assert.equal(await page.getByRole('textbox', { name: /Note/ }).count(), 0); assert.equal(await page.getByRole('link', { name: 'Settings', exact: true }).count(), 1, 'only the admin’s own'); assert.equal(await page.getByRole('button', { name: /Export/ }).count(), 0);
  await close();
  const some = await open('partial'); assert.deepEqual([...new Set(await some.page.locator('.wb-from a').allTextContents())], ['Name not shown'], 'which isn’t the same as no name'); await some.close();
});

test('a list with nothing to show says why, and what to do', async () => {
  for (const [look, title, does] of [['failed', 'Can’t read the submissions.', 'Try again'], ['forbidden', 'You can’t see the submissions', null], ['notfound', 'No submission here has “zebra”.', 'Clear the search'], ['empty', 'There are no submissions yet', null]] as const) {
    const { page, button, close } = await open(look); await page.getByRole('heading', { name: title, exact: true }).waitFor(); if (does) assert.equal(await button(does).count(), 1); else assert.equal(await page.locator('.wb-empty').getByRole('button').count(), 0); await close();
  }
  const tab = await open('', `${F}/one/question?tab=spam`); await tab.page.getByRole('heading', { name: 'Nothing is spam here.' }).waitFor(); await tab.page.getByRole('link', { name: 'See what was handled' }).waitFor(); await tab.close();
  const old = await open('changed'); await old.page.getByRole('alert').getByText('This list has changed since.').waitFor(); assert.equal(await old.page.locator('.wb-records tbody tr').count(), 5, 'the list stays'); await old.button('Show it as it is now').waitFor(); await old.close();
});

test('settings that follow all can be read, and having one’s own moves nothing', async () => {
  const { page, close } = await open('', `${F}/one/contact/settings`, { viewport: { width: 1280, height: 1600 } }), group = page.getByRole('region', { name: 'Who is told' }), own = group.getByRole('button', { name: 'Its own' }), kit = group.getByRole('switch', { name: 'Kit Example' });
  assert.equal(await group.getByRole('group', { name: 'Who is told: whose' }).getByRole('button', { pressed: true }).textContent(), 'As every form'); assert.equal(await kit.getAttribute('aria-checked'), 'true'); assert.equal(await kit.isDisabled(), true, 'it is only to be read');
  assert.deepEqual(await moved(page, async () => { await own.click(); await page.waitForFunction(() => !(document.querySelectorAll('.wb-follows')[2] as HTMLFieldSetElement).disabled); }), []); await shot(page, 'plugin-parts-own');
  assert.deepEqual(await moved(page, async () => { await kit.click(); }), [], 'On and Off have the same room'); await close();
});

test('a switch says what it is about and what it is now, and turns by keyboard', async () => {
  const { page, close } = await open('', `${F}/one/contact/settings`), takes = page.getByRole('switch', { name: 'Takes submissions' });
  assert.equal(await takes.getAttribute('aria-checked'), 'true'); assert.match(await takes.innerText(), /Accepting/); await takes.focus(); await page.keyboard.press('Space'); assert.equal(await takes.getAttribute('aria-checked'), 'false'); await page.getByRole('status').getByText('Saved').waitFor(); await close();
});

test('nothing in them knows about forms: another plugin has the same', async () => {
  const { page, close } = await open('', '#/plugins/bookings'); await page.getByRole('heading', { name: 'All bookings', level: 1 }).waitFor(); assert.doesNotMatch(await page.locator('main').innerText(), /form|submission/i);
  await page.goto(`${url}#/plugins/bookings/one/studio/settings`); await page.getByRole('switch', { name: 'Takes bookings' }).waitFor(); assert.doesNotMatch(await page.locator('main').innerText(), /form|submission/i); await close();
});

const phone = { hasTouch: true, isMobile: true };
for (const [name, more] of [['390px', { viewport: { width: 390, height: 844 }, ...phone }], ['320px', { viewport: { width: 320, height: 640 }, ...phone }], ['200% zoom', { viewport: { width: 640, height: 400 } }], ['a narrow window in Ink', { viewport: { width: 900, height: 700 }, colorScheme: 'dark' }]] as const)
  test(`everything fits at ${name}`, async () => {
    for (const [look, at] of [['', F], ['long', `${F}/all?open=s99`], ['picked', F], ['', `${F}/settings`], ['', `${F}/one/hall/settings`], ['single', F], ['', '#/settings/email'], ['key', '#/settings/email']] as const) {
      const { page, close } = await open(look, at, more); await page.waitForTimeout(100);
      const wide = await page.evaluate(() => [...document.querySelectorAll('html,main,.wb-body,.wb-pane-in,.wb-card,.wb-dialog,.wb-picked')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.className || e.tagName} ${e.scrollWidth}>${e.clientWidth}`)); assert.deepEqual(wide, [], `${look} ${at}`);
      if (name === '390px') { const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main :is(button,select,a.wb-button,a.wb-thing,.wb-second a,.wb-records label)')].filter(e => e.checkVisibility() && !e.closest('.wb-picked') && (() => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 43.5 && !e.matches('.wb-sign,.wb-segment button'); })()).map(e => `${e.className} ${e.textContent!.slice(0, 20)} ${e.getBoundingClientRect().height}`)); assert.deepEqual(small, [], `large enough for a finger: ${look} ${at}`); }
      await close();
    }
  });
