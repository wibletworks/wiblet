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
  return { page, errors, turn: (to: 'Collapse' | 'Expand') => page.getByRole('button', { name: `${to} sidebar`, exact: true }), tip: page.locator('.wb-tip'), width: () => page.evaluate("Math.round(document.querySelector('.wb-side').getBoundingClientRect().width)"), close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}
/** Where the middle of each sign is: of the icon, or of the letter that stands in for it. */
const SIGNS = `JSON.stringify([...document.querySelectorAll('.wb-brand,.wb-side li a,.wb-fold')].map(e => { const s = [...e.querySelectorAll('svg,.wb-mark,.wb-letter')].find(s => s.getClientRects().length).getBoundingClientRect(); return [e.textContent, Math.round(s.x + s.width / 2), Math.round(s.y + s.height / 2)]; }).map(([w, x, y]) => [w.replace(/^(Collapse|Expand)/, ''), x, y]))`;

test('the sidebar becomes icons when someone asks, no icon moves, and the work gets the room', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page, turn, width, close } = await open({ colorScheme, viewport: { width: 1280, height: 960 } });
    const before = await page.evaluate(SIGNS), sheet = await page.locator('main').boundingBox(); assert.equal(await width(), 232); await shot(page, `sidebar-wide-${colorScheme}`);
    await turn('Collapse').click(); await page.mouse.move(900, 500); assert.equal(await width(), 52); await shot(page, `sidebar-icons-${colorScheme}`);
    assert.equal(await page.evaluate(SIGNS), before, 'each sign is where it was');
    assert.equal((await page.locator('main').boundingBox()).width, sheet.width + 180);
    await page.evaluate("document.querySelector('.wb-side').scrollLeft = 60"); await page.waitForFunction("document.querySelector('.wb-side').scrollLeft === 0"); // As when someone looks for a word in the page.
    assert.equal(await page.evaluate("document.activeElement.textContent.startsWith('Expand sidebar')"), true, 'the button is still in hand');
    await turn('Expand').click(); assert.equal(await width(), 232); assert.equal(await page.evaluate(SIGNS), before);
    await close();
  }
});

test('places with the same icon have letters, and a count stays in sight', async () => {
  const { page, turn, close } = await open(); assert.equal(await page.locator('.wb-letter:visible').count(), 0, 'the wide one has its icons');
  await turn('Collapse').click();
  assert.deepEqual(await page.locator('.wb-letter').evaluateAll((all: HTMLElement[]) => all.map(e => e.dataset.letter)), ['Ex', 'Ev', 'V', 'F', 'EE']);
  assert.deepEqual(await page.locator('.wb-tally').evaluateAll((all: HTMLElement[]) => all.map(e => e.dataset.tally)), ['12', '99+', '12'], 'none for nothing');
  const edges = await page.locator('.wb-tally').evaluateAll((all: HTMLElement[]) => all.map(e => e.getBoundingClientRect()).map(r => [r.left >= 0, r.right <= 52]).flat()); assert.equal(edges.every(Boolean), true, 'whole');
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
  const long = 'Venues and other places that people go to by bus'; await place(long).hover(); await tip.getByText(long).waitFor(); assert.equal(await tip.evaluate((e: Element) => { const words = document.createRange(), box = e.getBoundingClientRect(); words.selectNodeContents(e); const r = words.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom; }), true, 'a long one has all its words on it');
  await place('Events').hover(); await tip.getByText('Events', { exact: true }).waitFor(); await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 8 }); assert.equal(await tip.count(), 1, 'it can be pointed at');
  await page.mouse.move(900, 500, { steps: 4 }); await tip.waitFor({ state: 'detached' });
  await page.getByRole('link', { name: 'Skip to the work area' }).focus(); await page.keyboard.press('Tab'); await tip.getByText('Ninefold Yard').waitFor(); assert.equal(await tip.textContent(), 'Ninefold YardOn this computer');
  await page.keyboard.press('Tab'); await tip.getByText('Home', { exact: true }).waitFor(); await page.keyboard.press('Tab'); await tip.getByText('Changes').waitFor(); assert.equal(await tip.textContent(), 'Changes12');
  await page.keyboard.press('Escape'); assert.equal(await tip.count(), 0, 'Escape puts it away'); assert.equal(await page.evaluate("document.activeElement.textContent"), 'Changes12', 'and leaves the keyboard there');
  await place('Settings').focus(); await tip.getByText('Settings', { exact: true }).waitFor(); await page.keyboard.press('Enter'); await place('Back to the site').waitFor(); await tip.waitFor({ state: 'detached' }); // What it was about is gone.
  await close();
});

