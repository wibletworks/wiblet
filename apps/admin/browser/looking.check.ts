import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** A page that someone only looks at, while it changes. */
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

test('the page’s own marks on html and body are there, and go again', async () => {
  const { inner, show, frame, close } = await open({ body: ' class="front" data-room="north"', html: ' class="wide"' });
  const worn = () => inner.evaluate(() => [document.documentElement.className, document.body.className, document.body.dataset.room ?? null, document.documentElement.dataset.wbMode, document.querySelectorAll('meta[name=color-scheme]').length]);
  assert.deepEqual(await worn(), ['wide', 'front', 'north', 'browse', 1]);
  await show({ html: made({ title: 'Other', body: ' class="back"' }) }); await frame.getByRole('heading', { name: 'Other' }).waitFor(); assert.deepEqual(await worn(), ['', 'back', null, 'browse', 1]);
  await show({ mode: 'edit', html: made({ title: 'Third', body: ' class="edit"' }) }); await frame.getByRole('heading', { name: 'Third' }).waitFor(); assert.deepEqual((await worn()).slice(0, 4), ['', 'edit', null, 'edit']);
  await close();
});
