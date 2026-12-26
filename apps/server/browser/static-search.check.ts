import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digestOf, sha256, writeDelivery, type Bundle, type Manifest } from '../../../internal/publishing/delivery.ts';
import { folderOf } from '../../../internal/publishing/search-files.ts';
import { finds } from '../../../internal/publishing/search.ts';
import { exportRelease } from '../../site/src/export.ts';
import { serveSite } from '../../site/src/serve.ts';

// An exported site in Chromium, on a web server that isn’t Wiblet’s and was told nothing: Python’s. The site program shows the same release beside it.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const work = mkdtempSync(join(tmpdir(), 'wiblet-static-')), started: ChildProcess[] = [];
const page = (title: string, main: string, lang = 'en') => `<!doctype html><html lang="${lang}"><head><title>${title}</title><meta name="viewport" content="width=device-width"><style>body{font:1rem sans-serif}</style></head><body><header><form action="/search" role="search"><label>Search <input type="search" name="q"></label><button>Search</button></form></header><main><h1>${title}</h1>${main}</main></body></html>`;
function release(more: { [path: string]: string }): Bundle {
  const pages: { [path: string]: string } = { '/': page('Tide Yard', '<p>Welcome.</p>'), '/search': page('Search', '<div data-wiblet-results><p>Type a word above.</p></div>'), '/quiet': page('Canary', '').replace('<head>', '<head><meta name="robots" content="noindex">'), '/caf%C3%A9': page('Café &lt;b&gt;', '<p>Crème brûlée, 潮の展覧会.</p>'), '/getijden': page('Tide', '<p>Getijden.</p>', 'nl'), '/bad': page('Bad', '<p>A page may run nothing.</p><script>document.title = "ran"</script>'), ...Object.fromEntries(Array.from({ length: 23 }, (_, i) => [`/works/${i}`, page(`Work ${i}`, `<p>${'Some words before it. '.repeat(i * 3)}High tide at the yard, number ${i}.</p>`)])), ...more };
  const files = new Map<string, Buffer>(), keep = (html: string) => { const b = Buffer.from(html); files.set(sha256(b), b); return sha256(b); };
  const manifest: Manifest = { format: 1, content: sha256(JSON.stringify(pages)), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: path, file: keep(html), ...(finds(html) ? { finds: true as const } : {}) })), media: [], missing: keep('<h1>Not found</h1>') };
  return { digest: digestOf(manifest), manifest, files };
}
async function host(folder: string): Promise<string> {
  const python = spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', folder], { stdio: ['ignore', 'pipe', 'ignore'] }); started.push(python);
  return new Promise((ok, no) => { python.once('error', no); python.once('exit', () => no(new Error('no web server'))); python.stdout!.on('data', (said: Buffer) => { const at = /port (\d+)/.exec(said.toString()); if (at) ok(`http://127.0.0.1:${at[1]}`); }); });
}
const one = release({}), two = release({ '/banks': page('River banks', '<p>New here.</p>') }), delivery = join(work, 'delivery');
let browser: any, served: Awaited<ReturnType<typeof serveSite>>, origin: string;
before(async () => {
  const to = writeDelivery(delivery);
  for (const [i, b] of [two, one].entries()) await to.activate(b, { expected: i - 1, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-27T09:00:00Z' }, async () => {});
  served = await serveSite(delivery, 0); await exportRelease(delivery, one.digest, join(work, 'one')); await exportRelease(delivery, two.digest, join(work, 'two'));
  origin = await host(join(work, 'one/site')); browser = await chromium.launch();
});
after(async () => { await browser?.close(); await served?.stop(); for (const p of started) p.kill(); rmSync(work, { recursive: true, force: true }); });

async function visit(at: string, options: object = {}) {
  const context = await browser.newContext(options), visitor = await context.newPage(), asked: string[] = [], said: string[] = []; visitor.setDefaultTimeout(8000);
  visitor.on('request', (r: any) => asked.push(r.url())); visitor.on('console', (m: any) => said.push(m.text())); visitor.on('pageerror', (e: Error) => said.push(e.message));
  await visitor.goto(at); return { visitor, asked, said, close: () => context.close() };
}
const PLACE = '[data-wiblet-results]', ready = (visitor: any) => visitor.locator(`${PLACE} [role=status]:not(:empty)`).waitFor();
/** What someone reads and where the links lead, whichever of the two answered. */
const read = (visitor: any) => visitor.locator(PLACE).evaluate((e: any) => ({ words: [...e.children].map(c => c.innerText.trim()), links: [...e.querySelectorAll('a')].map(a => a.getAttribute('href').replace(/^\/search\/\?/, '/search?')), marks: [...e.querySelectorAll('mark')].map(m => m.textContent) }));

test('it answers with the keyboard, like the site program, and asks only this site for a few files', async () => {
  const { visitor, asked, said, close } = await visit(origin);
  try {
    await visitor.getByRole('searchbox').focus(); await visitor.keyboard.type('high tide'); await visitor.keyboard.press('Enter'); await ready(visitor);
    assert.equal(await visitor.getByRole('status').innerText(), '23 pages for “high tide”'); assert.equal(await visitor.getByRole('searchbox').inputValue(), 'high tide');
    assert.deepEqual(asked.filter(url => new URL(url).origin !== origin), []); assert.ok(asked.filter(url => url.includes('/-/search/')).length <= 13, asked.join('\n')); assert.deepEqual(said, []);
    if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'static-search.png'), fullPage: true });
    await visitor.getByRole('link', { name: 'Next' }).click(); await visitor.waitForURL(/page=2/); await ready(visitor); assert.equal(await visitor.locator('ol').getAttribute('start'), '11');
    await visitor.goBack(); await ready(visitor); await visitor.locator('ol a').first().click(); assert.match(await visitor.locator('h1').innerText(), /^Work \d+$/);
    const there = await browser.newPage();
    for (const q of ['high tide', 'tide&page=3', 'cafe', '展覧', 'brul', 'getijden', 'work 1', 'canary', 'nothing-like-it', '"><img src=x onerror=alert(1)>', '%F0%9F%98%80']) {
      const at = `/search?q=${q.includes('&') || q.includes('%') ? q : encodeURIComponent(q)}`;
      await visitor.goto(origin + at); await ready(visitor); await there.goto(served.origin + at);
      assert.deepEqual(await read(visitor), await read(there), q);
    }
    await there.close(); assert.deepEqual(said, []);
  } finally { await close(); }
});

