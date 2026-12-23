import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { assets, served } from '../example/fixture.ts';
import type { Choice } from '../src/index.ts';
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
/** Null is the older server with one draft and no list. */
let shelf: Map<string, MemoryDrafts> | null = null, creates: string[] = [], createSays: number | 'lose-reply' | null = null, listSays: number | null = null, createHeld: Promise<void> | null = null;
/** `<exhibition>/<field>`: what this person may choose, or how the server fails to say. Null is a server without lists. */
let library: Map<string, Choice[] | 'denied' | number> | null = null, listHeld: { [at: string]: Promise<void> } = {};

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
    const add = (title: string) => { const id = `e-${shelf!.size + 1}`; shelf!.set(id, new MemoryDrafts({ [id]: { ...blank, title } })); return { id, title }; };
    if (shelf && req.url === '/api/exhibitions') {
      if (!email) return send({}, 401);
      if (req.method === 'GET') return listSays ? send({}, listSays) : send({ entries: [...shelf].map(([id, d]) => ({ id, title: String(d.current(id).body.title ?? '') })) });
      creates.push(body.title); await createHeld;
      if (createSays === 'lose-reply') { add(body.title); return send({}, 503); }
      return createSays ? send({}, createSays) : send(add(body.title), 201);
    }
    const asks = shelf && /^\/api\/exhibitions\/([\w-]+)\/choices\/([\w-]+)$/.exec(req.url!);
    if (asks) {
      if (!email) return send({}, 401);
      const at = `${asks[1]}/${asks[2]}`, choices = library?.get(at);
      await listHeld[at];
      return typeof choices === 'object' ? send({ status: 'ok', choices }) : choices === 'denied' ? send({ status: 'denied' }) : send({}, choices ?? 404);
    }
    const entry = shelf && /^\/api\/exhibitions\/([\w-]+)\/draft$/.exec(req.url!)?.[1];
    if (entry) {
      if (!email) return send({}, 401);
      const drafts = shelf!.get(entry)?.as(people[email]!.name);
      if (!drafts) return send({ status: 'denied' }); // As the server does: the same as for one this person may not open.
      return send(await (req.method === 'POST' ? drafts.save(body) : drafts.read(entry)));
    }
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

