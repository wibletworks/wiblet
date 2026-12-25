import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
    for (const file of ['README.md', 'CLAUDE.md', 'docs/README.md', 'docs/user-guide.md', 'docs/new.md', 'docs/architecture/99-new.md', 'packages/sdk/README.md', 'packages/sdk/node_modules/other/README.md', 'packages/sdk/dist/README.md', '.wiblet-local/secret.md', 'projects/gallery/README.md', 'projects/my-site/README.md', 'docs/.private/secret.md']) {
      mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), '# A guide\n');
    }
    assert.deepEqual(guides(root).map(guide => [guide.file, guide.reader, guide.slug, guide.plan ?? false]), [
      ['docs/README.md', 'home', '/', false],
      ['docs/user-guide.md', 'use', '/use/', false],
      ['projects/gallery/README.md', 'build', '/build/plain/', false],
      ['README.md', 'maintain', '/maintain/', false],
      ['docs/architecture/99-new.md', 'maintain', '/maintain/architecture/99-new/', true],
      ['docs/new.md', 'maintain', '/maintain/new/', false],
      ['packages/sdk/README.md', 'maintain', '/maintain/packages/sdk/', false],
    ]);
  } finally { rmSync(root, { recursive: true }); }
  const slugs = guides().map(guide => guide.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});

test('the curated plugin guides are discoverable as offline previews, never as installed plugin manuals', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiblet-plugin-guides-'));
  const catalogue = [
    ['plugins/forms/guides/use.md', 'use', '/use/forms/', 'Synthetic forms operator'],
    ['docs/plugins/resend.md', 'use', '/use/resend/', 'Synthetic mail operator'],
    ['docs/plugins/offline-store.md', 'use', '/use/plugins/offline-store/', 'Synthetic offline store operator'],
    ['docs/plugins/declarations.md', 'build', '/build/plugins/declarations/', 'Synthetic plugin declarations'],
    ['docs/plugins/operations.md', 'build', '/build/plugins/operations/', 'Synthetic plugin operations'],
    ['docs/plugins/admin-pages.md', 'build', '/build/plugins/admin-pages/', 'Synthetic plugin admin pages'],
    ['plugins/forms/guides/build.md', 'build', '/build/forms/', 'Synthetic forms developer'],
    ['docs/plugins/forms-dashboard.md', 'build', '/build/forms/dashboard/', 'Synthetic project dashboard'],
    ['internal/publishing/form.md', 'build', '/build/forms/declaration/', 'Synthetic form declaration'],
    ['internal/publishing/build.md', 'build', '/build/plugins/build-contract/', 'Synthetic build contract'],
    ['docs/plugins/provider-registry.md', 'build', '/build/plugins/provider-registry/', 'Synthetic provider registry'],
    ['docs/plugins/resend-api.md', 'build', '/build/plugins/resend-api/', 'Synthetic provider adapter'],
    ['docs/plugins/email-admission.md', 'maintain', '/maintain/plugins/email-admission/', 'Synthetic notification admission'],
  ] as const;
  const absent = 'plugins/forms/guides/build.md';
  const optional = [absent, 'docs/plugins/operations.md'];
  const ordinaryPlan = 'docs/plugins/unbuilt-integration.md';
  const hidden = ['plugins/installed/guide.md', 'plugins/resend/guides/setup.md', 'plugins/forms/guides/note.md', 'plugins/forms/node_modules/dependency/README.md', 'plugins/forms/.private/key.md'];
  const put = (file: string) => {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), '# Synthetic guide\n');
  };
  try {
    for (const file of [...catalogue.map(([file]) => file).filter(file => !optional.includes(file)), ordinaryPlan, ...hidden]) put(file);
    assert.ok(!guides(root).some(guide => optional.includes(guide.file)), 'optional guides appear only when present');
    for (const file of optional) put(file);
    const all = guides(root);
    assert.deepEqual(all.filter(guide => guide.preview).map(guide => [guide.file, guide.reader, guide.slug, guide.plan ?? false]), catalogue.map(([file, reader, slug]) => [file, reader, slug, false]));
    assert.ok(all.filter(guide => guide.preview).every(guide => /offline preview/i.test(guide.label ?? '')));
    for (const file of hidden) assert.ok(!all.some(guide => guide.file === file), file);
    assert.deepEqual(all.filter(guide => guide.plan).map(guide => [guide.file, guide.reader]), [[ordinaryPlan, 'maintain']]);
    assert.equal(new Set(all.map(guide => guide.slug)).size, all.length);
    const index = all.filter(guide => guide.preview).flatMap(guide => {
      const heading = catalogue.find(([file]) => file === guide.file)![3];
      return sections(`<div class="theme-doc-markdown"><h1>Sample</h1><h2 id="example">${heading}</h2><p>Offline only.</p></div>`, guide.slug, guide.reader, guide.preview);
    });
    for (const [, reader, slug, heading] of catalogue) {
      const found = search(index, heading, { near: reader, everything: reader === 'maintain' }).found[0];
      if (reader === 'maintain') assert.ok(!search(index, heading).found.some(section => section.url.startsWith(slug)), 'maintainer-only fixtures remain out of ordinary search');
      assert.deepEqual([found?.url, found?.preview], [`${slug}#example`, true], heading);
    }
    // Neither a linked file nor a linked package can smuggle an installed package's guide into the built-in catalogue.
    rmSync(join(root, absent)); symlinkSync(join(root, hidden[0]!), join(root, absent));
    assert.ok(!guides(root).some(guide => guide.file === absent));
    const original = join(root, 'plugins/forms/guides');
    rmSync(original, { recursive: true });
    mkdirSync(join(root, 'plugins/installed/guides'), { recursive: true });
    put('plugins/installed/guides/use.md');
    symlinkSync(join(root, 'plugins/installed/guides'), original);
    assert.ok(!guides(root).some(guide => guide.file.startsWith('plugins/forms/')));
  } finally { rmSync(root, { recursive: true, force: true }); }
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

