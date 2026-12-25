import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** The sidebar as icons only, on a page of invented words. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('sidebar-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Sidebar</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });
async function open(more: object = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('heading', { level: 1 }).waitFor();
  return { page, errors, turn: (to: 'Collapse' | 'Expand') => page.getByRole('button', { name: `${to} sidebar`, exact: true }), tip: page.locator('.wb-tip'), width: () => page.evaluate("Math.round(document.querySelector('.wb-side').getBoundingClientRect().width)"), close: () => context.close() };
}
/** Where the middle of each sign is: of the icon, or of the letter that stands in for it. */
const SIGNS = `JSON.stringify([...document.querySelectorAll('.wb-brand,.wb-side li a,.wb-fold')].map(e => { const s = [...e.querySelectorAll('svg,.wb-mark,.wb-letter')].find(s => s.getClientRects().length).getBoundingClientRect(); return [e.textContent, Math.round(s.x + s.width / 2), Math.round(s.y + s.height / 2)]; }).map(([w, x, y]) => [w.replace(/^(Collapse|Expand)/, ''), x, y]))`;

test('the sidebar becomes icons when someone asks, no icon moves, and the work gets the room', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page, turn, width, errors, close } = await open({ colorScheme });
    const before = await page.evaluate(SIGNS), sheet = await page.locator('main').boundingBox(); assert.equal(await width(), 232); await shot(page, `sidebar-wide-${colorScheme}`);
    await turn('Collapse').click(); await page.mouse.move(900, 500); assert.equal(await width(), 52); await shot(page, `sidebar-icons-${colorScheme}`);
    assert.equal(await page.evaluate(SIGNS), before, 'each sign is where it was');
    assert.equal((await page.locator('main').boundingBox()).width, sheet.width + 180);
    assert.equal(await page.evaluate("document.querySelector('.wb-side').scrollWidth <= 52 || getComputedStyle(document.querySelector('.wb-side')).overflowX === 'hidden'"), true, 'nothing to scroll sideways');
    assert.equal(await page.evaluate("document.activeElement.textContent.startsWith('Expand sidebar')"), true, 'the button is still in hand');
    await turn('Expand').click(); assert.equal(await width(), 232); assert.equal(await page.evaluate(SIGNS), before); assert.deepEqual(errors, []);
    await close();
  }
});

test('places with the same icon have letters, and a count stays in sight', async () => {
  const { page, turn, close } = await open(); assert.equal(await page.locator('.wb-letter:visible').count(), 0, 'the wide one has its icons');
  await turn('Collapse').click();
  assert.deepEqual(await page.locator('.wb-letter').evaluateAll((all: HTMLElement[]) => all.map(e => e.dataset.letter)), ['Ex', 'Ev', 'V', 'F']);
  assert.deepEqual(await page.locator('.wb-few').evaluateAll((all: HTMLElement[]) => all.map(e => e.dataset.few)), ['12', '99+'], 'none for nothing');
  const edges = await page.locator('.wb-few').evaluateAll((all: HTMLElement[]) => all.map(e => e.getBoundingClientRect()).map(r => [r.left >= 0, r.right <= 52]).flat()); assert.equal(edges.every(Boolean), true, 'whole');
  await close();
});

test('each name is in a tip for a pointer and the keyboard, and always there for a screen reader', async () => {
  const { page, turn, tip, width, close } = await open(), place = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
  await place('Events').hover(); assert.equal(await tip.count(), 0, 'the wide one says it already');
  await turn('Collapse').click();
  for (const name of ['Home', 'Exhibitions', 'Settings', 'Jo Example, your account']) assert.equal(await place(name).count(), 1, name);
  assert.equal(await page.getByRole('heading', { name: 'Content', exact: true }).count(), 1);
  assert.deepEqual(await moved(page, async () => { await place('Events').hover(); await tip.getByText('Events', { exact: true }).waitFor(); }), [], 'a tip lies over the rest'); assert.equal(await width(), 52, 'pointing doesn’t open it'); await shot(page, 'sidebar-tip');
  const [at, of] = [await tip.boundingBox(), await place('Events').boundingBox()]; assert.ok(at.x >= of.x + of.width && Math.abs(at.y + at.height / 2 - of.y - of.height / 2) <= 1, 'beside its icon');
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 8 }); assert.equal(await tip.count(), 1, 'it can be pointed at');
  await page.mouse.move(900, 500, { steps: 4 }); await tip.waitFor({ state: 'detached' });
  await page.getByRole('link', { name: 'Skip to the work area' }).focus(); await page.keyboard.press('Tab'); assert.equal(await tip.textContent(), 'Ninefold YardOn this computer');
  await page.keyboard.press('Tab'); assert.equal(await tip.textContent(), 'Home'); await page.keyboard.press('Tab'); assert.equal(await tip.textContent(), 'Changes12');
  await page.keyboard.press('Escape'); assert.equal(await tip.count(), 0, 'Escape puts it away'); assert.equal(await page.evaluate("document.activeElement.textContent"), 'Changes12', 'and leaves the keyboard there');
  await close();
});

