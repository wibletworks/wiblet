import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { served } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';

/**
 * TRANSPORT DOUBLE. These checks cover the entry, its requests and what it clears. Sign-in, sessions and storage here are
 * stand-ins in this file, so nothing below is evidence about Better Auth, the real server or PostgreSQL.
 */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const people: { [email: string]: { id: string; name: string } } = { 'jo@example.test': { id: 'u-jo', name: 'Jo' }, 'kit@example.test': { id: 'u-kit', name: 'Kit' } };
let db: MemoryDrafts, sessions: Map<string, string>, signOutFails = false, browser: any, url = '', stop = () => {};
const posts: any[] = [];

before(async () => {
  const here = (f: string) => fileURLToPath(new URL(`../connected/${f}`, import.meta.url));
  const out = await build({ entryPoints: [here('main.tsx')], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const page = await readFile(here('index.html'));
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const send = (value: unknown, status = 200, more = {}) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...more }).end(JSON.stringify(value));
    let text = ''; for await (const c of req) text += c;
    const body = text ? JSON.parse(text) : undefined;
    const cookie = /workbench=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
    const email = sessions.get(cookie);
    switch (`${req.method} ${req.url}`) {
      case 'GET /workbench/': return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page);
      case 'GET /workbench/main.js': case 'GET /workbench/main.css': {
        const f = out.outputFiles.find(x => x.path.endsWith(req.url!.slice(-3)))!;
        return res.writeHead(200, { 'content-type': req.url!.endsWith('js') ? 'text/javascript' : 'text/css' }).end(f.contents);
      }
      case 'POST /api/auth/sign-in/email': {
        if (!people[body.email] || body.password !== 'synthetic-pass') return send({ code: 'INVALID_EMAIL_OR_PASSWORD' }, 401);
        const id = crypto.randomUUID(); sessions.set(id, body.email);
        return send({ user: people[body.email] }, 200, { 'set-cookie': `workbench=${id}; HttpOnly; SameSite=Lax; Path=/` });
      }
      case 'GET /api/auth/get-session': return send(email ? { session: {}, user: { ...people[email], email } } : null);
      case 'POST /api/auth/sign-out': if (signOutFails) return send({}, 500); sessions.delete(cookie); return send({ success: true });
      case 'GET /api/draft': return email ? send(await db.as(people[email]!.name).read('tides')) : send({}, 401);
      case 'POST /api/draft': posts.push(body); return email ? send(await db.as(people[email]!.name).save(body)) : send({}, 401);
      default: return send({}, 404);
    }
  };
  const server = createServer((req, res) => { answer(req, res).catch(() => res.writeHead(504).end()); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/workbench/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

async function arrive(more = {}) {
  db = new MemoryDrafts({ tides: served.tides! }); sessions = new Map(); signOutFails = false; posts.length = 0;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...more });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url);
  return { page, context, errors, frame: page.frameLocator('iframe'), text: () => page.evaluate(() => document.documentElement.innerText + JSON.stringify({ ...sessionStorage, ...localStorage })) };
}
async function enter(page: any, email = 'jo@example.test', password = 'synthetic-pass') {
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
const door = (page: any) => page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
const opens = (page: any) => page.getByRole('textbox', { name: 'Opens', exact: true });
const saved = (page: any) => page.locator('.wb-status').getByText(/Saved to draft/).waitFor();
const shot = (page: any, name: string) => process.env.WIBLET_SHOTS && page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) });

test('sign in, correct a date, see it on the page, and find it again after a reload', async () => {
  const { page, frame, errors, context } = await arrive();
  await door(page); await shot(page, 'sign-in');
  await enter(page, 'jo@example.test', 'wrong');
  await page.getByText('That email and password don’t match an account.').waitFor();
  assert.equal(new URL(page.url()).search, '');
  await enter(page);
  await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  await page.locator('.wb-person').getByText('jo@example.test').waitFor();
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await frame.getByText('12 February').waitFor(); await saved(page); await shot(page, 'connected');
  assert.deepEqual(Object.keys(posts[0]).sort(), ['baseRevision', 'body', 'draftId', 'operationId']);
  await page.reload();
  await frame.getByText('12 February').waitFor();
  assert.equal(await page.getByLabel('Version to show').locator('option').count(), 1, 'no served version is claimed');
  assert.equal(await page.getByRole('link', { name: /Review/ }).count(), 0, 'and nothing offers to publish');
  assert.deepEqual(errors, []);
  await context.close();
});

