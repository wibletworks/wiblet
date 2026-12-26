import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStage, ticket, writeStage } from '../../../internal/publishing/access.ts';
import { asStage, writeCopy } from '../../../internal/publishing/copies.ts';
import { digestOf, sha256, writeDelivery, type Bundle, type Manifest } from '../../../internal/publishing/delivery.ts';
import { finds } from '../../../internal/publishing/search.ts';
import { serveCopies } from '../src/copies.ts';
import { serveSite } from '../src/serve.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-search-')), stops: (() => Promise<void>)[] = [];
after(async () => { await Promise.all(stops.map(s => s())); rmSync(work, { recursive: true }); });
const RESULTS = '<!doctype html><html lang="en"><form action="/search"><input name="q"></form><main><h1>Search</h1><div data-wiblet-results>Type a word.</div></main></html>';
function release(pages: { [path: string]: string }): Bundle {
  const files = new Map<string, Buffer>(), keep = (html: string) => { const b = Buffer.from(html); files.set(sha256(b), b); return sha256(b); };
  const manifest: Manifest = { format: 1, content: sha256(JSON.stringify(pages)), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: path, file: keep(html), ...(finds(html) ? { finds: true as const } : {}) })), media: [], missing: keep('<h1>Not found</h1>') };
  return { digest: digestOf(manifest), manifest, files };
}
const publish = (folder: string, b: Bundle, expected: number) => writeDelivery(folder).activate(b, { expected, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-24T09:00:00Z' }, async () => {});
const one = release({ '/': '<h1>Home</h1>', '/tides': '<h1>High tide</h1>', '/search': RESULTS }), two = release({ '/': '<h1>Home</h1>', '/banks': '<h1>River banks</h1>', '/search': RESULTS }), none = release({ '/': '<h1>Tide</h1>' });
async function start(name: string) { const folder = join(work, name), site = await serveSite(folder, 0); stops.push(() => site.stop()); return { folder, ask: async (path: string, headers: Record<string, string> = {}, method = 'GET') => { const r = await fetch(site.origin + path, { headers, method, redirect: 'manual' }); return { status: r.status, headers: r.headers, text: await r.text() }; } }; }

test('search follows what is served, forward and back, and a site without a place for results has none', async () => {
  const { folder, ask } = await start('open');
  await publish(folder, one, -1); await writeStage(folder, { id: 'production', access: 'open', search: true });
  const tide = await ask('/search?q=tide');
  assert.equal(tide.status, 200); assert.match(tide.text, /1 page for “tide”.*href="\/tides"/);
  assert.equal(tide.headers.get('x-wiblet-release'), 't-0'); assert.equal(tide.headers.get('cache-control'), 'no-store'); assert.match(tide.headers.get('x-robots-tag')!, /noindex/); assert.equal(tide.headers.get('etag'), null);
  await publish(folder, two, 0);
  assert.match((await ask('/search?q=tide')).text, /Nothing found/); assert.match((await ask('/search?q=banks')).text, /href="\/banks"/);
  await publish(folder, one, 1);
  assert.match((await ask('/search?q=tide')).text, /href="\/tides"/); assert.match((await ask('/search?q=banks')).text, /Nothing found/);
  await publish(folder, none, 2);
  assert.equal((await ask('/search?q=tide')).status, 404); assert.equal((await ask('/?q=tide')).text, '<h1>Tide</h1>');
  assert.match((await ask('/')).headers.get('content-security-policy')!, /form-action 'none'/);
});

test('without a question it is the page that was published, and only this site can be asked', async () => {
  const { folder, ask } = await start('page');
  await publish(folder, one, -1); await writeStage(folder, { id: 'production', access: 'open', search: true });
  for (const path of ['/search', '/search?q=', '/search?q=%20', '/search?page=2']) { const r = await ask(path); assert.equal(r.text, RESULTS, path); assert.equal((await ask(path, { 'if-none-match': r.headers.get('etag')! })).status, 304, path); }
  for (const path of ['/search', '/search?q=tide']) { const r = await ask(path), policy = r.headers.get('content-security-policy')!; assert.match(policy, /default-src 'none'.*form-action 'self'/, path); assert.doesNotMatch(policy, /script/); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); }
  assert.equal((await ask('/?q=tide')).text, '<h1>Home</h1>');
  assert.equal((await ask('/search?q=tide', {}, 'HEAD')).text, '');
  assert.equal((await ask('/search?q=tide', {}, 'POST')).status, 405);
  assert.equal((await ask('/search?q=%ff%zz')).status, 200);
});

test('only a page with a search form of its own may send one', async () => {
  const { folder, ask } = await start('policy'), box = (to: string) => `<form ${to}><input name="q"></form>`;
  const pages: { [path: string]: [html: string, may: boolean] } = {
    '/': ['<h1>Home</h1>', false], '/box': [box('action="/search"'), true], '/get': [box('method=GET action=/search'), true], '/post': [box('action="/search" method="post"'), false],
    '/away': [box('action="https://search.example/search"'), false], '/other': [box('action="/box"'), false], '/none': [box(''), false], '/words': ['<!-- <form action="/search"> --><p>&lt;form action="/search"></p>', false],
    '/results': ['<div data-wiblet-results></div>', false], '/search': [RESULTS, true],
  };
  const b = release(Object.fromEntries(Object.entries(pages).map(([path, [html]]) => [path, html])));
  await publish(folder, b, -1); await writeStage(folder, { id: 'production', access: 'open', search: true });
  for (const [path, [, may]] of [...Object.entries(pages), ['/nowhere', ['', false]] as const, ['/results?q=<form action="/search">', ['', false]] as const]) assert.match((await ask(path)).headers.get('content-security-policy')!, may ? /form-action 'self'/ : /form-action 'none'/, path);
});

test('a damaged page makes search unavailable, never a page short, and no log has the question', async t => {
  const { folder, ask } = await start('damaged'), said: string[] = [];
  t.mock.method(console, 'error', (line: string) => { said.push(line); });
  await publish(folder, one, -1);
  writeFileSync(join(folder, 'files', one.manifest.pages[1]!.file), 'changed');
  const r = await ask('/search?q=canaryquestion');
  assert.equal(r.status, 503); assert.match(r.text, /Search isn’t available just now/); assert.doesNotMatch(r.text, /Nothing found/);
  assert.equal(said.length, 1); assert.doesNotMatch(said.join(), /canaryquestion/);
  assert.equal((await ask('/')).status, 200);
});

test('a private stage tells nobody without a visit, and keeps no answer', async () => {
  const { folder, ask } = await start('private');
  await publish(folder, one, -1); await writeStage(folder, { id: 'test', access: 'private', search: false });
  const [shut, other] = [await ask('/search?q=tide'), await ask('/nowhere')];
  assert.deepEqual([shut.status, shut.text], [401, other.text]); assert.doesNotMatch(shut.text, /tide/i);
  const stage = (await readStage(folder))!, cookie = (await ask(ticket(stage, 0))).headers.get('set-cookie')!.split(';')[0]!;
  const r = await ask('/search?q=tide', { cookie });
  assert.match(r.text, /href="\/tides"/); assert.equal(r.headers.get('cache-control'), 'private, no-store');
});

test('a copy that waits searches its own pages, and only for whom it was opened', async () => {
  const folder = join(work, 'copies'); await publish(folder, one, -1); await writeStage(folder, { id: 'test', access: 'private', search: false });
  const stage = (await readStage(folder))!, copy = await writeCopy(folder, stage, { name: 'ab'.repeat(16), generation: 0, until: Date.now() + 60_000 }, two), site = await serveCopies({ test: folder }, 0); stops.push(() => site.stop());
  assert.equal((await fetch(`${site.origin}/search?q=banks`)).status, 401);
  const name = `wb-copy-${sha256(JSON.stringify({ test: folder })).slice(0, 8)}`, enter = await fetch(site.origin + ticket(asStage(copy, name), 0), { redirect: 'manual' }), cookie = enter.headers.get('set-cookie')!.split(';')[0]!;
  const policy = async (path: string) => (await fetch(site.origin + path, { headers: { cookie } })).headers.get('content-security-policy')!;
  assert.match(await policy('/search'), /form-action 'self'/); assert.match(await policy('/banks'), /form-action 'none'/);
  const ask = async (q: string) => { const r = await fetch(`${site.origin}/search?q=${q}`, { headers: { cookie } }); assert.equal(r.headers.get('cache-control'), 'private, no-store'); return r.text(); };
  assert.match(await ask('banks'), /href="\/banks"/); assert.match(await ask('tide'), /Nothing found/);
});
