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
export const unfold = async (page: Page) => { const shut = page.getByRole('button', { name: /^Show changes/, expanded: false }); await page.getByRole('button', { name: /^Show changes/ }).first().waitFor(); while (await shut.count()) await shut.first().click(); };
export const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
/** Anywhere around the page being edited: at the foot, over it or in its place. */
export const says = (page: Page, text: string | RegExp) => page.locator('.wb-status,.wb-notice,.wb-empty').getByText(text).first().waitFor();
/** The one word of state beside the title. */
export const state = (page: Page, word: 'Saving' | 'Saved' | 'Not saved' | 'Read only') => page.locator('.wb-bar .wb-state').getByText(word, { exact: true }).waitFor();
/** What the sign beside a field says. Its words wait in a tip, which is there to be read out before it is opened. */
export const sign = (page: Page, field: string, text: string | RegExp) => page.locator(`[data-field="${field}"] .wb-tip`).getByText(text).waitFor({ state: 'attached' });
/** Opens the menu with the rest of what can be done with one field. The field has to be the current one. */
export async function more(page: Page, label: string) { await page.getByRole('button', { name: `More for ${label}`, exact: true }).click(); const menu = page.getByRole('group', { name: label, exact: true }); await menu.waitFor(); return menu; }
/** Takes only this field on to review, from its menu. */
export const justThis = async (page: Page, label: string) => { await (await more(page, label)).getByRole('button', { name: 'Review just this change' }).click(); };
/** Give a ticked date a value of its own, or take that back, from its three dots among the changes. */
export async function other(page: Page, label: string, words = 'Send a different date, and keep the draft’s') { await (await more(page, label)).getByRole('button', { name: words }).press('Enter'); }
/** Takes the keyboard to the choice between two values, from the field’s menu, as someone without a mouse would. */
export async function choose(page: Page, label: string) { await (await more(page, label)).getByRole('button', { name: 'Choose between the two values' }).press('Enter'); await page.waitForFunction((name: string) => (globalThis as any).document.activeElement?.getAttribute('aria-label') === name, `Two values for ${label}`); }
/** What a visitor to the isolated test site gets, over plain HTTP. */
export const visit = async (path: string) => (await fetch(new URL(path, site.siteUrl))).text();
export const stored = async () => (await example('example/edits', { draftId: 'tides' })) as { actor: string; body: { [k: string]: any } }[];