test('signing out clears the draft from the screen and the browser', async () => {
  const { page, frame, context, text } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  db.offline = true;
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Unsent words');
  await page.locator('.wb-status').getByText(/No answer/).waitFor();
  assert.match(await text(), /Unsent words/);
  page.once('dialog', (d: any) => d.dismiss());
  await page.getByRole('button', { name: 'Sign out' }).click();
  assert.equal(await page.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), 'Unsent words', 'staying keeps them');
  page.once('dialog', (d: any) => d.accept());
  await page.getByRole('button', { name: 'Sign out' }).click();
  await door(page);
  assert.doesNotMatch(await text(), /Unsent words|Forty drawings|wiblet:draft/);
  assert.equal(sessions.size, 0);
  db.offline = false;
  await page.reload(); await door(page);
  await context.close();
});

test('a sign-out the server didn’t confirm is not called one', async () => {
  const { page, frame, context, text } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  signOutFails = true;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'You may still be signed in' }).waitFor();
  assert.doesNotMatch(await text(), /Forty drawings/);
  signOutFails = false;
  await page.getByRole('button', { name: 'Try signing out again' }).click();
  await door(page);
  await context.close();
});

test('an expired session clears the screen and says unsaved work went', async () => {
  const { page, frame, context, text } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  sessions.clear();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Unsent words');
  await page.getByText('Your session has ended. Sign in again to carry on. Changes that weren’t saved were removed from this browser.').waitFor();
  assert.doesNotMatch(await text(), /Unsent words|Forty drawings|wiblet:draft/);
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  assert.match(await page.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), /^Forty drawings/);
  await context.close();
});

test('someone else signing in from another tab closes this one before it can save', async () => {
  const { page, frame, context } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  const cookies = await context.cookies();
  sessions.set(cookies[0].value, 'kit@example.test');
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await page.getByText(/Someone else has signed in to this browser/).waitFor();
  assert.deepEqual(posts, []);
  await context.close();
});

test('locked and hidden fields follow the server', async () => {
  const { page, frame, context, text } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  db.limits.set('Jo', { locked: ['opens'], hidden: ['summary'] });
  await frame.getByText('Not shown to you').waitFor({ timeout: 8000 });
  assert.equal(await opens(page).getAttribute('readonly'), '');
  assert.doesNotMatch(await text(), /Forty drawings/);
  db.access = 'none';
  await page.locator('.wb-strip').getByText('No access').waitFor({ timeout: 8000 });
  assert.doesNotMatch(await text(), /Tides/);
  await context.close();
});

test('sign-in and the workbench fit a phone', async () => {
  const { page, context } = await arrive({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await door(page); await shot(page, 'sign-in-phone');
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.equal(await fits(), true);
  await enter(page); await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor(); await shot(page, 'menu-phone');
  assert.equal(await fits(), true);
  await page.getByRole('button', { name: 'Sign out' }).click(); await door(page);
  await context.close();
});

test('an exhibition with nothing in it yet can be filled in', async () => {
  const { page, frame, errors, context } = await arrive();
  db = new MemoryDrafts({ tides: Object.fromEntries(Object.keys(served.tides!).map(f => [f, null])) });
  await enter(page);
  await page.getByRole('heading', { name: 'Untitled exhibition' }).waitFor();
  await frame.getByText('Exhibition', { exact: true }).waitFor(); await shot(page, 'empty');
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Tides/, 'nothing borrows a title');
  await page.getByRole('textbox', { name: 'Title' }).fill('Low water');
  await frame.getByRole('heading', { name: 'Low water' }).waitFor();
  await opens(page).fill('12 feb 2027'); await page.keyboard.press('Enter');
  await frame.getByText('12 February').waitFor();
  await page.getByRole('combobox', { name: 'Artist' }).selectOption('sam-ray');
  await frame.getByText('Sam Ray').waitFor();
  await page.locator('[data-field=cover] select').selectOption('river-banks');
  await frame.locator('img').waitFor();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Synthetic words.');
  await saved(page);
  await page.waitForFunction(() => /Saved to draft/.test(document.querySelector('.wb-status')!.textContent!));
  await page.waitForTimeout(900); await saved(page); await shot(page, 'filled');
  assert.deepEqual(db.current('tides').body, { title: 'Low water', opens: '2027-02-12', closes: null, artist: 'sam-ray', cover: { asset: 'river-banks' }, summary: 'Synthetic words.' });
  assert.deepEqual(errors, []);
  await context.close();
});
