// Pictures of the release screens, with invented content. A trial branch only.
import { createRequire } from 'node:module';
import { join } from 'node:path';
const root = process.argv[2]!, { start } = await import(join(root, 'apps/admin/example/serve.ts')), { moved } = await import(join(root, 'apps/admin/browser/still.ts'));
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const { build } = createRequire(join(root, 'apps/admin/package.json'))('esbuild'), { createServer } = await import('node:http');
const out = await build({ entryPoints: [join(root, 'apps/admin/browser/releases-page.tsx')], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
const file = (ext: string) => out.outputFiles.find((f: any) => f.path.endsWith(ext))!.contents;
const server = createServer((req, res) => { const ext = /\.(js|css)$/.exec(req.url!)?.[0]; res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' }).end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Releases</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>'); });
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); const list = `http://127.0.0.1:${(server.address() as any).port}/`;
const site = await start(0), b = await chromium.launch();
const say = (name: string, buf: Buffer) => { const t = buf.toString('base64'); console.log(`@@ ${name} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); };
const post = (path: string, body: object = {}) => fetch(`${site.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
for (const [tail, options] of [['', { viewport: { width: 1280, height: 900 } }], ['-phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }], ['-ink', { viewport: { width: 1280, height: 900 }, colorScheme: 'dark' }]] as [string, object][]) {
  await post('example/reset');
  const p = await (await b.newContext(options)).newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e: Error) => console.log('PAGE ERROR', tail, e.message));
  const shot = async (n: string) => { await p.waitForTimeout(350); say(n + tail, await p.screenshot({ type: 'jpeg', quality: 80 })); if (await p.evaluate('document.documentElement.scrollWidth > innerWidth')) console.log('WIDE', n + tail); };
  const step = async (n: string, act: () => Promise<unknown>) => { try { console.log(`MOVED ${n}${tail}:`, JSON.stringify(await moved(p, act))); } catch (e) { console.log('step Error', n + tail, String(e).slice(0, 300)); } await shot(n); };
  const button = (name: string | RegExp) => p.getByRole('button', { name }).first();
  try {
    await p.goto(site.url + '#/changes'); await p.waitForTimeout(900); await shot('r1-changes');
    await p.goto(site.url + '#/exhibitions/tides'); await p.reload(); await p.locator('h1').first().waitFor(); await p.getByRole('link', { name: /^Review/ }).first().click();
    await button(/^Show changes/).waitFor(); await shot('r2-review');
    await step('r3-tick', () => p.getByRole('checkbox', { name: /^Everything/ }).first().click());
    await step('r4-open', () => button(/^Show changes/).click());
    await button(/^Send .* for approval/).click(); await p.getByRole('heading', { name: 'Waiting for approval' }).waitFor(); await shot('r5-copy');
    await post('example/actor', { name: 'Kit' }); await p.reload(); await button(/^Approve/).waitFor(); await shot('r6-approve');
    await step('r7-approved', async () => { await button(/^Approve/).click(); await p.getByRole('heading', { name: 'Approved, not published' }).waitFor(); });
    await step('r8-published', async () => { await button(/^Publish/).click(); await p.getByRole('heading', { name: 'Published and checked' }).waitFor(); });
    await p.evaluate(() => { document.querySelector('.wb-body')!.scrollTop = 500; }); await shot('r9-lower');
    await p.goto(list); await button(/^Bring back/).waitFor(); await shot('r10-list');
    await step('r11-window', () => p.getByRole('button', { name: 'Bring back t-1' }).click());
    await p.goto(list + '?linked'); await button(/^Include/).waitFor(); await shot('r12-linked');
    await p.goto(list + '?review'); await button(/^Send/).waitFor(); await shot('r13-design');
  } catch (e) { console.log('step Error', tail, String(e).slice(0, 400)); await shot('r-error'); }
}
await b.close(); await site.stop(); process.exit(0);
