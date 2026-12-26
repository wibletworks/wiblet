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
import { choose, more, says, sign, state } from './open.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { moved } from './still.ts';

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
let shelf: Map<string, MemoryDrafts> | null = null, creates: { title: string; operationId: string }[] = [], made = new Map<string, { id: string; title: string }>(), createSays: number | 'lose-reply' | null = null, listSays: number | null = null, createHeld: Promise<void> | null = null;
/** What this person may point each exhibition’s fields at now. Null is a server without lists. */
let library: { [entry: string]: { cover: Choice[]; artist: Choice[] } } | null = null, choicesSay: number | null = null, choicesHeld: { [entry: string]: Promise<void> } = {};
/** Holds an answer after it is worked out, as a slow network does. `refusal` is what every save is told. */
let draftHeld: Promise<void> | null = null, onHeld = () => {}, listHeld: Promise<void> | null = null, refusal: unknown = null;
const names = (body: any) => ({ cover: body.cover?.asset, artist: body.artist }) as { [field: string]: string | undefined };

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
      if (req.method === 'GET') { const says = listSays, slow = listHeld; listHeld = null; await slow; return says ? send({}, says) : send({ entries: [...shelf].map(([id, d]) => ({ id, title: String(d.current(id).body.title ?? '') })) }); }
      creates.push(body); await createHeld;
      if (typeof createSays === 'number') return send({}, createSays);
      const first = made.get(body.operationId) ?? add(body.title); // As the server does: the same request again makes nothing new.
      made.set(body.operationId, first);
      return createSays === 'lose-reply' ? send({}, 503) : first.title === body.title ? send(first, 201) : send({}, 409);
    }
    // A list has names only. The bytes of each picture that a draft uses come by themselves.
    const drawn = shelf && req.url!.startsWith('/api/pictures/') && assets.find(a => `/api/pictures/${a.value}` === req.url);
    if (drawn) return send({ id: drawn.value, label: drawn.label, src: drawn.src });
    const choosing = shelf && /^\/api\/exhibitions\/([\w-]+)\/choices\/(cover|artist)$/.exec(req.url!);
    if (choosing) {
      if (!email) return send({}, 401);
      const choices = library?.[choosing[1]!]?.[choosing[2] as 'cover' | 'artist'];
      await choicesHeld[choosing[1]!];
      return choicesSay || !library ? send({}, choicesSay ?? 404) : send(choices ? { status: 'ok', choices: choices.map(({ value, label }) => ({ value, label })) } : { status: 'denied' });
    }
    const entry = shelf && /^\/api\/exhibitions\/([\w-]+)\/draft$/.exec(req.url!)?.[1];
    if (entry) {
      if (!email) return send({}, 401);
      const drafts = shelf!.get(entry)?.as(people[email]!.name);
      if (!drafts) return send({ status: 'denied' }); // As the server does: the same as for one this person may not open.
      const may = library?.[entry] as { [field: string]: Choice[] } | undefined, whole = shelf!.get(entry)!;
      if (may && !whole.offline) { // The server’s own rules: a field naming something out of reach is withheld, and pointing one there refuses the whole save.
        const now = names(whole.current(entry).body), out = (f: string, id: string | undefined) => !!id && !may[f]!.some(c => c.value === id);
        whole.limits.set(people[email]!.name, { hidden: Object.keys(now).filter(f => out(f, now[f])) });
        const refused = body && Object.entries(names(body.body)).find(([f, id]) => id !== now[f] && out(f, id));
        if (refused) return send({ status: 'invalid', issues: { [refused[0]]: 'This isn’t available to you. Choose another.' } });
      }
      if (req.method === 'POST' && refusal) return send(refusal);
      const said = await (req.method === 'POST' ? drafts.save(body) : drafts.read(entry));
      if (req.method === 'GET') { if (draftHeld) onHeld(); await draftHeld; }
      return send(said);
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
async function arriveAtList(viewport = { width: 1440, height: 900 }) {
  const at = await arrive({ viewport });
  shelf = new Map([['e-1', new MemoryDrafts({ 'e-1': served.tides! })], ['e-2', new MemoryDrafts({ 'e-2': served.banks! })]]);
  await enter(at.page); await at.page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  const row = (name: string) => at.page.locator('.wb-entries').getByRole('link', { name });
  /** To the list from the left, or to one entry by its address, as a link from elsewhere or the Back button does. */
  const go = async (name: string) => {
    const id = [...shelf!].find(([id, d]) => d.current(id).body.title === name)?.[0];
    if (id) await at.page.evaluate((id: string) => { location.hash = `#/exhibitions/${id}`; }, id); else await at.page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click();
  };
  const heading = (name: string) => at.frame.getByRole('heading', { name, level: 1 }).waitFor();
  return { ...at, row, go, heading, hash: () => new URL(at.page.url()).hash };
}
async function arrive(more = {}) {
  shelf = null; library = null; choicesSay = null; choicesHeld = {}; draftHeld = listHeld = null; refusal = null; creates = []; made = new Map(); createSays = null; listSays = null; createHeld = null;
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
const saved = (page: any) => state(page, 'Saved');
/** What waits for a person, over the foot of the sheet. */
const asks = (page: any) => page.locator('.wb-notice');
const shot = (page: any, name: string) => process.env.WIBLET_SHOTS && page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) });

test('sign-in clears a refused authenticator code and accepts a fresh one', async () => {
  const { page, context, text } = await arrive();
  try {
    await door(page);
    let attempts = 0;
    await page.route('**/api/auth/sign-in/email', (route: any) => {
      attempts++;
      const code = route.request().postDataJSON().authenticator;
      return code === '001234' ? route.continue() : route.fulfill({ status: 401, json: {} });
    });
    const field = page.getByLabel('Authenticator code');
    await page.getByLabel('Email').fill('jo@example.test'); await page.getByLabel('Password').fill('synthetic-pass');
    await field.fill('001233'); await field.press('Enter');
    await page.getByText('Check your email and password. Try a fresh code.').waitFor();
    assert.equal(await field.inputValue(), '');
    assert.equal((await text()).includes('001233'), false);
    assert.equal(await field.evaluate((e: Element) => e === document.activeElement), true, 'the next code can be typed at once');
    await page.keyboard.type('001234'); await page.keyboard.press('Enter');
    await page.locator('.wb-person').getByText('jo@example.test').waitFor();
    assert.equal(attempts, 2);
    assert.equal((await text()).includes('001234'), false);
  } finally { await context.close(); }
});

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
  assert.equal(await (await more(page, 'this exhibition')).getByRole('button', { name: /serves/ }).count(), 0, 'no served version is claimed'); await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('link', { name: /Review/ }).count(), 0, 'and nothing offers to publish');
  assert.deepEqual(errors, []);
  await context.close();
});

test('signing out clears the draft from the screen and the browser', async () => {
  const { page, frame, context, text } = await arrive();
  await enter(page); await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  db.offline = true;
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Unsent words');
  await asks(page).getByText(/No answer/).first().waitFor();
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
  await page.locator('.wb-empty').getByText('No access').waitFor({ timeout: 8000 });
  assert.doesNotMatch(await text(), /Tides/);
  await context.close();
});

test('someone who takes no part in publishing is told so at its address', async () => {
  const { page, context } = await arriveAtList();
  await page.evaluate(() => { location.hash = '#/releases'; });
  await page.getByText('You can’t take part in publishing here.', { exact: false }).waitFor(); // Not left as still being read.
  await context.close();
});

