import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guides } from '../guides.ts';
import { serve } from '../start.mts';

// The built site in Chromium. Build it first: `node tools/docs-site/start.mts --build-only`.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const all = guides(), WIDE = { width: 1280, height: 860 }, PHONE = { width: 390, height: 844 };
let site: Awaited<ReturnType<typeof serve>>, browser: any;
before(async () => { site = await serve(fileURLToPath(new URL('../dist/', import.meta.url)), 0); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await site?.stop(); });

/** A page that notes every request to somewhere else and every error. */
async function visit(path: string, options: object = {}) {
  const context = await browser.newContext({ viewport: WIDE, ...options }), page = await context.newPage(), wrong: string[] = [];
  page.setDefaultTimeout(5000);
  page.on('request', (request: any) => { if (!request.url().startsWith(`${site.origin}/`) && !request.url().startsWith('data:')) wrong.push(request.url()); });
  page.on('pageerror', (error: Error) => wrong.push(String(error)));
  page.on('console', (message: any) => { if (message.type() === 'error') wrong.push(message.text()); });
  await page.goto(site.origin + path);
  await page.locator('html[data-has-hydrated="true"]').waitFor();
  return { page, wrong, close: () => context.close() };
}
const picture = async (page: any, name: string) => { if (process.env.WIBLET_PICTURES) await page.screenshot({ path: join(process.env.WIBLET_PICTURES, `${name}.png`) }); };

for (const [name, viewport] of [['a computer', WIDE], ['a phone', PHONE]] as const) test(`every guide opens on ${name}, fits its width and asks nobody else for anything`, async () => {
  const { page, wrong, close } = await visit('/', { viewport });
  for (const guide of all) {
    await page.goto(site.origin + guide.slug);
    assert.equal(await page.locator('h1').count(), 1, guide.slug);
    const { inside, width } = await page.evaluate(() => ({ inside: document.documentElement.scrollWidth, width: innerWidth }));
    assert.ok(inside <= width, `${guide.slug} is ${inside} wide on ${width}`);
    assert.equal(await page.locator('.plan-note').count(), guide.plan ? 1 : 0, guide.slug);
    assert.equal(await page.locator('.preview-note').count(), guide.preview ? 1 : 0, guide.slug);
  }
  assert.deepEqual(wrong, []);
  await close();
});

