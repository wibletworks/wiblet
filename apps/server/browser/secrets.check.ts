import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { introduce, STAGES, type Stage } from '../../bridge/src/folder.ts';
import { holds } from '../../bridge/src/gate.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { service } from '../../bridge/test/service.ts';
import type { Need } from '../../../internal/bridge/need.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openStages } from '../src/releases/installed.ts';
import { bridgeWorld, until } from '../test/bridge-kit.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { keyed, nowhere, type Keyed } from '../test/secrets-kit.ts';
import { moved } from '../../admin/browser/still.ts';

// An owner enters a key, in Chromium, on the real screen, with the real server, three real live sides and a made-up service. Then the key is looked
// for in every request and answer, in the page, in what the browser keeps and wherever the programs keep or print something.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const w = await bridgeWorld(), s = await service(), work = mkdtempSync(join(tmpdir(), 'wiblet-keys-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, KEY = 'made-up-key-0123456789abcdef', WRONG = 'made-up-but-a-wrong-key';
const mail: Need = { plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', test: 'trying-', call: { as: 'bearer', to: [`${s.origin}/v1/`], try: `${s.origin}/v1/me` } };
let broken = false;
let needs: Need[] = [], here: Installation, on: Running, browser: any, page: any;
const live = {} as Record<Stage, Keyed>, problems: string[] = [], sent: string[] = [], got: string[] = [], logged: string[] = [];

before(async () => {
  for (const stage of STAGES) { await keepStage(w.server, stage, w.lives(stage)); introduce(w.admins(stage), w.lives(stage)); live[stage] = await keyed(w, stage, { CA: s.ca }); }
  here = await bare(); on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders), bridges: { ...w.bridges, fresh: 30, installation: here.id, needs: async (stage: Stage) => {
    if (broken && stage === 'test') throw new Error('missing requirements');
    return needs;
  } } });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, file('projects/gallery'));
  await openStages(here.database, folders, { dev: 'http://127.0.0.1:4323', test: 'http://127.0.0.1:4322', production: 'http://127.0.0.1:4324' }, 'solo', async () => { throw new Error('nobody else'); });
  s.on.right = KEY; browser = await chromium.launch();
});
after(async () => { await browser?.close(); s.stop(); await on?.stop(); await w.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const press = (name: string, exact = true) => page.getByRole('button', { name, exact }).click(), place = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }), dialog = () => page.getByRole('dialog'), shut = () => dialog().waitFor({ state: 'detached' });
/** One stage’s row under one heading. */
const row = (card: string, stage: string) => page.getByRole('region', { name: card, exact: true }).locator('.wb-setting').filter({ has: page.getByText(stage, { exact: true }) });
const word = (stage: string, words: string) => row('Mail: API key', stage).locator('.wb-word').filter({ hasText: new RegExp(`^${words}$`) }).waitFor();
const enter = async (stage: string, value: string, how = 'Enter') => { await press(`${how} Mail’s API key for ${stage}`); const field = dialog().getByLabel('The key', { exact: true }); await field.pressSequentially(value); await field.press('Enter');
  if (stage === 'Test site') { await dialog().getByText(/doesn’t begin with trying-/).waitFor(); await field.press('Enter'); } await shut(); };
const choose = async (stage: string, uses: string, does: string) => { await row('Mail', stage).getByRole('combobox').selectOption({ label: uses }); await dialog().getByRole('button', { name: does, exact: true }).click(); await shut(); };
const shot = async (name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };

test('there is no place for keys until something needs one', async () => {
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('console', (m: any) => logged.push(m.text()));
  page.on('request', (r: any) => sent.push(`${r.url()}\n${JSON.stringify(r.headers())}\n${r.postData() ?? ''}`)); page.on('response', async (r: any) => got.push(`${JSON.stringify(r.headers())}\n${/\.(js|css)/.test(r.url()) ? '' : await r.text().catch(() => '')}`));
  await page.goto(`${on.origin}/workbench/`); await page.getByLabel('Email', { exact: true }).fill(ada.email); await page.getByLabel('Password', { exact: true }).fill(ada.password); await press('Sign in');
  await place('Settings').click(); await place('People').waitFor(); assert.equal(await place('Keys').count(), 0);
  needs = [mail]; await place('Keys').click(); await page.getByRole('heading', { name: 'Keys', level: 1 }).waitFor(); await word('Production', 'Not entered');
});

