import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guides, ROOT } from '../guides.ts';
import links from '../links.ts';
import { sections } from '../search-index.ts';
import { extract, search, type Section } from '../src/search.ts';
import { serve } from '../start.mts';

test('every guide has one place, and one nobody placed is still there', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiblet-guides-'));
  try {
    for (const file of ['README.md', 'CLAUDE.md', 'docs/README.md', 'docs/user-guide.md', 'docs/new.md', 'docs/architecture/99-new.md', 'packages/sdk/README.md', 'packages/sdk/node_modules/other/README.md', 'packages/sdk/dist/README.md', '.wiblet-local/secret.md', 'docs/.private/secret.md']) {
      mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), '# A guide\n');
    }
    assert.deepEqual(guides(root).map(guide => [guide.file, guide.reader, guide.slug, guide.plan ?? false]), [
      ['docs/README.md', 'home', '/', false],
      ['docs/user-guide.md', 'use', '/use/', false],
      ['README.md', 'maintain', '/maintain/', false],
      ['docs/architecture/99-new.md', 'maintain', '/maintain/architecture/99-new/', true],
      ['docs/new.md', 'maintain', '/maintain/new/', false],
      ['packages/sdk/README.md', 'maintain', '/maintain/packages/sdk/', false],
    ]);
  } finally { rmSync(root, { recursive: true }); }
  const slugs = guides().map(guide => guide.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});

test('a link to a guide stays, one to a source file goes to GitHub, and one to nothing stops the build', () => {
  const follow = (url: string, from = 'docs/setup.md') => { const tree = { type: 'root', children: [{ type: 'link', url }] }; links()(tree, { path: join(ROOT, from) }); return tree.children[0]!.url; };
  for (const same of ['roadmap.md', '../apps/server/README.md#run-it', '#claim-it', 'https://example.org/a', 'http://127.0.0.1:4320/workbench/', 'mailto:a@example.org']) assert.equal(follow(same), same);
  assert.equal(follow('../compose.yaml'), 'https://github.com/wibletworks/wiblet/blob/main/compose.yaml');
  assert.equal(follow('../apps/admin/connected'), 'https://github.com/wibletworks/wiblet/tree/main/apps/admin/connected');
  assert.throws(() => follow('../apps/server/src/gone.ts'), /docs\/setup\.md links to \.\.\/apps\/server\/src\/gone\.ts/);
  assert.throws(() => follow('gone.md'), /isn't there/);
  assert.throws(() => follow('../../elsewhere.md'), /isn't there/);
});

test('raw HTML and pictures from other servers are left out', () => {
  const tree = { type: 'root', children: [{ type: 'html' }, { type: 'paragraph', children: [{ type: 'html' }, { type: 'image', url: 'https://example.org/a.png' }, { type: 'image', url: '//example.org/a.png' }, { type: 'image', url: 'a.png' }, { type: 'text' }] }] };
  links()(tree, { path: join(ROOT, 'README.md') });
  assert.deepEqual(tree, { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'image', url: 'a.png' }, { type: 'text' }] }] });
});

test('a page is searched by heading, without its buttons', () => {
  const html = '<nav>Menu</nav><div class="theme-doc-markdown markdown"><header><h1>Use it</h1></header><p>First.</p><h2 class="anchor" id="save">Save<a class="hash-link" href="#save">​</a></h2><table><tr><td><strong>Not saved</strong></td><td>Wait</td></tr></table><pre>run<button>Copy</button></pre></div><footer>End</footer>';
  assert.deepEqual(sections(html, '/use/', 'use'), [
    { url: '/use/', reader: 'use', title: 'Use it', heading: '', text: 'First.' },
    { url: '/use/#save', reader: 'use', title: 'Use it', heading: 'Save', text: 'Not saved Wait run' },
  ]);
  assert.throws(() => sections('<p>Nothing</p>', '/x/', 'use'), /no guide/);
});

const made = (url: string, heading: string, text: string, reader: Section['reader'] = 'use'): Section => ({ url, reader, title: 'Guide', heading, text });
const some = [
  made('/a/', 'Send it', 'Choose Approve, then Publish. Visitors see it.'),
  made('/b/', 'Messages', 'It says No answer from the server. Your café’s draft isn’t saved. Set template/site.ts.'),
  made('/c/', 'Publishing', 'Nothing here may go out yet.', 'build'),
  made('/m/', 'Publishing plan', 'One day it publishes on a schedule.', 'maintain'),
];
const urls = (query: string, everything = false) => search(some, query, everything).found.map(entry => entry.url);