test('HTML that would vanish, and a picture from another server, stop the build', () => {
  const read = (child: { type: string; [more: string]: unknown }, from = 'docs/setup.md') => { const tree = { type: 'root', children: [{ type: 'paragraph', children: [child, { type: 'text' }] }] }; links()(tree, { path: join(ROOT, from) }); return tree.children[0]!.children.length; };
  assert.throws(() => read({ type: 'html', value: '<name>', position: { start: { line: 7 } } }), /docs\/setup\.md, line 7: <name> is HTML/);
  assert.throws(() => read({ type: 'html', value: '<script>x</script>' }, 'README.md'), /README\.md/);
  for (const url of ['https://example.org/a.png', '//example.org/a.png']) assert.throws(() => read({ type: 'image', url }), /another server/);
  assert.equal(read({ type: 'image', url: 'a.png' }), 2);
  assert.equal(read({ type: 'html', value: '<!-- A note. -->' }), 1);
  assert.equal(read({ type: 'html', value: '<picture>…</picture>' }, 'README.md'), 1);
});

test('a page is searched by heading, without its buttons', () => {
  const html = '<nav>Menu</nav><div class="theme-doc-markdown markdown"><header><h1>Use it</h1></header><p>First.</p><h2 class="anchor" id="save">Save<a class="hash-link" href="#save">​</a></h2><table><tr><td><strong>Not saved</strong></td><td>Wait</td></tr></table><pre>run<button>Copy</button></pre></div><footer>End</footer>';
  assert.deepEqual(sections(html, '/use/', 'use'), [
    { url: '/use/', reader: 'use', title: 'Use it', heading: '', text: 'First.', said: [] },
    { url: '/use/#save', reader: 'use', title: 'Use it', heading: 'Save', text: 'Not saved Wait run', said: ['Not saved'] },
  ]);
  assert.throws(() => sections('<p>Nothing</p>', '/x/', 'use'), /no guide/);
});

const made = (url: string, heading: string, text: string, reader: Section['reader'] = 'use'): Section => ({ url, reader, title: 'Guide', heading, text, said: [] });
const some = [
  made('/a/', 'Send it', 'Choose Approve, then Publish. Visitors see it.'),
  made('/b/', 'Messages', 'It says No answer from the server. Your café’s draft isn’t saved. Set template/site.ts.'),
  made('/c/', 'Publishing', 'Nothing here may go out yet.', 'build'),
  made('/m/', 'Publishing plan', 'One day it publishes on a schedule.', 'maintain'),
];
const urls = (query: string, everything = false) => search(some, query, { everything }).found.map(entry => entry.url);

