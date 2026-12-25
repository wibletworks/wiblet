import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** A page that someone only looks at. What changes in it is worked in, and all that a visitor did there stays. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('looking-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Looking</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

interface Words { title?: string; card?: string; extra?: string; body?: string; color?: string; html?: string; tail?: string }
const made = ({ title = 'Tides', card = 'Banks', extra = '', body = '', color = '#1d2526', html = '', tail = 'The end' }: Words = {}) => `<!doctype html><html lang="en"${html}><head><title>${title}</title><meta name="color-scheme" content="light"><style>@keyframes turn{to{rotate:1turn}}body{margin:0;color:${color}}i{display:block;width:9px;height:9px;animation:turn 60s linear}section{height:1200px}</style></head>
<body${body}><h1 data-wb-occurrence="title:r">${title}</h1><i></i>${extra}<a href="#deep">Deep</a><details><summary>Hours</summary><p>${card}</p></details><label>Name <input value="nobody"></label><section>One</section><section id="deep">Two <b>${card}</b></section><section><a href="/next">Next</a></section><p id="tail">${tail}</p></body></html>`;

async function open(words?: Words) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 700 } })).newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction('window.show');
  const show = (more: object) => page.evaluate((m: object) => (window as any).show(m), more);
  await show({ html: made(words) });
  const frame = page.frameLocator('iframe'); await frame.getByRole('heading').waitFor();
  const inner = page.frames().find((f: any) => f !== page.mainFrame()), at = (): Promise<number> => inner.evaluate(() => Math.round(scrollY));
  return { page, frame, inner, show, at, to: (y: number) => inner.evaluate((y: number) => { scrollTo(0, y); }, y), close: async () => { assert.deepEqual(errors, []); await page.context().close(); } };
}

test('a change is worked into the page, and what a visitor opened, typed, chose and scrolled to stays', async () => {
  const { frame, inner, show, at, to, close } = await open();
  await frame.getByText('Hours').click(); await frame.getByRole('textbox').fill('Jo'); await inner.waitForTimeout(400); await to(900);
  await inner.evaluate(() => { const w = window as any; w.kept = [...document.querySelectorAll('h1,i,details,input,section,b')]; w.turned = document.getAnimations()[0]!.currentTime; getSelection()!.selectAllChildren(document.querySelector('b')!); });
  await show({ html: made({ title: 'High tides', card: 'Banks', extra: '<p>New words, over what is on screen</p>', color: '#102030' }) });
  await frame.getByRole('heading', { name: 'High tides' }).waitFor({ state: 'attached' });
  assert.deepEqual(await inner.evaluate(() => { const w = window as any; return {
    same: w.kept.every((e: Element, i: number) => e === [...document.querySelectorAll('h1,i,details,input,section,b')][i]), open: document.querySelector('details')!.open, typed: document.querySelector('input')!.value,
    chosen: String(getSelection()), order: [...document.body.children].slice(0, 4).map(e => e.localName).join(), color: getComputedStyle(document.body).color, title: document.title };
  }), { same: true, open: true, typed: 'Jo', chosen: 'Banks', order: 'h1,i,p,a', color: 'rgb(16, 32, 48)', title: 'High tides' });
  // What was being read is still in the same place, though the page got longer above it.
  assert.ok(await at() >= 900, 'the page didn’t jump up');
  // With the same styles nothing that moves begins again.
  const turned = await inner.evaluate(() => Number(document.getAnimations()[0]!.currentTime));
  await show({ html: made({ title: 'Low tides', extra: '<p>New words, over what is on screen</p>', color: '#102030' }) }); await frame.getByRole('heading', { name: 'Low tides' }).waitFor({ state: 'attached' });
  assert.ok(await inner.evaluate(() => Number(document.getAnimations()[0]!.currentTime)) >= turned);
  await show({ html: made({ title: 'Low tides' }) }); await frame.getByText('New words').waitFor({ state: 'detached' }); assert.equal(await inner.evaluate(() => document.querySelector('details')!.open), true);
  // Whether a visitor opened a part is theirs. Whether a box is there is the page’s.
  const box = (open: string) => `<dialog${open}>Closed on Monday</dialog>`, seen = () => frame.getByText('Closed on Monday');
  await show({ html: made({ title: 'Low tides', extra: box('') }) }); await seen().waitFor({ state: 'attached' }); assert.equal(await seen().isVisible(), false); await show({ html: made({ title: 'Low tides', extra: box(' open') }) }); await seen().waitFor(); await show({ html: made({ title: 'Low tides', extra: box('') }) }); await seen().waitFor({ state: 'hidden' });
  // Something put in among others of its kind doesn’t turn them into each other.
  await show({ html: made({ title: 'Low tides', extra: '<details><summary>Rooms</summary><p>North</p></details><section>None</section>' }) }); await frame.getByText('Rooms').waitFor();
  assert.deepEqual(await inner.evaluate(() => { const w = window as any; return [[...document.querySelectorAll('details')].map(d => d.open), w.kept.every((e: Element) => e.isConnected), document.querySelectorAll('section')[1]!.textContent]; }), [[false, true], true, 'One']);
  await close();
});

