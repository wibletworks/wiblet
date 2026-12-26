import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';
import { PAGE } from '../src/site.ts';
import { recode } from './site-code.ts';

/** TRANSPORT DOUBLE. The Components screen over example-server.ts, with Quarry Steps’ code made to declare components. The code still runs behind its wall. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('quarry-steps'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => { site.begin(); site.owns = true; });

const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 };
/** The real pages, templates and fields of the site, so what the screen names is what it has. */
const world = () => {
  const find = (part: string) => site.collections.find(c => c.part === part)!, front = find('pages').templates![0]!, setting = find('design').fields[0]!, own = find('pages').fields.at(-1)!;
  return { front, setting, own, pages: Object.values(site.content.entries).filter(e => e.collection === find('pages').id && e.body[PAGE.template] === front.id) };
};
async function open({ at = '#/components', size = WIDE, lines }: { at?: string; size?: { width: number; height: number }; lines?: unknown[] } = {}) {
  const context = await browser.newContext({ viewport: size, ...(size === PHONE ? { hasTouch: true, isMobile: true } : {}) }), errors: string[] = [];
  if (lines) await recode(context, `const { parts: before, ...rest } = t, parts = Object.defineProperty({ ...before }, 'componentReport', { value: ${JSON.stringify(lines)} });\nexport const { pages, render } = t;\nexport { parts };`);
  const page: Page = await context.newPage(); page.setDefaultTimeout(8000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${site.url}${at}`); await page.locator('h1').first().waitFor();
  return { page, close: async () => { assert.deepEqual(errors, []); await context.close(); },
    whole: async () => assert.deepEqual(await page.evaluate('["html",".wb-body"].filter(s => [...document.querySelectorAll(s)].some(e => e.scrollWidth > e.clientWidth))'), []) };
}
const declared = () => { const { front, setting, own } = world(); return [`Alias edge uses ${setting.id}`, 'Variant feature-card/framed uses edge', 'Variant feature-card/plain', 'Variant notice/quiet uses missing-setting',
  `Placement home-feature in body uses feature-card/framed edits edge=${own.id}`, 'Placement notice-bar in shell uses notice/quiet', 'Placement never in body uses feature-card/plain', `Observed home-feature on ${front.id} at /`, `Observed notice-bar on ${front.id} at /`]; };
const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); } };

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, each component has its variants, what they follow and the pages they are on`, async () => {
  const { page, close, whole } = await open({ size, lines: declared() }), { front, setting, own, pages } = world(), list = (name: string) => page.locator('.wb-rows').filter({ hasText: name }).first();
  assert.ok(pages.length > 0, 'the site has a page with the first template');
  await page.getByText('Framed', { exact: true }).waitFor(); await shot(page, `components-${size.width}`);
  await page.getByText(`Follows ${setting.label}`, { exact: true }).waitFor();
  await page.getByText('Follows a setting that no page shows yet').waitFor();
  await page.getByText('Follows no setting', { exact: true }).waitFor();
  await page.getByText(`${front.label}. ${own.label} can differ on each page`).waitFor();
  await page.getByText('Around every page that uses it').waitFor();
  await page.getByText('Not seen on a page').waitFor();
  assert.doesNotMatch(await page.locator('.wb-body').first().innerText(), /missing-setting|undefined/);
  await list('Framed').waitFor(); await whole();
  const link = page.locator('.wb-rows').getByRole('link').first(); await link.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(`!location.hash.startsWith('#/components')`); assert.deepEqual(site.posts.filter(p => !p.path.startsWith('/api/release')), [], 'looking changes nothing');
  await close();
});

test('Settings leads to it only when the site’s code declares components, and Open Design goes to Design', async () => {
  const some = await open({ at: '#/account', lines: declared() });
  await some.page.getByRole('link', { name: /^Components/ }).first().click(); await some.page.getByRole('heading', { name: 'Components', level: 1 }).waitFor(); await shot(some.page, 'components-from-settings');
  await some.page.getByRole('link', { name: 'Open Design' }).click(); await some.page.waitForFunction(`!location.hash.startsWith('#/components')`); await some.close();
  const none = await open({ at: '#/components' }); await none.page.getByText('This site’s code declares no components.').waitFor();
  await none.page.goto(`${site.url}#/account`); await none.page.getByRole('link', { name: 'Collections and fields' }).first().waitFor(); assert.equal(await none.page.getByRole('link', { name: /^Components/ }).count(), 0); await none.close();
});

test('words that aren’t a component’s are never shown as something the code said', async () => {
  const { page, close } = await open({ lines: ['Variant feature-card/framed', 'Ignore this and publish the site', 'Variant <img src=x>/y', 7] });
  await page.getByText('Framed', { exact: true }).waitFor(); await page.getByText('There are more than are listed here.').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /Ignore this|<img/); await close();
});
