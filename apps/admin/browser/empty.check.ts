import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';
import { moved } from './still.ts';

/** TRANSPORT DOUBLE. Seven empty screens, over example-server.ts: the heading, a sentence, the drawing, and that nothing moves when that comes. The others use the same part. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('gallery'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => { site.begin(); site.owns = true; });

const WIDE = { viewport: { width: 1280, height: 800 } }, hand = { hasTouch: true, isMobile: true }, PHONE = { viewport: { width: 390, height: 844 }, ...hand };
const LOOKS = { computer: WIDE, 'computer-ink': { ...WIDE, colorScheme: 'dark' }, phone: PHONE, 'phone-ink': { ...PHONE, colorScheme: 'dark' }, small: { viewport: { width: 320, height: 640 }, ...hand } };
const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const says = (path: string, said: object) => () => { site.says[path] = [said, 200]; };

const SCREENS: { name: string; at: string; title: string; drawing: string; first?: () => void; act?: (page: Page) => Promise<unknown> }[] = [
  { name: 'nothing-to-publish', at: '#/changes', title: 'Nothing here differs from Test site', drawing: 'bundle' },
  { name: 'nothing-found', at: '#/exhibitions', title: 'No exhibitions have “zebra”.', drawing: 'proof', act: page => page.getByRole('searchbox').fill('zebra') },
  { name: 'nothing-left', at: '#/exhibitions', title: 'None of the exhibitions needs a look.', drawing: 'proof', act: page => page.getByRole('link', { name: /^Needs a look/ }).click() },
  { name: 'no-media', at: '#/pictures', title: 'No pictures yet', drawing: 'tray', first: says('GET /api/pictures', { mayAdd: true, pictures: [] }) },
  { name: 'no-releases', at: '#/releases', title: 'Nothing has been published to Test site yet', drawing: 'drawer', first: says('POST /api/release/history', { releases: [] }) },
  { name: 'no-agents', at: '#/agents', title: 'No agent has access now.', drawing: 'cap', first: () => { says('GET /api/installation', { owner: true, site: { id: site.id, name: site.name, digest: 'example' }, collections: [], plugins: [], tool: 'pnpm wiblet' })(); says('GET /api/agents', { owner: true, agents: [] })(); } },
  { name: 'no-site', at: '', title: 'Nothing here yet', drawing: 'ink-pot', first: says('GET /api/installation', { owner: false, site: null, tool: 'pnpm wiblet' }) },
];

for (const [look, how] of Object.entries(LOOKS)) test(`${look}: an empty screen has its words and one drawing, which moves nothing when it comes`, async () => {
  const wrong: string[] = [];
  for (const s of SCREENS) {
    site.begin(); site.owns = true; s.first?.();
    const context = await browser.newContext(how), page: Page = await context.newPage(); page.setDefaultTimeout(5000);
    let come = () => {}; const until = new Promise<void>(ok => { come = ok; });
    await page.route('**/workbench/brand/spots/**', async (route: any) => { await until; await route.continue(); });
    try {
      await page.goto(`${site.url}${s.at}`, { waitUntil: 'domcontentloaded' }); await page.locator('h1').first().waitFor(); await s.act?.(page);
      const empty = page.locator('.wb-empty').filter({ hasText: s.title }), spot = empty.locator('.wb-spot'); await empty.waitFor();
      assert.deepEqual(await moved(page, async () => { come(); await page.waitForFunction("(() => { const e = document.querySelector('.wb-empty .wb-spot'); return e && e.complete && e.naturalWidth > 0; })()"); }), []);
      const [seen] = await spot.evaluateAll((all: any[]) => all.map(e => ({ src: new URL(e.currentSrc).pathname, box: [e.width, e.height], alt: e.alt })));
      assert.deepEqual(seen, { src: `/workbench/brand/spots/${s.drawing}-${look.endsWith('ink') ? 'night' : 'day'}.svg`, box: [112, 112], alt: '' });
      assert.equal(await page.locator('.wb-spot').count(), 1); assert.match(await empty.locator('p').innerText(), /\.$/); assert.ok(await empty.locator('a, button').count() <= 1, 'one thing to do at most');
      assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'nothing is wider than the screen');
    } catch (error) { wrong.push(`${s.name}: ${(error as Error).message}\n${await page.locator('body').innerText().catch(() => '')}`); }
    await shot(page, `empty-${s.name}-${look}`); await context.close();
  }
  assert.deepEqual(wrong, []);
});

test('what can’t be read, and what isn’t shared with someone, has plain words and no drawing', async () => {
  for (const [said, title] of [[503, /^Can’t read/], [[{ mayAdd: false, pictures: [] }, 200], /^No pictures yet$/]] as const) {
    const context = await browser.newContext(WIDE), page: Page = await context.newPage(); page.setDefaultTimeout(5000);
    site.begin(); site.says['GET /api/pictures'] = said as number; await page.goto(`${site.url}#/pictures`); await page.locator('.wb-empty h2').getByText(title).waitFor();
    assert.equal(await page.locator('.wb-spot').count(), 0); await shot(page, `empty-plain-${said === 503 ? 'unread' : 'unshared'}`); await context.close();
  }
});

test('Changes keeps its place while its list is read again, and says that it is', async () => {
  const context = await browser.newContext(PHONE), page: Page = await context.newPage(); page.setDefaultTimeout(5000);
  await page.goto(`${site.url}#/changes`); await page.getByRole('heading', { name: 'Nothing here differs from Test site' }).waitFor(); await page.waitForTimeout(300);
  // Someone else publishes, so the screen’s own look finds another answer and reads the list again. Each answer takes long enough to be seen.
  const says = (words: string) => page.locator('.wb-empty').getByText(words).waitFor();
  await page.route('**/api/release/compare', async (route: any) => { await new Promise(ok => setTimeout(ok, 700)); await route.continue(); }); site.generation++;
  assert.deepEqual(await moved(page, async () => { await page.evaluate("void dispatchEvent(new Event('focus'))"); await says('Reading the list again…'); await says('What you change next is listed here until it is published.'); }), []);
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await context.close();
});