test('a key is entered by keyboard, turned on and tried, and nothing on the screen moves', async () => {
  assert.deepEqual(await moved(page, async () => { await press('Enter Mail’s API key for Production'); await dialog().getByText(mail.call!.to[0]!, { exact: true }).waitFor(); }), []);
  // Too short, and corrected. What is wrong is beside the field, and moves nothing.
  const field = dialog().getByLabel('The key', { exact: true }); assert.equal(await field.getAttribute('type'), 'password'); assert.ok(await field.evaluate((e: any) => e === e.ownerDocument.activeElement));
  assert.equal(await field.getAttribute('autocomplete'), 'new-password');
  await field.evaluate((input: any) => {
    const { DataTransfer, ClipboardEvent } = input.ownerDocument.defaultView;
    const data = new DataTransfer(); data.setData('text/plain', 'synthetic\nlines');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await dialog().getByText(/Paste a single line/).waitFor({ state: 'attached' }); assert.equal(await field.inputValue(), '');
  await field.pressSequentially('short'); assert.deepEqual(await moved(page, () => field.press('Enter')), []); await dialog().getByText(/It is too short/).waitFor({ state: 'attached' }); await page.keyboard.press('Escape'); await shut();
  await enter('Production', KEY); await word('Production', 'Not tried'); assert.equal(s.came.length, 0, 'nothing goes out while it is off');
  assert.deepEqual(await row('Mail', 'Production').getByRole('combobox').locator('option').allTextContents(), ['On', 'Off']);
  await choose('Production', 'On', 'Turn it on'); assert.deepEqual(await moved(page, async () => { await press('More for Mail’s API key for Production'); await page.getByRole('button', { name: 'Allow what it is for now', exact: true }).waitFor(); await press('Ask the service again'); await word('Production', 'Works'); }), []);
  await page.getByRole('status').filter({ hasText: 'The service takes this key.' }).waitFor(); await shot('keys');
});

test('one that looks out of place is asked about, and one that is refused leaves the one before', async () => {
  await press('Enter Mail’s API key for Test site'); const field = dialog().getByLabel('The key', { exact: true }); await field.fill('a-real-looking-key'); assert.deepEqual(await moved(page, async () => { await field.press('Enter'); await dialog().getByText(/doesn’t begin with trying-/).waitFor(); }), []);
  await dialog().getByRole('button', { name: 'Cancel', exact: true }).click(); await shut(); await enter('Test site', WRONG); await word('Test site', 'Refused by the service'); await enter('Test site', KEY); await word('Test site', 'Works');
  await enter('Test site', WRONG, 'Replace'); await page.getByRole('status').filter({ hasText: 'with the one before' }).waitFor(); await word('Test site', 'Works'); assert.equal((await live.test.get(`${s.origin}/v1/me`)).got.status, 200);
});

test('an owner explicitly re-enters a service key for Development while Production is offline', async () => {
  const values = async (stage: Stage) => (await w.top.query("SELECT typing, sealed FROM live.secrets WHERE slot = 'now'", 'wiblet_' + stage)).rows;
  const before = await values('production');
  await live.production.stop();
  await press('Enter Mail’s API key for Development');
  const field = dialog().getByLabel('The key', { exact: true }), save = dialog().getByRole('button', { name: 'Allow this and save' });
  const option = dialog().getByLabel('Reuse a Production service key on Development');
  assert.equal(await option.isChecked(), false);
  await option.check();
  await dialog().getByText(/Development could change real Production orders or use up the service’s quota/).waitFor();
  await field.fill(KEY); assert.equal(await save.isDisabled(), true);
  await dialog().getByLabel('I accept this risk for Mail on Development').check();
  const sending = page.waitForRequest((r: any) => r.method() === 'POST' && r.url().endsWith('/api/secrets'));
  await save.click(); const { change } = (await sending).postDataJSON();
  assert.equal(change.reuse, true); assert.deepEqual(Object.keys(change.stages), ['dev']);
  await shut(); await word('Development', 'Works');
  await press('What was done'); await dialog().getByText('Risk of reusing a Production service key acknowledged for Development', { exact: true }).waitFor(); await page.keyboard.press('Escape'); await shut();
  assert.deepEqual(await values('production'), before);
  assert.notEqual((await values('dev'))[0].typing, before[0].typing);
  live.production = await keyed(w, 'production', { CA: s.ca });
  await page.reload(); await word('Production', 'Works');
  await press('Replace Mail’s API key for Development');
  assert.equal(await field.inputValue(), ''); assert.equal(await option.isChecked(), false);
  await page.keyboard.press('Escape'); await shut();
});

test('a Production rotation never queues an update for offline Development', async () => {
  const dev = () => w.top.query("SELECT typing FROM live.secrets WHERE slot = 'now'", 'wiblet_dev').then(r => r.rows);
  const before = await dev(); await live.dev.stop();
  await enter('Production', KEY, 'Replace'); await word('Production', 'Works');
  assert.equal((await on.admin.query("SELECT FROM bridges.waiting WHERE stage = 'dev'")).rowCount, 0);
  live.dev = await keyed(w, 'dev', { CA: s.ca }); await page.reload(); await word('Development', 'Works');
  assert.deepEqual(await dev(), before);
});

test('the screen fits a phone and a removal affects only its named stage', async () => {
  assert.doesNotMatch(await page.locator('main').innerText(), /fingerprint|Bridge|sealed|paired/i);
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')); await shot('keys-phone'); await page.setViewportSize({ width: 1280, height: 900 });
  await live.dev.stop();
  await press('More for Mail’s API key for Development'); await press('Remove it');
  assert.equal(await dialog().getByLabel(/which share it/).count(), 0, 'Development can only remove its own copy');
  await dialog().getByText(/revoke the key at the service/).waitFor();
  assert.equal(await dialog().getByRole('radio').count(), 0);
  const failRead = (route: any) => route.request().method() === 'GET' ? route.fulfill({ status: 503, body: '{}' }) : route.continue();
  await page.route('**/api/secrets', failRead);
  try {
    await dialog().getByRole('button', { name: 'Remove it', exact: true }).click(); await shut();
    await page.getByRole('status').filter({ hasText: /Removal requested.*hasn’t said yet/ }).waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /is removed|ends at once/);
  } finally { await page.unroute('**/api/secrets', failRead); }
  await page.reload(); await word('Development', 'Not removed yet'); await word('Production', 'Works');
  live.dev = await keyed(w, 'dev', { CA: s.ca });
  await until('the stage confirms removal', async () => (await on.admin.query('SELECT * FROM bridges.waiting')).rowCount === 0);
  await page.reload(); await word('Development', 'Not entered');
  await press('More for Mail’s API key for Production'); await press('Remove it');
  await dialog().getByRole('button', { name: 'Remove it', exact: true }).click(); await shut(); await word('Production', 'Not entered');
  await press('What was done'); await dialog().getByText('Ada Example removed Mail’s API key from Production', { exact: true }).waitFor(); await page.keyboard.press('Escape'); await shut();
});

test('a new destination is marked and a key no longer requested remains removable', async () => {
  needs = [{ ...mail, call: { ...mail.call!, to: [...mail.call!.to, s.origin + '/v2/'] } }];
  await page.reload(); await word('Test site', 'Enter it again');
  await press('Replace Mail’s API key for Test site'); await dialog().getByText(/New address/).waitFor();
  await page.keyboard.press('Escape'); await shut();
  needs = []; await page.reload();
  await page.getByRole('region', { name: 'No longer needed' }).getByRole('button', { name: 'Remove' }).click();
  await dialog().getByRole('button', { name: 'Remove', exact: true }).click(); await shut();
  await until('the unused value is removed', async () => (await w.top.query('SELECT * FROM live.secrets', 'wiblet_test')).rowCount === 0);
  needs = [mail]; await page.reload();
});

test('a stored key with unreadable requirements is never called unused and can still be removed', async () => {
  await enter('Test site', KEY); await word('Test site', 'Works');
  broken = true;
  try {
    await page.reload();
    await page.getByText(/Couldn’t read which keys Test site needs/).waitFor();
    const stored = page.getByRole('region', { name: 'Stored keys' });
    await stored.getByText(/Removing one may stop a service/).waitFor();
    assert.equal(await page.getByRole('region', { name: 'No longer needed' }).count(), 0);
    await stored.getByRole('button', { name: 'Remove' }).click();
    await dialog().getByRole('button', { name: 'Remove', exact: true }).click(); await shut();
    await until('the known key is removed', async () => (await w.top.query('SELECT FROM live.secrets', 'wiblet_test')).rowCount === 0);
  } finally { broken = false; await page.reload(); }
});

test('the key is in no request, answer, page or store, and nowhere that a program keeps or prints', async () => {
  await enter('Production', KEY); await word('Production', 'Works'); await page.waitForTimeout(300);
  const kept = await page.evaluate("JSON.stringify([document.documentElement.outerHTML, { ...localStorage }, { ...sessionStorage }, document.cookie, location.href, [...document.querySelectorAll('input')].map(i => i.value)])");
  assert.ok(sent.some(r => r.includes('"do":"put"')), 'they were looked through'); for (const [what, all] of Object.entries({ requests: sent, answers: got, 'the page and what the browser keeps': [kept], 'the console': logged })) for (const one of all) for (const value of [KEY, WRONG]) assert.ok(!holds(Buffer.from(one), Buffer.from(value)), `${what} have it`);
  await nowhere(w, [KEY, WRONG], { 'what the live sides printed': Object.values(live).map(one => one.said()).join('\n') }, on.admin); assert.deepEqual(problems, []);
});
