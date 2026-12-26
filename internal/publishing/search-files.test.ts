import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { digestOf, sha256, type Manifest } from './delivery.ts';
import { partly, some, told } from './find.js';
import { folderOf, listed, searchFiles } from './search-files.ts';
import { finds, indexOf, search } from './search.ts';

const PLACE = '<html lang="en"><main><h1>Search</h1><div data-wiblet-results data-pages="Every page &amp; more"><p>Type a word.</p></div></main></html>';
function site(pages: { [path: string]: string }) {
  const files = new Map<string, Buffer>(), keep = (html: string) => { const b = Buffer.from(html), h = sha256(b); files.set(h, b); return h; };
  const manifest: Manifest = { format: 1, content: sha256('c'), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: 'canary-label', file: keep(html), ...(finds(html) ? { finds: true as const } : {}) })), media: [], missing: keep('<h1>canary-missing</h1>') };
  return { manifest, digest: digestOf(manifest), bytes: async (h: string) => files.get(h)! };
}
const invented = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`/p${i}`, `<html lang="${i % 7 ? 'en' : 'nl'}"><h1>Tide ${i}</h1><p>${Array.from({ length: 200 }, (_, w) => `w${((i + 1) * (w + 3) * 7919 % 9000).toString(36)}`).join(' ')} shared café 東京`]));

test('a browser that reads a few parts finds what the site program finds, in the same words', async () => {
  const s = site({ ...invented(300), '/search': PLACE, '/quiet': '<meta name="robots" content="noindex"><h1>canary-quiet</h1>' }), made = await searchFiles(s.digest, s.manifest, s.bytes), whole = await indexOf(s.manifest, s.bytes);
  const at = folderOf(s.digest), first = /start\("([^"]+)", "([0-9a-f]{64})"\);\n$/.exec(made.script)!;
  assert.equal(first[1], at);
  for (const q of ['tide', 'tide 12', 'TIDE  299', 'w1', 'w1a', 'caf', '東京', 'shared w2k tide', 'absent', 'zzzz', '0', 'w', '???', '__proto__', 'constructor', 'tide absent']) for (const lang of ['', 'en', 'nl']) {
    const read = new Set<string>(), get = async (hash: string) => { read.add(hash); const data = made.files.get(`${at}${hash}.json`)!; assert.equal(sha256(data), hash); return JSON.parse(data.toString()); };
    const { files, index } = await partly(first[2]!, q, get), all = search(index, q, lang), ask = { query: q, page: '2', path: '/search', words: () => null }, shown = some(all, '2').shown;
    for (const { page } of shown) index.pages[page]!.text = await get(files[page]!);
    assert.equal(told(all, ask), told(search(whole, q, lang), ask), `${q} ${lang}`);
    assert.deepEqual(all.map(r => r.path), search(whole, q, lang).map(r => r.path));
    if (q === 'tide 12') assert.ok(read.size < made.files.size / 5, `${read.size} of ${made.files.size}`);
  }
  assert.doesNotMatch([...made.files.values()].join(), /canary/);
});

test('the files belong to one release, are the same each time, and are named by what is in them', async () => {
  const one = site({ '/': '<h1>High tide</h1>', '/search': PLACE }), two = site({ '/': '<h1>Low tide</h1>', '/search': PLACE });
  const [a, again, b] = [await searchFiles(one.digest, one.manifest, one.bytes), await searchFiles(one.digest, one.manifest, one.bytes), await searchFiles(two.digest, two.manifest, two.bytes)];
  assert.deepEqual(a, again);
  assert.notEqual(a.allowed, b.allowed); assert.equal([...a.files.keys()].some(k => b.files.has(k)), false);
  for (const [path, data] of a.files) assert.equal(path, `/-/search/${one.digest}/${sha256(data)}.json`);
  assert.equal(a.allowed, `'sha256-${createHash('sha256').update(a.script).digest('base64')}'`);
  await assert.rejects(searchFiles(one.digest, one.manifest, async () => { throw new Error('damaged'); }), /damaged/);
});

test('without a script there is a list of the pages in this language, in the place for results', async () => {
  const s = site({ '/a?"<': '<html lang="en-GB"><h1>A &lt;b&gt;</h1>', '/nl': '<html lang="nl"><h1>Nee</h1>', '/any': '<h1>Any</h1>', '/search': PLACE }), index = await indexOf(s.manifest, s.bytes);
  assert.equal(listed(PLACE, index), PLACE.replace('</p></div>', '</p><details class="results-pages"><summary>Every page &#38; more</summary><ul><li><a href="/a?&#34;&#60;">A &#60;b&#62;</a></li><li><a href="/any">Any</a></li></ul></details></div>'));
});

test('a release of nothing but the results page has an empty search', async () => {
  const s = site({ '/search': PLACE }), made = await searchFiles(s.digest, s.manifest, s.bytes), get = async (hash: string) => JSON.parse(made.files.get(`${folderOf(s.digest)}${hash}.json`)!.toString());
  assert.deepEqual((await partly([...made.files.keys()].at(-1)!.slice(-69, -5), 'tide', get)).index.pages, []);
});