for (const colorScheme of ['light', 'dark'] as const) test(`the logo and the tab’s icon come with the site in the ${colorScheme} scheme`, async () => {
  const { page, wrong, close } = await visit('/use/', { colorScheme }), logo = page.locator('.navbar__logo img:visible');
  await page.getByRole('link', { name: 'Wiblet', exact: true }).first().waitFor();
  assert.deepEqual(await logo.evaluateAll((all: any[]) => all.map(e => [e.currentSrc.split('/').pop(), e.naturalWidth > 0, e.offsetHeight])), [[colorScheme === 'dark' ? 'lockup-product-night.svg' : 'lockup-product.svg', true, 32]]);
  for (const href of await page.locator('link[rel*=icon]').evaluateAll((all: any[]) => all.map(e => e.href))) { const said = await page.request.get(href); assert.equal(said.status(), 200, href); assert.match(said.headers()['content-type'], /^image\//, href); }
  await picture(page, `logo-${colorScheme}`); assert.deepEqual(wrong, []); await close();
});

for (const [colorScheme, viewport] of [['light', WIDE], ['dark', PHONE]] as const) test(`each part opens with its worker in the ${colorScheme} scheme at ${viewport.width}px, and no other guide has one`, async () => {
  const { page, wrong, close } = await visit('/', { colorScheme, viewport }), seen = async () => page.locator('.worker:visible').evaluateAll((all: any[]) => all.map(e => [e.currentSrc.split('/').pop(), e.naturalWidth > 0, e.offsetHeight, e.alt]));
  const look = colorScheme === 'dark' ? 'night' : 'day';
  for (const [slug, name] of [['/', 'runner'], ['/use/', 'editor'], ['/build/', 'compositor'], ['/agents/', 'machinist'], ['/maintain/', 'lamplighter'], ['/use/messages/', '']] as const) {
    await page.goto(site.origin + slug); assert.deepEqual(await seen(), name ? [[`${name}-${look}.svg`, true, 160, '']] : [], slug); assert.equal(await page.locator('h1').count(), 1);
    await picture(page, `opens-${slug.replaceAll('/', '') || 'start'}-${colorScheme}`);
  }
  assert.deepEqual(wrong, []);
  await page.goto(`${site.origin}/no-such-guide/`); await page.getByRole('heading', { name: 'There is no guide here', level: 1 }).waitFor(); assert.deepEqual(await seen(), [[`editor-${look}.svg`, true, 160, '']]);
  assert.equal(await page.title(), 'There is no guide here | Wiblet'); await picture(page, `lost-${colorScheme}`); await page.getByRole('link', { name: 'the start' }).click(); await page.waitForURL(`${site.origin}/`); await close();
});

for (const colorScheme of ['light', 'dark'] as const) test(`text can be read in the ${colorScheme} scheme`, async () => {
  const { page, close } = await visit('/', { colorScheme });
  for (const path of ['/', '/use/', '/build/', '/build/server/', '/maintain/architecture/01-core/']) {
    await page.goto(site.origin + path);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), colorScheme);
    if (path === '/') { await page.locator('.search-open').click(); await page.locator('dialog [role=searchbox]').fill('publish'); await page.locator('dialog li').first().waitFor(); }
    const faint: string[] = await page.evaluate(() => {
      const parse = (color: string) => { const [r = 0, g = 0, b = 0, a = 1] = color.match(/[\d.]+/g)!.map(Number); return { r, g, b, a }; };
      const light = ({ r, g, b }: { r: number; g: number; b: number }) => { const [x, y, z] = [r, g, b].map(value => { const part = value / 255; return part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4; }); return .2126 * x! + .7152 * y! + .0722 * z!; };
      const found = new Set<string>(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const element = node.parentElement!;
        if (!node.textContent!.trim() || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || element.closest('.hash-link, script, style')) continue;
        let color = parse(getComputedStyle(element).color);
        const layers: { r: number; g: number; b: number; a: number }[] = [];
        for (let at: Element | null = element; at; at = at.parentElement) { const back = parse(getComputedStyle(at).backgroundColor); layers.push(back); if (back.a === 1) break; }
        const over = (top: typeof color, under: typeof color) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
        const back = layers.reverse().reduce((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 });
        color = over(color, back);
        const [high, low] = [light(color), light(back)].sort((a, b) => b - a), ratio = (high! + .05) / (low! + .05);
        if (ratio < 4.5) found.add(`${ratio.toFixed(2)} ${element.tagName}.${element.className} ${node.textContent!.trim().slice(0, 30)}`);
      }
      return [...found];
    });
    assert.deepEqual(faint, [], path);
  }
  await close();
});

test('search works by keyboard and goes to the right heading', async () => {
  const { page, wrong, close } = await visit('/use/');
  const box = page.getByRole('searchbox', { name: 'Search the guides' }), status = page.locator('dialog [role=status]'), focused = () => page.evaluate(() => document.activeElement?.className ?? '');
  await page.keyboard.press('/');
  await box.waitFor();
  assert.match(await status.textContent(), /^Try a task/);
  await page.keyboard.type('no answer from the server');
  await page.locator('dialog li mark').first().waitFor();
  assert.match(await status.textContent(), /^(\d+|The best \d+ of \d+) results\./);
  assert.match(await page.locator('dialog li').first().textContent(), /Use Wiblet.*If the connection drops/);
  await picture(page, 'search');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/use/#if-the-connection-drops');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.waitForFunction(() => { const top = document.getElementById('if-the-connection-drops')!.getBoundingClientRect().top; return top >= 40 && top < innerHeight / 2; });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'if-the-connection-drops', 'reading goes on from there');
  await page.keyboard.press('Control+k');
  const absent = 'zebrafjord quartzwhisk'; // Neither word nor its stem should occur in the guides.
  await box.fill(absent);
  assert.equal((await status.textContent()).trim(), 'Nothing found in the guides.');
  await page.keyboard.type(' a/b');
  assert.equal(await box.inputValue(), `${absent} a/b`, 'a slash can be typed');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.locator('.search-open').focus(); await page.keyboard.press('Enter'); await box.waitFor(); await page.keyboard.press('Escape');
  assert.equal(await focused(), 'search-open', 'focus goes back');
  assert.deepEqual(wrong, []);
  await close();
});