test('without a question it is the page as it was made, and no page runs a script of its own', async () => {
  const { visitor, asked, said, close } = await visit(`${origin}/search/`);
  try {
    await visitor.locator('.results-pages').waitFor({ state: 'detached' }); assert.equal((await visitor.locator(PLACE).innerHTML()), '<p>Type a word above.</p>'); assert.equal(asked.some(url => url.includes('/-/')), false); assert.deepEqual(said, []);
    await visitor.goto(`${origin}/bad/`); assert.equal(await visitor.title(), 'Bad'); assert.match(said.join(), /Content Security Policy/);
  } finally { await close(); }
});

test('without scripts there is a list of the pages', async () => {
  const { visitor, close } = await visit(`${origin}/search/?q=tide`, { javaScriptEnabled: false });
  try {
    await visitor.getByText('All pages').click(); await visitor.getByRole('link', { name: 'Café <b>' }).waitFor();
    assert.equal(await visitor.getByText('Canary').count(), 0); if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'static-search-list.png') });
    await visitor.getByRole('link', { name: 'Work 7', exact: true }).click(); assert.equal(await visitor.locator('h1').innerText(), 'Work 7');
  } finally { await close(); }
});

test('a lost or changed file is no search and never no results, and the pages can still be found', async () => {
  const folder = folderOf(one.digest).slice(1), names = readdirSync(join(work, 'one/site', folder)), html = readFileSync(join(work, 'one/site/search/index.html'), 'utf8'), first = /start\("[^"]+", "([0-9a-f]{64})"\)/.exec(html)![1]!;
  const { words } = JSON.parse(readFileSync(join(work, 'one/site', folder, `${first}.json`), 'utf8')), other = names.find(n => n !== `${first}.json` && n !== `${words[0][1]}.json`)!;
  const hurt: [string, (at: string) => void][] = [['lost', at => rmSync(join(at, folder), { recursive: true })], ['first changed', at => writeFileSync(join(at, folder, `${first}.json`), '{"pages":[],"words":[]}')], ['words changed', at => writeFileSync(join(at, folder, `${words[0][1]}.json`), '[]')], ['of another file', at => cpSync(join(at, folder, other), join(at, folder, `${words[0][1]}.json`))]];
  for (const [i, [name, harm]] of hurt.entries()) {
    const at = join(work, `hurt-${i}`); cpSync(join(work, 'one/site'), at, { recursive: true }); harm(at);
    const { visitor, close } = await visit(`${await host(at)}/search/?q=tide`);
    try { await ready(visitor); assert.match(await visitor.getByRole('status').innerText(), /^Search isn’t available just now/, name); await visitor.getByRole('link', { name: 'Tide Yard' }).click(); assert.equal(await visitor.locator('h1').innerText(), 'Tide Yard'); } finally { await close(); }
  }
});