test('the page’s own marks on html and body are there, and go again', async () => {
  const { inner, show, frame, close } = await open({ body: ' class="front" data-room="north"', html: ' class="wide"' });
  const worn = () => inner.evaluate(() => [document.documentElement.className, document.body.className, document.body.dataset.room ?? null, document.documentElement.dataset.wbMode, document.querySelectorAll('meta[name=color-scheme]').length]);
  assert.deepEqual(await worn(), ['wide', 'front', 'north', 'browse', 1]);
  await show({ html: made({ title: 'Other', body: ' class="back"' }) }); await frame.getByRole('heading', { name: 'Other' }).waitFor(); assert.deepEqual(await worn(), ['', 'back', null, 'browse', 1]);
  await show({ mode: 'edit', html: made({ title: 'Third', body: ' class="edit"' }) }); await frame.getByRole('heading', { name: 'Third' }).waitFor(); assert.deepEqual((await worn()).slice(0, 4), ['', 'edit', null, 'edit']);
  await close();
});

test('a link to a part goes there, Back and Forward return to the place at each step, and another page begins at its top', async () => {
  const { page, frame, inner, show, at, to, close } = await open({ html: ' style="scroll-behavior:smooth"' }), went = (to: string) => page.waitForFunction((to: string) => (window as any).went === to, to), still = async (y: number) => { await inner.waitForFunction((y: number) => Math.abs(scrollY - y) < 2, y); };
  const words = { html: ' style="scroll-behavior:smooth"' }, quick = (y: number) => inner.evaluate((y: number) => scrollTo({ top: y, behavior: 'instant' }), y), deep = () => inner.waitForFunction(() => Math.abs(document.getElementById('deep')!.getBoundingClientRect().top) < 2);
  /** Until a page that glides has come to its place. */
  const rest = () => inner.evaluate(async () => { for (let was = -1; was !== scrollY;) { was = scrollY; await new Promise(ok => setTimeout(ok, 120)); } });
  let n = 0; const go = (step: string, at: string | null, back = false, more: object = {}) => show({ ...more, land: { n: ++n, step, at, back } });
  await go('a', null); await frame.getByRole('link', { name: 'Deep' }).click(); await went('#deep'); assert.equal(await at(), 0, 'the admin decides');
  await go('b', 'deep'); await deep(); await rest(); const part = await at();
  await go('c', 'tail'); await inner.waitForFunction((y: number) => scrollY > y + 500, part); await rest(); const end = await at();
  // Three places on one page, and each step has its own.
  await go('b', 'deep', true); await still(part); await go('a', null, true); await still(0); await go('c', 'tail', true); await still(end); await go('a', null, true); await still(0);
  await quick(700); await go('d', null, false, { path: '/next', html: made({ ...words, title: 'Next one' }) }); await frame.getByRole('heading', { name: 'Next one' }).waitFor(); assert.equal(await at(), 0, 'it is there at once, however softly the site scrolls');
  await go('a', null, true, { path: '/', html: made(words) }); await still(700);
  await go('e', 'deep', false, { path: '/next', html: made({ ...words, title: 'Next one' }) }); await deep();
  // A change after that doesn’t fetch anyone back.
  await quick(300); await show({ html: made({ ...words, title: 'Next two' }) }); await frame.getByRole('heading', { name: 'Next two' }).waitFor({ state: 'attached' }); await still(300);
  await go('f', 'nowhere'); await inner.waitForTimeout(100); assert.equal(await at(), 300, 'a part that isn’t there moves nothing'); await go('g', ''); await still(0);
  await show({ html: made({ ...words, extra: '<a>Only a name</a>' }) }); await page.evaluate('window.went = null'); await frame.getByText('Only a name').click(); await inner.waitForTimeout(100); assert.equal(await page.evaluate('window.went'), null, 'without an address it is no link');
  // After a reload nothing is known of a step but its address.
  await quick(200); await go('h', 'deep', true); await deep();
  await close();
});

test('going back to editing finds the marks of the page as it is now', async () => {
  const { frame, inner, show, close } = await open();
  await show({ html: made({ title: 'Changed' }).replace('title:r', 'title:s') }); await frame.locator('[data-wb-occurrence="title:s"]').waitFor(); await show({ mode: 'edit' });
  await frame.locator('[data-wb-occurrence="title:s"][tabindex="0"]').waitFor();
  // What was open stays open when editing begins, at each change while it goes on, and when it ends.
  await show({ mode: 'browse' }); await frame.getByText('Hours').click(); const opened = () => inner.evaluate(() => document.querySelector('details')!.open); assert.equal(await opened(), true);
  await show({ mode: 'edit', html: made({ title: 'Edited' }) }); await frame.getByRole('heading', { name: 'Edited' }).waitFor(); assert.equal(await opened(), true); await show({ html: made({ title: 'Again', card: 'Sands' }) }); await frame.getByRole('heading', { name: 'Again' }).waitFor(); assert.equal(await opened(), true);
  await show({ mode: 'browse', html: made({ title: 'Seen' }) }); await frame.getByRole('heading', { name: 'Seen' }).waitFor(); assert.equal(await opened(), true);
  await close();
});
