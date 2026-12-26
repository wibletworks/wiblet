// Installs the packed command in an empty project, as an author would, and uses
// nothing of the repository after that.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
let dir, author;
const env = () => ({ PATH: process.env.PATH, HOME: dir, npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
  npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' });
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(author, 'node_modules/@wiblet/plugin-author/cli.mjs'), ...args], { cwd: author, encoding: 'utf8', env: env() });
  return { status, out: stdout, said: stderr };
};
const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, r.said); return r.out; };
const no = (pattern, ...args) => { const r = run(...args); assert.equal(r.status, 1, r.out); assert.match(r.said, pattern); assert.doesNotMatch(r.said, /\n\s+at /); };
const at = (...path) => join(author, ...path);
/** Change a file, look, and put it back. */
const edited = (path, change, look) => {
  const before = readFileSync(at(path), 'utf8');
  writeFileSync(at(path), typeof change === 'string' ? change : (data => { change(data); return JSON.stringify(data); })(JSON.parse(before)));
  try { look(); } finally { writeFileSync(at(path), before); }
};

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'plugin author ')); // With a space, as many home folders have.
  author = join(dir, 'author'); mkdirSync(author);
  execFileSync(process.execPath, [join(root, 'tools/plugin-author/build.mjs'), join(dir, 'made')]);
  const [pack] = JSON.parse(execFileSync('npm', ['pack', './made', '--json'], { cwd: dir, encoding: 'utf8', env: env() }));
  const paths = pack.files.map(f => f.path);
  for (const path of ['cli.mjs', 'kit/index.mjs', 'kit/validate.mjs', 'kit/template/plugin.json', 'screen/screen.js', 'screen/screen.css', 'LICENSE', 'NOTICE.md']) assert.ok(paths.includes(path), path);
  assert.deepEqual(paths.filter(path => /\.(svg|png|tsx?|sql|pem|key)$/.test(path)), []);
  writeFileSync(join(author, 'package.json'), '{"private":true,"type":"module"}');
  execFileSync('npm', ['install', '--offline', join(dir, pack.filename)], { cwd: author, env: env() });
  ok('new', 'guest-notes', '--publisher', 'sample');
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('the installed command has its own name', () => {
  const out = execFileSync('npx', ['--no-install', 'wiblet-plugin', 'check', 'guest-notes'], { cwd: author, encoding: 'utf8', env: env() });
  assert.match(out, /^guest-notes 1\.0\.0 by sample is right\./);
  assert.match(out, /to a person or an agent alike/);
  assert.match(out, /It is off\. Nobody was given anything\./);
});

test('a new plugin has the author’s own names, and never replaces a folder', () => {
  const manifest = JSON.parse(readFileSync(at('guest-notes/package/plugin.json')));
  assert.deepEqual([manifest.id, manifest.publisher, manifest.name], ['guest-notes', 'sample', 'Guest Notes']);
  for (const file of ['plugin.json', 'admin.json', 'guides/use.md', 'guides/build.md'])
    assert.doesNotMatch(readFileSync(at('guest-notes/package', file), 'utf8'), /guestbook/i);
  no(/already exists/, 'new', 'guest-notes', '--publisher', 'sample');
  for (const args of [['Bad'], ['site'], ['fine', '--id', '../x'], ['fine', '--name', '<b>']]) no(/can’t be used|can have letters/, 'new', ...args, '--publisher', 'sample');
  no(/can’t be used/, 'new', 'fine', '--publisher', 'No Spaces');
  assert.equal(existsSync(at('fine')), false);
  assert.deepEqual(readdirSync(author).filter(name => name.startsWith('.wiblet')), []);
});

test('check gives a script the pin, what could be allowed and what is on no page', () => {
  const result = JSON.parse(ok('check', 'guest-notes', '--json'));
  assert.deepEqual([result.ok, result.state, result.kept, result.pin.version], [true, 'off', false, '1.0.0']);
  assert.match(result.pin.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.operations.map(op => [op.name, op.right, op.effect, op.pages.length]),
    [['guest-notes.browse', 'read', 'read', 2], ['guest-notes.mark', 'handle', 'write', 1]]);
  assert.deepEqual(result.notDescribed, [{ id: 'guest-notes.submit', reason: 'visitor' }]);
  edited('guest-notes/pages.json', p => { p.pages[0].title = ''; }, () => {
    const r = run('check', 'guest-notes', '--json');
    assert.equal(r.status, 1);
    const answer = JSON.parse(r.out);
    assert.deepEqual([answer.ok, answer.state, answer.where], [false, 'off', 'pages.json']);
    assert.match(answer.problem, /title/);
  });
});

