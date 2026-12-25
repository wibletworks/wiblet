import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveSite } from '../apps/site/src/serve.ts';
import { freePort } from '../apps/server/src/checkout.ts';
import { importSite } from '../apps/server/src/import.ts';
import { newClaimCode } from '../apps/server/src/installation.ts';
import { installedPublishing, openPublishing } from '../apps/server/src/releases/installed.ts';
import { bare, run, stopDatabase } from '../apps/server/test/installation-kit.ts';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const file = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url)), shots = process.argv[2]!;
const work = mkdtempSync(join(tmpdir(), 'walk-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
const site = await serveSite(join(folders.delivery, 'test'), await freePort());
const state = await bare(), on = await run(state, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
let browser: any, n = 0;
try {
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/quarry-steps'));
  await openPublishing(state.database, folders, site.origin, 'solo', () => { throw new Error('nobody else'); });
  const owner = await on.signIn(ada), post = async (path: string, body: unknown) => { const r = await on.http('POST', path, { cookie: owner, body }); if (r.status >= 300) console.log(path, r.status, r.text); return r.json; };
  const change = (c: object) => post('/api/schema', { operationId: `s-${++n}`, change: c }), make = async (c: string, title: string, values = {}) => (await post(`/api/collections/${c}/entries`, { title, operationId: `e-${++n}`, values })).id;
  const artists = (await change({ make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' })).collection;
  const lenders = (await change({ make: 'collection', label: 'Lender', plural: 'Lenders', nameLabel: 'Who', seenBy: 'owners', keptBy: 'owners' })).collection;
  const artist = (await change({ make: 'field', collection: 'exhibition', base: 1, label: 'Artist', type: 'choice', target: artists, ready: 'artist', shared: true })).field;
  await change({ make: 'field', collection: 'exhibition', base: 2, label: 'Insurance value', type: 'text', shared: false });
  const iris = await make(artists, 'Iris Calloway'); await make(artists, 'Tomas Reed'); await make(lenders, 'Ulla Voss');
  const rain = await make('exhibition', 'Rain in steps', { summary: 'Water finds the lowest gate.', [artist]: iris }), dusk = await make('exhibition', 'Dusk choir'); await make('exhibition', 'Moss and mortar'); await make('exhibition', 'Slate, singing');
  browser = await chromium.launch();
  const enter = async (size: object, more = {}) => {
    const page = await (await browser.newContext({ viewport: size, ...more })).newPage(); page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => console.log('PAGE ERROR', e.message));
    await page.goto(`${on.origin}/workbench/`); await page.getByLabel('Email').fill(ada.email); await page.getByLabel('Password').fill(ada.password); await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
    return page;
  };
  const page = await enter({ width: 1280, height: 900 }), shot = async (p: any, name: string) => { await p.waitForTimeout(250); await p.screenshot({ path: join(shots, `${name}.png`) }); console.log('shot', name); };
  const at = async (p: any, hash: string) => { await p.evaluate((h: string) => { location.hash = h; }, hash); await p.waitForTimeout(700); };
  await at(page, '#/agents'); await page.getByText('No agent has access now.').waitFor(); await shot(page, '1-empty');
  const form = page.getByRole('dialog'), button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Let an agent in').click(); await page.getByLabel('Name of the agent').fill('Claude Code'); await page.getByLabel('Also add new entries and pages').check(); await shot(page, '2-whole-site');
  await button('Make its token').click(); const box = page.getByLabel('Token', { exact: true }); await box.waitFor(); const token = await box.inputValue(); await box.evaluate((e: any) => { e.value = 'wiblet_agent_••••••••••••••••••••••••••••••••'; }); await shot(page, '4-token');
  await button('I’ve kept it, hide it now').click();
  const ask = async (path: string, body: object) => { const r = await on.http('POST', `/api/agent/${path}`, { origin: null, authorization: `Bearer ${token}`, body }); console.log(path, JSON.stringify(r.json).slice(0, 300)); return r.json; };
  await ask('site', {}); const found = await ask('entries', { words: 'tuesday' });
  for (const e of found.entries) { const d = await ask('entry', { draftId: e.draftId }); const f = Object.fromEntries(Object.entries(d.fields).filter(([, v]) => typeof v === 'string' && /Tuesday/.test(v as string)).map(([k, v]) => [k, (v as string).replaceAll('Tuesday', 'Wednesday')])); await ask('draft/save', { draftId: e.draftId, operationId: `hours-${++n}`, baseRevision: d.revision, fields: f }); }
  const d = await ask('entry', { draftId: dusk }); await ask('draft/save', { draftId: dusk, operationId: 'dusk-1', baseRevision: d.revision, fields: { summary: 'Forty voices, no lights.', opens: '2027-09-02', [artist]: iris } });
  await ask('entries/create', { collection: 'exhibition', operationId: 'new-1', title: 'The quiet lift', fields: { summary: 'One room, going up.' } }); await ask('draft/save', { draftId: dusk, operationId: 'dusk-0', baseRevision: 0, fields: { summary: 'Old.' } });
  await button('Let an agent in').click(); await page.getByLabel('Name of the agent').fill('Label writer'); await page.getByLabel('Only some of it').check(); await page.getByRole('checkbox', { name: 'Artists' }).check(); await page.getByRole('checkbox', { name: /Rain in steps/ }).check(); await shot(page, '3-some-of-it');
  await button('Make its token').click(); await button('I’ve kept it, hide it now').click();
  await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await page.getByText('Last used just now').waitFor(); await shot(page, '5-agents'); await page.getByRole('heading', { name: 'Who did what' }).scrollIntoViewIfNeeded(); await page.locator('.wb-log li').first().waitFor(); await page.locator('.wb-log-foot').scrollIntoViewIfNeeded(); await shot(page, '6-who-did-what');
  await button('More time for Claude Code').click(); await shot(page, '7-more-time'); await button('Cancel').click();
  await at(page, '#/exhibitions'); await shot(page, '8-list'); await at(page, '#/changes'); await page.waitForTimeout(1500); await shot(page, '9-changes');
  const open = page.getByRole('button', { name: /Show changes in Dusk choir/ }); if (await open.count()) { await open.click(); await shot(page, '10-one-change'); console.log((await page.locator('main').innerText()).slice(0, 1500)); }
  await at(page, `#/review/${dusk}`); await page.waitForTimeout(1000); await shot(page, '11-review');
  const phone = await enter({ width: 390, height: 844 }, { hasTouch: true, isMobile: true }); await at(phone, '#/agents'); await phone.getByText('The whole site').first().waitFor(); await shot(phone, '12-phone'); await phone.getByRole('button', { name: 'Let an agent in', exact: true }).click(); await phone.getByLabel('Only some of it').check(); await phone.waitForTimeout(500); await shot(phone, '13-phone-some'); await phone.getByLabel('For how long').scrollIntoViewIfNeeded(); await shot(phone, '14-phone-foot');
  const dark = await enter({ width: 1280, height: 900 }, { colorScheme: 'dark' }); await at(dark, '#/agents'); await dark.getByText('The whole site').first().waitFor(); await shot(dark, '15-dark'); await dark.getByRole('button', { name: 'Let an agent in', exact: true }).click(); await dark.getByLabel('Only some of it').check(); await dark.waitForTimeout(500); await shot(dark, '16-dark-some');
} finally { await browser?.close(); await on.stop(); await site.stop().catch(() => {}); stopDatabase(); }