test('one key does it too, but never while someone types', async () => {
  const { page, width, close } = await open();
  await page.keyboard.press('['); assert.equal(await width(), 52); await page.keyboard.press('['); assert.equal(await width(), 232);
  await page.keyboard.press('Control+['); await page.keyboard.press('Meta+['); assert.equal(await width(), 232, 'the browser has those');
  await page.getByRole('searchbox').fill(''); await page.keyboard.press('['); assert.equal(await page.getByRole('searchbox').inputValue(), '['); assert.equal(await width(), 232);
  await close();
});

test('it is as this person left it from the first thing drawn, and nobody else’s', async () => {
  const { page, turn, width, close } = await open(); await turn('Collapse').click();
  await page.addInitScript("window.seen = []; const look = () => { const s = document.querySelector('.wb-side'); if (s) window.seen.push(Math.round(s.getBoundingClientRect().width)); if (window.seen.length < 30) requestAnimationFrame(look); }; look();");
  await page.reload(); await page.waitForFunction('window.seen.length === 30'); assert.deepEqual(await page.evaluate('[...new Set(window.seen)]'), [52]);
  await page.goto(`${url}?who=kit`); await turn('Collapse').waitFor(); assert.equal(await width(), 232);
  await page.goto(url); await turn('Expand').waitFor(); await page.setViewportSize({ width: 900, height: 700 }); assert.equal(await width(), 52); await turn('Expand').click(); await page.reload(); await turn('Collapse').waitFor(); assert.equal(await width(), 232, 'and a narrow window doesn’t close it by itself');
  await close();
});

test('signing out and the source are one press further', async () => {
  const { page, turn, close } = await open(), more = page.getByRole('button', { name: 'Sign out and source code', exact: true }), leave = page.getByRole('button', { name: 'Sign out', exact: true });
  assert.equal(await more.count(), 0); await turn('Collapse').click(); assert.equal(await leave.count(), 0);
  await more.focus(); await page.keyboard.press('Enter'); await leave.waitFor(); await page.getByText('jo@example.test').last().waitFor(); assert.equal(await page.getByRole('link', { name: 'Source code', exact: true }).count(), 1); await shot(page, 'sidebar-out');
  const box = await page.locator('.wb-account').boundingBox(); assert.ok(box.x >= 52 && box.y >= 0 && box.y + box.height <= 800);
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate("document.activeElement.textContent"), 'Sign out', 'next for the keyboard');
  await page.evaluate("window.log=[]; for (const t of ['focusin','focusout','toggle','beforetoggle','keydown']) addEventListener(t, e => window.log.push(t + ' ' + (e.newState||'') + ' ' + (e.target.outerHTML||'win').slice(0,90) + ' active ' + document.activeElement.outerHTML.slice(0,60)), true)"); await page.keyboard.press('Escape'); await page.waitForTimeout(300); console.log('DEBUG', JSON.stringify(await page.evaluate('[window.log, document.activeElement.outerHTML.slice(0,200)]'), null, 1)); assert.equal(await leave.count(), 0); await page.waitForFunction("document.activeElement.getAttribute('aria-label') === 'Sign out and source code'");
  await more.click(); await leave.click(); await page.getByRole('status').getByText('Signed out').waitFor();
  await close();
});

test('on a phone the menu is as it was, whatever the sidebar is on a computer', async () => {
  const { page, turn, tip, close } = await open(); await turn('Collapse').click(); await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click(); await page.getByRole('button', { name: 'Sign out', exact: true }).waitFor(); await shot(page, 'sidebar-phone');
  assert.equal(await turn('Expand').count(), 0); assert.equal(await page.getByRole('button', { name: 'Sign out and source code' }).count(), 0); assert.equal(await page.locator('.wb-letter:visible').count(), 0);
  const name = page.getByText('Exhibitions', { exact: true }).first(); assert.equal(await name.evaluate((e: Element) => getComputedStyle(e).opacity), '1'); await name.hover(); assert.equal(await tip.count(), 0);
  await page.keyboard.press('['); await page.setViewportSize({ width: 1280, height: 800 }); await turn('Expand').waitFor(); // The key did nothing there.
  await close();
});