test('plans stay out of search until they are asked for', async () => {
  const { page, close } = await visit('/');
  await page.locator('.search-open').click();
  await page.getByRole('searchbox').fill('plugin quarantine');
  const results = page.locator('dialog li'), plans = page.locator('dialog li', { hasText: 'Maintain ·' });
  await page.waitForFunction(() => !document.querySelector('dialog [role=status]')!.textContent!.startsWith('Loading'));
  assert.equal(await plans.count(), 0);
  await page.getByRole('checkbox', { name: /plans and records/ }).check();
  await plans.first().waitFor();
  assert.ok(await results.count());
  await close();
  const { page: other, close: end } = await visit('/maintain/'), box = other.getByRole('checkbox', { name: /plans and records/ });
  await other.keyboard.press('/');
  assert.ok(await box.isChecked(), 'they are wanted there');
  await other.keyboard.press('Escape');
  await other.locator('.navbar').getByRole('link', { name: 'Use Wiblet' }).click();
  await other.getByRole('heading', { level: 1, name: 'Use Wiblet' }).waitFor(); // The address changes before the page does.
  await other.keyboard.press('/');
  assert.ok(!await box.isChecked(), 'and not after leaving');
  await end();
});

test('if the search file doesn’t arrive, it says so and can be tried again', async () => {
  const { page, close } = await visit('/');
  await page.route('**/search.json', (route: any) => route.abort());
  await page.locator('.search-open').click();
  await page.getByRole('searchbox').fill('publish');
  await page.getByText('Search didn’t load.').waitFor();
  await page.unroute('**/search.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('dialog li').first().waitFor();
  await close();
});

test('the first Tab offers the way past the menu', async () => {
  const { page, close } = await visit('/build/server/');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Skip to main content');
  await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('main')), 'then the guide itself');
  await close();
});

test('a phone has the menu, search and a readable guide', async () => {
  const { page, wrong, close } = await visit('/', { viewport: PHONE, hasTouch: true, isMobile: true });
  await picture(page, 'phone');
  await page.getByRole('button', { name: 'Toggle navigation bar' }).click();
  await page.locator('.navbar-sidebar').getByRole('link', { name: 'Everyday tasks' }).or(page.locator('.navbar-sidebar').getByRole('link', { name: 'Use Wiblet' })).first().waitFor();
  await page.goto(`${site.origin}/use/`);
  await picture(page, 'phone-guide');
  await page.locator('.search-open').click();
  await page.getByRole('searchbox').fill('frame the cover');
  await page.locator('dialog li').first().waitFor();
  const { box, width } = await page.evaluate(() => { const { left, right } = document.querySelector('dialog')!.getBoundingClientRect(); return { box: [left, right], width: innerWidth }; });
  assert.ok(box[0]! >= 0 && box[1]! <= width);
  await picture(page, 'phone-search');
  await page.locator('dialog li a').first().tap();
  await page.waitForURL('**/use/#frame-the-cover');
  assert.deepEqual(wrong, []);
  await close();
});

test('pictures of a computer, in both schemes', { skip: !process.env.WIBLET_PICTURES }, async () => {
  for (const colorScheme of ['light', 'dark']) { const { page, close } = await visit('/', { colorScheme }); await picture(page, `computer-${colorScheme}`); await page.goto(`${site.origin}/use/`); await picture(page, `guide-${colorScheme}`); await page.goto(`${site.origin}/maintain/architecture/01-core/`); await picture(page, `plan-${colorScheme}`); await close(); }
});
