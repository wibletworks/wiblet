import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [repo, out, when] = process.argv.slice(2) as [string, string, string]; mkdirSync(out, { recursive: true });
const { stand } = await import(pathToFileURL(resolve(repo, 'apps/admin/browser/example-server.ts')).href);
const { recode } = await import(pathToFileURL(resolve(repo, 'apps/admin/browser/site-code.ts')).href);
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const site: any = await stand('gallery'), browser = await chromium.launch();
const WIDE = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const LOOKS = { 'computer-day': WIDE, 'computer-ink': { ...WIDE, colorScheme: 'dark' }, 'phone-day': PHONE, 'phone-ink': { ...PHONE, colorScheme: 'dark' } };
const none = () => { const main = site.collections.find((c: any) => c.main).id; for (const [id, e] of Object.entries<any>(site.content.entries)) if (e.collection === main) { delete site.content.entries[id]; delete site.published[id]; } };
const SHOTS: { name: string; at: string; first?: () => void; act?: (page: any, look: string) => Promise<unknown> }[] = [
  { name: 'no-pages', at: '#/pages', first: none },
];
for (const s of SHOTS) for (const [look, how] of Object.entries(LOOKS)) {
  site.begin(); site.owns = true; s.first?.();
  const context = await browser.newContext(how), page = await context.newPage(); page.setDefaultTimeout(4000); await recode(page, 'export const pages = () => []; export const { render } = t;');
  await page.goto(`${site.url}${s.at}`); await page.waitForTimeout(1500); await s.act?.(page, look).catch((e: Error) => console.log('ACT', s.name, look, e.message.slice(0, 200))); await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, `${s.name}-${look}-${when}.png`) }); await context.close();
}
await browser.close(); site.stop(); process.exit(0);
