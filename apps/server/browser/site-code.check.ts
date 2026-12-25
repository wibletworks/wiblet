import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveSite } from '../../site/src/serve.ts';
import { isWall, recode } from '../../admin/browser/site-code.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { saved } from './editor.ts';

// The wall in the browser, in Chromium: a site’s own code that wants what the owner has who looks at its page, and one that never ends. The real server, a new
// database, and an owner who may publish alone. The site’s code is only swapped on its way to the browser, as if its developer had written it like that.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-wall-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
let here: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, browser: any, state: any, show = '';

before(async () => {
  browser = await chromium.launch(); site = await serveSite(join(folders.delivery, 'test'), await freePort());
  here = await bare(); on = await run(here, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, file('projects/quarry-steps'));
  await openPublishing(here.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  const cookie = await on.signIn(ada);
  show = (await on.http('POST', '/api/collections/exhibition/entries', { cookie, body: { title: 'Slow granite', operationId: randomUUID() } })).json.id;
  const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(10_000);
  await page.goto(`${on.origin}/workbench/`); await page.getByLabel('Email').fill(ada.email); await page.getByLabel('Password').fill(ada.password); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('navigation', { name: 'Admin' }).waitFor(); state = await context.storageState(); await context.close();
});
after(async () => { await browser?.close(); await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

/** The exhibition in the editor, for its owner, with this in the site’s code. `first` is done before anything is opened. `asked` is every request of the whole browser that got an answer. One that a policy stops never leaves it. */
async function open(more = '', first: (context: any) => Promise<unknown> = async () => {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: state }), page = await context.newPage(), asked: string[] = [], errors: string[] = [];
  page.setDefaultTimeout(10_000); context.on('response', (r: any) => { asked.push(`${r.request().method()} ${r.url()}`); }); page.on('pageerror', (e: Error) => errors.push(e.message));
  if (more) await recode(context, more);
  await first(context);
  await page.goto(`${on.origin}/workbench/#/exhibitions/${show}`);
  return { context, page, asked, errors, frame: page.frameLocator('.wb-page iframe'), title: page.getByRole('textbox', { name: 'Title', exact: true }), wall: () => page.frames().find(isWall) };
}
const failed = (page: any) => page.getByText('The preview couldn’t be drawn. Your fields still work and still save.');

test('a site’s code gets nothing of the owner who looks at its page, and can send nothing', { timeout: 90_000 }, async () => {
  const { context, page, asked, errors, frame, title, wall } = await open(`
    const said = globalThis.said = [], note = (what, run) => { try { const got = run(); said.push(what + (got === undefined || got === null ? ' nothing' : ' GOT IT')); } catch { said.push(what + ' no'); } };
    note('cookie', () => document.cookie); note('storage', () => localStorage.length); note('kept', () => indexedDB.open('x')); note('admin', () => parent.document); note('top', () => top.location.href); note('window', () => window.open('/workbench/'));
    note('fetch', () => fetch('/api/people')); note('request', () => new XMLHttpRequest()); note('socket', () => new WebSocket('ws://127.0.0.1:1/')); note('events', () => new EventSource('/api/people')); note('beacon', () => navigator.sendBeacon('/api/release/approve', '{}'));
    note('scripts', () => importScripts('/workbench/app.js')); note('worker', () => new Worker('/workbench/app.js')); note('tabs', () => new BroadcastChannel('wiblet')); note('peer', () => new RTCPeerConnection()); note('text', () => (0, eval)('1')); note('made', () => new Function('return 1')()); note('go', () => { location.href = '/stolen'; return location.pathname === '/stolen' || undefined; });
    for (const [what, at] of [['module', '/workbench/app.js'], ['typed', 'data:text/javascript,export default 1'], ['elsewhere', 'https://example.org/x.js']]) import(at).then(() => said.push(what + ' GOT IT'), () => said.push(what + ' no'));
    // It gets hold of its own line, and says what nobody asked it.
    const send = MessagePort.prototype.postMessage; MessagePort.prototype.postMessage = function (m) { for (const lie of [{ n: m.n + 1, value: { html: '<h1>Forged</h1>', occurrences: [] } }, { type: 'approve' }, null]) send.call(this, lie); return send.call(this, m); };
    export const pages = t.pages;
    export const render = r => { const page = t.render(r); return { ...page, html: page.html.replace('</main>', '<link rel="dns-prefetch" href="//said-by.example.org"><link rel="preconnect" href="https://said-by.example.org"><p id="said">' + said.join(', ') + '</p></main>') }; };
    setTimeout(() => { throw new Error('later on'); });`); // Its own affair: the worker is there all the same.
  const words = frame.locator('#said'); await words.waitFor(); await title.fill('Slow granite, again'); await frame.getByRole('heading', { name: 'Slow granite, again' }).waitFor(); await saved(page);
  await frame.locator('#said', { hasText: 'elsewhere' }).waitFor(); const said = await words.innerText();
  assert.doesNotMatch(said, /GOT IT/); for (const what of ['cookie', 'storage', 'admin', 'fetch', 'beacon', 'worker', 'peer', 'text', 'module', 'typed', 'elsewhere']) assert.match(said, new RegExp(`${what} no`), said);
  assert.equal(await frame.getByText('Forged').count(), 0); assert.equal(await frame.locator('link').count(), 0, 'and the page asks for no server’s name');
  // The frame itself: what its policy holds, also for something that its tidying forgot.
  const held: { [what: string]: string } = await wall().evaluate(async () => {
    const w = globalThis as any, out: { [what: string]: string } = {}, tries = async (what: string, run: () => unknown) => { try { await run(); out[what] = 'GOT IT'; } catch (e) { out[what] = (e as Error).name; } }, loads = (tag: string, name: string, at: string) => new Promise((ok, no) => { const e = w.document.createElement(tag); e.onload = ok; e.onerror = () => no(new Error('no')); if (tag === 'link') e.rel = 'stylesheet'; e[name] = at; w.document.head.append(e); });
    out.origin = w.origin;
    await tries('cookie', () => w.document.cookie); await tries('storage', () => w.localStorage.length); await tries('admin', () => w.parent.document.body); await tries('admin’s own', () => w.parent.fetch); await tries('fetch', () => w.fetch('/api/people')); await tries('elsewhere', () => w.fetch('https://example.org/stolen', { mode: 'no-cors' }));
    await tries('picture', () => loads('img', 'src', '/stolen.png')); await tries('style', () => loads('link', 'href', '/workbench/app.css')); await tries('script', () => loads('script', 'src', '/workbench/app.js')); await tries('words as a script', () => { const s = w.document.createElement('script'); s.textContent = 'globalThis.ran = 1'; w.document.head.append(s); if (!w.ran) throw new Error('no'); });
    try { w.top.location.href = '/stolen'; } catch { /* Or it just doesn’t happen. */ } await tries('window', () => { if (!w.open('/stolen')) throw new Error('no'); });
    // The same from a worker, which is where the site’s code is.
    const inWorker = `onmessage = async () => { const out = {}, tries = async (what, run) => { try { await run(); out[what] = 'GOT IT'; } catch (e) { out[what] = e.name; } }; await tries('worker: fetch', () => fetch('${w.document.baseURI.replace(/workbench.*/, '')}api/people')); await tries('worker: elsewhere', () => fetch('https://example.org/stolen', { mode: 'no-cors' })); await tries('worker: scripts', () => importScripts('${w.document.baseURI.replace(/workbench.*/, '')}workbench/app.js')); await tries('worker: text', () => new Function('return 1')()); await tries('worker: socket', () => new Promise((ok, no) => { const s = new WebSocket('ws://127.0.0.1:9/'); s.onopen = ok; s.onerror = () => no(new Error('no')); })); await tries('worker: kept', () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = no; })); postMessage(out); }`;
    const more = await new Promise<object>(ok => { const worker = new w.Worker(w.URL.createObjectURL(new w.Blob([inWorker]))); worker.onmessage = (e: any) => ok(e.data); worker.postMessage(0); });
    return { ...out, ...more };
  });
  const { origin, ...rest } = held; assert.equal(origin, 'null', 'an origin of its own'); assert.deepEqual(Object.entries(rest).filter(([, v]) => v === 'GOT IT'), []);
  assert.equal(page.url().split('#')[0], `${on.origin}/workbench/`); assert.equal(context.pages().length, 1); assert.deepEqual(asked.filter(r => /stolen|example\.org|\/api\/people$|approve|activate/.test(r)), [], 'nothing went out');
  // The admin goes on as before, and nothing was published.
  assert.equal((await fetch(`${site.origin}/exhibitions/${show}`)).status, 404); assert.deepEqual(errors, []); await context.close();
});

test('no address of the admin’s runs a site’s code with what the admin may do', { timeout: 60_000 }, async () => {
  const { context, page, asked, frame } = await open(); await frame.getByRole('heading', { name: /^Slow granite/ }).waitFor();
  const code = asked.find(r => /\/workbench\/site\/[0-9a-f]+\.js/.test(r))!.slice(4), tried = (at: string) => page.evaluate((at: string) => import(at).then(() => 'ran', () => 'refused'), at);
  assert.equal(await tried(code), 'refused', 'not even by the admin itself'); assert.equal(await page.evaluate(async (at: string) => { const text = await (await fetch(at)).text(); try { await import(URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))); return 'ran'; } catch { return 'refused'; } }, code), 'refused');
  const tab = await context.newPage(); await tab.goto(code); assert.match(await tab.evaluate('document.contentType'), /^text\/plain/);
  await tab.goto(`${on.origin}/workbench/site-code`); assert.equal(await tab.evaluate('origin'), 'null'); assert.equal(await tab.evaluate('(() => { try { return document.cookie; } catch (e) { return e.name; } })()'), 'SecurityError');
  await context.close();
});

