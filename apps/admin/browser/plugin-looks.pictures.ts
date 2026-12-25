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
const { stand: project } = await import('./example-server.ts'), { stand } = await import('./first-launch-stand.ts');
const home = await project('quarry-steps'); Object.assign(home, { name: 'Ninefold Yard', owns: true, fresh: true }); for (const [id, e] of Object.entries(home.content.entries)) if ((e as any).collection === 'exhibition') delete home.content.entries[id];
const site = await stand(), browser = await chromium.launch(); let wrong = 0;
const icons = "JSON.stringify([...document.querySelectorAll('.wb-side .wb-icon, .wb-side .wb-brand img, .wb-side picture')].map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)]; }))";
const wide = "[...document.querySelectorAll('html,main,.wb-body,.wb-card')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.className || e.tagName} ${e.scrollWidth}>${e.clientWidth}`).join()";
for (const [size, width] of [['wide', 1280], ['narrow', 760]] as const) for (const [name, at] of [['home', home.url], ['source', site.at('source')]]) {
  const context = await browser.newContext({ viewport: { width, height: 800 } }), tab = await context.newPage(); tab.setDefaultTimeout(8000);
  tab.on('pageerror', (e: Error) => { wrong++; console.error(`wrong ${name}: ${e.message}`); });
  try { await tab.goto(at, { waitUntil: 'networkidle' }); await tab.locator('h1').first().waitFor(); await tab.waitForTimeout(500); await tab.screenshot({ path: join(folder, `${name}-${size}-names.png`) });
    const before = await tab.evaluate(icons); await tab.getByRole('button', { name: 'Collapse sidebar', exact: true }).click(); await tab.mouse.move(width - 100, 600); await tab.waitForTimeout(500);
    const after = await tab.evaluate(icons), over = await tab.evaluate(wide); console.log(`${name} ${size}: ${JSON.parse(before).length} icons, ${before === after ? 'none moved' : 'wrong, moved ' + before + ' ' + after}`); if (before !== after) wrong++; if (over) { wrong++; console.error(`wrong ${name} ${size} wider: ${over}`); }
    await tab.screenshot({ path: join(folder, `${name}-${size}-icons.png`) });
    if (name === 'source') { await tab.getByRole('button', { name: 'Look for changes' }).click(); await tab.getByText('Something changed').waitFor(); await tab.screenshot({ path: join(folder, `${name}-${size}-icons-looked.png`) }); }
  } catch (e) { wrong++; console.error(`wrong ${name} ${size}: ${(e as Error).message.split('\n')[0]}`); } await context.close();
}
await browser.close(); site.stop(); home.stop(); console.log(`${wrong} wrong`); process.exit(0);