test('a tip says what is so now: a number that goes from its place goes from the tip, and so does the place', async () => {
  const { page, turn, tip, close } = await open(), may = (what: string) => page.evaluate((what: string) => (window as any).may(what), what), forms = page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: /^Forms/ });
  await turn('Collapse').click();
  for (const come of [() => forms.hover(), async () => { await page.mouse.move(900, 500); await page.getByRole('link', { name: 'Media' }).focus(); await page.keyboard.press('Tab'); }]) {
    await may('all'); await come(); await tip.getByText('1204').waitFor();
    await may('names'); await page.waitForFunction(() => !document.querySelector('.wb-side')!.textContent!.includes('1204')); assert.equal(await tip.textContent(), 'Forms', 'the same place, without its number');
    await may('all'); await tip.getByText('1204').waitFor(); await may('none'); await tip.waitFor({ state: 'detached' }); assert.equal(await forms.count(), 0);
  }
  // One that stays goes up when the one above it goes, and its tip with it.
  await may('all'); const next = page.getByRole('link', { name: 'Exhibition enquiry forms' }), middle = (b: any) => b.y + b.height / 2, was = middle(await next.boundingBox()); await next.focus(); await tip.getByText('Exhibition enquiry forms').waitFor(); await may('none'); await forms.waitFor({ state: 'detached' });
  const [at, of] = [await tip.boundingBox(), await next.boundingBox()].map(middle) as [number, number]; assert.ok(of < was - 10, 'it went up'); assert.ok(Math.abs(at - of) <= 1, `${at} beside ${of}`);
  await close();
});

test('it is as this person left it from the first thing drawn, and nobody else’s', async () => {
  const { page, turn, width, close } = await open(); await turn('Collapse').click();
  await page.addInitScript("window.seen = []; const look = () => { const s = document.querySelector('.wb-side'); if (s) window.seen.push(Math.round(s.getBoundingClientRect().width)); if (window.seen.length < 30) requestAnimationFrame(look); }; look();");
  await page.reload(); await page.waitForFunction('window.seen.length === 30'); assert.deepEqual(await page.evaluate('[...new Set(window.seen)]'), [52]);
  // A screen that draws all of it anew, after another tab did something else.
  await page.evaluate("localStorage.removeItem('wiblet:sidebar:jo')"); await page.getByRole('link', { name: 'Changes' }).click(); await page.waitForFunction("location.hash === '#/changes'"); await page.waitForTimeout(100); assert.equal(await width(), 52, 'nothing but this person’s press here changes it');
  await turn('Expand').click(); await turn('Collapse').click(); await page.goto(`${url}?who=kit`); await turn('Collapse').waitFor(); assert.equal(await width(), 232);
  await page.goto(url); await turn('Expand').waitFor(); await page.setViewportSize({ width: 900, height: 700 }); assert.equal(await width(), 52); await turn('Expand').click(); await page.reload(); await turn('Collapse').waitFor(); assert.equal(await width(), 232, 'and a narrow window doesn’t close it by itself');
  await close();
});

