import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adminPool } from '../src/database.ts';
import { SITE } from '../src/fixture.ts';
import { compose, fixtureLogin, localState } from '../src/local.ts';

// No doubles: the documented commands, the real server, PostgreSQL and the Workbench. It shares the journeys’ copy, so never run the two at once.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), command = join(root, 'apps/server/src/local.ts'), dir = join(root, '.wiblet-local/journey/');
const env = { ...process.env, WIBLET_LOCAL_COPY: '1' };
const said: string[] = [];
let server: ChildProcess | undefined, browser: any;

async function start(port: string): Promise<string> {
  server = spawn('node', [command, 'start'], { cwd: root, env: { ...env, PORT: port } });
  let now = '';
  server.stderr!.on('data', d => said.push(String(d)));
  return new Promise((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${said.join('')}`)));
    server!.stdout!.on('data', d => { said.push(String(d)); now += d; const url = /Local Workbench: (http:\/\/\S+)\n/.exec(now); if (url) ok(url[1]!); });
  });
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const closed = once(server, 'close');
  server.kill('SIGINT');
  await closed;
}
after(async () => { await browser?.close(); await stop(); compose(await localState(dir), 'stop', 'db'); });
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const local = async (what: string) => said.push((await promisify(execFile)('node', [command, what], { cwd: root, env })).stdout);
/** What PostgreSQL holds, as its own text. */
const held = async (statement: string, ...values: unknown[]): Promise<string> => { const admin = adminPool((await localState(dir)).database); try { return JSON.stringify((await admin.query(statement, values)).rows); } finally { await admin.end(); } };

test('one picture framed by keyboard in one exhibition leaves the other’s values, revision and page as they were', { timeout: 150_000 }, async () => {
  await local('fixture'); await local('allow-create'); await local('add-choices');
  const url = await start('0'), login = fixtureLogin(dir), stamp = Date.now(), problems: string[] = [];
  browser = await chromium.launch();
  const visit = async (width: number, height: number) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message));
    page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
    await page.goto(url); await page.getByLabel('Email').fill(login.email);
    await page.getByLabel('Password').fill(login.password).catch(() => { throw new Error('the password could not be typed'); }); // Playwright would quote it.
    await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    return page;
  };
  const page = await visit(1440, 900), picture = { asset: 'tide-lines', alt: 'Two dark lines above a blue sea.' };
  const saved = (p: any) => p.locator('.wb-status').getByText('Saved to draft').first().waitFor();
  const make = async (title: string) => {
    await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill(title); await page.getByRole('button', { name: 'Create exhibition' }).click();
    await page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
    await page.locator('[data-field=cover] select').selectOption(picture.asset);
    await page.getByLabel('Description for people who can’t see it').fill(picture.alt);
    await page.frameLocator('iframe').getByRole('img', { name: picture.alt }).waitFor(); await delay(700); await saved(page);
    const id: string = new URL(page.url()).hash.split('/').at(-1)!;
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'All exhibitions' }).click(); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    return id;
  };
  const one = await make(`Spring tide ${stamp}`), two = await make(`Spring flood ${stamp}`);
  /** Opened afresh, so nothing that was pressed before can show. */
  const open = async (p: any, id: string) => { await p.goto(`${url}#/exhibitions/${id}`); await p.reload(); await p.frameLocator('iframe').getByRole('img', { name: picture.alt }).waitFor(); await saved(p); };
  const everything = async (p: any, id: string) => {
    await open(p, id);
    return { answer: await p.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(r => r.text()), id) as string, page: await p.frameLocator('iframe').locator('body').innerHTML() as string,
      edits: await held('SELECT e.revision::text, e.operation, e.actor, e.body::text FROM edits e JOIN site_drafts d ON d.draft = e.draft WHERE d.site = $1 AND d.name = $2 ORDER BY e.revision', SITE, id) };
  };
  const shared = () => held('SELECT t::text FROM link_targets t ORDER BY 1');
  const other = await everything(page, two), pictures = await shared(), before = JSON.parse((await everything(page, one)).answer).draft;
  assert.deepEqual([before.body.cover, JSON.parse(other.answer).draft.body.cover], [picture, picture], 'both use the same picture');

  const slider = (p: any, name: string) => p.getByRole('group', { name: 'Framing here' }).getByRole('slider', { name, exact: true });
  const press = async (key: string, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); };
  await page.locator('[data-field=title] input').focus();
  for (let i = 0; !await slider(page, 'Zoom').evaluate((e: any) => e === e.ownerDocument.activeElement); i++) { assert.ok(i < 30, 'Zoom was never reached'); await press('Tab'); }
  await press('ArrowRight', 60); await press('Tab'); await press('ArrowLeft', 30); await press('Tab'); await press('End'); await press('ArrowDown', 10);
  await page.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith(`${one}/draft`)); await delay(700); await saved(page);
  const crop = { x: 20, y: 90, zoom: 160 }, style = 'object-position: 20% 90%; transform: scale(1.6); transform-origin: 20% 90%;';
  const framed = async (p: any) => {
    const img = p.frameLocator('iframe').locator('.frame[data-wb-occurrence] img'); await img.waitFor();
    assert.equal(await img.evaluate((i: any) => i.style.cssText), style); assert.ok(await img.evaluate((i: any) => i.complete && i.naturalWidth > 0), 'the picture itself is drawn');
    const box = await p.frameLocator('iframe').locator('.frame').evaluate((e: any) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.left, r.right, e.ownerDocument.defaultView.innerWidth]; });
    assert.ok(Math.abs(box[0] * 5 / 4 - box[1]) < 1 && box[2] >= 0 && box[3] <= box[4], String(box));
  };
  await framed(page); await shot(page, 'connected-crop');
  const cropped = await everything(page, one), now = JSON.parse(cropped.answer).draft;
  assert.deepEqual(now.body, { ...before.body, cover: { ...picture, crop } }, 'only the framing changed'); await framed(page);
  assert.deepEqual([await everything(page, two), await shared()], [other, pictures], 'not a byte of the other exhibition or the picture changed');
  assert.ok(!other.page.includes('class="frame"'));

  // Framing the control can’t make is refused, and nothing of it is stored.
  const answer = await page.evaluate(async ([id, draft]: any) => (await fetch(`/api/exhibitions/${id}/draft`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ draftId: id, operationId: 'half-a-percent', baseRevision: draft.revision, body: { ...draft.body, title: 'Not stored', cover: { ...draft.body.cover, crop: { x: 20.5, y: 90, zoom: 160 } } } }) })).json(), [one, now]);
  assert.deepEqual(answer, { status: 'invalid' }); assert.deepEqual(await everything(page, one), cropped);

  // The server and PostgreSQL start again, and a browser with nothing of its own shows the same at phone width.
  await stop(); assert.equal(await start(new URL(url).port), url);
  assert.deepEqual([await everything(page, one), await everything(page, two), await shared()], [cropped, other, pictures]);
  const phone = await visit(390, 844); await open(phone, one); await framed(phone); await shot(phone, 'connected-crop-phone');
  await phone.getByRole('button', { name: /Show fields/ }).click();
  assert.deepEqual(await Promise.all(['Horizontal', 'Vertical', 'Zoom'].map(n => slider(phone, n).inputValue())), ['20', '90', '160']);
  assert.deepEqual([await everything(phone, two)], [other]);

  // Set back, it is as it was before anyone framed it.
  await open(page, one); const reset = page.getByRole('button', { name: 'Reset framing' }); await reset.focus(); await press('Enter');
  await page.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith(`${one}/draft`)); await saved(page);
  assert.deepEqual(JSON.parse((await everything(page, one)).answer).draft.body, before.body);
  assert.deepEqual([await everything(page, two), problems], [other, []]);
  assert.ok(!said.join('').includes(login.password), 'sign-in details are never printed');
});
