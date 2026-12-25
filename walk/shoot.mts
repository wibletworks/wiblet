import { createRequire } from 'node:module';
import { join } from 'node:path';
import { stand } from '../apps/admin/browser/example-server.ts';
import { owned } from '../apps/admin/browser/structure-world.ts';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const site = await stand('quarry-steps'); owned(site); const b = await chromium.launch(), out = process.env.WIBLET_SHOTS!;
type P = any;
const none = async (_: P) => {}, tall = async (p: P) => { await p.setViewportSize({ width: p.viewportSize().width, height: 1500 }); };
const about = (p: P) => p.getByRole('complementary', { name: 'The chosen field' }), yes = (p: P) => p.getByRole('dialog').getByRole('button', { name: 'Put away' }).click(), known = (p: P) => p.getByRole('dialog').getByText(/^On 3 exhibitions|Nothing shows it/).waitFor();
const jobs: [string, string, (p: P) => Promise<unknown>][] = [
  ['1-field', '#/structure/exhibition/lender', none], ['2-collection', '#/structure/artist', none], ['3-more', '#/structure/exhibition', async p => { await p.getByRole('button', { name: 'More for Lender' }).click(); }],
  ['4-window', '#/structure/exhibition/artist', async p => { await about(p).getByRole('button', { name: 'Put away' }).click(); await known(p); }],
  ['5-window-collection', '#/structure/artist', async p => { await p.getByRole('button', { name: 'Put artists away' }).click(); await known(p); }],
  ['6-away-fields', '#/structure/exhibition', none], ['7-away-field', '#/structure/exhibition/lender', none], ['8-list', '#/structure', none], ['9-address', '#/structure/artist', none],
  ['10-back', '#/structure/artist', async p => { await p.getByRole('button', { name: 'Bring them back' }).click(); }], ['11-changes', '#/changes', async p => { await p.getByRole('button', { name: 'Show changes in Slow granite' }).click(); await p.waitForTimeout(500); }], ['12-add', '#/structure/exhibition', async p => { await p.getByRole('button', { name: 'Add a field' }).click(); }],
];
const put = (n: number) => { if (n === 5) { const k = (id: string) => site.collections.find(c => c.id === id)!; site.change!({ make: 'away', collection: 'exhibition', base: k('exhibition').revision, field: 'lender' }, 'a'); site.change!({ make: 'away', collection: 'artist', base: k('artist').revision, links: ['artist', 'written-by'] }, 'b'); } };
const looks = [['', { viewport: { width: 1280, height: 800 } }], ['-phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }], ['-ink', { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }]] as const;
for (const [n, [name, hash, act]] of jobs.entries()) { put(n); await Promise.all(looks.map(async ([tail, o]) => {
  if (tail === '-ink' && !/^[57]-/.test(name)) return;
  const c = await b.newContext(o), p = await c.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e: Error) => console.log('PAGE ERROR', name, e.message));
  try { await p.goto(`${site.url}${hash}`); await p.locator('h1').first().waitFor(); await p.waitForTimeout(700); await act(p); await p.waitForTimeout(300); } catch (e) { console.log('STEP ERROR', name + tail, String(e).slice(0, 300)); }
  await p.screenshot({ path: `${out}/${name}${tail}.png` });
  if (tail === '-phone' && /^(2|6|11)-/.test(name)) { await tall(p); await p.waitForTimeout(200); await p.screenshot({ path: `${out}/${name}${tail}-whole.png` }); }
  if (await p.evaluate('document.documentElement.scrollWidth > innerWidth')) console.log('WIDE', name + tail);
  await c.close();
})); }
await b.close(); site.stop(); process.exit(0);