test('sign-in and the workbench fit a phone', async () => {
  const { page, context } = await arrive({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await door(page); await shot(page, 'sign-in-phone');
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  /** The two links that everyone gets, whole and apart, and large enough for a finger. */
  const source = async () => { const [a, b] = await Promise.all(['Source code', 'AGPL-3.0 licence'].map(name => page.getByRole('link', { name, exact: true }).boundingBox()));
    assert.ok(a && b && a.height >= 44 && b.height >= 44 && a.x >= 0 && a.x + a.width < b.x && b.x + b.width <= 390 && b.y + b.height <= 844, JSON.stringify([a, b])); };
  assert.equal(await fits(), true); await source();
  await enter(page); await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor(); await shot(page, 'menu-phone'); await source();
  await context.route('https://github.com/**', (route: any) => route.fulfill({ body: 'The source' }));
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'Source code', exact: true }).click()]); await tab.close();
  assert.equal(await page.getByRole('button', { name: 'Sign out' }).isVisible(), true, 'the menu is still open on return');
  assert.equal(await fits(), true);
  await page.getByRole('button', { name: 'Sign out' }).click(); await door(page);
  await context.close();
});

test('nothing moves when a sign-in is refused', async () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context } = await arrive({ viewport: size }); await door(page);
    assert.deepEqual(await moved(page, async () => { await enter(page, 'jo@example.test', 'wrong'); await page.getByText('That email and password don’t match an account').waitFor(); }), [], 'a refused sign-in');
    await context.close();
  }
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
  await go('Exhibitions'); await row('River banks').waitFor();
  assert.equal(shelf!.get('e-1')!.current('e-1').body.summary, 'About water.');
  assert.equal(shelf!.get('e-1')!.current('e-1').body.title, 'Tides');
  assert.deepEqual(errors, []);
  await context.close();
});

test('create an exhibition, then find it by its own identity even when titles match', async () => {
  const { page, heading, hash, go, context, errors } = await arriveAtList();
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('  Tides ');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.waitForFunction(() => location.hash === '#/exhibitions/e-3'); await heading('Tides');
  assert.equal(await words(page).inputValue(), '', 'the new one, not the other Tides');
  assert.deepEqual(creates.map(c => c.title), ['Tides']);
  await words(page).fill('The second.'); await page.waitForTimeout(800); await saved(page); await shot(page, 'created');
  assert.equal(shelf!.get('e-1')!.current('e-1').revision, 0);
  await go('Exhibitions');
  await page.locator('.wb-entries a').nth(2).waitFor();
  assert.equal(await page.locator('.wb-entries a').count(), 3);
  assert.equal(hash(), '#/exhibitions');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a create that isn’t confirmed is never shown as done', async () => {
  const { page, hash, context } = await arriveAtList();
  const title = page.getByLabel('Title of the new exhibition'), press = () => page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.getByRole('button', { name: 'New exhibition' }).click();
  for (const [says, text] of [[422, /wasn’t accepted/], [403, /don’t have permission/]] as const) {
    createSays = says; await title.fill('Low water'); await press();
    await page.getByRole('alert').getByText(text).waitFor();
  }
  assert.equal(await page.locator('.wb-entries a').count(), 2);
  assert.equal(await title.inputValue(), 'Low water', 'the title is still there');
  createSays = 'lose-reply'; await press();
  await page.getByRole('alert').getByText(/may or may not have been created/).waitFor();
  await page.locator('.wb-entries a').getByText('Low water').waitFor(); // The list was read again, and shows that it was.
  assert.equal(creates.length, 3, 'nothing was sent twice');
  assert.notEqual(hash(), '#/exhibitions/e-3');
  await context.close();
});

test('after no clear answer, trying again finds the one there or makes it, and never a second', async () => {
  const { page, row, go, heading, hash, errors, context } = await arriveAtList();
  const make = async (title: string) => { await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill(title); await page.getByRole('button', { name: 'Create exhibition' }).click(); };
  const unclear = (name: string) => page.locator('.wb-notice').filter({ hasText: `“${name}” may or may not have been created` }), again = (name: string) => unclear(name).getByRole('button', { name: 'Try again' });
  createSays = 503; await make('Low water'); await unclear('Low water').waitFor(); await shot(page, 'create-unclear');
  assert.equal(shelf!.size, 2);
  createSays = 'lose-reply'; await again('Low water').press('Enter');
  await row('Low water').waitFor(); await again('Low water').waitFor();
  assert.equal(await again('Low water').evaluate((b: Element) => b === document.activeElement), true, 'the keyboard stays where it was');
  // The same title in the form is the same request, and another title is another one.
  await make('Low water'); await page.getByRole('dialog').waitFor({ state: 'detached' });
  await make('High water'); await again('High water').waitFor();
  const [first, ...rest] = creates.map(c => c.operationId);
  assert.deepEqual(rest.slice(0, 2), [first, first]); assert.notEqual(rest[2], first);
  // It outlasts the form. Losing the right to create doesn’t say what became of the first try.
  await row('Tides').click(); await heading('Tides'); await go('Exhibitions');
  createSays = 403; await again('Low water').click();
  await page.getByRole('alert').getByText('You don’t have permission to create an exhibition.').waitFor(); await unclear('Low water').waitFor();
  createSays = null; await again('Low water').click();
  await page.waitForFunction(() => location.hash === '#/exhibitions/e-3'); await heading('Low water');
  assert.deepEqual([shelf!.size, creates.length, creates.at(-1)!.operationId], [4, 6, first]);
  // Settled, so the same title now means a new one.
  await go('Exhibitions'); await unclear('High water').waitFor(); assert.equal(await unclear('Low water').count(), 0);
  await make('Low water'); await page.waitForFunction(() => location.hash === '#/exhibitions/e-5');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an answer lost while someone was elsewhere is waiting when they come back', async () => {
  const { page, row, go, heading, hash, context } = await arriveAtList();
  let release = () => {}; createHeld = new Promise(r => { release = r; }); createSays = 'lose-reply';
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Low water'); await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.keyboard.press('Escape'); await row('Tides').click(); await heading('Tides'); // Closing the window doesn’t call it back.
  const reread = page.waitForResponse((r: any) => r.url().endsWith('/api/exhibitions') && r.request().method() === 'GET'); release(); createHeld = null; await reread;
  assert.equal(hash(), '#/exhibitions/e-1');
  await go('Exhibitions'); createSays = null;
  await page.locator('.wb-notice').filter({ hasText: '“Low water” may or may not' }).getByRole('button', { name: 'Try again' }).click();
  await heading('Low water'); assert.equal(shelf!.size, 3);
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
  await words(page).fill('Unsent words'); await asks(page).getByText(/No answer/).first().waitFor();
  await go('Banks');
  await page.getByText(/Description in Tides may not be saved/).waitFor(); await shot(page, 'guard');
  // By keyboard, every field comes out from under the notice.
  await page.getByRole('textbox', { name: 'Title' }).focus();
  let fields = 0;
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab'); await page.waitForTimeout(30);
    const under = await page.evaluate(() => { const e = document.activeElement!, n = document.querySelector('.wb-notice')!.getBoundingClientRect(), r = e.getBoundingClientRect(); return !e.closest('.wb-cell') ? null : r.height < 100 && r.bottom > n.top && r.right > n.left ? e.outerHTML.slice(0, 120) : ''; });
    if (under !== null) { fields++; assert.equal(under, ''); }
  }
  assert.ok(fields > 6, `${fields} were looked at`);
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
  await words(page).fill('Unsent words'); await asks(page).getByText(/No answer/).first().waitFor();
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
  await says(page, 'No access');
  sessions.clear();
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Exhibitions', exact: true }).click();
  await page.getByText(/Your session has ended/).waitFor();
  await context.close();
});