const blank = Object.fromEntries(Object.keys(served.tides!).map(f => [f, null]));
/** A server with a list: Tides is e-1 and Banks is e-2. */
async function arriveAtList() {
  const at = await arrive();
  shelf = new Map([['e-1', new MemoryDrafts({ 'e-1': served.tides! })], ['e-2', new MemoryDrafts({ 'e-2': served.banks! })]]);
  await enter(at.page); await at.page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  const row = (name: string) => at.page.locator('.wb-list').getByRole('link', { name });
  const go = (name: string) => at.page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click();
  const heading = (name: string) => at.frame.getByRole('heading', { name, level: 1 }).waitFor();
  return { ...at, row, go, heading, hash: () => new URL(at.page.url()).hash };
}
async function arrive(more = {}) {
  shelf = null; library = null; listHeld = {}; creates = []; createSays = null; listSays = null; createHeld = null;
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

const words = (page: any) => page.getByRole('textbox', { name: 'Description', exact: true });

test('choose an exhibition, switch to another, and each keeps its own draft and page', async () => {
  const { page, frame, errors, context, row, go, heading, hash } = await arriveAtList();
  await shot(page, 'list');
  await row('Tides').click(); await heading('Tides');
  assert.equal(hash(), '#/exhibitions/e-1');
  await words(page).fill('About water.'); await frame.getByText('About water.').waitFor(); await saved(page); await page.waitForTimeout(800); await saved(page);
  await go('Banks'); await heading('Banks');
  assert.equal(await words(page).inputValue(), served.banks!.summary);
  assert.equal(await frame.getByText('About water.').count(), 0);
  await page.getByRole('textbox', { name: 'Title' }).fill('River banks'); await heading('River banks'); await page.waitForTimeout(800); await saved(page);
  await page.reload(); await heading('River banks');
  assert.equal(hash(), '#/exhibitions/e-2');
  await go('All exhibitions'); await row('River banks').waitFor();
  assert.equal(shelf!.get('e-1')!.current('e-1').body.summary, 'About water.');
  assert.equal(shelf!.get('e-1')!.current('e-1').body.title, 'Tides');
  assert.deepEqual(errors, []);
  await context.close();
});

test('create an exhibition, then find it by its own identity even when titles match', async () => {
  const { page, heading, hash, go, context, errors } = await arriveAtList();
  await page.getByLabel('Title of the new exhibition').fill('  Tides ');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.waitForFunction(() => location.hash === '#/exhibitions/e-3'); await heading('Tides');
  assert.equal(await words(page).inputValue(), '', 'the new one, not the other Tides');
  assert.deepEqual(creates, ['Tides']);
  await words(page).fill('The second.'); await page.waitForTimeout(800); await saved(page); await shot(page, 'created');
  assert.equal(shelf!.get('e-1')!.current('e-1').revision, 0);
  await go('All exhibitions');
  await page.locator('.wb-list a').nth(2).waitFor();
  assert.equal(await page.locator('.wb-list a').count(), 3);
  assert.equal(hash(), '#/exhibitions');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a create that isn’t confirmed is never shown as done', async () => {
  const { page, hash, context } = await arriveAtList();
  const title = page.getByLabel('Title of the new exhibition'), press = () => page.getByRole('button', { name: 'Create exhibition' }).click();
  for (const [says, text] of [[422, /wasn’t accepted/], [403, /don’t have permission/]] as const) {
    createSays = says; await title.fill('Low water'); await press();
    await page.getByRole('alert').getByText(text).waitFor();
  }
  assert.equal(await page.locator('.wb-list a').count(), 2);
  assert.equal(await title.inputValue(), 'Low water', 'the title is still there');
  createSays = 'lose-reply'; await press();
  await page.getByRole('alert').getByText(/may or may not have been created/).waitFor();
  await page.locator('.wb-list a').getByText('Low water').waitFor(); // The list was read again, and shows that it was.
  assert.equal(creates.length, 3, 'nothing was sent twice');
  assert.notEqual(hash(), '#/exhibitions/e-3');
  await context.close();
});

test('switching waits for a save, then goes by itself', async () => {
  const { page, row, go, heading, context } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  shelf!.get('e-1')!.latency = 400;
  await words(page).fill('Typed just before leaving.'); await go('Banks');
  await page.getByText(/Saving Tides before/).waitFor(); await shot(page, 'guard-saving');
  await heading('Banks');
  assert.equal(shelf!.get('e-1')!.current('e-1').body.summary, 'Typed just before leaving.');
  await context.close();
});

test('work that can’t be saved stops a switch until the person chooses', async () => {
  const { page, row, go, heading, hash, context, text } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  shelf!.get('e-1')!.offline = true;
  await words(page).fill('Unsent words'); await page.locator('.wb-status').getByText(/No answer/).waitFor();
  await go('Banks');
  await page.getByText(/Description in Tides isn’t saved/).waitFor(); await shot(page, 'guard');
  assert.equal(await words(page).inputValue(), 'Unsent words');
  await page.getByRole('button', { name: 'Stay here' }).click();
  assert.equal(hash(), '#/exhibitions/e-1');
  assert.equal(await page.getByRole('button', { name: 'Stay here' }).count(), 0);
  await page.goBack(); // Staying left this exhibition in the history twice, so the first Back goes nowhere.
  await page.goBack(); // The browser’s own Back is guarded too.
  await page.getByRole('button', { name: 'Leave anyway' }).waitFor();
  assert.equal(await words(page).inputValue(), 'Unsent words');
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  await row('Banks').click(); await heading('Banks');
  await page.getByRole('textbox', { name: 'Title' }).fill('Banks!'); await page.waitForTimeout(800); await saved(page);
  assert.match(await text(), /Unsent words/, 'saving Banks doesn’t remove what is kept for Tides');
  shelf!.get('e-1')!.offline = false;
  await go('Tides'); await heading('Tides');
  assert.equal(await words(page).inputValue(), 'Unsent words');
  await page.waitForTimeout(900); await saved(page);
  assert.equal(shelf!.get('e-1')!.current('e-1').body.summary, 'Unsent words');
  await context.close();
});

test('half a date stops a switch as well', async () => {
  const { page, row, go, heading, context } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  await opens(page).fill('31 feb'); await go('Banks');
  await page.getByText(/Opens in Tides isn’t saved/).waitFor();
  await context.close();
});

test('signing out asks about work left behind in another exhibition', async () => {
  const { page, row, go, heading, context, text } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  shelf!.get('e-1')!.offline = true;
  await words(page).fill('Unsent words'); await page.locator('.wb-status').getByText(/No answer/).waitFor();
  await go('Banks'); await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks');
  let asked = 0; page.on('dialog', (d: any) => { asked++; void d.accept(); });
  await page.getByRole('button', { name: 'Sign out' }).click(); await door(page);
  assert.equal(asked, 1);
  assert.doesNotMatch(await text(), /Unsent words/);
  await context.close();
});

test('a slow answer for one exhibition never lands in another', async () => {
  const { page, frame, row, go, heading, context } = await arriveAtList();
  shelf!.get('e-1')!.latency = 1200;
  await row('Tides').click(); await page.getByText('Opening the draft…').waitFor();
  await go('Banks'); await heading('Banks');
  await page.waitForTimeout(1500);
  assert.equal(await page.getByRole('textbox', { name: 'Title' }).inputValue(), 'Banks');
  assert.equal(await frame.getByRole('heading', { name: 'Tides' }).count(), 0);
  await context.close();
});

test('the list says when it can’t be read, and an ended session or one that can’t be opened is named', async () => {
  const { page, row, context } = await arriveAtList();
  listSays = 503; await page.reload();
  await page.getByText('Can’t read the list of exhibitions.').waitFor();
  assert.equal(await page.getByText(/no exhibitions yet/i).count(), 0);
  listSays = null; await page.getByRole('button', { name: 'Try again' }).click(); await row('Tides').waitFor();
  await page.evaluate(() => { location.hash = '#/exhibitions/gone'; });
  await page.locator('.wb-strip').getByText('No access').waitFor();
  sessions.clear();
  await page.getByRole('link', { name: 'All exhibitions' }).click();
  await page.getByText(/Your session has ended/).waitFor();
  await context.close();
});

test('a list that later answers 404 doesn’t become a server with one draft', async () => {
  const { page, row, go, heading, hash, context } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  listSays = 404; await go('All exhibitions');
  await page.getByText(/Can’t read the list of exhibitions\. What you see may be out of date\./).waitFor();
  assert.equal(hash(), '#/exhibitions');
  assert.equal(await page.locator('.wb-list li').count(), 2);
  await context.close();
});

test('leaving the list while creating can’t start a second one', async () => {
  const { page, row, go, heading, hash, context } = await arriveAtList();
  let release = () => {}; createHeld = new Promise(r => { release = r; });
  await page.getByLabel('Title of the new exhibition').fill('Low water');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  await row('Tides').click(); await heading('Tides'); await go('All exhibitions');
  await page.getByLabel('Title of the new exhibition').fill('Low water');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  assert.deepEqual(creates, ['Low water']);
  release();
  await row('Low water').waitFor();
  assert.equal(hash(), '#/exhibitions', 'and nobody is taken somewhere they had left');
  await page.getByRole('button', { name: 'Create exhibition' }).waitFor();
  await context.close();
});

const [lines, red, river] = assets as [Choice, Choice, Choice];
/** As above, with lists. Tides may use two images and Banks one. The stand-in refuses a new choice that isn’t on its list, as a server must. */
async function arriveWithImages() {
  const at = await arriveAtList();
  library = new Map<string, Choice[] | 'denied' | number>([['e-1/cover', [lines, red]], ['e-2/cover', [river]]]);
  for (const [id, drafts] of shelf!) drafts.validate = body => {
    const allowed = (field: string, named: (b: any) => any) => {
      const list = library!.get(`${id}/${field}`);
      return !list || !named(body) || named(body) === named(drafts.current(id).body) || (typeof list === 'object' && list.some(c => c.value === named(body) && !c.archived));
    };
    const issues = { ...(allowed('cover', b => b.cover?.asset) ? {} : { cover: 'That image can’t be used. Choose another.' }), ...(allowed('artist', b => b.artist) ? {} : { artist: 'That artist can’t be used. Choose another.' }) };
    return Object.keys(issues).length ? issues : null;
  };
  const cell = at.page.locator('[data-field=cover]'), pick = cell.locator('select');
  return { ...at, cell, pick, alt: cell.getByLabel('Description for people who can’t see it'),
    offers: () => pick.locator('option').allTextContents(), draws: (c: Choice) => at.frame.locator(`img[src="${c.src}"]`).waitFor(),
    settled: async () => { await at.page.waitForTimeout(800); await saved(at.page); }, cover: (id: string) => shelf!.get(id)!.current(id).body.cover as any };
}

test('choose a cover from what this exhibition may use, see it on the page, and find it again after a switch', async () => {
  const { page, row, go, heading, pick, alt, offers, draws, settled, cover, cell, errors, context } = await arriveWithImages();
  await row('Tides').click(); await heading('Tides'); await draws(lines);
  assert.deepEqual(await offers(), [lines.label, red.label]);
  await pick.selectOption(red.value); await draws(red); await alt.fill('Red water.'); await settled(); await shot(page, 'cover');
  assert.deepEqual(cover('e-1'), { asset: red.value, alt: 'Red water.' });
  await go('Banks'); await heading('Banks'); await draws(river);
  assert.deepEqual(await offers(), [river.label], 'the other exhibition’s images aren’t offered');
  assert.equal(await alt.inputValue(), 'Two dark lines above a green bank.');
  await go('Tides'); await heading('Tides'); await draws(red);
  assert.equal(await pick.inputValue(), red.value); assert.equal(await alt.inputValue(), 'Red water.');
  await page.reload(); await heading('Tides'); await draws(red);
  assert.deepEqual(cover('e-2'), served.banks!.cover, 'and Banks was not touched');
  assert.doesNotMatch(await cell.innerText(), /built-in/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('an unsent cover stays with its exhibition while another is open', async () => {
  const { page, row, go, heading, pick, alt, draws, settled, cover, context } = await arriveWithImages();
  await row('Tides').click(); await heading('Tides'); await draws(lines);
  shelf!.get('e-1')!.offline = true;
  await pick.selectOption(red.value); await alt.fill('Red water.'); await page.locator('.wb-status').getByText(/No answer/).waitFor();
  await go('Banks'); await page.getByText(/Cover image in Tides isn’t saved/).waitFor();
  await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks'); await draws(river);
  assert.equal(await pick.inputValue(), river.value);
  shelf!.get('e-1')!.offline = false;
  await go('Tides'); await heading('Tides'); await draws(red); await settled();
  assert.deepEqual(cover('e-1'), { asset: red.value, alt: 'Red water.' });
  assert.deepEqual(cover('e-2'), served.banks!.cover);
  await context.close();
});

test('a cover withdrawn since the list was read is refused, named, and never swapped for another', async () => {
  const { page, frame, row, heading, cell, pick, alt, offers, draws, settled, cover, context } = await arriveWithImages();
  await row('Tides').click(); await heading('Tides'); await draws(lines);
  library!.set('e-1/cover', [lines]);
  await pick.selectOption(red.value); await alt.fill('Red water.');
  await cell.getByText('That image can’t be used. Choose another.').waitFor();
  await cell.getByText(/isn’t available to you\. It may have been removed\. It stays until you choose another\./).waitFor(); await shot(page, 'cover-stale');
  await frame.getByText('This cover image isn’t available to you').waitFor();
  assert.equal(await pick.inputValue(), red.value, 'what they chose is still what the field says');
  assert.deepEqual(await offers(), ['Not available', lines.label]);
  assert.deepEqual(cover('e-1'), served.tides!.cover, 'nothing was stored');
  await pick.selectOption(lines.value); await draws(lines);
  assert.equal(await alt.inputValue(), 'Two dark lines above a blue sea.', 'its own words, not the withdrawn image’s');
  await alt.fill('Back again.'); await settled();
  assert.deepEqual(cover('e-1'), { asset: lines.value, alt: 'Back again.' });
  await context.close();
});

test('a cover that is missing, archived or not theirs to see stays in the draft', async () => {
  const { page, frame, row, go, heading, cell, pick, alt, offers, draws, settled, cover, context } = await arriveWithImages();
  library!.set('e-1/cover', [red]); library!.set('e-2/cover', [lines, { ...river, archived: true }]);
  await row('Tides').click(); await heading('Tides');
  await cell.getByText(/isn’t available to you/).waitFor(); await frame.getByText('This cover image isn’t available to you').waitFor();
  assert.doesNotMatch(await cell.innerText(), /tide-lines\b(?!-red)/, 'its name isn’t shown');
  await alt.fill('Still two lines.'); await settled();
  assert.deepEqual(cover('e-1'), { asset: lines.value, alt: 'Still two lines.' });
  await go('Banks'); await heading('Banks'); await draws(river);
  await cell.getByText(/^Archived\./).waitFor();
  await pick.selectOption(lines.value); await settled();
  assert.deepEqual(await offers(), [lines.label], 'once replaced and stored, it isn’t offered again');
  await context.close();
});

test('no permission, no answer, nothing to choose from and no list at all each say so', async () => {
  const { page, frame, row, go, heading, cell, pick, offers, draws, cover, context } = await arriveWithImages();
  library!.set('e-1/cover', 'denied'); library!.set('e-2/cover', 503);
  await row('Tides').click(); await heading('Tides');
  await cell.getByText('You can’t choose from this list. Your draft keeps what it has.').waitFor(); await shot(page, 'cover-denied');
  assert.deepEqual(await offers(), ['Not available']); assert.equal(await pick.inputValue(), lines.value);
  await go('Banks'); await heading('Banks');
  await cell.getByText(/Can’t read what you can choose here/).waitFor(); await frame.getByText('Can’t show this cover image now').waitFor();
  library!.set('e-2/cover', [river]); await cell.getByRole('button', { name: 'Try again' }).click(); await draws(river);
  library!.set('e-2/cover', 404); await page.evaluate(() => dispatchEvent(new Event('focus')));
  await cell.getByText(/This list may be out of date/).waitFor(); await draws(river);
  assert.doesNotMatch(await cell.innerText(), /built-in/);
  assert.deepEqual([cover('e-1'), cover('e-2')], [served.tides!.cover, served.banks!.cover]);
  await context.close();

  const older = await arriveAtList(); // A server that has never had lists.
  await older.row('Tides').click(); await older.heading('Tides');
  await older.page.locator('[data-field=cover]').getByText(/built-in examples\. It doesn’t check your choice/).waitFor();
  assert.equal(await older.page.locator('[data-field=cover] option').count(), 3);
  library = new Map([['e-1/cover', []]]);
  await older.page.reload(); await older.page.locator('[data-field=cover]').getByText(/isn’t available to you/).waitFor();
  await older.context.close();
});

test('a slow list for one exhibition never lands in another, and a colleague’s newer image is looked up', async () => {
  const { page, row, go, heading, offers, draws, cell, context } = await arriveWithImages();
  let release = () => {}; listHeld['e-1/cover'] = new Promise(r => { release = r; });
  await row('Tides').click(); await heading('Tides'); await cell.getByText('Reading what you can choose…').waitFor();
  await go('Banks'); await heading('Banks'); await draws(river);
  release(); await page.waitForTimeout(400);
  assert.deepEqual(await offers(), [river.label]);
  library!.set('e-2/cover', [river, red]);
  const banks = shelf!.get('e-2')!, now = banks.current('e-2');
  await banks.as('Kit').save({ draftId: 'e-2', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, cover: { asset: red.value, alt: 'Red.' } } });
  await page.evaluate(() => dispatchEvent(new Event('visibilitychange'))); // Reads the draft, not the list.
  await draws(red); assert.deepEqual(await offers(), [river.label, red.label]);
  await context.close();
});

const alex: Choice = { value: 'alex-lee', label: 'Alex Lee' }, sam: Choice = { value: 'sam-ray', label: 'Sam Ray' }, noor: Choice = { value: 'noor-vale', label: 'Noor Vale' };
async function arriveWithArtists() {
  const at = await arriveWithImages();
  library!.set('e-1/artist', [alex, noor]); library!.set('e-2/artist', [sam]);
  const cell = at.page.locator('[data-field=artist]'), pick = at.page.getByRole('combobox', { name: 'Artist', exact: true });
  return { ...at, cell, pick, offers: () => pick.locator('option').allTextContents(), named: (name: string) => at.frame.locator('.by').getByText(name, { exact: true }).waitFor(), artist: (id: string) => shelf!.get(id)!.current(id).body.artist };
}

test('link an artist from this exhibition’s list, and each exhibition keeps its own, sent or not', async () => {
  const { page, row, go, heading, pick, offers, named, settled, artist, errors, context } = await arriveWithArtists();
  await row('Tides').click(); await heading('Tides'); await named('Alex Lee');
  assert.deepEqual(await offers(), ['Alex Lee', 'Noor Vale']);
  await pick.selectOption('noor-vale'); await named('Noor Vale'); await settled(); await shot(page, 'artist');
  await go('Banks'); await heading('Banks'); await named('Sam Ray'); assert.deepEqual(await offers(), ['Sam Ray']);
  await go('Tides'); await heading('Tides'); await named('Noor Vale');
  shelf!.get('e-1')!.offline = true;
  await pick.selectOption('alex-lee'); await page.locator('.wb-status').getByText(/No answer/).waitFor();
  await go('Banks'); await page.getByText(/Artist in Tides isn’t saved/).waitFor();
  await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks'); await named('Sam Ray');
  assert.equal(artist('e-1'), 'noor-vale');
  shelf!.get('e-1')!.offline = false;
  await go('Tides'); await heading('Tides'); await named('Alex Lee'); await settled();
  assert.deepEqual([artist('e-1'), artist('e-2')], ['alex-lee', 'sam-ray']);
  await page.reload(); await heading('Tides'); await named('Alex Lee');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an artist withdrawn since the list was read is refused and never swapped for another', async () => {
  const { frame, page, row, heading, cell, pick, offers, named, settled, artist, context } = await arriveWithArtists();
  await row('Tides').click(); await heading('Tides'); await named('Alex Lee');
  library!.set('e-1/artist', [alex]);
  await pick.selectOption('noor-vale'); await cell.getByText('That artist can’t be used. Choose another.').waitFor();
  await frame.getByText('This artist isn’t available to you').waitFor(); await shot(page, 'artist-stale');
  assert.equal(await pick.inputValue(), 'noor-vale'); assert.deepEqual(await offers(), ['Not available', 'Alex Lee']);
  assert.equal(artist('e-1'), 'alex-lee');
  library!.set('e-1/artist', [alex, sam]); await page.evaluate(() => dispatchEvent(new Event('focus')));
  await pick.locator('option', { hasText: 'Sam Ray' }).waitFor({ state: 'attached' });
  await pick.selectOption('sam-ray'); await named('Sam Ray'); await settled();
  assert.equal(artist('e-1'), 'sam-ray');
  await context.close();
});

test('an artist who is missing, archived, not theirs to see or not answered for stays linked and unnamed', async () => {
  const { frame, row, go, heading, cell, pick, offers, named, artist, text, context } = await arriveWithArtists();
  library!.set('e-1/artist', [noor]); library!.set('e-2/artist', [{ ...sam, archived: true }, noor]);
  await row('Tides').click(); await heading('Tides');
  await cell.getByText(/isn’t available to you/).waitFor(); await frame.getByText('This artist isn’t available to you').waitFor();
  assert.doesNotMatch(await text(), /Alex Lee/i); assert.doesNotMatch(await cell.innerText(), /alex-lee/);
  await go('Banks'); await heading('Banks'); await named('Sam Ray'); await cell.getByText(/^Archived\./).waitFor();
  library!.set('e-1/artist', 'denied');
  await go('Tides'); await heading('Tides'); await cell.getByText('You can’t choose from this list. Your draft keeps what it has.').waitFor();
  assert.deepEqual(await offers(), ['Not available']); assert.equal(await pick.inputValue(), 'alex-lee');
  library!.set('e-2/artist', 503);
  await go('Banks'); await heading('Banks'); await cell.getByText(/Can’t read what you can choose here/).waitFor(); await frame.getByText('Can’t show this artist now').waitFor();
  library!.set('e-2/artist', [sam]); await cell.getByRole('button', { name: 'Try again' }).click(); await named('Sam Ray');
  assert.deepEqual([artist('e-1'), artist('e-2')], ['alex-lee', 'sam-ray']);
  await context.close();
});

test('two people choosing different artists are both named before either is kept', async () => {
  const { page, row, heading, cell, pick, named, settled, artist, context } = await arriveWithArtists();
  await row('Tides').click(); await heading('Tides'); await named('Alex Lee');
  const tides = shelf!.get('e-1')!, now = tides.current('e-1'); tides.latency = 700;
  library!.set('e-1/artist', [alex, noor, sam]);
  await pick.selectOption('noor-vale');
  tides.latency = 0; await tides.as('Kit').save({ draftId: 'e-1', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, artist: 'sam-ray' } });
  const theirs = cell.getByRole('button', { name: /Sam Ray/ }); await theirs.waitFor(); await shot(page, 'artist-conflict');
  await cell.getByRole('button', { name: /Noor Vale/ }).click(); await settled();
  assert.equal(artist('e-1'), 'noor-vale');
  await context.close();
});
