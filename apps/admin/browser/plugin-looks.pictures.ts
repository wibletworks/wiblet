// Draws plugin-looks-page.tsx in Chromium and keeps a picture of each look: node --import tsx browser/plugin-looks.pictures.ts <folder>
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
const out = await build({ entryPoints: [fileURLToPath(new URL('plugin-looks-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>';
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url!, 'http://here'), brand = brandFile(pathname);
  const [type, body] = brand ? [brand.type, brand.bytes] : pathname === '/app.js' ? ['text/javascript', file('.js')] : pathname === '/app.css' ? ['text/css', file('.css')] : ['text/html', page];
  res.writeHead(200, { 'content-type': type }).end(body);
});
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

const LOOKS: [name: string, look: string, at: string, both?: true][] = [
  ['forms', '', '#/forms', true], ['no-forms', 'noforms', '#/forms'], ['list', '', '#/forms/all', true], ['one-form', '', '#/forms/contact'], ['one', '', '#/forms/all/new/s14', true], ['one-with-trouble', '', '#/forms/all/new/s13'],
  ['picked', 'picked', '#/forms/all', true], ['export', 'export', '#/forms/all'], ['reader', 'reader', '#/forms/all/new/s14'], ['empty', 'empty', '#/forms/all', true], ['nothing-left', '', '#/forms/contact/aside'], ['not-found', 'notfound', '#/forms/all'],
  ['reading', 'reading', '#/forms/all'], ['failed', 'failed', '#/forms/all', true], ['stale', 'stale', '#/forms/all'], ['off', 'off', '#/forms/all', true], ['too-much', 'long', '#/forms/all', true], ['too-much-open', 'long', '#/forms/all/new/s99', true],
  ['forms-settings', '', '#/settings/forms', true], ['one-settings', '', '#/settings/forms/hall', true], ['one-settings-pages', '', '#/settings/forms/contact', true], ['forms-settings-no-line', 'noline', '#/settings/forms'], ['forms-settings-no-mail', 'nomail', '#/settings/forms/hall'],
  ['single', 'single', '#/forms', true], ['single-settings', 'single', '#/settings/forms', true], ['thirty', 'thirty', '#/forms', true], ['thirty-list', 'thirty', '#/forms/all'], ['thirty-settings', 'thirty', '#/settings/forms', true], ['kit', 'kit', '#/forms', true], ['kit-list', 'kit', '#/forms/all'], ['partial', 'partial', '#/forms/all', true], ['partial-open', 'partial', '#/forms/all/new/s14'], ['some-failed', 'some', '#/forms/all', true], ['bookings-settings', '', '#/settings/bookings', true], ['email', '', '#/settings/email', true], ['email-first', 'bare', '#/settings/email', true], ['email-refused', 'refused', '#/settings/email', true], ['email-key', 'key', '#/settings/email', true], ['email-key-refused', 'keyrefused', '#/settings/email'], ['email-failed', 'failed', '#/settings/email'], ['email-denied', 'denied', '#/settings/email'],
];
const hand = { hasTouch: true, isMobile: true }, HOW = { day: { viewport: { width: 1280, height: 800 } }, ink: { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }, phone: { viewport: { width: 390, height: 844 }, ...hand }, 'phone-ink': { viewport: { width: 390, height: 844 }, ...hand, colorScheme: 'dark' }, small: { viewport: { width: 320, height: 640 }, ...hand } };
const browser = await chromium.launch(); let wrong = 0;
for (const [how, options] of Object.entries(HOW)) {
  const context = await browser.newContext(options);
  for (const [name, look, at, both] of LOOKS) {
    if (how !== 'day' && !both) continue;
    const tab = await context.newPage(); tab.on('pageerror', (e: Error) => { wrong++; console.error(`${name} ${how}: ${e.message}`); });
    await tab.goto(`${url}?look=${look}${at}`); await tab.locator('h1').first().waitFor(); await tab.waitForTimeout(700);
    const wide = await tab.evaluate("[...document.querySelectorAll('html,main,.wb-body,.wb-pane-in,.wb-card,.wb-dialog')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.className || e.tagName} ${e.scrollWidth}>${e.clientWidth}`)");
    if (wide.length) { wrong++; console.error(`${name} ${how}: wider than its place: ${wide.join(', ')}`); }
    if (how !== 'small') await tab.screenshot({ path: join(folder, `${name}-${how}.png`) });
    if (name.includes('settings') || name === 'email') { await tab.setViewportSize({ width: options.viewport.width, height: 1500 }); if (how !== 'small') await tab.screenshot({ path: join(folder, `${name}-${how}-whole.png`) }); }
    await tab.close();
  }
  await context.close();
}
await browser.close(); server.close(); console.log(`${wrong} wrong`);
