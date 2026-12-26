import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, type Manifest } from './delivery.ts';
import { answer, finds, indexOf, search, searcher, textOf } from './search.ts';

const PLACE = '<!doctype html><html lang="en"><body><form action="/search"><input type="search" name="q"></form><main><h1>Search</h1><div data-wiblet-results><p>Type a word.</p></div></main></body></html>';
function site(pages: { [path: string]: string }) {
  const files = new Map<string, Buffer>(), keep = (html: string) => { const b = Buffer.from(html), h = sha256(b); files.set(h, b); return h; };
  const manifest: Manifest = { format: 1, content: sha256('c'), design: sha256('d'), pages: Object.entries(pages).map(([path, html]) => ({ path, label: 'canary-label', file: keep(html), ...(finds(html) ? { finds: true as const } : {}) })), media: [], missing: keep('<h1>canary-missing</h1>') };
  return { manifest, files, bytes: async (h: string) => files.get(h)! };
}
const made = (pages: { [path: string]: string }) => { const s = site(pages); return indexOf(s.manifest, s.bytes); };
const paths = async (pages: { [path: string]: string }, q: string, lang?: string) => search(await made(pages), q, lang).map(r => r.path);

test('it takes a page’s own words, and nothing that visitors don’t read there', () => {
  const page = `<!doctype html><html lang="en-AU"><head><title>Tides &ndash; Yard</title><meta name="description" content="canary1"><style>canary2</style><script>"</scr" + "canary3"</script></head><body>
    <header><nav>canary4</nav><a>canary5</a></header><!-- canary6 > --><main><header><h1>T<b>id</b>es &amp; <i>banks</i></h1><p>Kept intro</p></header><p title="canary7">Caf&eacute;s o<em>pen</em></p><p>at 5 &lt; 6</p><aside>canary8</aside>
    <p hidden>canary9</p><p aria-hidden="true">canary10</p><div style="color:red; display:none">canary11<div>canary12</div></div><section data-wiblet-search="off">canary13</section><template>canary14</template><noscript>canary15</noscript>
    <form>canary16<textarea><p>canary17</textarea></form><svg><title>canary18</title><path d="M0"/><text>canary19</text></svg><button>canary20</button><p data-x="a>b">After</p></main><p>canary21</p><footer>canary22</footer></body></html>`;
  assert.deepEqual(textOf(page), { title: 'Tides & banks', text: 'Kept intro Cafés open at 5 < 6 After', lang: 'en', hidden: false });
});

test('without main it leaves out the top and bottom of the site, and a page without h1 has its title', () => {
  assert.deepEqual(textOf('<title>Yard</title><header>Menu</header><p>One<br>two<article><header>By Jo</header>three</article><footer>End</footer>'), { title: 'Yard', text: 'One two By Jo three', lang: '', hidden: false });
  assert.equal(textOf('<html><head><title>No end tags<body><p>x').title, 'No end tags<body><p>x', 'as a browser reads it');
  assert.equal(textOf('<html><head><title>T</title><body><p>words').text, 'words');
  assert.equal(textOf('<header><h1>Name</h1></header><p>x').title, 'Name');
});

test('a page that asks search engines to stay away, the results page and the missing page aren’t found, and a label is no public word', async () => {
  const pages = { '/': '<h1>Home</h1>', '/quiet': '<meta name="robots" content="noindex"><h1>canary-quiet</h1>', '/none': '<meta name=robots content="none"><h1>canary-none</h1>', '/kept': '<meta name="robots" content="max-image-preview:none"><h1>Kept</h1>', '/search': PLACE };
  const index = await made(pages);
  assert.deepEqual(index.pages.map(p => p.path), ['/', '/kept']);
  assert.doesNotMatch(JSON.stringify([index.pages, index.terms]), /canary/);
});

test('titles come first, then words, and the order is the same each time', async () => {
  const pages = { '/c': '<h1>Other</h1><p>tide tide tide tide', '/b': '<h1>High tide at the yard</h1>', '/a': '<h1>Tide</h1>', '/d': '<h1>Tidelands</h1>', '/z': '<h1>Else</h1><p>nothing', '/e': '<h1>Other</h1><p>tidelands' };
  assert.deepEqual(await paths(pages, 'tide'), ['/a', '/b', '/d', '/c', '/e']);
  assert.deepEqual(await paths(pages, 'TIDE  yard'), ['/b'], 'all words');
  assert.deepEqual(await paths(pages, 'nothing yard'), ['/b', '/z'], 'or any, if no page has all');
  assert.deepEqual(await paths(pages, 't'), [], 'one letter is a whole word');
  assert.deepEqual(await paths(pages, 'absent'), []);
  for (const q of ['', '   ', '???', 'constructor', '__proto__', '.*', '\\']) assert.deepEqual(await paths(pages, q), [], q);
});

test('accents, capitals and scripts without spaces', async () => {
  const pages = { '/cafe': '<h1>Café Łódź</h1><p>Straße, crème brûlée', '/jp': '<h1>東京の潮</h1><p>展覧会は火曜日に開きます', '/ru': '<h1>Приливы</h1>' };
  for (const [q, path] of [['cafe', '/cafe'], ['CAFÉ', '/cafe'], ['cafe\u0301', '/cafe'], ['lodz', '/cafe'], ['strasse', '/cafe'], ['brul', '/cafe'], ['東京', '/jp'], ['火曜日', '/jp'], ['прилив', '/ru']] as const) assert.deepEqual(await paths(pages, q), [path], q);
});