test('a wrong declaration says where it is and what to do', () => {
  const manifest = 'guest-notes/package/plugin.json';
  for (const [change, says] of [
    [m => { m.version = '1.0'; }, /“version”[^]*three numbers/],
    [m => { m.tables.entry.keep.pop(); }, /tables\.entry\.keep[^]*how many days/],
    [m => { m.tables.entry.personal = ['more']; }, /tables\.entry\.personal[^]*visitor wrote/],
    [m => { m.operations.browse.by = 'handle'; }, /operations\.browse\.by[^]*by read/],
    [m => { m.rights.export = 'Export'; }, /“rights”/],
    [m => { m.needs = [{ id: 'other', publisher: 'sample', version: '1.0.0' }]; }, /planProject/],
    [m => { m.script = 'run.js'; }, /doesn’t know is refused/],
    [m => { m.guides[1] = 'guides/none.md'; }, /two different Markdown/],
  ]) edited(manifest, change, () => no(says, 'check', 'guest-notes'));
  edited(manifest, '{"id":', () => no(/plugin\.json/, 'check', 'guest-notes'));
  edited('guest-notes/package/admin.json', '{"version": 1}', () => no(/one line[^]*"read":"browse","actions":\["mark"\]/, 'check', 'guest-notes'));
});

test('a page that shows private words, reaches a private operation or brings its own markup is refused', () => {
  for (const [change, says] of [
    [p => { p.pages[0].blocks[1].columns[0].field = 'message'; }, /stays private/],
    [p => { p.pages[0].html = '<b>'; }, /no HTML/],
    [p => { p.pages[0].id = 'forms.entries'; }, /starts with “guest-notes\.”/],
    [p => { p.pages[0].read = 'submit'; }, /lists this table/],
    [p => { p.pages[0].blocks[1].size = 31; }, /1 to 30/],
    [p => { p.pages.push(p.pages[0]); }, /another page has this ID/],
    [p => { p.exports.push('submit'); }, /can’t be exported/],
    [p => { p.table = 'other'; }, /isn’t in plugin\.json/],
    [p => { p.pin = {}; }, /exactly three parts/],
  ]) edited('guest-notes/pages.json', change, () => no(says, 'check', 'guest-notes'));
  for (const [change, says] of [
    [v => { v.pages[0].move = { operation: 'mark', right: 'handle' }; }, /doesn’t export “mark”/],
    [v => { v.pages[0].id = 'guest-notes.entries'; }, /starts with “site\.guest-notes\.”/],
    [v => { v.plugin = 'forms'; }, /this plugin’s ID/],
  ]) edited('guest-notes/site-view.json', change, () => no(says, 'check', 'guest-notes'));
});

test('files that have no fixed bytes or a hidden name are refused, and nothing in the package runs', () => {
  symlinkSync('/etc/hostname', at('guest-notes/package/link.md'));
  no(/no links/, 'check', 'guest-notes');
  rmSync(at('guest-notes/package/link.md'));
  writeFileSync(at('guest-notes/package/.DS_Store'), '');
  no(/with this name/, 'check', 'guest-notes');
  rmSync(at('guest-notes/package/.DS_Store'));
  writeFileSync(at('guest-notes/package/run.mjs'), 'import { writeFileSync } from "node:fs"; writeFileSync("ran", "");');
  for (const command of ['check', 'preview']) ok(command, 'guest-notes');
  assert.equal(existsSync(at('ran')), false);
  rmSync(at('guest-notes/package/run.mjs'));
});

