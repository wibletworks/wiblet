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

/** A plugin’s own menu beside its screens, on a page of invented words. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('plugin-menu-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, 'http://here'), ext = /\.(js|css)$/.exec(pathname)?.[0], brand = brandFile(pathname);
    if (brand) return void res.writeHead(200, { 'content-type': brand.type }).end(brand.bytes);
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Menu</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });
async function open(at = '', more: object = {}, answered = true) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url + at); await page.locator('.wb-bar').waitFor(); const reply = (x?: unknown) => page.evaluate((x: unknown) => (window as any).reply(x), x);
  if (answered) await reply();
  const menu = page.getByRole('navigation', { name: 'Rooms', exact: true });
  return { page, menu, reply, link: (name: string) => menu.getByRole('link', { name, exact: true }), title: (name: string) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor(), on: () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute('aria-label') ?? e.textContent; }), hash: () => new URL(page.url()).hash, close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}
const texts = (l: any) => l.allTextContents();

test('the menu has what the server says, each thing has an address, and Back goes back', async () => {
  const { page, menu, link, title, hash, close } = await open(); await title('All bookings'); await shot(page, 'plugin-menu');
  assert.deepEqual(await texts(menu.locator('li')), ['All bookings5', 'Kiln', 'Long hallClosed', 'Print studio999+', 'Tasting table with a very long name999+', 'Settings'], 'nothing beside what has none');
  assert.equal(await menu.locator('[aria-current=page]').textContent(), 'All bookings5');
  await link('Print studio 999+').click(); await title('Print studio'); assert.equal(hash(), '#/plugins/rooms/one/t2'); assert.equal(await menu.locator('[aria-current=page]').textContent(), 'Print studio999+');
  await link('Settings').click(); await title('Settings'); assert.equal(hash(), '#/plugins/rooms/settings'); assert.deepEqual(await texts(menu.locator('[aria-current=page]')), ['Settings']);
  await page.goBack(); await title('Print studio'); await page.goBack(); await title('All bookings');
  await page.goto(`${page.url().split('#')[0]}#/plugins/rooms/one/t0/settings`); await title('Settings'); assert.deepEqual(await texts(menu.locator('[aria-current=page]')), ['Kiln'], 'in the settings of one, that one is where someone is');
  await close();
});

test('nothing moves on the way to another page, and the numbers may change', async () => {
  const { page, reply, link, title, close } = await open(); await title('All bookings'); await page.mouse.move(900, 500);
  assert.deepEqual(await moved(page, async () => { await page.evaluate(() => { location.hash = '#/plugins/rooms/one/t2'; }); await title('Print studio'); await reply(); }), []);
  assert.deepEqual(await moved(page, async () => { await link('Settings').focus(); await page.keyboard.press('Enter'); await title('Settings'); }), []);
  await close();
});

test('another stage has nothing of this one while it is read, and the keyboard stays on the choice', async () => {
  const { page, menu, reply, title, hash, close } = await open('#/plugins/rooms/one/t2'), pick = menu.getByRole('combobox', { name: 'Stage' }); await title('Print studio');
  assert.deepEqual(await texts(pick.locator('option')), ['Production', 'Test', 'Development']);
  await pick.focus(); await pick.selectOption('test'); assert.equal(hash(), '#/plugins/rooms/one/t2?stage=test');
  assert.equal(await menu.locator('li').count(), 0, 'no name and no number is left'); assert.doesNotMatch(await page.locator('main').innerText(), /Print studio|999/); assert.equal(await pick.evaluate((e: Element) => e === document.activeElement), true);
  await reply(); await title('Print studio'); assert.equal(await menu.locator('li span').allTextContents().then((t: string[]) => t.join()), '5', 'what has none there has no number'); assert.equal(await pick.evaluate((e: Element) => e === document.activeElement), true);
  await menu.getByRole('link', { name: 'All bookings 5' }).click(); assert.equal(hash(), '#/plugins/rooms/all?stage=test', 'the stage stays'); await title('All bookings');
  await pick.selectOption('production'); assert.equal(hash(), '#/plugins/rooms/all');
  await close();
});

test('nothing for this person, no answer and a wrong one look the same, and say what to do', async () => {
  const { page, menu, reply, title, close } = await open('#/plugins/rooms/one/nobody'), nothing = page.getByRole('heading', { name: 'There is nothing here for you' }); await nothing.waitFor(); await shot(page, 'plugin-menu-gone');
  assert.equal(await menu.locator('li').count(), 6, 'the menu is still there'); assert.equal(await menu.locator('[aria-current]').count(), 0);
  assert.equal(await page.locator('.wb-empty').getByRole('button').count(), 0, 'one thing to do'); assert.equal(await page.locator('.wb-empty img').count(), 0, 'and no drawing, as it may be about a right');
  await page.getByRole('link', { name: 'Go to the start' }).click(); await title('All bookings');
  for (const x of [{ v: 1, status: 'unavailable' }, null, { v: 1, status: 'ok', plugin: 'rooms' }]) { await reply(x); await nothing.waitFor(); assert.equal(await menu.count(), 0); assert.equal(await page.locator('.wb-empty a').count(), 0); }
  await page.getByRole('button', { name: 'Try again' }).click(); await nothing.waitFor({ state: 'detached' }); await reply(); await title('All bookings');
  await close();
});

test('an address on another stage that leads nowhere stays on that stage', async () => {
  const { page, reply, title, hash, close } = await open('#/plugins/rooms/one/t2?stage=dev'), nothing = page.getByRole('heading', { name: 'There is nothing here for you' }); await nothing.waitFor(); assert.equal(hash(), '#/plugins/rooms/one/t2?stage=dev', 'nobody chose that stage, so nothing is put in its place');
  await page.getByText('This is Development.').waitFor(); await page.getByRole('link', { name: 'Go to the start' }).click(); await reply(); await title('Kiln'); assert.equal(hash(), '#/plugins/rooms?stage=dev');
  await reply({ v: 1, status: 'unavailable' }); await nothing.waitFor(); await page.getByText('This is Development.').waitFor(); assert.equal(await page.locator('.wb-empty a').count(), 0); assert.equal(hash(), '#/plugins/rooms?stage=dev'); await close();
});

test('who chooses another stage gets the first page there when this one isn’t on it, and Back passes the one that isn’t', async () => {
  const { page, reply, title, hash, close } = await open('#/plugins/rooms/one/t2'), stage = page.getByRole('combobox', { name: 'Stage' }); await title('Print studio');
  await stage.selectOption('dev'); assert.equal(hash(), '#/plugins/rooms/one/t2?stage=dev'); await reply('fail'); await page.getByRole('button', { name: 'Try again' }).click(); await reply(); await title('Kiln'); assert.equal(hash(), '#/plugins/rooms?stage=dev'); assert.equal(await page.getByRole('heading', { name: 'There is nothing here for you' }).count(), 0);
  await page.goBack(); await reply(); await title('Print studio'); assert.equal(hash(), '#/plugins/rooms/one/t2');
  await stage.focus(); await stage.selectOption('dev'); await reply(); await title('Kiln'); assert.equal(await stage.evaluate((e: Element) => e === document.activeElement), true, 'the choice has the keyboard, though there is no menu here'); await page.goBack(); await reply(); await title('Print studio');
  // Whoever turned back before there was an answer didn’t choose it any more, so the same address is only an address then.
  await stage.selectOption('dev'); await page.goBack(); await reply(); await title('Print studio'); await page.evaluate(() => { location.hash = '#/plugins/rooms/one/t2?stage=dev'; }); await reply(); await page.getByRole('heading', { name: 'There is nothing here for you' }).waitFor(); assert.equal(hash(), '#/plugins/rooms/one/t2?stage=dev');
  await page.evaluate(() => { location.hash = '#/plugins/rooms/one/t2'; }); await reply(); await title('Print studio');
  await page.evaluate(() => { location.hash = '#/plugins/rooms/all?tab=coming'; }); await title('All bookings'); await stage.selectOption('test');
  await reply(await page.evaluate(() => { const a = (window as any).answer('test'); a.groups[0].items[0].tabs = ['ask']; a.groups[0].items[0].tabDetails.pop(); return a; })); await title('All bookings'); assert.equal(hash(), '#/plugins/rooms/all?stage=test', 'the page stays, without the tab that isn’t there'); await close();
});

test('nothing that was typed or read stays when the right ends, or for the next person', async () => {
  const { page, menu, reply, close } = await open('?things=20'), find = menu.getByRole('searchbox', { name: 'Find in Each room' }), rows = menu.locator('section').nth(1).locator('li');
  await find.fill('kiln'); assert.equal(await rows.count(), 1); await reply(); assert.equal(await find.inputValue(), 'kiln', 'the same menu, read again');
  await reply({ v: 1, status: 'unavailable' }); await menu.waitFor({ state: 'detached' }); await reply(); assert.equal(await find.inputValue(), ''); assert.equal(await rows.count(), 20);
  await find.fill('kiln'); await page.evaluate(() => (window as any).who('jo 2')); await menu.waitFor({ state: 'detached' }); assert.doesNotMatch(await page.locator('main').innerText(), /Kiln|Production/, 'not a name, nor a stage, that was read for whoever was here before'); await reply(); assert.equal(await find.inputValue(), ''); assert.equal(await rows.count(), 20);
  await find.fill('kiln'); await menu.getByRole('combobox').selectOption('test'); await page.evaluate(() => (window as any).who('kit 1')); await menu.waitFor({ state: 'detached' });
  // What was asked for the one before, or on the stage before, is for nobody now, however late it comes.
  await page.evaluate(async () => { const w = window as any; for (const old of w.waiting.slice(0, -1)) old.ok(w.answer(old.what.stage)); await new Promise(r => setTimeout(r, 50)); }); assert.equal(await menu.count(), 0); await reply(); assert.equal(await menu.getByRole('combobox').inputValue(), 'test'); assert.equal(await rows.count(), 20); await close();
});

test('no answer keeps the names and lets the numbers go, and a no takes all, with what was said about it', async () => {
  const { page, menu, reply, link, title, close } = await open('?said'); await title('All bookings'); await page.getByText('Ines Vold is confirmed.').waitFor(); assert.equal(await menu.locator('li span').count(), 3);
  assert.deepEqual(await moved(page, async () => { await reply('fail'); }), []); assert.equal(await menu.locator('li').count(), 6); assert.equal(await menu.locator('li span').count(), 0, 'a number from before would be a guess'); await reply(); await link('Print studio 999+').waitFor();
  await reply({ v: 1, status: 'unavailable' }); await page.getByRole('heading', { name: 'There is nothing here for you' }).waitFor(); assert.equal(await page.getByText('Ines Vold').count(), 0); await close();
  // A page that no menu has stays too, with what was typed on it, and one that never came can be asked for once more.
  const day = await open('?said#/plugins/rooms/day/t2'), open_ = (x?: unknown) => day.page.evaluate((x: unknown) => (window as any).reply(x, 'open'), x); await open_(); await day.title('Day'); await day.page.getByRole('textbox', { name: 'Note' }).fill('Bring clay');
  await day.reply(); await day.reply('fail'); await open_('fail'); await day.title('Day'); assert.equal(await day.page.getByRole('textbox', { name: 'Note' }).inputValue(), 'Bring clay'); await day.page.getByText('Ines Vold is confirmed.').waitFor();
  await day.reply({ v: 1, status: 'unavailable' }); await day.page.getByRole('heading', { name: 'There is nothing here for you' }).waitFor(); await day.reply(); await day.page.getByText('Reading Rooms…').waitFor({ state: 'attached' }); assert.equal(await day.page.getByRole('heading', { name: 'Day', level: 1 }).count(), 0, 'nor is it there again before it is answered for');
  await open_('fail'); await day.page.getByRole('button', { name: 'Try again' }).click(); await day.reply(); await open_(); await day.title('Day'); await day.close();
  // A no that is late still counts after a newer failure. Both were asked for the same menu.
  const late = await open(); await late.title('All bookings'); await late.page.evaluate(async () => { const w = window as any; w.waiting.length = 0; for (let n = 0; n < 2; n++) { w.again(); while (w.waiting.length <= n) await new Promise(r => setTimeout(r, 5)); } const [old, now] = w.waiting; now.no(); await new Promise(r => setTimeout(r, 30)); old.ok({ v: 1, status: 'unavailable' }); });
  await late.page.getByRole('heading', { name: 'There is nothing here for you' }).waitFor(); await late.close();
  // A no and a good answer right after it: the page that no menu has is asked for once more, and doesn’t wait for ever.
  const both = await open('#/plugins/rooms/day/t2'); await both.page.evaluate(() => (window as any).reply(undefined, 'open')); await both.title('Day'); await both.page.evaluate(async () => { const w = window as any; w.waiting.length = 0; for (let n = 0; n < 2; n++) { w.again(); while (w.waiting.filter((o: any) => o.what.action === 'menu').length <= n) await new Promise(r => setTimeout(r, 5)); } const [old, now] = w.waiting.filter((o: any) => o.what.action === 'menu'); w.waiting.length = 0; old.ok({ v: 1, status: 'unavailable' }); now.ok(w.answer()); });
  await both.page.evaluate(() => (window as any).reply(undefined, 'open')); await both.title('Day'); await both.close();
  const never = await open('', {}, false); await never.reply('fail'); await never.page.getByRole('button', { name: 'Try again' }).click(); await never.reply(); await never.title('All bookings'); await never.close();
});

test('with many there is a field to find one, and none is left out', async () => {
  const { page, menu, close } = await open('?things=128'), find = menu.getByRole('searchbox', { name: 'Find in Each room' }), rows = menu.locator('section').nth(1).locator('li');
  assert.equal(await rows.count(), 128); await find.fill('room 12'); assert.deepEqual(await texts(rows), ['Room 12999+', 'Room 120999+', 'Room 121999+', 'Room 122999+', 'Room 123999+', 'Room 124999+', 'Room 125999+', 'Room 126999+', 'Room 127999+', 'Room 128999+']); await menu.getByRole('status').getByText('10 of 128').waitFor({ state: 'attached' });
  await find.fill('zebra'); await menu.getByText('None has “zebra” in its name.').waitFor(); await find.fill(''); assert.equal(await rows.count(), 128);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true, 'the menu scrolls by itself');
  await close();
  const few = await open(); assert.equal(await few.menu.getByRole('searchbox').count(), 0); await few.close();
});

test('a page that no menu has is asked for by itself, stands under its own and leads back', async () => {
  const { page, menu, reply, title, hash, close } = await open('#/plugins/rooms/day/t2'), says = (more = {}) => page.evaluate((more: object) => (window as any).reply(undefined, 'open', more), more), over = page.getByRole('navigation', { name: 'Where you are' });
  await page.getByText('Reading Rooms…').waitFor({ state: 'attached' }); assert.equal(await menu.locator('li').count(), 6); await says(); await title('Day'); await over.getByRole('link', { name: 'Print studio' }).waitFor(); assert.equal(await menu.locator('[aria-current=page]').textContent(), 'Print studio999+', 'where it is in the menu');
  await over.getByRole('link', { name: 'Print studio' }).click(); await title('Print studio'); assert.equal(hash(), '#/plugins/rooms/one/t2');
  await page.goBack(); await page.getByText('Reading Rooms…').waitFor({ state: 'attached' }); assert.equal(await page.getByRole('heading', { name: 'Day', level: 1 }).count(), 0, 'whoever comes back to it asks again'); await says({ label: 'Tuesday' }); await title('Tuesday');
  await menu.getByRole('combobox').selectOption('test'); await reply(); assert.doesNotMatch(await page.locator('main').innerText(), /Tuesday/, 'nor the page of another stage'); await says(); await title('Day'); assert.equal(hash(), '#/plugins/rooms/day/t2?stage=test');
  // A failure isn’t a no, so who chose a stage waits there, and goes to the nearest page only when there is none.
  await menu.getByRole('combobox').selectOption('production'); await reply(); await page.evaluate(() => (window as any).reply('fail', 'open')); await page.getByRole('button', { name: 'Try again' }).click(); assert.equal(hash(), '#/plugins/rooms/day/t2'); await reply(); await says(); await title('Day'); await says({ under: { page: 'one', thing: 't3' } }); await page.getByRole('heading', { name: 'There is nothing here for you' }).waitFor(); await close();
});

test('all in one group has the same order and the same field, and one stage that isn’t Production is named', async () => {
  const { menu, close } = await open('?mixed&things=20&names=Zinc|Amber'), rows = menu.locator('section li'); assert.deepEqual((await texts(rows)).slice(0, 3), ['All bookings5', 'AmberClosed', 'Room 3999+']);
  await menu.getByRole('searchbox', { name: 'Find in Each room' }).fill('zinc'); assert.deepEqual(await texts(rows), ['Zinc']); await close();
  const test = await open('?stages=1#/plugins/rooms'); assert.equal(await test.page.locator('.wb-stage-name').count(), 0, 'Production goes without saying'); await test.page.evaluate(() => { location.hash = '#/plugins/rooms?stage=test'; });
  await test.reply(await test.page.evaluate(() => ({ ...(window as any).answer('test'), stage: { at: 'test', of: ['test'] } }))); await test.menu.getByText('Test', { exact: true }).waitFor(); await test.close();
});

test('one page about one thing has no menu, and the stage and the settings are in its head', async () => {
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const { page, menu, reply, title, hash, close } = await open('?things=1', { viewport: size }); await title('Kiln'); assert.equal(await menu.count(), 0); await shot(page, `plugin-menu-none-${size.width}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('main')!.scrollWidth <= document.querySelector('main')!.clientWidth), true);
    await page.getByRole('link', { name: 'Settings of Rooms' }).click(); await title('Settings'); assert.equal(await page.getByRole('link', { name: 'Settings of Rooms' }).count(), 0, 'one is there');
    await page.getByRole('combobox', { name: 'Stage' }).selectOption('test'); assert.equal(hash(), '#/plugins/rooms/settings?stage=test');
    await reply(); await title('Settings'); await page.goto(`${page.url().split('#')[0]}#/plugins/rooms`); await reply(); await title('Kiln'); const pick = page.getByRole('combobox', { name: 'Stage' }), was = await pick.boundingBox(); await pick.focus(); await pick.selectOption('test');
    assert.deepEqual([(await pick.boundingBox()).x, (await pick.boundingBox()).y], [was.x, was.y], 'the choice stays where it is while another stage is read'); assert.equal(await pick.evaluate((e: Element) => e === document.activeElement), true, 'with the keyboard on it'); await reply(); await title('Kiln'); assert.equal(await pick.evaluate((e: Element) => e === document.activeElement), true); assert.equal((await pick.boundingBox()).x, was.x); await close();
  }
  const bare = await open('?things=1&stages=1'); await bare.title('Kiln'); assert.equal(await bare.page.getByRole('combobox', { name: 'Stage' }).count(), 0, 'one stage is no choice'); await bare.close();
});

test('where there is little room the menu opens over the screen, from the name of where someone is', async () => {
  for (const [name, more] of [['narrow', { viewport: { width: 1000, height: 720 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true }], ['small', { viewport: { width: 320, height: 640 }, hasTouch: true }]] as const) {
    const { page, menu, link, on, close } = await open('#/plugins/rooms/one/t2', more), button = page.getByRole('button', { name: 'Print studio. Menu of Rooms' }); await button.waitFor(); assert.equal(await menu.isVisible(), false);
    assert.deepEqual(await moved(page, async () => { await button.click(); await link('Kiln').waitFor(); }), []); await shot(page, `plugin-menu-${name}`);
    assert.equal(await on(), 'Print studio999+', 'the keyboard is where someone is'); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Escape'); assert.equal(await menu.isVisible(), false); assert.equal(await on(), 'Print studio. Menu of Rooms');
    await button.click(); assert.deepEqual(await moved(page, async () => { await menu.getByRole('button', { name: 'Close the menu of Rooms' }).click(); }), []); assert.equal(await menu.isVisible(), false); assert.equal(await on(), 'Print studio. Menu of Rooms', 'its own button gives the keyboard back');
    await button.click(); await page.mouse.click((await page.evaluate(() => innerWidth)) - 12, 500); assert.equal(await menu.isVisible(), false, 'and so does a press beside it');
    if (name !== 'narrow') { await button.click(); assert.ok((await menu.getByRole('button').boundingBox()).height >= 44); for (const box of await Promise.all((await link('Kiln').all()).concat(await menu.getByRole('combobox').all()).map((l: any) => l.boundingBox()))) assert.ok(box.height >= 44); await page.keyboard.press('Escape'); }
    await button.click(); await link('Kiln').click(); await page.getByRole('button', { name: 'Kiln. Menu of Rooms' }).waitFor(); assert.equal(await menu.isVisible(), false, 'choosing closes it'); await close();
  }
});

test('the longest name there can be is cut in the menu, and moves nothing', async () => {
  const name = 'Rooms and halls and studios to let in town';
  for (const size of [{ width: 1280, height: 800 }, { width: 320, height: 640 }]) for (const stages of [1, 3]) {
    const { page, title, close } = await open(`?name=${encodeURIComponent(name.slice(0, 40))}&stages=${stages}`, { viewport: size }); await title('All bookings'); if (size.width < 1000) await page.getByRole('button', { name: /^All bookings\. Menu of/ }).click();
    const head = page.locator('.wb-second>header'); assert.equal(await head.evaluate((e: Element) => e.scrollWidth <= e.clientWidth), true); assert.equal(await head.getByRole('combobox').count(), stages > 1 ? 1 : 0); if (stages > 1) assert.ok((await head.getByRole('combobox').boundingBox()).width >= 90);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await close();
  }
});

test('a name in another script, or one that looks like code, is the text that someone wrote', async () => {
  const names = ['فرم تماس', 'می\u200cخواهم بیایم', '👩\u200d🎨 Studio', '<b>Booking: June</b>'];
  const { page, menu, title, close } = await open(`?names=${encodeURIComponent(names.join('|'))}`), rows = menu.locator('section').nth(1).locator('a');
  assert.deepEqual((await rows.locator('b').allTextContents()).sort(), [...names].sort()); assert.equal(await menu.locator('b b').count(), 0); await shot(page, 'plugin-menu-names');
  for (const row of await rows.all()) { const [name, end] = [await row.locator('b').boundingBox(), await row.boundingBox()], number = row.locator('span'); if (await number.count()) assert.ok((await number.boundingBox()).x >= name.x + name.width, 'the number stays at its end'); assert.ok(name.x < end.x + 20); }
  await rows.filter({ hasText: 'Booking: June' }).click(); await title('<b>Booking: June</b>'); await close();
});

test('an action that can’t be used keeps its place and says why', async () => {
  const { page, close } = await open(), can = page.getByRole('button', { name: 'Print', exact: true }), not = page.getByRole('button', { name: 'Export. Not available yet' });
  await not.waitFor(); assert.equal(await not.getAttribute('aria-disabled'), 'true'); const why = page.getByRole('button', { name: 'About Export' }); await why.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await page.locator('.wb-tip').getByText('Not available yet.').waitFor();
  await can.click(); await page.getByRole('status').getByText('rooms.print').waitFor(); await not.click({ force: true }); assert.equal(await page.getByRole('status').getByText('rooms.export').count(), 0);
  await close();
});

test('the keyboard can pass the menu', async () => {
  const { page, on, close } = await open('?things=128'); await page.getByRole('link', { name: 'Skip to the work area' }).focus(); await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); assert.equal(await on(), 'Skip the menu of Rooms'); await page.keyboard.press('Enter'); await page.keyboard.press('Tab'); assert.equal(await on(), 'Print');
  await close();
});

test('where the width of the sidebar decides if the menu has a column, the keyboard is never on what goes', async () => {
  const { page, menu, link, close } = await open('', { viewport: { width: 950, height: 720 } }), opener = page.getByRole('button', { name: /Menu of Rooms$/ }), key = 'Control+b';
  const fold = (to: string) => page.waitForFunction((to: string) => document.activeElement!.textContent!.startsWith(`${to} sidebar`), to), wide = () => page.evaluate("Math.round(document.querySelector('.wb-side').getBoundingClientRect().width)");
  await opener.focus(); await page.keyboard.press(key); await menu.waitFor(); assert.equal(await opener.isVisible(), false); await fold('Expand');
  await link('Kiln').focus(); await page.keyboard.press(key); await menu.waitFor({ state: 'hidden' }); await fold('Collapse');
  await opener.click(); await menu.waitFor(); await page.keyboard.press(key); assert.equal(await wide(), 232, 'not while the menu lies over the screen'); await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'Pages' }).focus(); await page.keyboard.press(key); assert.equal(await wide(), 52); await page.waitForTimeout(300); assert.equal(await page.evaluate('document.activeElement.textContent'), 'Pages', 'what stays keeps the keyboard');
  await close();
});
