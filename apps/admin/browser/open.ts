import { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { start } from '../example/serve.ts';

/** Playwright isn’t a workspace dependency yet. Point WIBLET_PLAYWRIGHT at a folder that has it installed. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

export type Page = any; // Playwright’s types aren’t available in this workspace.
let browser: any, site: Awaited<ReturnType<typeof start>>;
before(async () => { site = await start(0); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await site?.stop(); });

export const example = (path: string, body: object = {}) =>
  fetch(`${site.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

export async function open(size = { width: 1440, height: 900 }, more: object = {}) {
  await example('example/reset'); await example('example/offline', { on: false }); await example('example/access', { access: 'write' }); await example('example/latency', { ms: 0 });
  const context = await browser.newContext({ viewport: size, ...more });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${site.url}#/exhibitions/tides`);
  await page.getByRole('heading', { name: 'Tides', level: 1 }).waitFor();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  return { page, frame, errors, context, close: () => context.close() };
}
/** Opens every entry of a review, so each change has its own tick on screen. */
export const unfold = async (page: Page) => { const shut = page.getByRole('button', { name: /^Show changes/ }); await page.getByRole('button', { name: /^(Show|Hide) changes/ }).first().waitFor(); while (await shut.count()) await shut.first().click(); };
export const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
export const says = (page: Page, text: string | RegExp) => page.locator('.wb-status').getByText(text).first().waitFor();
/** What a visitor to the isolated test site gets, over plain HTTP. */
export const visit = async (path: string) => (await fetch(new URL(path, site.siteUrl))).text();
export const stored = async () => (await example('example/edits', { draftId: 'tides' })) as { actor: string; body: { [k: string]: any } }[];