test('search finds tasks, screen words and errors, whatever their form', () => {
  assert.deepEqual(urls('How do I publish?'), ['/c/', '/a/']);
  assert.deepEqual(urls('no answer from the server'), ['/b/']);
  assert.deepEqual(urls("CAFE'S isn't"), ['/b/']);
  assert.deepEqual(urls('site.ts'), ['/b/']);
  assert.deepEqual(urls('no'), ['/b/'], '“no” isn’t “nothing”');
  assert.deepEqual(urls('  '), []);
  assert.deepEqual(urls('?!'), []);
  assert.deepEqual(urls('((['), []);
});

test('plans are found only when asked for, and some of the words only if nothing has them all', () => {
  assert.deepEqual(urls('schedule'), []);
  assert.deepEqual(urls('schedule', true), ['/m/']);
  assert.deepEqual(urls('publishing', true).slice(0, 2), ['/c/', '/m/'], 'a guide comes before a plan that fits as well');
  assert.equal(search(some, 'publish approve', false).partly, false);
  assert.equal(search(some, 'visitors zebra', false).partly, true);
});

test('an extract marks what was found and keeps the original words', () => {
  const text = `No, wait. ${'Some other words come first. '.repeat(9)}Then No answer from the server appears. ${'More words. '.repeat(20)}`;
  const pieces = extract(text, 'no answer from the server'), said = pieces.map(piece => piece.text).join('');
  assert.match(said, /^… .*No answer from the server appears.* …$/);
  assert.deepEqual(pieces.filter(piece => piece.hit).map(piece => piece.text), ['No', 'answer', 'server']);
  assert.deepEqual(extract('Approved, not published', 'publish').filter(piece => piece.hit).map(piece => piece.text), ['published']);
  assert.deepEqual(extract('', 'publish'), []);
  assert.deepEqual(extract('Short.', 'zebra'), [{ text: 'Short.', hit: false }]);
});

let folder = '', site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'wiblet-docs-'));
  mkdirSync(join(folder, 'dist/use'), { recursive: true });
  writeFileSync(join(folder, 'dist/index.html'), 'home'); writeFileSync(join(folder, 'dist/use/index.html'), 'use'); writeFileSync(join(folder, 'dist/404.html'), 'missing'); writeFileSync(join(folder, 'dist/search.json'), '[]');
  writeFileSync(join(folder, 'secret'), 'secret'); symlinkSync(join(folder, 'secret'), join(folder, 'dist/way-out'));
  site = await serve(join(folder, 'dist'), 0);
});
after(async () => { await site.stop(); rmSync(folder, { recursive: true }); });

test('the server only reads its own folder, on this computer, and lets nothing in from elsewhere', async () => {
  // Not `fetch`, which tidies a path before sending it.
  const ask = (path: string, method = 'GET') => new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((ok, no) => request(`${site.origin}`, { path, method }, res => { let body = ''; res.on('data', piece => { body += piece; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body })); }).on('error', no).end());
  assert.match(site.origin, /^http:\/\/127\.0\.0\.1:/);
  const home = await ask('/');
  assert.deepEqual([home.status, home.body, home.headers['content-type']], [200, 'home', 'text/html; charset=utf-8']);
  assert.match(String(home.headers['content-security-policy']), /^default-src 'self';/);
  assert.equal((await ask('/use/?a=b')).body, 'use');
  assert.deepEqual([(await ask('/use')).status, (await ask('/use')).headers.location], [301, '/use/']);
  assert.equal((await ask('/search.json')).headers['content-type'], 'application/json; charset=utf-8');
  for (const path of ['/../secret', '/%2e%2e/secret', '/use/..%2f..%2fsecret', '/way-out', '/nothing', '/%00', '//example.org/..', '/\\example.org']) { const { status, body } = await ask(path); assert.deepEqual([path, status, body], [path, 404, 'missing']); }
  assert.equal((await ask('/%')).status, 400);
  assert.equal((await ask('/', 'POST')).status, 405);
  assert.deepEqual([(await ask('/', 'HEAD')).status, (await ask('/', 'HEAD')).body], [200, '']);
});