test('a results page finds pages in its own language', async () => {
  const pages = { '/en': '<html lang="en-GB"><h1>Water</h1>', '/nl': '<html lang="nl"><h1>Water</h1>', '/any': '<h1>Water</h1>' };
  assert.deepEqual(await paths(pages, 'water', 'nl'), ['/any', '/nl']);
  assert.deepEqual(await paths(pages, 'water'), ['/any', '/en', '/nl']);
});

test('only an element that ends is a place for results', () => {
  assert.equal(finds(PLACE), true);
  for (const html of ['<p>data-wiblet-results</p>', '<!-- <div data-wiblet-results></div> -->', '<p title="<div data-wiblet-results></div>">x</p>', '<div data-wiblet-results>', '<img data-wiblet-results>', '<section><div data-wiblet-results></section>', '<script>"<div data-wiblet-results></div>"</script>']) assert.equal(finds(html), false, html);
  assert.equal(finds('<DIV DATA-WIBLET-RESULTS="true"><div>a</div></DIV>'), true);
});

test('the results go in the site’s own page, and what someone typed is only ever words', async () => {
  const index = await made({ '/<a>&"': '<h1>Tide &lt;script&gt;</h1><p>High tide & low', '/search': PLACE }), said = (q: string, page: string | null = null) => answer(PLACE, '/search', index, { q, page });
  const found = said('tide');
  assert.match(found, /<input value="tide" type="search" name="q">/);
  assert.match(found, /<div data-wiblet-results><p class="results-count">1 page for “tide”<\/p><ol class="results-list"><li><a href="\/&#60;a&#62;&#38;&#34;"><mark>Tide<\/mark> &#60;script&#62;<\/a><p>High <mark>tide<\/mark> &#38; low<\/p><\/li><\/ol><\/div><\/main><\/body><\/html>$/);
  assert.doesNotMatch(found, /Type a word/);
  const bad = said('"><script>alert(1)</script>{n}$&');
  assert.doesNotMatch(bad, /<script/); assert.match(bad, /value="&#34;&#62;&#60;script/); assert.match(bad, /\{n\}\$&#38;”/);
  assert.match(said('zzz'), /<p class="results-none">Nothing found for “zzz”\.<\/p>/);
  assert.match(said('\ud800'), /Nothing found/);
  assert.match(answer(PLACE, '/search', null, { q: 'tide', page: null }), /<p class="results-unavailable">Search isn’t available just now/);
  assert.doesNotMatch(answer(PLACE, '/search', null, { q: 'tide', page: null }), /Nothing found/);
  assert.equal(said('x'.repeat(5000)).split('x'.repeat(200)).length, 3, 'cut at 200, in the box and in the words');
});

test('a site has its own words, and ten results to a page', async () => {
  const page = '<main><div data-wiblet-results data-found="{n} gevonden voor {q}" data-next="Verder" data-previous="Terug" data-none="Niets &amp; niemand"></div></main>';
  const index = await made(Object.fromEntries(Array.from({ length: 23 }, (_, i) => [`/${String(i).padStart(2, '0')}`, '<h1>Tide</h1>']))), at = (n: string | null) => answer(page, '/zoek', index, { q: 'tide', page: n });
  assert.match(at(null), /23 gevonden voor tide.*href="\/09".*<a rel="next" href="\/zoek\?q=tide&#38;page=2">Verder<\/a><\/p>/);
  assert.match(at('3'), /<ol class="results-list" start="21"><li><a href="\/20">.*<a rel="prev" href="\/zoek\?q=tide&#38;page=2">Terug<\/a><\/p>/);
  assert.equal(at('99'), at('3')); for (const odd of ['0', '-1', '1e3', 'x', '']) assert.equal(at(odd), at(null), odd);
  assert.match(answer(page, '/zoek', index, { q: 'no', page: null }), /Niets &#38; niemand/);
});

test('words round the match, also far into a page and without spaces', async () => {
  const about = async (text: string, q: string) => search(await made({ '/a': `<h1>A</h1><p>${text}` }), q)[0]!.about;
  const far = await about(`${'word '.repeat(500)}needle ${'word '.repeat(500)}`, 'needle');
  assert.match(far, /^… (word )+needle (word ?)+ …$/); assert.ok(far.length < 220);
  for (const text of ['あ'.repeat(300) + '潮' + 'あ'.repeat(300), '😀'.repeat(200) + '潮' + '😀'.repeat(200)]) { const got = await about(text, '潮'); assert.match(got, /潮/); assert.ok(got.length < 220); assert.equal(Buffer.from(got).toString(), got); }
});

test('an index is made once for a release, and one that can’t be read is no answer', async () => {
  const { manifest, bytes } = site({ '/': '<h1>Tide</h1>' }), indexes = searcher(1, 1);
  let read = 0; const counted = async (h: string) => { read++; return bytes(h); };
  const [a, b] = await Promise.all([indexes('one', manifest, counted), indexes('one', manifest, counted)]);
  assert.equal(a, b); assert.equal(read, 1);
  await assert.rejects(indexes('two', manifest, async () => { throw new Error('damaged'); }), /damaged/);
  await new Promise(done => setTimeout(done, 20));
  assert.equal((await indexes('two', manifest, bytes)).pages.length, 1, 'tried again');
  assert.notEqual(await indexes('one', manifest, counted), a, 'only the last is kept');
});