test('nothing moves in the list when something goes wrong or right', async () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, row, context } = await arriveAtList(size);
    const again = () => page.evaluate(() => { dispatchEvent(new Event('focus')); });
    listSays = 503;
    assert.deepEqual(await moved(page, async () => { await again(); await page.getByText(/What you see may be out of date/).waitFor(); }), [], 'a list that can’t be read again');
    listSays = null;
    assert.deepEqual(await moved(page, async () => { await page.getByRole('button', { name: 'Try again' }).click(); await page.getByText(/What you see may be out of date/).waitFor({ state: 'detached' }); }), []);
    await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').waitFor();
    assert.deepEqual(await moved(page, async () => { await page.getByRole('button', { name: 'Create exhibition' }).click(); await page.getByText('Give it a title first.').waitFor(); }), []);
    createSays = 503; await page.getByLabel('Title of the new exhibition').fill('Low water');
    assert.deepEqual(await moved(page, async () => { await page.getByRole('button', { name: 'Create exhibition' }).click(); await page.getByText(/may or may not have been created/).waitFor(); }), []);
    await row('Tides').waitFor(); await context.close();
  }
});

test('a list that later answers 404 doesn’t become a server with one draft', async () => {
  const { page, row, go, heading, hash, context } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  listSays = 404; await go('Exhibitions');
  await page.getByText(/Can’t read the list of exhibitions\. What you see may be out of date\./).waitFor();
  assert.equal(hash(), '#/exhibitions');
  assert.equal(await page.locator('.wb-entries tbody tr').count(), 2);
  await context.close();
});

test('leaving the list while creating can’t start a second one', async () => {
  const { page, row, go, heading, hash, context } = await arriveAtList();
  let release = () => {}; createHeld = new Promise(r => { release = r; });
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Low water');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.keyboard.press('Escape'); await row('Tides').click(); await heading('Tides'); await go('Exhibitions');
  await page.getByRole('button', { name: 'Creating…' }).click({ force: true }); await page.waitForTimeout(300); assert.equal(await page.getByRole('dialog').count(), 0);
  assert.deepEqual(creates.map(c => c.title), ['Low water']);
  release();
  await row('Low water').waitFor();
  assert.equal(hash(), '#/exhibitions', 'and nobody is taken somewhere they had left');
  await page.getByRole('button', { name: 'New exhibition' }).waitFor();
  await context.close();
});