test('the preview holds the pages as data and replaces only its own file', () => {
  edited('guest-notes/package/plugin.json', m => { m.name = '</script><script>alert(1)</script>'; }, () => {
    ok('preview', 'guest-notes');
    const html = readFileSync(at('guest-notes/preview.html'), 'utf8');
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /default-src 'none'/);
  });
  ok('preview', 'guest-notes');
  writeFileSync(at('guest-notes/preview.html'), 'mine');
  no(/Another file/, 'preview', 'guest-notes');
  assert.equal(readFileSync(at('guest-notes/preview.html'), 'utf8'), 'mine');
  rmSync(at('guest-notes/preview.html'));
});

test('a link in someone’s folder never leads a write out of it', () => {
  cpSync(at('guest-notes'), at('planted'), { recursive: true });
  const outside = at('outside.txt'), away = at('away');
  writeFileSync(outside, 'mine'); mkdirSync(away);
  symlinkSync(outside, at('planted/preview.html.new'));
  ok('preview', 'planted');
  assert.equal(lstatSync(at('planted/preview.html')).isFile(), true);
  rmSync(at('planted/preview.html')); symlinkSync(outside, at('planted/preview.html'));
  no(/Another file/, 'preview', 'planted');
  symlinkSync(away, at('planted/kept'));
  no(/no link/, 'keep', 'planted');
  assert.equal(readFileSync(outside, 'utf8'), 'mine');
  assert.deepEqual(readdirSync(away), []);
  assert.deepEqual(readdirSync(at('planted')).filter(name => /^\.(preview|wiblet)-/.test(name)), []);
});

test('a kept version never changes, and a new one stands beside it', () => {
  cpSync(at('guest-notes'), at('kept'), { recursive: true });
  ok('keep', 'kept');
  assert.match(ok('keep', 'kept'), /already kept/);
  const files = readdirSync(at('kept/kept/1.0.0')).sort();
  assert.deepEqual(files, ['inputs.d.mts', 'inputs.mjs', 'package', 'registration.json', 'review.json', 'site-view.json', 'wiblet.plugins.json']);
  const review = JSON.parse(readFileSync(at('kept/kept/1.0.0/review.json')));
  const lock = JSON.parse(readFileSync(at('kept/kept/1.0.0/wiblet.plugins.json')));
  assert.deepEqual([review.lifecycle.initial, review.pages.state, review.mcp.tools, review.pages.grants], ['off', 'off', [], false]);
  assert.equal(lock.plugins[0].digest, review.pin.digest);
  assert.deepEqual(readFileSync(at('kept/kept/1.0.0/package/plugin.json')), readFileSync(at('kept/package/plugin.json')));

  edited('kept/package/guides/use.md', '# Changed\n', () => {
    no(/Raise “version”/, 'check', 'kept');
    no(/Raise “version”/, 'keep', 'kept');
  });
  edited('kept/pages.json', p => { p.pages[0].title = 'Letters'; }, () => no(/pages or the site view changed/, 'keep', 'kept'));
  edited('kept/package/plugin.json', m => { m.publisher = 'other'; m.version = '1.1.0'; }, () => no(/keeps its publisher/, 'keep', 'kept'));
  edited('kept/package/plugin.json', m => { m.version = '1.1.0'; }, () => ok('keep', 'kept'));
  assert.deepEqual(readdirSync(at('kept/kept')).sort(), ['1.0.0', '1.1.0']);

  edited('kept/kept/1.0.0/package/guides/use.md', '# Changed later\n', () => no(/isn’t what was kept/, 'check', 'kept'));
  ok('check', 'kept');
});

test('what it doesn’t know, it says, with how to ask', () => {
  assert.match(ok(), /wiblet-plugin new <folder>/);
  for (const args of [['install'], ['check', 'guest-notes', 'more'], ['keep', 'guest-notes', '--id', 'x'], ['check', '--force'], ['new', 'x']]) no(/wiblet-plugin help/, ...args);
  no(/no package folder/, 'check', '.');
});

test('the repository’s own packages keep the pins that were recorded for them', () => {
  for (const [name, digest] of [['forms', 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd'], ['resend', 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8']]) {
    cpSync(join(root, 'plugins', name), at('own-' + name, 'package'), { recursive: true });
    assert.equal(JSON.parse(ok('check', 'own-' + name, '--json')).pin.digest, digest);
    no(/no pages to draw/, 'preview', 'own-' + name);
  }
});
