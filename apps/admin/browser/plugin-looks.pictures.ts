// Draws plugin-parts-page.tsx in Chromium and keeps a picture of each look: node --import tsx browser/plugin-looks.pictures.ts <folder>
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { brandFile } from '../src/brand/files.ts';

const folder = process.argv[2], from = process.env.WIBLET_PLAYWRIGHT;
if (!folder || !from) throw new Error('Say which folder the pictures go in, and set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
mkdirSync(folder, { recursive: true });
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const out = await build({ entryPoints: [fileURLToPath(new URL('plugin-parts-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>';
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url!, 'http://here'), brand = brandFile(pathname);
  const [type, body] = brand ? [brand.type, brand.bytes] : pathname === '/app.js' ? ['text/javascript', file('.js')] : pathname === '/app.css' ? ['text/css', file('.css')] : ['text/html', page];
  res.writeHead(200, { 'content-type': type }).end(body);
});
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

const { stand } = await import('./example-server.ts'), { owned } = await import('./structure-world.ts');
const site = await stand('quarry-steps'); site.begin(); owned(site);
const browser = await chromium.launch(); let wrong = 0;
const LOOKS: [string, string, boolean][] = [
  ['home', `${site.url}#/`, true], ['pages', `${site.url}#/pages`, true], ['pages-wide', `${site.url}#/pages`, false], ['page', `${site.url}#/exhibitions/tides`, true], ['exhibitions', `${site.url}#/collections/exhibition`, true],
  ['forms', `${url}?look=#/plugins/forms`, false], ['forms-collapsed', `${url}?look=#/plugins/forms`, true], ['one-form', `${url}?look=#/plugins/forms/one/contact`, true], ['one-form-wide', `${url}?look=#/plugins/forms/one/contact`, false],
];
for (const scheme of ['light', 'dark']) for (const [name, at, fold] of LOOKS) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme }), tab = await context.newPage(); tab.setDefaultTimeout(8000);
  tab.on('pageerror', (e: Error) => { wrong++; console.error(`${name}: ${e.message}`); });
  try { await tab.goto(at); await tab.locator('h1').first().waitFor(); await tab.waitForTimeout(900);
    if (fold) { await tab.getByRole('button', { name: 'Collapse sidebar', exact: true }).click(); await tab.mouse.move(900, 500); await tab.evaluate('document.activeElement.blur()'); await tab.waitForTimeout(600); }
  } catch (e) { wrong++; console.error(`wrong ${name}: ${(e as Error).message.split('\n')[0]}`); }
  await tab.screenshot({ path: join(folder, `${name}-${scheme}.png`) }); await context.close();
}
await browser.close(); server.close(); site.stop(); console.log(`${wrong} wrong`); process.exit(0);