test('a refusal that comes after the window was closed is still said, and a list says who may add to it only once it knows', async () => {
  const { page, context } = await arriveAtList();
  let release = () => {}; createHeld = new Promise(r => { release = r; }); createSays = 403;
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Low water');
  await page.getByRole('button', { name: 'Create exhibition' }).click(); await page.keyboard.press('Escape'); release();
  await page.locator('.wb-notice').getByText('You don’t have permission to create an exhibition.').waitFor();
  listSays = 503; await page.reload(); await page.getByText('Can’t read the list of exhibitions.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'New exhibition' }).count(), 0);
  await context.close();
});

test('two with one title are told apart in the list', async () => {
  const { page, go, context } = await arriveAtList();
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Tides'); await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.waitForFunction(() => location.hash === '#/exhibitions/e-3'); await go('Exhibitions');
  const names = page.locator('.wb-entries tbody tr'); await names.nth(2).waitFor();
  assert.deepEqual((await names.allInnerTexts()).map(t => t.split(/\s+/).filter(Boolean)), [['Banks'], ['Tides', 'e-1'], ['Tides', 'e-3']]);
  await context.close();
});

const [lines, red, river] = assets as [Choice, Choice, Choice];
const alex: Choice = { value: 'alex-lee', label: 'Alex Lee' }, sam: Choice = { value: 'sam-ray', label: 'Sam Ray' }, noor: Choice = { value: 'noor-vale', label: 'Noor Vale' };
/** As above, with lists. Tides may use two images and two artists, Banks one of each. */
async function arriveWithChoices() {
  const at = await arriveAtList();
  library = { 'e-1': { cover: [lines, red], artist: [alex, noor] }, 'e-2': { cover: [river], artist: [sam] } };
  const cell = at.page.locator('[data-field=cover]'), pick = cell.locator('select'), artist = at.page.getByRole('combobox', { name: 'Artist', exact: true });
  const options = (of: any) => of.locator('option').allTextContents() as Promise<string[]>;
  return { ...at, cell, pick, artist, artistCell: at.page.locator('[data-field=artist]'), alt: cell.getByLabel('Description for people who can’t see it'),
    images: () => options(pick), artists: () => options(artist), stored: (id: string) => shelf!.get(id)!.current(id).body as any,
    draws: (c: Choice) => at.frame.locator(`img[src="${c.src}"]`).waitFor(), named: (c: Choice) => at.frame.locator('.by').getByText(c.label, { exact: true }).waitFor(),
    settled: async () => { await at.page.waitForTimeout(800); await saved(at.page); }, focus: () => at.page.evaluate(() => { dispatchEvent(new Event('focus')); }) };
}

test('choose a cover and an artist from what this exhibition may use, and find both again after a switch', async () => {
  const { page, row, go, heading, pick, alt, artist, images, artists, draws, named, settled, stored, errors, context } = await arriveWithChoices();
  await row('Tides').click(); await heading('Tides'); await draws(lines); await named(alex);
  assert.deepEqual([await images(), await artists()], [[lines.label, red.label], ['Alex Lee', 'Noor Vale']]);
  await pick.selectOption(red.value); await draws(red); await alt.fill('Red water.');
  await artist.selectOption('noor-vale'); await named(noor); await settled(); await shot(page, 'choices');
  assert.deepEqual([stored('e-1').cover, stored('e-1').artist], [{ asset: red.value, alt: 'Red water.' }, 'noor-vale']);
  await go('Banks'); await heading('Banks'); await draws(river); await named(sam);
  assert.deepEqual([await images(), await artists()], [[river.label], ['Sam Ray']], 'the other exhibition’s are not offered');
  assert.equal(await alt.inputValue(), 'Two dark lines above a green bank.');
  await go('Tides'); await heading('Tides'); await draws(red); await named(noor);
  assert.deepEqual([await pick.inputValue(), await alt.inputValue(), await artist.inputValue()], [red.value, 'Red water.', 'noor-vale']);
  await page.reload(); await heading('Tides'); await draws(red); await named(noor);
  assert.deepEqual(stored('e-2'), served.banks, 'and Banks was not touched');
  assert.equal(await page.getByText(/built-in/).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('unsent choices stay with their exhibition while another is open', async () => {
  const { page, row, go, heading, pick, alt, artist, draws, named, settled, stored, context } = await arriveWithChoices();
  await row('Tides').click(); await heading('Tides'); await draws(lines);
  shelf!.get('e-1')!.offline = true;
  await pick.selectOption(red.value); await alt.fill('Red water.'); await artist.selectOption('noor-vale'); await asks(page).getByText(/No answer/).first().waitFor();
  await go('Banks'); await page.getByText(/Artist.* in Tides may not be saved/).waitFor();
  await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks'); await draws(river); await named(sam);
  assert.deepEqual(stored('e-1'), served.tides);
  shelf!.get('e-1')!.offline = false;
  await go('Tides'); await heading('Tides'); await draws(red); await named(noor); await settled();
  assert.deepEqual([stored('e-1').cover, stored('e-1').artist], [{ asset: red.value, alt: 'Red water.' }, 'noor-vale']);
  assert.deepEqual(stored('e-2'), served.banks);
  await context.close();
});

test('something withdrawn since the list was read is refused, named, and never swapped for another', async () => {
  const { page, frame, row, heading, cell, pick, artist, artistCell, images, artists, draws, named, settled, stored, context } = await arriveWithChoices();
  await row('Tides').click(); await heading('Tides'); await draws(lines);
  library!['e-1'] = { cover: [lines], artist: [alex, noor] };
  await words(page).fill('Typed with the refused image.'); await pick.selectOption(red.value);
  await asks(page).getByText('Not saved.', { exact: true }).waitFor();
  await sign(page, 'cover', 'Not saved. This isn’t available to you. Choose another.'); assert.equal(await cell.getByText(/isn’t available to you/).count(), 1, 'said once');
  await pick.locator('option', { hasText: 'Not available' }).waitFor({ state: 'attached' }); await shot(page, 'choice-stale');
  await frame.getByText('This cover image isn’t available to you').waitFor();
  assert.equal(await pick.inputValue(), red.value, 'what they chose is still what the field says');
  assert.deepEqual(await images(), ['Not available', lines.label]);
  assert.deepEqual(stored('e-1'), served.tides, 'nothing in that save was stored');
  await pick.selectOption(lines.value); await draws(lines); await settled();
  assert.deepEqual(stored('e-1'), { ...served.tides, summary: 'Typed with the refused image.' }, 'and the other change was kept');
  library!['e-1'] = { cover: [lines], artist: [alex] };
  await artist.selectOption('noor-vale'); await sign(page, 'artist', /isn’t available to you/); await frame.getByText('This artist isn’t available to you').waitFor();
  assert.deepEqual(await artists(), ['Not available', 'Alex Lee']); assert.equal(stored('e-1').artist, 'alex-lee');
  await artist.selectOption('alex-lee'); await named(alex); await settled();
  await context.close();
});

test('a cover and an artist now out of reach are withheld, and everything else still saves', async () => {
  const { page, frame, row, heading, cell, artistCell, draws, named, settled, stored, focus, text, context } = await arriveWithChoices();
  await row('Tides').click(); await heading('Tides'); await draws(lines); await named(alex);
  library!['e-1'] = { cover: [red], artist: [noor] };
  await focus();
  await cell.getByText('Not available to you').waitFor(); await artistCell.getByText('Not available to you').waitFor(); await frame.getByText('Not shown to you').waitFor(); await shot(page, 'choice-withheld');
  assert.doesNotMatch(await text(), /alex-lee|Alex Lee|Two dark lines above a blue sea/); assert.equal(await frame.locator('img').count(), 0);
  await words(page).fill('Still mine to write.'); await settled();
  assert.deepEqual(stored('e-1'), { ...served.tides, summary: 'Still mine to write.' });
  library!['e-1'] = { cover: [lines, red], artist: [alex] };
  await focus(); await draws(lines); await named(alex);
  assert.equal(await cell.getByText('Not available').count(), 0);
  await context.close();
});

test('no answer, nothing to choose from and no lists at all each say so', async () => {
  const { page, frame, row, go, heading, cell, pick, images, draws, named, focus, stored, context } = await arriveWithChoices();
  choicesSay = 503;
  await row('Tides').click(); await heading('Tides');
  await sign(page, 'cover', /Can’t read what you can choose here/); await frame.getByText('Can’t show this cover image now').waitFor(); await frame.getByText('Can’t show this artist now').waitFor(); await shot(page, 'choice-unread');
  assert.equal(await pick.inputValue(), lines.value);
  choicesSay = null; await cell.hover(); await (await more(page, 'Cover image')).getByRole('button', { name: 'Read the list again' }).click(); await draws(lines); await named(alex); // The artist asks again by itself.
  await page.getByRole('textbox', { name: 'Title', exact: true }).focus(); // A sign that comes up waits until nobody is in its field.
  choicesSay = 404; await focus();
  await sign(page, 'cover', /This list may be out of date/); await draws(lines);
  assert.equal(await page.getByText(/built-in/).count(), 0);
  choicesSay = null; library!['e-3'] = { cover: [], artist: [] };
  await go('Exhibitions'); await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Low water'); await page.getByRole('button', { name: 'Create exhibition' }).click(); await heading('Low water');
  await sign(page, 'cover', 'There is nothing to choose from yet.'); assert.deepEqual(await images(), ['Choose an image']);
  assert.deepEqual([stored('e-1'), stored('e-2')], [served.tides, served.banks]);
  await context.close();

  const older = await arriveAtList(); // A server that has never had lists.
  await older.row('Tides').click(); await older.heading('Tides');
  await sign(older.page, 'cover', /built-in examples\. It doesn’t check your choice/);
  assert.equal(await older.page.locator('[data-field=cover] option').count(), 3);
  await older.context.close();
});

test('a slow list for one exhibition never lands in another, and a colleague’s newer choice is looked up', async () => {
  const { page, row, go, heading, images, draws, cell, context } = await arriveWithChoices();
  let release = () => {}; choicesHeld['e-1'] = new Promise(r => { release = r; });
  await row('Tides').click(); await heading('Tides'); await sign(page, 'cover', 'Reading what you can choose…');
  await go('Banks'); await heading('Banks'); await draws(river);
  release(); await page.waitForTimeout(400);
  assert.deepEqual(await images(), [river.label]);
  library!['e-2'] = { cover: [river, red], artist: [sam] };
  const banks = shelf!.get('e-2')!, now = banks.current('e-2');
  await banks.as('Kit').save({ draftId: 'e-2', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, cover: { asset: red.value, alt: 'Red.' } } });
  await page.evaluate(() => { dispatchEvent(new Event('visibilitychange')); }); // Reads the draft, not the lists.
  await draws(red); assert.deepEqual(await images(), [river.label, red.label]);
  await context.close();
});

test('two people choosing different artists are both named before either is kept', async () => {
  const { page, row, heading, artistCell, artist, named, settled, stored, context } = await arriveWithChoices();
  await row('Tides').click(); await heading('Tides'); await named(alex);
  const tides = shelf!.get('e-1')!, now = tides.current('e-1'); tides.latency = 700;
  library!['e-1'] = { cover: [lines, red], artist: [alex, noor, sam] };
  await artist.selectOption('noor-vale');
  tides.latency = 0; await tides.as('Kit').save({ draftId: 'e-1', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, artist: 'sam-ray' } });
  await asks(page).getByRole('button', { name: /Sam Ray/ }).waitFor(); await shot(page, 'artist-conflict');
  await asks(page).getByRole('button', { name: /Noor Vale/ }).click(); await settled();
  assert.equal(stored('e-1').artist, 'noor-vale');
  await context.close();
});

/** Jo picks another cover with the keyboard while Kit’s different one is being stored. What a screen reader is told is read from the page’s accessibility tree; nobody has listened to it. */
async function twoCovers(phone = false) {
  const at = await arriveWithChoices(), { page, cell } = at, tides = shelf!.get('e-1')!;
  library!['e-1'] = { cover: [lines, red, river], artist: [alex, noor] };
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await at.row('Tides').click(); await at.heading('Tides'); await at.draws(lines);
  if (phone) await page.getByRole('button', { name: /Show fields/ }).click();
  let n = 0;
  const kit = async (cover: object) => { const now = tides.current('e-1'); const said = await tides.as('Kit').save({ draftId: 'e-1', operationId: `kit-${++n}`, baseRevision: now.revision, body: { ...now.body, cover } as any }); assert.equal(said.status, 'saved'); };
  const both = page.getByRole('group', { name: 'Two values for Cover image' });
  const at0 = () => page.evaluate(() => { const e = document.activeElement!; const about = e.closest('[data-field]')?.getAttribute('data-field') ?? e.closest('[data-choice]')?.getAttribute('data-choice'); return e.getAttribute('aria-label') ?? (about ? `${e.tagName} in ${about}` : e.tagName); });
  const race = async (cover: object = { asset: river.value, alt: 'A river' }) => {
    tides.latency = 700; await at.pick.focus(); await page.keyboard.type(red.label.slice(0, 3)); assert.equal(await at.pick.inputValue(), red.value);
    await page.waitForTimeout(100); tides.latency = 0; await kit(cover); await both.waitFor();
  };
  const alert = () => both.getByRole('alert').innerText();
  return { ...at, cell, kit, both, race, alert, focusAt: at0, cover: () => (tides.current('e-1').body as any).cover, saves: () => tides.edits.get('e-1')?.length };
}
test('of two fields that ask, the one someone goes to is the one they are asked about', async () => {
  const { page, race, both, stored, artist, focusAt, errors, context } = await twoCovers(), tides = shelf!.get('e-1')!;
  library!['e-1']!.artist = [alex, noor, sam];
  await race(); const other = page.getByRole('group', { name: 'Two values for Artist' });
  await artist.locator('option', { hasText: 'Noor Vale' }).waitFor({ state: 'attached' });
  tides.latency = 700; await artist.selectOption(noor.value); await page.waitForTimeout(100); tides.latency = 0;
  const now = tides.current('e-1'); assert.equal((await tides.as('Kit').save({ draftId: 'e-1', operationId: 'kit-artist', baseRevision: now.revision, body: { ...now.body, artist: sam.value } as any })).status, 'saved');
  await both.getByText('1 more field asks after this.').waitFor();
  assert.equal(await other.count(), 0, 'one at a time');
  await choose(page, 'Artist'); await other.waitFor(); assert.deepEqual([await focusAt(), await both.count()], ['Two values for Artist', 0]); await shot(page, 'two-fields-ask');
  await choose(page, 'Cover image'); await both.waitFor(); assert.equal(await focusAt(), 'Two values for Cover image');
  await choose(page, 'Artist'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await other.waitFor({ state: 'detached' }); assert.equal(await focusAt(), 'SELECT in artist'); await both.waitFor();
  assert.equal(await page.locator('.wb-bar .wb-state').innerText(), 'Not saved', 'one still waits for a choice');
  await page.waitForTimeout(700); assert.equal(stored('e-1').artist, noor.value);
  assert.deepEqual(errors, []); await context.close();
});

for (const keep of ['mine', 'theirs'] as const) test(`two covers chosen at once are compared and settled by keyboard, keeping ${keep}`, async () => {
  const { page, pick, both, race, alert, focusAt, cover, errors, context } = await twoCovers();
  await race();
  assert.match(await alert(), /Cover image has two values/, 'the alert names the field');
  assert.equal(await focusAt(), 'SELECT in cover', 'the question takes the keyboard from nobody');
  await choose(page, 'Cover image');
  await shot(page, `cover-conflict-${keep}`);
  const told = await both.ariaSnapshot();
  assert.match(told, new RegExp(`button "${red.label}.*Use yours"`)); assert.match(told, new RegExp(`button "${river.label}, described as “A river” Keep Kit’s, already in the draft"`));
  assert.match(await both.evaluate((e: Element) => document.getElementById(e.getAttribute('aria-describedby') ?? '')?.textContent ?? ''), /You and Kit both changed this/);
  await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await page.keyboard.press('p'); await page.waitForTimeout(600);
  assert.equal(await both.isVisible(), true, 'nor closes the fields: P is also the first letter of a name someone may be typing');
  assert.equal(await both.count(), 1, 'a key meant for the list chooses nothing');
  assert.equal(cover().asset, river.value, 'and Kit’s stays in the draft until someone chooses');
  await page.keyboard.press('Tab'); if (keep === 'theirs') await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await both.waitFor({ state: 'detached' }); await page.waitForTimeout(700); await saved(page);
  assert.deepEqual([cover().asset, await pick.inputValue()], keep === 'mine' ? [red.value, red.value] : [river.value, river.value]);
  assert.equal(await focusAt(), 'SELECT in cover');
  assert.deepEqual(errors, []);
  await context.close();
});

test('two covers fit a phone, and are settled there by keyboard', async () => {
  const { page, both, race, focusAt, cover, context } = await twoCovers(true);
  await race(); await shot(page, 'cover-conflict-phone');
  for (const b of await both.getByRole('button').all()) { const r = await b.boundingBox(); assert.ok(r && r.height >= 44 && r.x >= 0 && r.x + r.width <= 390, JSON.stringify(r)); }
  await choose(page, 'Cover image'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
  assert.equal(await focusAt(), 'SELECT in cover');
  await page.waitForTimeout(700); await saved(page); assert.equal(cover().asset, red.value);
  await context.close();
});

/** Neither cover has a description, and the page was loaded again while the lists can’t be read, so nothing can name either one. */
async function unnamedCovers() {
  const at = await twoCovers(), { page, both } = at;
  await at.race({ asset: river.value }); await page.waitForTimeout(100);
  choicesSay = 503; page.on('dialog', (d: any) => d.accept()); await page.reload(); await both.waitFor();
  const why = both.getByText(/Can’t show either of these now/), again = both.getByRole('button', { name: 'Try again' });
  await why.waitFor();
  /** Everything on screen or offered to a screen reader, in the admin and in the page it previews. */
  const offered = async () => await page.locator('body').ariaSnapshot() + await page.evaluate(() => document.body.innerHTML) + await at.frame.locator('body').innerHTML();
  return { ...at, why, again, offered, told: async () => (await both.getByRole('status').innerText()).trim() as string, saved0: at.saves() };
}
test('two covers nobody can name are said to be alike, and the names come back by keyboard with nothing lost', async () => {
  const { page, both, why, again, offered, focusAt, cover, saves, saved0, errors, context } = await unnamedCovers();
  await both.focus(); await shot(page, 'covers-unnamed');
  const spoken = await both.evaluate((e: Element) => e.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent).join(' '));
  assert.match(spoken, /You and Kit both changed this.*Can’t show either of these now\. The server didn’t answer\. Nothing here tells yours and Kit’s apart\. Kit’s is in the draft and yours is kept in this tab, so you can choose later\./);
  const tree = await both.ariaSnapshot();
  assert.match(tree, /button "An image we can’t show, with no description Use yours"/); assert.match(tree, /button "An image we can’t show, with no description Keep Kit’s, already in the draft"/);
  const all = (await offered()).replaceAll(red.value, '');
  // Jo’s own unsaved choice keeps its ID as the list’s value, in the markup only. Nobody can read it on screen or hear it.
  for (const c of [lines, red, river]) for (const secret of [c.value, c.label, c.src!]) assert.ok(!all.includes(secret), secret.slice(0, 40));
  await page.keyboard.press('Tab');
  assert.equal(await again.evaluate((e: Element) => e === document.activeElement), true);
  await page.keyboard.press('Enter'); await both.getByRole('status').getByText('Still no answer. Your change is safe.').waitFor();
  assert.equal(await again.evaluate((e: Element) => e === document.activeElement), true, 'trying again keeps its place');
  assert.deepEqual([cover().asset, saves()], [river.value, saved0], 'and chooses nothing');
  choicesSay = null; await page.keyboard.press('Enter');
  await both.getByRole('status').getByText(`These can be shown now. Yours is ${red.label}, with no description. The draft has ${river.label}, with no description.`).waitFor();
  assert.deepEqual([await why.count(), await focusAt()], [0, 'Two values for Cover image'], 'the button went, so the keyboard goes back to the comparison');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
  await page.waitForTimeout(700); await saved(page);
  assert.equal(cover().asset, red.value); assert.equal(await focusAt(), 'SELECT in cover');
  assert.deepEqual(errors, []);
  await context.close();
});

for (const asked of ['by itself', 'when asked'] as const) test(`a list that answers without the cover, ${asked}, is not later said to have given no answer`, async () => {
  const { page, both, why, again, told, focus, focusAt, context } = await unnamedCovers();
  await again.focus(); await page.keyboard.press('Enter'); await both.getByRole('status').getByText(/Still no answer/).waitFor();
  library!['e-1'] = { cover: [lines, river], artist: [alex, noor] }; choicesSay = null; // Kit’s can be used, Jo’s was removed.
  if (asked === 'when asked') await page.keyboard.press('Enter');
  await both.getByText('Can’t show one of these. It may have been removed, or isn’t available to you. Kit’s is in the draft').waitFor({ timeout: 8000 });
  assert.deepEqual([await again.count(), await told(), await focusAt()], [0, '', 'Two values for Cover image']);
  choicesSay = 503; await focus(); await again.waitFor();
  assert.equal(await told(), '', 'nobody has asked since it answered');
  assert.equal(await why.count(), 0); await context.close();
});

test('two covers nobody can name can be left for later, and are both still there', async () => {
  const { page, both, why, go, heading, cover, saves, saved0, context } = await unnamedCovers();
  await go('Banks'); await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks');
  assert.equal(await page.getByText(/Can’t show either/).count(), 0);
  await go('Tides'); await both.waitFor(); await why.waitFor();
  assert.deepEqual([cover().asset, saves()], [river.value, saved0]);
  choicesSay = null; // Asked for again by itself, and said aloud without moving anyone.
  await both.getByRole('status').getByText(/These can be shown now/).waitFor({ timeout: 8000 });
  await both.getByRole('button', { name: new RegExp(`${red.label}.*Use yours`) }).waitFor();
  await context.close();
});

test('two covers nobody can name leave nothing behind when the cover goes out of reach', async () => {
  const { page, both, cell, offered, context } = await unnamedCovers();
  await both.getByRole('button', { name: 'Try again' }).focus();
  library!['e-1'] = { cover: [lines], artist: [alex, noor] }; choicesSay = null;
  await cell.getByText('Not available to you').waitFor({ timeout: 8000 }); await both.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  const all = await offered() + await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  for (const gone of [red.value, red.label, river.value, river.label, 'can be shown now', 'Use yours']) assert.ok(!all.includes(gone), gone);
  assert.notEqual(await page.evaluate(() => document.activeElement!.tagName), 'BODY');
  await context.close();
});

test('a cover that changes again while two are being compared is announced, and is what gets replaced', async () => {
  const { page, both, race, alert, kit, focusAt, cover, context } = await twoCovers();
  await race(); await choose(page, 'Cover image'); await page.keyboard.press('Tab');
  await kit({ asset: lines.value, alt: 'Newer lines' });
  await both.getByRole('button', { name: /Newer lines/ }).waitFor({ timeout: 8000 });
  assert.match(await both.getByRole('status').innerText(), /Kit changed this again.*Newer lines/s);
  assert.equal(await focusAt(), 'BUTTON in cover');
  await kit({ asset: river.value, alt: 'Newest river' }); await page.keyboard.press('Enter'); // Not seen here yet.
  await both.getByRole('button', { name: /Newest river/ }).waitFor();
  assert.deepEqual(cover(), { asset: river.value, alt: 'Newest river' }, 'a value nobody was shown is never replaced');
  await context.close();
});

test('the keyboard stays in the field when a cover conflict ends by itself', async () => {
  const { page, both, race, kit, pick, focusAt, context } = await twoCovers();
  await race(); await choose(page, 'Cover image'); await page.keyboard.press('Tab');
  await kit({ asset: red.value });
  await both.waitFor({ state: 'detached', timeout: 8000 });
  assert.deepEqual([await focusAt(), await pick.inputValue()], ['SELECT in cover', red.value]);
  await context.close();
});

test('a cover conflict takes nothing from someone writing in another field', async () => {
  const { page, race, both, alert, kit, pick, focusAt, context } = await twoCovers();
  const words = page.getByRole('textbox', { name: 'Description', exact: true });
  shelf!.get('e-1')!.latency = 700; await pick.selectOption(red.value); await words.focus(); await page.keyboard.press('Control+Home'); await page.keyboard.type('New ');
  shelf!.get('e-1')!.latency = 0; await kit({ asset: river.value, alt: 'A river' }); await both.waitFor();
  await page.keyboard.type('words. ');
  assert.equal(await focusAt(), 'TEXTAREA in summary'); assert.match(await words.inputValue(), /^New words\. Forty/);
  assert.match(await alert(), /Cover image has two values/);
  assert.ok(race); await context.close();
});

test('a cover conflict shows nothing once the draft’s cover is out of reach', async () => {
  const { page, both, race, cell, focusAt, context } = await twoCovers();
  await race(); await choose(page, 'Cover image'); await page.keyboard.press('Tab');
  library!['e-1'] = { cover: [lines], artist: [alex, noor] };
  await both.waitFor({ state: 'detached', timeout: 8000 });
  await cell.getByText('Not available to you').waitFor();
  assert.equal(await focusAt(), 'P in cover');
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => document.body.innerHTML + JSON.stringify({ ...sessionStorage }));
  for (const gone of [river.label, river.value, 'A river', red.label, 'Use yours']) assert.ok(!seen.includes(gone), gone);
  await context.close();
});

/** Jo chose Noor Vale and Kit Sam Ray. The page was loaded again while the lists can’t be read, so nothing can name either. */
async function unnamedArtists(width: number) {
  const at = await arriveWithChoices(), { page, artist } = at, tides = shelf!.get('e-1')!;
  library!['e-1'] = { cover: [lines, red], artist: [alex, noor, sam] };
  await page.setViewportSize({ width, height: 844 });
  await at.row('Tides').click(); await at.heading('Tides'); await at.named(alex);
  const show = page.getByRole('button', { name: /Show fields/ }), both = page.getByRole('group', { name: 'Two values for Artist' });
  if (width < 700) await show.click();
  await artist.focus(); tides.latency = 700; await page.keyboard.press('n'); assert.equal(await artist.inputValue(), noor.value);
  await page.waitForTimeout(100); tides.latency = 0;
  const now = tides.current('e-1');
  assert.equal((await tides.as('Kit').save({ draftId: 'e-1', operationId: 'kit-1', baseRevision: now.revision, body: { ...now.body, artist: sam.value } })).status, 'saved');
  await both.waitFor(); await page.waitForTimeout(100);
  choicesSay = 503; page.on('dialog', (d: any) => d.accept()); await page.reload();
  const strip = asks(page); await strip.getByText(/Artist has two values/).waitFor(); // Asked over the page too, with the fields put away.
  if (width < 700) { await show.focus(); await page.keyboard.press('Enter'); }
  await both.getByText(/Can’t show either of these now\./).waitFor();
  /** Everything on screen or offered to a screen reader, in the admin and in the page it previews. */
  const offered = async () => await page.locator('body').ariaSnapshot() + await page.evaluate(() => document.body.innerHTML) + await at.frame.locator('body').innerHTML();
  const all = await offered();
  for (const a of [noor, sam]) for (const secret of [a.value, a.label]) if (secret !== noor.value) assert.ok(!all.includes(secret), `${secret} is shown before anything says Jo may see it`);
  /** What each save asked for, whether or not the server took it. */
  const sent: string[] = []; page.on('request', (q: any) => { if (q.method() === 'POST' && q.url().endsWith('/e-1/draft')) sent.push(JSON.parse(q.postData()).body.artist); });
  const here = () => page.evaluate(() => {
    const e = document.activeElement as HTMLElement, r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { name: e.getAttribute('aria-label') ?? e.innerText.replace(/\s+/g, ' '), in: `${e.tagName} in ${e.closest('[data-field]')?.getAttribute('data-field') ?? e.closest('[data-choice]')?.getAttribute('data-choice')}`, seen: !!top && (e.contains(top) || top.contains(e)) };
  });
  /** Only Tab, as a person without a mouse has to. */
  const tabTo = async (name: string) => {
    for (let i = 0; i < 40; i++) { const on = await here(); if (on.name === name) { assert.equal(on.in, 'BUTTON in artist'); assert.ok(on.seen, `${name} can be seen when it has the keyboard`); return; } await page.keyboard.press('Tab'); }
    assert.fail(`${name} was never reached`);
  };
  return { ...at, both, strip, here, tabTo, offered, status: () => page.locator('.wb-bar .wb-state').innerText() as Promise<string>, now: () => at.stored('e-1').artist, sent };
}
for (const width of [1440, 390]) {
  test(`at ${width}px, two artists nobody can name leave nothing behind when access to both is withdrawn`, async () => {
    const { page, both, strip, artistCell, tabTo, here, offered, now, sent, errors, context } = await unnamedArtists(width);
    await tabTo('Try again');
    library!['e-1'] = { cover: [lines, red], artist: [alex] }; choicesSay = null;
    await artistCell.getByText('Not available to you').waitFor({ timeout: 8000 }); await both.waitFor({ state: 'detached' }); await page.waitForTimeout(300);
    await strip.getByText('You can no longer see Artist.').waitFor();
    const all = await offered() + await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
    for (const gone of [noor.value, noor.label, sam.value, sam.label, 'Use yours', 'can be shown now']) assert.ok(!all.includes(gone), gone);
    assert.deepEqual([(await here()).in, now(), sent], ['P in artist', sam.value, []], 'the keyboard stays in the field, nothing is sent, and Kit’s stays in the draft');
    await shot(page, `artists-withdrawn-${width}`);
    assert.equal(await strip.getByText(/two values/).count(), 0); assert.deepEqual(errors, []); await context.close();
  });

  test(`at ${width}px, an artist withdrawn while nobody could name it is refused when chosen, never called saved, and can be put right`, async () => {
    const { page, both, artist, artistCell, tabTo, here, offered, status, strip, now, sent, context } = await unnamedArtists(width);
    library!['e-1'] = { cover: [lines, red], artist: [alex, sam] }; // Kit’s can be used. Jo’s can’t, and nothing has said so yet.
    await tabTo('A choice we can’t show Use yours'); await page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
    const said: string[] = []; for (let i = 0; i < 12; i++) { said.push(await status()); await page.waitForTimeout(100); }
    assert.doesNotMatch(said.join(' | '), /Saved/, 'a refused choice is never called saved');
    await strip.getByText(/The server refused this value/).waitFor(); await sign(page, 'artist', /^Not saved\. This isn’t available to you/);
    assert.deepEqual([now(), sent, (await here()).in], [sam.value, [noor.value], 'SELECT in artist'], 'Kit’s stays in the draft, and the keyboard goes to the list');
    assert.ok(!(await offered()).includes(noor.label)); await shot(page, `artist-refused-${width}`);
    choicesSay = null; await artist.locator('option', { hasText: 'Sam Ray' }).waitFor({ state: 'attached', timeout: 8000 });
    assert.ok(!(await offered()).includes(noor.label), 'a name that was withdrawn stays unsaid');
    // Jo’s own unsaved choice keeps its ID as the list’s value, in the markup only. Nobody can read it on screen or hear it.
    assert.ok(!(await page.locator('body').ariaSnapshot() + await page.locator('body').innerText()).includes(noor.value));
    await page.keyboard.press('a'); assert.equal(await artist.inputValue(), alex.value);
    await page.waitForTimeout(700); await saved(page); assert.deepEqual([now(), sent, await strip.count()], [alex.value, [noor.value, alex.value], 0]);
    await context.close();
  });
}

/** Jo picks another cover by keyboard and gets no answer. It was stored, or it never arrived. Nothing gets through after that until `back`. */
async function unanswered(width: number, stored: boolean) {
  const at = await arriveWithChoices(), { page, pick, cell } = at, tides = shelf!.get('e-1')!, sent: any[] = [];
  await page.setViewportSize({ width, height: 844 }); await at.row('Tides').click(); await at.heading('Tides'); await at.draws(lines);
  if (width < 700) await page.getByRole('button', { name: /Show fields/ }).click();
  page.on('request', (q: any) => { if (q.method() === 'POST' && q.url().endsWith('/e-1/draft')) sent.push(JSON.parse(q.postData())); });
  await pick.focus(); if (stored) tides.failNext('lose-reply'); else tides.offline = true;
  await page.keyboard.type(red.label.slice(0, 3)); assert.equal(await pick.inputValue(), red.value);
  await asks(page).getByText('No answer from the server').waitFor(); tides.offline = true;
  assert.equal(tides.edits.get('e-1')!.length, stored ? 1 : 0);
  /** What is read out with the list, which is what its sign says. */
  const told = async () => { return pick.evaluate((e: Element) => (e.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim()) as Promise<string>; };
  return { ...at, told, sent, word: () => page.locator('.wb-bar .wb-state').innerText() as Promise<string>,
    focused: () => pick.evaluate((e: Element) => e === document.activeElement), edits: () => tides.edits.get('e-1')!, back: () => { tides.offline = false; } };
}
const none = 'with no description', was = `${lines.label}, described as “${(served.tides as any).cover.alt}”`;
for (const width of [1440, 390]) test(`at ${width}px, a cover save with no answer looks the same whether or not it was stored, and is never called saved`, async () => {
  const seen: unknown[] = [];
  for (const stored of [true, false]) {
    const { page, told, sent, word, focused, edits, back, pick, errors, context } = await unanswered(width, stored);
    assert.equal(await focused(), true, 'asked without taking the keyboard');
    await asks(page).getByText(/The last save may or may not have arrived\. We’ll ask again, and it won’t be applied twice\. Your edit is kept in this tab\./).waitFor();
    const here = { told: await told(), word: await word() }; seen.push(here); await shot(page, `unanswered-${stored ? 'stored' : 'lost'}-${width}`);
    assert.equal(here.told, 'The server hasn’t said whether this reached the draft.'); assert.equal(here.word, 'Not saved', 'also while it asks again');
    back(); await page.keyboard.press('Shift'); await saved(page);
    assert.deepEqual([await told(), await pick.inputValue(), await focused()], ['', red.value, true]); await sign(page, 'cover', 'Describe this image for people who can’t see it. It can’t be published without that.'); // About the description now, not the picture.
    assert.ok(sent.length > 1); for (const s of sent) assert.deepEqual(s, sent[0], 'the same request each time');
    assert.deepEqual(edits().map(e => [e.operationId, (e.body as any).cover.asset]), [[sent[0].operationId, red.value]], 'stored once');
    assert.deepEqual(errors, []); await context.close();
  }
  assert.deepEqual(seen[0], seen[1], 'nothing here can tell them apart');
});

for (const stored of [true, false]) test(`on a phone, a cover put back after a save with no answer, which was ${stored ? 'stored' : 'lost'}, isn’t called saved until it is`, async () => {
  const { page, told, word, edits, back, pick, context } = await unanswered(390, stored);
  await pick.focus(); await page.keyboard.press('Home'); assert.equal(await pick.inputValue(), lines.value);
  assert.equal(await told(), 'The server hasn’t said whether your last save reached the draft. What is here now isn’t sent yet.'); assert.notEqual(await word(), 'Saved');
  await shot(page, `unanswered-put-back-${stored ? 'stored' : 'lost'}`);
  back(); await saved(page); await page.waitForTimeout(800); await saved(page);
  assert.deepEqual(edits().map(e => (e.body as any).cover.asset), [red.value, lines.value]);
  await context.close();
});

test('a field that locks before a lost save is settled doesn’t say your value isn’t saved', async () => {
  const { page, edits, back, pick, context } = await unanswered(390, true);
  await page.route('**/e-1/draft', (r: any) => r.request().method() === 'GET' ? r.abort() : r.continue()); refusal = { status: 'denied' }; back();
  const kept = page.getByRole('group', { name: 'Your change to Cover image' });
  await kept.getByText(`You can’t change this now. Yours may or may not be saved: ${red.label}, ${none}. The last value confirmed in the draft is ${was}.`).waitFor();
  assert.equal(await kept.getByText(/isn’t saved/).count(), 0); await shot(page, 'unanswered-locked');
  shelf!.get('e-1')!.access = 'read'; await page.unroute('**/e-1/draft'); await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await sign(page, 'cover', /^Locked\. You can read this but not change it\./); await kept.waitFor({ state: 'detached' });
  assert.deepEqual([await pick.inputValue(), edits().length], [red.value, 1], 'reading the draft shows it was');
  await context.close();
});

test('leaving an exhibition while a save has no answer doesn’t say it isn’t saved, and coming back settles it', async () => {
  const { page, go, heading, edits, back, pick, context } = await unanswered(1440, true);
  await go('Banks'); const strip = asks(page);
  await strip.getByText('Cover image in Tides may not be saved.').waitFor(); assert.equal(await strip.getByText(/isn’t saved/).count(), 0);
  await page.getByRole('button', { name: 'Leave anyway' }).click(); await heading('Banks'); back(); await go('Tides'); await heading('Tides'); await saved(page);
  assert.deepEqual([await pick.inputValue(), edits().length], [red.value, 1]);
  await context.close();
});

test('asking again about a save with no answer doesn’t turn the leaving warning into “Saving…”', async () => {
  const { page, go, context } = await unanswered(1440, true), strip = asks(page);
  let release!: () => void, repeating!: () => void;
  const held = new Promise<void>(r => { release = r; }), repeat = new Promise<void>(r => { repeating = r; });
  await page.route('**/e-1/draft', async (r: any) => { if (r.request().method() === 'POST') { repeating(); await held; } await r.abort().catch(() => {}); });
  await go('Banks'); await strip.getByText('Cover image in Tides may not be saved.').waitFor();
  await repeat; await page.waitForTimeout(200);
  await strip.getByText('Cover image in Tides may not be saved.').waitFor(); assert.equal(await strip.getByText(/Saving Tides/).count(), 0);
  release(); await context.close();
});

test('an exhibition opened during an outage comes back with its lists, with nothing to press', async () => {
  const { page, row, heading, cell, artistCell, draws, named, context } = await arriveWithChoices();
  shelf!.get('e-1')!.offline = true; choicesSay = 503;
  await row('Tides').click(); await says(page, 'Can’t open the draft');
  shelf!.get('e-1')!.offline = false; choicesSay = null;
  await heading('Tides'); await draws(lines); await named(alex);
  choicesSay = 503; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await sign(page, 'cover', /out of date/); await sign(page, 'artist', /out of date/);
  choicesSay = null; await cell.getByText(/out of date/).waitFor({ state: 'detached' }); // Asked again by itself.
  await context.close();
});

/** Tides has unsent words kept in this tab and was opened in an outage. The server is back, and the answer that would reopen it is on its way. */
async function reopening() {
  const at = await arriveWithChoices(), tides = shelf!.get('e-1')!;
  const words = at.page.getByRole('textbox', { name: 'Description', exact: true });
  await at.row('Tides').click(); await at.heading('Tides');
  tides.offline = true; await words.fill('Unsent words');
  await asks(at.page).getByText(/No answer/).first().waitFor();
  at.page.on('dialog', (d: any) => d.accept());
  await at.page.reload(); await says(at.page, 'Can’t open the draft');
  let release = () => {}; draftHeld = new Promise(r => { release = r; });
  const asked = new Promise<void>((r, no) => { onHeld = r; setTimeout(no, 8000, new Error('the draft was never asked for')); }); // Held here, not only sent: a test that lets go sooner would get its answer at once.
  tides.offline = false; await asked;
  // The first page asks every four seconds. What it says next is only this answer.
  return { ...at, words, stored: () => tides.current('e-1').body.summary, answer: async () => { release(); draftHeld = null; await at.page.waitForTimeout(400); } };
}
test('a draft that reopens by itself after an outage brings its unsent words back and saves them', async () => {
  const { page, words, answer, heading, stored, context } = await reopening();
  await answer(); await heading('Tides'); await saved(page);
  assert.deepEqual([await words.inputValue(), stored()], ['Unsent words', 'Unsent words']);
  await context.close();
});

for (const [how, end] of [
  ['signing out', async (at: any) => { await at.page.getByRole('button', { name: 'Sign out' }).click(); await door(at.page); }],
  ['a sign-out the server didn’t confirm', async (at: any) => { signOutFails = true; await at.page.getByRole('button', { name: 'Sign out' }).click(); await at.page.getByRole('heading', { name: 'You may still be signed in' }).waitFor(); }],
  ['the session ending', async (at: any) => { sessions.clear(); await at.focus(); await at.page.getByText(/Your session has ended/).waitFor(); }],
] as const) test(`a draft on its way back after an outage doesn’t return after ${how}`, async () => {
  const at = await reopening();
  await end(at); await at.answer();
  assert.doesNotMatch(await at.text(), /Unsent words|Tides|Forty drawings|wiblet:draft/);
  assert.equal(await at.page.locator('iframe').count(), 0);
  assert.match(at.stored(), /^Forty drawings/, 'and nothing was sent');
  assert.deepEqual(at.errors, []);
  await at.context.close();
});

test('a draft on its way back after an outage never lands in the exhibition opened instead', async () => {
  const { page, frame, go, words, heading, answer, stored, text, context } = await reopening();
  draftHeld = null; await go('Banks'); await heading('Banks'); await answer();
  assert.equal(await page.getByRole('textbox', { name: 'Title' }).inputValue(), 'Banks');
  assert.notEqual(await words.inputValue(), 'Unsent words');
  assert.equal(await frame.getByRole('heading', { name: 'Tides' }).count(), 0);
  assert.match(stored(), /^Forty drawings/); assert.match(await text(), /Unsent words/, 'kept for when Tides is opened again');
  await go('Tides'); await heading('Tides'); await saved(page);
  assert.deepEqual([await words.inputValue(), stored()], ['Unsent words', 'Unsent words']);
  await context.close();
});

for (const last of ['the 404', 'the list']) test(`two tries at the list, with ${last} arriving last, don’t make a server with one draft of it`, async () => {
  const { page, row, hash, context } = await arriveAtList();
  listSays = 503; await page.reload(); await page.getByText('Can’t read the list of exhibitions.').waitFor();
  const again = page.getByRole('button', { name: 'Try again' }), gates: (() => void)[] = [];
  const hold = () => { listHeld = new Promise(r => { gates.push(r); }); };
  const press = async (says: number | null) => { listSays = says; hold(); const sent = page.waitForRequest((r: any) => r.url().endsWith('/api/exhibitions')); await again.click(); await sent; await page.waitForTimeout(50); };
  await press(null); await press(404);
  for (const i of last === 'the 404' ? [0, 1] : [1, 0]) { gates[i]!(); await page.waitForTimeout(200); }
  await row('Tides').waitFor(); await row('Banks').waitFor();
  assert.equal(hash(), '');
  await context.close();
});

test('a refusal the screen can’t read, or about a field it can’t show, still leaves the draft open and says so', async () => {
  const { page, row, heading, text, errors, context } = await arriveAtList();
  await row('Tides').click(); await heading('Tides');
  refusal = { status: 'invalid', issues: { summary: { reason: 'nested' }, budget: 'Must be under $4,000.' } };
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Refused words');
  await asks(page).getByText(/The server refused this value/).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), 'Refused words');
  assert.doesNotMatch(await text(), /4,000|\[object/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a description typed before any image is chosen goes with the first one', async () => {
  const { page, heading, cell, pick, alt, settled, stored, context } = await arriveWithChoices();
  library!['e-3'] = { cover: [lines, red], artist: [] };
  await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Low water'); await page.getByRole('button', { name: 'Create exhibition' }).click(); await heading('Low water');
  await alt.fill('Water at dusk.'); await pick.selectOption(red.value);
  assert.equal(await alt.inputValue(), 'Water at dusk.');
  await pick.selectOption(lines.value); assert.equal(await alt.inputValue(), ''); await page.getByRole('textbox', { name: 'Title', exact: true }).focus(); await sign(page, 'cover', /^Describe this image/);
  await pick.selectOption(red.value); await settled();
  assert.deepEqual(stored('e-3').cover, { asset: red.value, alt: 'Water at dusk.' });
  await context.close();
});
