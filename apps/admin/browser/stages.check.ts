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
