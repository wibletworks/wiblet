// Pictures of the first launch, with invented people and sites, to look at and to show.
// WIBLET_PLAYWRIGHT=<folder> node --import tsx browser/first-launch.pictures.ts <a folder for them> [part of a name]
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand as project } from './example-server.ts';
import { stand } from './first-launch-stand.ts';

const [to, only = ''] = process.argv.slice(2);
if (!to || !process.env.WIBLET_PLAYWRIGHT) throw new Error('Say where the pictures go, and set WIBLET_PLAYWRIGHT.');
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT, 'package.json'))('playwright');
const WIDE = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const LOOKS = { 'desktop-light': WIDE, 'desktop-dark': { ...WIDE, colorScheme: 'dark' }, 'phone-light': PHONE, 'phone-dark': { ...PHONE, colorScheme: 'dark' } }, ALL = Object.keys(LOOKS), PLAIN = ['desktop-light'];
const type = (label: string, words: string) => (page: Page) => page.getByLabel(label, { exact: true }).fill(words);
const SHOTS: { name: string; at: string; looks?: string[]; act?: (page: Page) => Promise<unknown> }[] = [
  { name: '1-welcome', at: 'welcome', looks: ALL },
  { name: '1b-welcome-you', at: 'welcome', act: async page => { await type('Code', 'K7QM-2WXR-9PLD')(page); await page.getByRole('button', { name: 'Go on' }).click(); await type('Your name', 'Jo Example')(page); await type('Email', 'jo@example.test')(page); } },
  { name: '2-choose', at: 'choose' }, { name: '3-git-address', at: 'address', act: type('Address', 'git@github.com:ninefold/yard.git') },
  { name: '4-key', at: 'key', looks: ALL }, { name: '4b-key-make', at: 'key', looks: ['desktop-light', 'phone-light'], act: page => page.getByRole('radio', { name: 'Make a new key' }).check() }, { name: '4c-key-made', at: 'key-made', looks: ['desktop-light', 'desktop-dark', 'phone-light'] },
  { name: '4d-key-refused', at: 'key-refused' }, { name: '4e-key-here', at: 'key-here' }, { name: '5-new', at: 'new', act: type('Name', 'Ninefold Yard') }, { name: '5b-new-folder', at: 'where' }, { name: '5c-folder-gone', at: 'folder-gone' },
  { name: '6-server', at: 'server' }, { name: '6b-other-server', at: 'other-server' }, { name: '7-branch', at: 'part' }, { name: '7b-getting', at: 'getting' }, { name: '7c-not-a-site', at: 'not-a-site', looks: ['desktop-light', 'desktop-dark', 'phone-light'] }, { name: '7d-empty', at: 'empty' }, { name: '8b-check-newer', at: 'check-newer' }, { name: '9c-in-a-folder', at: 'in-a-folder' }, { name: '8-check', at: 'check' }, { name: '9-here', at: 'here', looks: ['desktop-light', 'desktop-dark', 'phone-light'] }, { name: '9b-here-more', at: 'here-more' },
  { name: '10-home', at: 'home', looks: ALL },
  { name: '11-source', at: 'source', looks: ['desktop-light', 'phone-light'], act: async page => { await page.getByRole('button', { name: 'Look for changes' }).click(); await page.getByText('Something changed').waitFor(); } },
];
mkdirSync(to, { recursive: true });
// Home, with a project of this repository that has just come in under the invented site’s name. An import has no exhibitions yet.
const home = await project('quarry-steps'); Object.assign(home, { name: 'Ninefold Yard', owns: true, fresh: true }); for (const [id, e] of Object.entries(home.content.entries)) if (e.collection === 'exhibition') delete home.content.entries[id];
const site = await stand(), browser = await chromium.launch();
try {
  for (const look of ALL) for (const s of SHOTS) {
    if (!(s.looks ?? PLAIN).includes(look) || !`${s.name}-${look}`.includes(only)) continue;
    const context = await browser.newContext({ ...LOOKS[look as keyof typeof LOOKS], locale: 'en-GB', timezoneId: 'Europe/London' }), page: Page = await context.newPage(); page.setDefaultTimeout(5000);
    page.on('pageerror', (e: Error) => console.error(s.name, e.message));
    await page.goto(s.at === 'home' ? home.url : site.at(s.at), { waitUntil: 'networkidle' }); await page.locator('h1').waitFor(); if (s.at === 'home') await page.getByRole('list', { name: /^Needs you/ }).waitFor(); await s.act?.(page); await page.waitForTimeout(250);
    await page.screenshot({ path: join(to, `${s.name}-${look}.png`), animations: 'disabled' }); await context.close();
  }
} finally { await browser.close(); site.stop(); home.stop(); }