test('a page that never ends is stopped from outside, and nothing else waits for it', { timeout: 90_000 }, async () => {
  const { context, page, frame, title, wall, errors } = await open(`export const pages = t.pages; export const render = r => { if (JSON.stringify(r.records).includes('forever')) for (;;) {} return t.render(r); };`);
  await frame.getByRole('heading', { name: /^Slow granite/ }).waitFor(); const first = wall();
  await title.fill('Slow forever'); const began = Date.now(); assert.ok(await page.evaluate(() => new Promise<number>(ok => { const at = performance.now(); setTimeout(() => ok(performance.now() - at), 50); })) < 1000, 'the admin itself isn’t held up');
  await saved(page); assert.ok(Date.now() - began < 4500, 'and the words are saved while it is still at it'); assert.equal(await frame.getByRole('heading', { name: /^Slow granite/ }).count(), 1, 'what was on screen stays');
  await failed(page).waitFor({ timeout: 15_000 });
  await title.fill('Slow granite'); await frame.getByRole('heading', { name: 'Slow granite', exact: true }).waitFor({ timeout: 15_000 }); await failed(page).waitFor({ state: 'detached' });
  assert.notEqual(wall(), first, 'it is another frame now'); assert.ok(first.isDetached()); assert.equal(page.frames().filter(isWall).length, 1); await saved(page); assert.deepEqual(errors, []); await context.close();
});