test('search finds tasks, screen words and errors, whatever their form', () => {
  assert.deepEqual(urls('How do I publish?'), ['/a/', '/c/'], 'using Wiblet comes first');
  assert.deepEqual(search(some, 'publish', { near: 'build' }).found[0]!.url, '/c/', 'unless the reader is elsewhere');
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
  assert.equal(urls('publishing', true).at(-1), '/m/');
  assert.equal(search(some, 'publish approve').partly, false);
  assert.equal(search(some, 'visitors zebra').partly, true);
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

// Needs a build. `node tools/docs-site/start.mts --build-only` makes one.
let index: Section[] | undefined;
const built = () => index ??= JSON.parse(readFileSync(new URL('../dist/search.json', import.meta.url), 'utf8')) as Section[];
const pages = (query: string, options = {}) => search(built(), query, options).found.map(entry => entry.url);

test('every message in the list of messages finds that list, or the guide with the steps, first', () => {
  const messages = built().filter(section => section.url.startsWith('/use/messages/')).flatMap(section => section.said).filter(words => /\p{L}{2}/u.test(words));
  assert.ok(messages.length > 80, `${messages.length} messages`);
  for (const message of messages) for (const typed of [message, `“${message}.”`]) {
    const first = pages(typed)[0];
    assert.match(first ?? 'nothing', /^\/use\//, `${typed} finds ${first}`);
  }
});

test('any built offline preview has its own labelled search address and page note', () => {
  const catalogue = guides().filter(guide => guide.preview);
  const index = built();
  for (const guide of catalogue) {
    const page = index.filter(section => section.url.split('#', 1)[0] === guide.slug);
    assert.ok(page.length > 0 && page.every(section => section.preview && section.reader === guide.reader), guide.file);
    const rendered = readFileSync(new URL(`../dist${guide.slug}index.html`, import.meta.url), 'utf8');
    assert.match(rendered, /class="preview-note"/, guide.file);
    const title = page[0]!.title;
    assert.ok(pages(title, { near: guide.reader, everything: guide.reader === 'maintain' }).some(url => url.split('#', 1)[0] === guide.slug), title);
    if (guide.reader === 'maintain') {
      assert.ok(!pages(title).some(url => url.split('#', 1)[0] === guide.slug), title);
      assert.match(rendered, /Offline previews/, guide.file);
    }
  }
  for (const section of index.filter(section => section.preview)) assert.ok(catalogue.some(guide => section.url.split('#', 1)[0] === guide.slug), section.url);
});

test('site authors can find current choices and public offline previews from the guides', () => {
  const index = built();
  assert.ok(index.some(section => section.url === '/#offline-plugin-previews'), 'public guides have a start-page entry');
  assert.ok(pages('React starter', { near: 'build' }).some(url => url.split('#', 1)[0] === '/build/starter/'));
  assert.ok(pages('site without React', { near: 'build' }).some(url => url.startsWith('/build/plain/')));
  assert.ok(pages('put a document or a film on a page', { near: 'use' }).some(url => url.startsWith('/use/#put-a-document-or-a-film-on-a-page')));
  for (const [query, route] of [['plugin operations', '/build/plugins/operations/'], ['plugin admin pages', '/build/plugins/admin-pages/'], ['project enquiry dashboard', '/build/forms/dashboard/'], ['declare a form', '/build/forms/declaration/']]) {
    const found = search(index, query!, { near: 'build' }).found;
    assert.ok(found.some(section => section.preview && section.url.startsWith(route!)), `${query}: ${found.map(s => s.url).slice(0, 5)}`);
  }
});

test('ordinary questions find the right place first', () => {
  for (const [question, place] of Object.entries({
    'how do I publish': '/use/#approve-and-publish', 'undo': '/use/#change-something', 'how do i log in': '/use/', 'go back to an earlier release': '/use/#go-back-to-an-earlier-release',
    'No answer from the server.': '/use/#if-the-connection-drops', 'phone': '/use/#see-it-on-a-phone', 'port is already allocated': '/use/setup/#start-it-with-docker', 'install wiblet': '/use/setup/',
    'setField': '/build/server/#what-setfield-answers', 'EADDRINUSE': '/build/plain/',
  })) assert.ok(pages(question).slice(0, 3).some(url => url.startsWith(place)), `${question}: ${pages(question).slice(0, 5)}`);
  assert.match(pages('publish', { near: 'build' })[0]!, /^\/build\//);
  assert.match(pages('invalid-arguments', { near: 'agents' })[0]!, /^\/agents\/#the-tool/);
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
