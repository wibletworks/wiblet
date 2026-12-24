import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { Finding } from '../../admin/src/release-contracts.ts';
import { sha256, type Manifest } from '../../../internal/publishing/delivery.ts';
import { compare, read, readAll } from '../src/releases/findings.ts';

const site = 'http://127.0.0.1:4324', stored = new Map<string, string>();
const release = (pages: { [path: string]: string }, media: string[] = []): Manifest => ({ format: 1, content: '', design: '', missing: '', media: media.map(path => ({ path, type: 'image/png', file: '' })),
  pages: Object.entries(pages).map(([path, html]) => { const file = sha256(html); stored.set(file, html); return { path, label: `Page ${path}`, file }; }) });
const found = async (next: Manifest, was: Manifest, listed = true) => compare(next, was, await readAll([...next.pages, ...was.pages].map(p => p.file), async all => Object.fromEntries(all.map(h => [h, Buffer.from(stored.get(h)!).toString('base64')]))), { listed, site });
const brief = (all: Finding[]) => all.map(f => [f.kind, f.state, f.stops ?? false, f.address ?? '', f.pages.map(p => p.path).join(' ')]);
const NONE = '<meta name="robots" content="noindex">';

test('a page that asks search engines to stay away is read as they read it', () => {
  for (const yes of [NONE, "<META NAME=Robots CONTENT='nofollow , NoIndex'>", '<meta content="none" name="googlebot">', '<body><meta name="bingbot" content="noindex nofollow">']) assert.ok(read(yes).hidden, yes);
  for (const no of [`<!-- ${NONE} -->`, `<title>${NONE}</title>`, `<style>${NONE}</style>`, '<p title=\'<meta name="robots" content="noindex">\'>', '<meta name="robots" content="index, max-image-preview:none">', '<meta name="robots" content="max-image-preview: none">', '<meta name="description" content="noindex">', '&lt;meta name="robots" content="noindex">'])
    assert.ok(!read(no).hidden, no);
});

test('only a page that may be listed now is stopped, and only where search engines may list the stage', async () => {
  const was = release({ '/a': 'a', '/old': NONE, '/right': `${NONE}1` }), next = release({ '/a': `a${NONE}`, '/old': `${NONE} later`, '/right': 'x', '/new': `new${NONE}` });
  assert.deepEqual(brief(await found(next, was)), [['hidden', 'new', true, '', '/a'], ['hidden', 'new', false, '', '/new'], ['hidden', 'there', false, '', '/old'], ['hidden', 'fixed', false, '', '/right']]);
  assert.equal((await found(next, was))[0]!.message, 'Search engines may list /a now, and this copy would ask them to stay away.');
  assert.deepEqual(await found(next, was, false), []);
});

test('what isn’t a fault of the site is no finding', async () => {
  const fine = ['https://example.test/gone', '//example.test/gone', 'http://127.0.0.1:4322/gone', 'mailto:a@example.test', 'tel:+61', 'javascript:void 0', 'data:,x', '#there', '', '?page=2', '/a?x=1#y', 'a', './b', '../deep/b', '/deep/b/', '/deep/a%20b', `${site}/a`, '/-/enter', 'http://[', ' /a ', '/deep/../a', '/m/p.png'];
  const was = release({ '/': 'x' }), pages = { '/a': 'x', '/deep/a': 'x', '/deep/b': 'x', '/deep/b/': 'x', '/deep/a b': 'x', '/deep/page': fine.map(to => `<a href="${to}">x</a>`).join('') };
  assert.deepEqual(brief(await found(release(pages, ['/m/p.png']), was)), []);
  const quiet = '<!-- <a href="/gone"><img src="/gone.png"> --><textarea><a href="/gone"></textarea><script>"<img src=/gone.png>"</script><p title=\'<a href="/gone">\'>url(/gone.png)</p><a name="x">y</a><img src=""><img src="data:image/png;base64,AAAA"><link rel="canonical" href="/gone"><svg><path fill="url(#g)"/></svg>';
  assert.deepEqual(brief(await found(release({ '/': quiet }), release({}))), []);
});