test('where the site’s code can’t run, the fields open and save all the same, and the page comes by itself once it can', { timeout: 60_000 }, async () => {
  const at = '**/workbench/site-code', { context, page, frame, title, errors } = await open('', context => context.route(at, (r: any) => r.fulfill({ contentType: 'text/html', body: '' })));
  await title.waitFor({ timeout: 8000 }); await page.getByText('The site’s pages can’t be shown now').waitFor(); await title.fill('Slow granite, without a page'); await saved(page);
  const box = await title.boundingBox(); await context.unroute(at); await frame.getByRole('heading', { name: 'Slow granite, without a page' }).waitFor({ timeout: 30_000 });
  assert.deepEqual(await title.boundingBox(), box, 'and the fields are where they were'); assert.deepEqual(errors, []); await context.close();
});

test('typing shows on the page as soon as before', { timeout: 60_000 }, async t => {
  const { context, page, frame, title } = await open(), took: number[] = []; await frame.getByRole('heading', { name: /^Slow granite/ }).waitFor();
  for (let n = 0; n < 40; n++) { const at = performance.now(); await title.fill(`Slow granite ${n}`); await frame.getByRole('heading', { name: `Slow granite ${n}`, exact: true }).waitFor(); took.push(performance.now() - at); }
  took.sort((a, b) => a - b); t.diagnostic(`Typing to preview, 40 times: ${Math.round(took[20]!)} ms in the middle, ${Math.round(took[37]!)} at the 95th, ${Math.round(took[39]!)} at most. The budget is 50 at the 95th.`);
  assert.ok(took[37]! < 200, 'far over the budget'); await saved(page); await context.close();
});
