import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** The screens for a site with several stages. The same on a real server is in ../../server/browser/stages.check.ts. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('stages-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Stages</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

const WIDTHS = [1280, 390, 320];
/** `first` runs in the page before anything is drawn, once `world` is there. */
async function open(hash: string, width = 1280, first = '') {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  if (first) await page.addInitScript(`let w; Object.defineProperty(window, 'world', { configurable: true, get: () => w, set: v => { w = v; const world = v; ${first} } })`);
  await page.goto(`${url}${hash}`);
  return { page, button: (name: string | RegExp) => page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }), set: (change: string) => page.evaluate(change), get: (what: string) => page.evaluate(what),
    on: () => page.evaluate('document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent'),
    /** Nothing goes past the side. */
    fits: async () => assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main, .wb-body, .wb-scroll")].every(e => e.scrollWidth <= e.clientWidth)'), true, `at ${width}px`),
    asked: async (name: string) => (await page.evaluate('world.asked') as [string, any][]).filter(a => a[0] === name).map(a => a[1]),
    close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}

for (const width of WIDTHS) test(`at ${width}px, where changes go is chosen at the top, and nothing moves`, async () => {
  const s = await open('#/changes', width), where = s.page.getByRole('group', { name: 'Where the changes go' }), to = (name: string) => where.getByRole('button', { name, exact: true });
  await s.button('Send 2 changes for approval on Test site').waitFor();
  assert.deepEqual(await where.getByRole('button').allTextContents(), ['Development', 'Test site', 'Production']);
  assert.equal(await to('Test site').getAttribute('aria-pressed'), 'true', 'until they choose');
  await s.fits(); await shot(s.page, `stages-changes-${width}`);
  await s.button('Show changes in Tides').click(); await s.page.getByRole('checkbox', { name: 'Closes', exact: true }).uncheck();
  await s.button('Send 1 change for approval on Test site').waitFor();

  await to('Production').focus();
  assert.deepEqual(await moved(s.page, async () => { await s.page.keyboard.press('Enter'); await s.button('Send 3 changes for approval on Production').waitFor(); }), []);
  assert.equal(await s.on(), 'Production', 'the keyboard is still on it');
  assert.equal(await s.get('location.hash'), '#/changes/to/production');
  await s.page.getByText('This starts from what Production serves now (p-11)').waitFor();
  // What was ticked for one waits there.
  await to('Test site').click(); await s.button('Send 1 change for approval on Test site').waitFor();
  await to('Production').click(); await s.button('Send 3 changes for approval on Production').click();
  await s.page.waitForFunction('location.hash === "#/releases/c-9"');
  const [sent] = await s.asked('freeze'); assert.deepEqual([sent.destinationId, sent.expectedGeneration, sent.changes.length], ['production', 11, 3]);
  // The last one chosen is where they begin next time.
  await s.set('location.hash = "#/changes"'); await s.button('Send 3 changes for approval on Production').waitFor();
  await s.close();
});

test('from an entry, each place has its own review of it, and an address that names no place they have says so', async () => {
  const s = await open('#/review/tides/closes');
  await s.button('Send 1 change for approval on Test site').waitFor();
  await s.button('Production').click(); await s.button('Send 1 change for approval on Production').waitFor(); assert.equal(await s.get('location.hash'), '#/review/to/production/tides/closes');
  await s.button('Test site').click(); await s.button('Send 1 change for approval on Test site').waitFor();
  await s.set('location.hash = "#/changes/to/nowhere"'); await s.page.getByText('You can’t prepare a release there').waitFor();
  await s.page.getByRole('link', { name: 'Choose another place' }).click(); await s.button('Send 2 changes for approval on Test site').waitFor();
  await s.close();
});

test('someone who takes part in one place isn’t asked, and no button says where', async () => {
  const s = await open('#/changes', 1280, 'world.places = world.places.filter(p => p.id === "production")');
  await s.button('Send 3 changes for approval').waitFor(); assert.equal(await s.page.getByRole('group', { name: 'Where the changes go' }).count(), 0);
  await s.close();
});

