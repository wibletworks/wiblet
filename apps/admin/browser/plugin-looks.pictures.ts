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
  ['pages', '', '#/pages', true], ['forms', '', '#/forms', true], ['menu-open', '&open', '#/forms', true], ['one-form', '', '#/forms/contact', true], ['one', '', '#/forms/all/new/s14', true], ['thirty', 'thirty', '#/forms', true], ['thirty-open', 'thirty&open', '#/forms', true], ['stage-test', '&stage=Test', '#/forms', true], ['stage-empty', '&stage=Development', '#/forms'],
  ['settings', '', '#/forms/settings', true], ['one-settings', '', '#/forms/hall/settings', true], ['one-settings-pages', '', '#/forms/contact/settings'], ['settings-no-mail', 'nomail', '#/forms/settings'], ['single', 'single', '#/forms', true], ['single-settings', 'single', '#/forms/settings', true], ['kit', 'kit', '#/forms', true],
  ['bookings', '', '#/bookings', true], ['bookings-open', '&open', '#/bookings', true], ['bookings-one', '', '#/bookings/studio'], ['bookings-settings', '', '#/bookings/studio/settings', true],
  ['instead', '&menu=instead', '#/forms', true], ['instead-one', '&menu=instead', '#/forms/all/new/s14'], ['instead-thirty', 'thirty&menu=instead', '#/forms'], ['under', '&menu=under', '#/forms', true], ['under-one', '&menu=under', '#/forms/all/new/s14'], ['under-thirty', 'thirty&menu=under', '#/forms'], ['under-pages', '&menu=under', '#/pages'],
  ['picked', 'picked', '#/forms', true], ['empty', 'empty', '#/forms', true], ['no-forms', 'noforms', '#/forms'], ['not-found', 'notfound', '#/forms/all'], ['reading', 'reading', '#/forms/all'], ['failed', 'failed', '#/forms/all', true], ['stale', 'stale', '#/forms/all'], ['off', 'off', '#/forms/all', true], ['too-much', 'long', '#/forms/all', true], ['too-much-open', 'long', '#/forms/all/new/s99', true], ['partial', 'partial', '#/forms/all', true], ['some-failed', 'some', '#/forms/all', true],
  ['email', '', '#/settings/email', true],
];
const hand = { hasTouch: true, isMobile: true }, HOW = { day: { viewport: { width: 1280, height: 800 } }, ink: { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }, phone: { viewport: { width: 390, height: 844 }, ...hand }, narrow: { viewport: { width: 1000, height: 720 } }, 'phone-ink': { viewport: { width: 390, height: 844 }, ...hand, colorScheme: 'dark' }, small: { viewport: { width: 320, height: 640 }, ...hand } };
const browser = await chromium.launch(); let wrong = 0;
for (const [how, options] of Object.entries(HOW)) {
  const context = await browser.newContext(options); await context.addInitScript("localStorage.setItem('wiblet:sidebar:jo', 'icons')");
  for (const [name, look, at, both] of LOOKS) {
    if (how !== 'day' && !both || !['pages','forms','one-form','one','bookings','settings'].includes(name)) continue;
    const tab = await context.newPage(); tab.on('pageerror', (e: Error) => { wrong++; console.error(`${name} ${how}: ${e.message}`); });
    await tab.goto(`${url}?look=${look}${at}`); await tab.locator('h1').first().waitFor({ state: 'attached' }); await tab.waitForTimeout(700);
    const wide = await tab.evaluate("[...document.querySelectorAll('html,main,.wb-body,.wb-pane-in,.wb-card,.wb-dialog')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.className || e.tagName} ${e.scrollWidth}>${e.clientWidth}`)");
    if (wide.length) { wrong++; console.error(`${name} ${how}: wider than its place: ${wide.join(', ')}`); }
    if (how !== 'small') await tab.screenshot({ path: join(folder, `${name}-${how}.png`) });
    if (name.includes('settings')) { await tab.setViewportSize({ width: options.viewport.width, height: 1500 }); if (how !== 'small') await tab.screenshot({ path: join(folder, `${name}-${how}-whole.png`) }); }
    await tab.close();
  }
  await context.close();
}
for (const [name, at] of [['pages', '#/pages'], ['forms', '#/forms']]) { const tab = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 }); await tab.goto(`${url}?look=${at}`); await tab.waitForTimeout(600); await tab.screenshot({ path: join(folder, `both-${name}-wide.png`) });
  await tab.keyboard.press('['); await tab.waitForTimeout(300); await tab.screenshot({ path: join(folder, `both-${name}-icons.png`) }); await tab.getByRole('link', { name: 'Venues' }).hover(); await tab.waitForTimeout(300); await tab.screenshot({ path: join(folder, `both-${name}-tip.png`) }); await tab.close(); }
// Going from Pages to Forms: what in the sidebar is elsewhere afterwards, and how wide the table is.
for (const [way, look] of [['beside', ''], ['instead', ''], ['under', ''], ['beside', 'thirty'], ['under', 'thirty']]) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const spots = async () => (await tab.evaluate("JSON.stringify([...document.querySelectorAll('.wb-side a')].map(a => [a.textContent.replace(/[0-9]+$/, ''), Math.round(a.getBoundingClientRect().x) + ',' + Math.round(a.getBoundingClientRect().y)]))")) as string;
  await tab.goto(`${url}?look=${look}&menu=${way}#/pages`); await tab.waitForTimeout(300); const before = new Map<string, string>(JSON.parse(await spots()));
  await tab.evaluate("location.hash = '#/forms'"); await tab.waitForTimeout(300); const after = new Map<string, string>(JSON.parse(await spots()));
  const table = await tab.evaluate("Math.round(document.querySelector('.wb-records').getBoundingClientRect().width)"); await tab.evaluate("location.hash = '#/forms/all/new/s14'"); await tab.waitForTimeout(200);
  const free = await tab.evaluate("Math.round(document.querySelector('.wb-pane').getBoundingClientRect().left - document.querySelector('.wb-records').getBoundingClientRect().left)");
  console.log(`MENU ${way} ${look || 'four'}: ${[...before].filter(([k, v]) => after.get(k) !== v).length} of ${before.size} moved or gone, table ${table}, left of an open one ${free}`); await tab.close();
}
await browser.close(); server.close(); console.log(`${wrong} wrong`);