test('a page kept from before a switch still searches its own release', async () => {
  // Both releases’ files lie there, and the pages are the later one’s. A browser that kept the older results page goes on with the older index.
  const at = join(work, 'both'); cpSync(join(work, 'one/site'), at, { recursive: true }); cpSync(join(work, 'two/site'), at, { recursive: true });
  const { visitor, close } = await visit(`${await host(at)}/search/?q=banks`);
  try {
    await ready(visitor); assert.equal(await visitor.getByRole('status').innerText(), '1 page for “banks”');
    await visitor.route('**/search/?q=*', (route: any) => route.fulfill({ contentType: 'text/html', body: readFileSync(join(work, 'one/site/search/index.html'), 'utf8') }));
    await visitor.reload(); await ready(visitor); assert.equal(await visitor.getByRole('status').innerText(), 'Nothing found for “banks”.');
  } finally { await close(); }
});

test('no page gets past its policy, however its start is written', async () => {
  // With a stray quote in a tag, a later one makes the rest look like part of it.
  const RUN = '<title>as made</title></head><body><script>document.title = "ran"</script><p id="shown">Words.</p>', tops = {
    plain: '<!doctype html><html lang="en"><head>', nbsp: '<!doctype html>\u00a0<html lang="en"><head>', tab: '<!doctype html>\v<html lang="en"><head>', marks: '\ufeff\ufeff<!doctype html><html lang="en"><head>', mark: '<!doctype html>\ufeff<html lang="en"><head>',
    html: '<!doctype html><html lang=en"><head>', head: `<!doctype html><html lang="en"><head id=a'>`, comment: '<!-- > <html> --><!doctype html><!--><html lang="en"><!----!><head>', none: '',
  };
  const b = release(Object.fromEntries(Object.entries(tops).map(([name, top]) => [`/top/${name}`, `${top}${RUN}<p>${name === 'head' ? "'" : '"'}</p>`]))), to = join(work, 'tops'); await writeDelivery(join(work, 'tops-from')).activate(b, { expected: -1, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-27T09:00:00Z' }, async () => {}); await exportRelease(join(work, 'tops-from'), b.digest, to);
  const { visitor, said, close } = await visit(`${await host(join(to, 'site'))}/`), ran: string[] = [];
  try {
    for (const name of Object.keys(tops)) {
      said.length = 0; await visitor.goto(new URL(`/top/${name}/`, visitor.url()).href); await visitor.locator('#shown').waitFor();
      if (await visitor.title() !== 'as made' || !/Content Security Policy/.test(said.join())) ran.push(name);
      // What the page says of itself still counts, and it is drawn by the same rules.
      const is = await visitor.evaluate('({ lang: document.documentElement.lang, mode: document.compatMode })');
      if (['plain', 'nbsp', 'mark', 'head', 'comment'].includes(name)) assert.deepEqual(is, { lang: 'en', mode: 'CSS1Compat' }, name);
    }
    assert.deepEqual(ran, []);
  } finally { await close(); }
});

test('the links to more results stay on this site, however its address was written', async () => {
  const { visitor, close } = await visit(`${origin}//evil.example/%2e%2e%2fsearch/?q=high+tide`);
  try {
    await ready(visitor); assert.equal(new URL(await visitor.getByRole('link', { name: 'Next' }).evaluate((a: any) => a.href)).origin, origin);
    await visitor.getByRole('link', { name: 'Next' }).click(); await visitor.waitForURL(/page=2/); await ready(visitor); assert.equal(await visitor.locator('ol').getAttribute('start'), '11');
  } finally { await close(); }
});