const card = (page: any, name: string) => page.getByRole('region', { name, exact: true });
for (const width of WIDTHS) test(`at ${width}px, each stage says what it serves and how it stands to the next, and no answer moves anything`, async () => {
  // Every first answer takes its time, so the empty screen is there to move.
  const s = await open('#/releases', width, 'world.slow = { releases: [700, 700, 700], between: [900] }');
  await s.page.getByText('Reading what it serves…').first().waitFor();
  assert.deepEqual(await moved(s.page, async () => { await card(s.page, 'Test site').getByText('Serves t-4', { exact: true }).waitFor(); await card(s.page, 'Test site').getByText('Comparing with Production…').waitFor(); await card(s.page, 'Test site').getByText(/^Test site has/).waitFor(); }), []);
  await card(s.page, 'Test site').getByText('Test site has 2 changes that Production doesn’t. 1 of them needs a choice. Production has corrections of its own.', { exact: true }).waitFor();
  await card(s.page, 'Test site').getByText(/^Kit published it, .*2026.*\. Its pages were checked\.$/).waitFor(); await card(s.page, 'Test site').getByText('1 copy is waiting.').waitFor();
  await card(s.page, 'Development').getByText('Nothing published yet').waitFor(); await card(s.page, 'Development').getByText('There is nothing here yet that Test site could get.').waitFor();
  assert.deepEqual(await s.asked('between'), ['test>production'], 'nothing is asked about a stage that serves nothing');
  // A private one is opened through Wiblet, which lets them in.
  for (const [name, href] of [['Development', '/open/dev'], ['Test site', '/open/test'], ['Production', 'http://production.example.test']]) assert.equal(await s.page.getByRole('link', { name: `Open ${name}`, exact: true }).getAttribute('href'), href);
  await card(s.page, 'Test site').getByText('Only for people who take part. This lets you in.').waitFor(); await card(s.page, 'Production').getByText('Anyone at its address can look.').waitFor();
  await s.fits(); await shot(s.page, `stages-${width}`);

  // Something newer goes live. What was said about the old one goes at once, and it is compared again.
  assert.deepEqual(await moved(s.page, async () => {
    await s.set('world.slow = { between: [700] }; world.between["test>production"] = undefined; world.history.production = [past("p", 12, { current: true, check: "not-checked" }), past("p", 11)]; dispatchEvent(new Event("focus"))');
    await card(s.page, 'Production').getByText('Serves p-12', { exact: true }).waitFor(); await card(s.page, 'Test site').getByText('The same as Production.', { exact: true }).waitFor();
  }), []);
  await card(s.page, 'Production').getByText(/Its pages haven’t been checked\.$/).waitFor();
  await s.close();
});

test('comparing is asked for rarely, one at a time, and a stage out of sight or without an answer says so', async () => {
  const s = await open('#/releases', 1280, 'world.history.dev = [past("d", 2, { current: true })]; world.slow = { between: [600, 600] }');
  await card(s.page, 'Development').getByText('The same as Test site.').waitFor();
  await card(s.page, 'Test site').getByText(/^Test site has 2 changes/).waitFor();
  await s.page.waitForTimeout(4500); assert.deepEqual(await s.asked('between'), ['dev>test', 'test>production'], 'reading again asks only what each serves'); assert.equal(await s.get('world.most.between'), 1); assert.ok((await s.asked('releases')).length > 3);

  assert.deepEqual(await moved(s.page, async () => { await s.set('world.down = ["releases dev", "between dev>test"]; dispatchEvent(new Event("focus"))'); await s.page.locator('.wb-notice').getByText('Can’t read what Development serves. What you see of it may be out of date.').waitFor(); await card(s.page, 'Development').getByText('The server didn’t answer.').waitFor(); }), []);
  await card(s.page, 'Development').getByText('Serves d-2', { exact: true }).waitFor(); // The rest stays.
  await s.button('Try again').focus(); await s.set('world.down = []; document.activeElement.click()'); await s.page.locator('.wb-notice').waitFor({ state: 'detached' }); assert.equal(await s.on(), 'Stages');
  await s.set('world.history.dev = null; dispatchEvent(new Event("focus"))');
  await card(s.page, 'Development').getByText('You can’t see what it serves').waitFor(); assert.equal(await s.page.getByText('d-2').count(), 0);
  await s.close();
});

test('the releases of one stage have a way back, and buttons that say which it is', async () => {
  const s = await open('#/releases');
  await s.page.getByRole('link', { name: 'Releases of Test site' }).press('Enter');
  await s.page.getByRole('heading', { name: 'Test site serves t-4' }).waitFor(); assert.equal(await s.get('location.hash'), '#/releases/at/test');
  await s.page.getByRole('link', { name: 'Open copy c-7' }).waitFor();
  await s.button('Bring back t-3 on Test site').click(); await s.page.getByRole('dialog').waitFor(); await s.button('Make a copy for Test site').waitFor(); await s.page.keyboard.press('Escape');
  await s.page.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'Releases' }).click(); await s.page.getByRole('heading', { name: 'Stages' }).waitFor();
  await s.set('location.hash = "#/releases/at/nowhere"'); await s.page.getByText('You don’t take part there').waitFor();
  await s.close();
  // With one place there is one list, as before.
  const one = await open('#/releases', 1280, 'world.places = world.places.filter(p => p.id === "test")');
  await one.page.getByRole('heading', { name: 'Test site serves t-4' }).waitFor(); await one.button('Bring back t-3').waitFor();
  assert.equal(await one.page.getByRole('navigation', { name: 'Where you are' }).getByRole('link').count(), 0);
  await one.close();
});