test('signing out and the source are one press further', async () => {
  const { page, turn, close } = await open(), more = page.getByRole('button', { name: 'Sign out and source code', exact: true }), leave = page.getByRole('button', { name: 'Sign out', exact: true });
  assert.equal(await more.count(), 0); await turn('Collapse').click(); assert.equal(await leave.count(), 0);
  await page.keyboard.press('Shift+Tab'); await page.locator('.wb-tip').getByText('Sign out and source code').waitFor(); await page.keyboard.press('Enter'); await leave.waitFor(); await page.locator('.wb-tip').waitFor({ state: 'detached' }); // It makes way.
  await page.keyboard.press('Escape'); assert.equal(await leave.count(), 0, 'one press closes it'); await page.keyboard.press('Enter'); await leave.waitFor(); await page.getByText('jo@example.test').last().waitFor(); assert.equal(await page.getByRole('link', { name: 'Source code', exact: true }).count(), 1); await shot(page, 'sidebar-out');
  const box = await page.locator('.wb-account').boundingBox(); assert.ok(box.x >= 52 && box.y >= 0 && box.y + box.height <= 800);
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate("document.activeElement.textContent"), 'Sign out', 'next for the keyboard');
  await page.keyboard.press('Escape'); assert.equal(await leave.count(), 0); await page.waitForFunction("document.activeElement.getAttribute('aria-label') === 'Sign out and source code'"); await page.locator('.wb-tip').waitFor();
  await page.keyboard.press('Enter'); await leave.waitFor(); for (let i = 0; i < 4; i++) await page.keyboard.press('Tab'); assert.equal(await leave.count(), 0, 'going on closes it'); assert.equal(await page.evaluate("document.activeElement.className"), 'wb-fold');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter'); await leave.waitFor(); await page.keyboard.press('Shift+Tab'); assert.equal(await leave.count(), 0, 'and so does going back'); await page.locator('.wb-tip').getByText('Jo Example').waitFor();
  await more.click(); await more.hover({ position: { x: 4, y: 4 } }); await page.waitForTimeout(100); assert.equal(await page.locator('.wb-tip').count(), 0, 'nothing lies over it');
  await turn('Expand').hover(); await page.waitForTimeout(100); assert.equal(await page.locator('.wb-tip').count(), 0, 'nor what is beside the three dots');
  await leave.click(); await page.getByRole('status').getByText('Signed out').waitFor();
  await close();
});

test('on a phone the menu is as it was, whatever the sidebar is on a computer', async () => {
  const { page, turn, tip, close } = await open(); await turn('Collapse').click(); await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click(); await page.getByRole('button', { name: 'Sign out', exact: true }).waitFor(); await shot(page, 'sidebar-phone');
  assert.equal(await turn('Expand').count(), 0); assert.equal(await page.getByRole('button', { name: 'Sign out and source code' }).count(), 0); assert.equal(await page.locator('.wb-letter:visible').count(), 0);
  const name = page.getByText('Exhibitions', { exact: true }).first(); assert.equal(await name.evaluate((e: Element) => getComputedStyle(e).opacity), '1'); await name.hover(); assert.equal(await tip.count(), 0);
  await page.setViewportSize({ width: 1280, height: 800 }); await turn('Expand').waitFor();
  await close();
});