test('a link that leads to no page is said and stops nothing, by its exact address', async () => {
  const was = release({ '/': '<a href="/old">x</a><a href="/later">x</a>', '/b': 'x' }), next = release({ '/': '<a href="/old?x#y">x</a><area href="gone&amp;s">', '/b': '<a href="/B">x</a><a href="/b/">y</a><a href=\'/old\'>z</a>', '/later': 'x' });
  assert.deepEqual(brief(await found(next, was)), [['link', 'new', false, '/gone&s', '/'], ['link', 'new', false, '/B', '/b'], ['link', 'new', false, '/b/', '/b'], ['link', 'there', false, '/old', '/ /b'], ['link', 'fixed', false, '/later', '/']]);
  assert.equal((await found(next, was))[3]!.message, 'On / and 1 more page, a link leads to no page: /old. It does so now, too.');
});

test('a picture or file that is missing stops a copy unless the release misses it too', async () => {
  const ways = ['<img src="/x.png">', '<img srcset="/m.png 1x, /x.png 2x">', '<style>p{background:url(\'/x.png\')}</style>', '<p style="background:url(/x.png)">', '<link rel="icon" href="/x.png">', '<link rel=stylesheet href=/x.png>', '<video poster="/x.png">', '<source src="/x.png">', '<script src="x.png"></script>', '<object data="/x.png">', '<svg><image href="/x.png"/></svg>', `<img src="${site}/x.png?v=2">`];
  for (const way of ways) {
    assert.deepEqual(brief(await found(release({ '/a': way }, ['/m.png']), release({ '/a': 'x' }))), [['file', 'new', true, '/x.png', '/a']], way);
    assert.deepEqual(brief(await found(release({ '/a': way }, ['/m.png', '/x.png']), release({ '/a': 'x' }))), [], way);
  }
  // The page design has asked for it all along, so the next page drawn with it isn’t the one to stop.
  assert.deepEqual(brief(await found(release({ '/a': `${ways[0]}later`, '/b': ways[0]! }), release({ '/a': ways[0]! }))), [['file', 'there', false, '/x.png', '/a /b']]);
  assert.deepEqual(brief(await found(release({ '/a': '' }), release({ '/a': ways[0]! }))), [['file', 'fixed', false, '/x.png', '/a']]);
});

test('one fault on every page is one finding, and three hundred pages cost little', async () => {
  const body = 'Words about a room. '.repeat(200), pages = (more: string) => release({ '/': Array.from({ length: 300 }, (_, n) => `<li><a href="/e/${n}"><img src="/m/${n}.png"></a></li>`).join(''),
    ...Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`/e/${n}`, `<nav><a href="/">x</a><a href="/gone">y</a></nav><img src="/m/${n}.png"><p>${n} ${more} ${body}</p>`])) }, Array.from({ length: 300 }, (_, n) => `/m/${n}.png`));
  const [next, was] = [pages('later'), pages('')], began = performance.now(), all = await found(next, was), first = performance.now() - began;
  await found(next, was);
  assert.deepEqual([all.length, all[0]!.on, all[0]!.pages.length, all[0]!.state], [1, 300, 10, 'there']);
  assert.ok(first < 1000, `${first} ms`);
  console.log(`# 601 pages of about 4 KB read and compared in ${Math.round(first)} ms, and again in ${Math.round(performance.now() - began - first)} ms`);
});

test('damage or odd input never stops the reading, nor makes it long', () => {
  const began = performance.now();
  for (const html of ['<', '<a', '<a href', '<a href="', '<!--', '<style>', '<a href=/x', '<img srcset=",,,">', `<img srcset="${','.repeat(80_000)}">`, `<img srcset="a 1x,${' '.repeat(80_000)}">`, `<img srcset="x${','.repeat(80_000)}b">`, `<a ${'x '.repeat(20_000)}>`, '<'.repeat(20_000)]) read(html);
  assert.deepEqual(read('<a href=/x').links, ['/x']); assert.ok(performance.now() - began < 3000);
});