test('Ctrl+B does the same, or ⌘B on a Mac, and never while someone writes or has something open', async () => {
  const { page, turn, tip, width, close } = await open(), at = () => page.evaluate('document.activeElement.textContent'), key = 'Control+b';
  assert.equal(await turn('Collapse').getAttribute('aria-keyshortcuts'), 'Control+B'); await page.locator('.wb-fold kbd').getByText('Ctrl+B').waitFor(); await shot(page, 'sidebar-key');
  await page.getByRole('link', { name: 'Events' }).focus(); await page.keyboard.press(key); assert.equal(await width(), 52); assert.equal(await at(), 'Events', 'the keyboard stays'); await page.keyboard.press(key); assert.equal(await width(), 232);
  for (const other of ['b', '[', 'Shift+B', 'Control+Shift+b', 'Control+Alt+b', 'Meta+b']) { await page.keyboard.press(other); assert.equal(await width(), 232, other); }
  await page.keyboard.down('Control'); for (let i = 0; i < 2; i++) await page.keyboard.down('b'); await page.keyboard.up('b'); await page.keyboard.up('Control'); assert.equal(await width(), 52, 'held down, it counts once');
  await turn('Expand').hover(); await tip.getByText('Ctrl+B').waitFor(); assert.equal(await tip.textContent(), 'Expand sidebarCtrl+B'); await page.keyboard.press(key); assert.equal(await tip.count(), 0);
  // It is kept from the browser when it counts, and only then. Someone else’s doesn’t count, nor does one that is part of a word.
  await page.evaluate("window.kept = []; window.sizes = 0; addEventListener('resize', () => window.sizes++); addEventListener('keydown', e => { if (e.key === 'b') window.kept.push(e.defaultPrevented); })");
  await page.keyboard.press(key); await page.keyboard.press(key); await page.getByRole('searchbox').focus(); await page.keyboard.press(key); assert.deepEqual(await page.evaluate('[window.kept, window.sizes]'), [[true, true, false], 2], 'and what is open on the sheet hears of its width'); assert.equal(await width(), 232);
  await page.evaluate("document.activeElement.blur(); dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, isComposing: true }))"); assert.equal(await width(), 232);
  await page.evaluate("addEventListener('keydown', e => { if (e.key === 'b') e.preventDefault(); }, { capture: true, signal: (window.off = new AbortController()).signal })"); await page.keyboard.press(key); assert.equal(await width(), 232, 'a screen that has it for itself keeps it'); await page.evaluate('window.off.abort()');
  for (const made of ['<input type="text">', '<textarea></textarea>', '<select><option>One</option></select>', '<div contenteditable="true">Words</div>']) {
    await page.evaluate((made: string) => { const e = document.createElement('div'); e.id = 'made'; e.innerHTML = made; document.querySelector('.wb-body')!.append(e); (e.firstElementChild as HTMLElement).focus(); }, made);
    await page.keyboard.press(key); assert.equal(await width(), 232, made); await page.evaluate("document.getElementById('made').remove()");
  }
  await page.evaluate(`document.querySelector('.wb-body').insertAdjacentHTML('beforeend', '<input id="made" type="checkbox">'); document.getElementById('made').focus()`); await page.keyboard.press(key); assert.equal(await width(), 52, 'nobody writes in a checkbox'); await page.keyboard.press(key);
  for (const show of ["const d = document.createElement('dialog'); d.innerHTML = '<button>Close</button>'; document.body.append(d); d.showModal()", "const d = document.createElement('div'); d.popover = 'manual'; document.body.append(d); d.showPopover()"]) {
    await page.evaluate(`{ ${show}; window.made = d; }`); await page.keyboard.press(key); assert.equal(await width(), 232, show); await page.evaluate('window.made.remove()');
  }
  // What the keyboard is on goes behind the three dots, and those go again.
  await page.getByRole('button', { name: 'Sign out', exact: true }).focus(); await page.keyboard.press(key); await page.waitForFunction("document.activeElement.textContent.startsWith('Expand sidebar')");
  await page.getByRole('button', { name: 'Sign out and source code', exact: true }).focus(); await page.keyboard.press(key); await page.waitForFunction("document.activeElement.textContent.startsWith('Collapse sidebar')"); assert.equal(await width(), 232);
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate('document.activeElement.blur()'); await page.keyboard.press(key); await page.setViewportSize({ width: 1280, height: 800 }); assert.equal(await width(), 232, 'a phone has no such thing');
  await page.keyboard.press(key); await page.reload(); await turn('Expand').waitFor(); assert.equal(await width(), 52, 'it is remembered as after a press');
  await page.keyboard.press(key); await page.addInitScript("Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })"); await page.reload(); await turn('Collapse').waitFor(); assert.equal(await turn('Collapse').getAttribute('aria-keyshortcuts'), 'Meta+B'); await page.locator('.wb-fold kbd').getByText('⌘B').waitFor();
  await page.keyboard.press(key); assert.equal(await width(), 232, 'on a Mac, Ctrl+B is someone else’s'); await page.keyboard.press('Meta+b'); assert.equal(await width(), 52);
  await close();
});
