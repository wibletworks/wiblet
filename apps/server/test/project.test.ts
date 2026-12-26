import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { origin, seen, thrown, type Trace } from '../src/checking.ts';
import { NOT_FOUND } from '../src/releases/template.ts';
import { asFiles, embedded } from '../src/embedded.ts';
import { preview } from '../src/preview.ts';
import { Broken, build, publicPages, readJson, sound, type Problem } from '../src/project.ts';
import { jpeg, png, webp } from './picture-kit.ts';
import { templateOf } from './template-kit.ts';
import { templateDesign } from '../src/releases/design.ts';

// No database, network or Git: only the project in the repository, copied and then broken in one way at a time.
const root = fileURLToPath(new URL('../../../', import.meta.url)), gallery = join(root, 'projects/gallery'), quarry = join(root, 'projects/quarry-steps');
function copy(t: TestContext, from = gallery): string {
  const at = join(mkdtempSync(join(tmpdir(), 'wiblet-project-')), 'site');
  cpSync(from, at, { recursive: true, filter: file => !file.endsWith('/dist') });
  t.after(() => rmSync(dirname(at), { recursive: true, force: true }));
  return at;
}
const change = (at: string, file: string, from: string | RegExp, to: string) => {
  const was = readFileSync(join(at, file), 'utf8'), now = was.replace(from, to);
  assert.notEqual(now, was, `nothing to change in ${file}`);
  writeFileSync(join(at, file), now);
};
/** What is wrong with it. Paths are from the project. */
async function wrong(at: string): Promise<(Problem & { line: number | undefined })[]> {
  try { await sound(at); } catch (error) { if (error instanceof Broken) return error.problems.map(p => ({ ...p, line: p.line, file: p.file.slice(at.length + 1) })); throw error; }
  return [];
}

test('the gallery is a separate project with content of its own', async () => {
  const p = await sound(gallery);
  assert.deepEqual([p.id, p.schema.fields.map(f => f.id), p.links], ['ninefold-yard', ['title', 'artist', 'opens', 'closes', 'room', 'cover', 'summary'], [{ field: 'artist', kind: 'artists' }, { field: 'cover', kind: 'asset' }]]);
  assert.ok(p.targets.filter(t => t.kind === 'asset').every(t => t.src!.startsWith('data:image/svg+xml;base64,')));
  assert.ok(p.pages.includes('/exhibitions/paper-weather') && p.pages.includes('/'));
  for (const file of ['template/site.ts', 'template/contract.ts', 'template/components/marks.ts']) assert.doesNotMatch(readFileSync(join(gallery, file), 'utf8'), /\.\.\/\.\.\/|apps\//, `${file} uses nothing of Wiblet's own`);
});

test('a project keeps the digest it was imported under until it says something new', async t => {
  const was = 'c32ef5b085316018851ceca86b0ce5024431041849567835eb75904b63cc8b73', at = copy(t);
  assert.equal((await sound(gallery)).digest, was, 'an import of the same files is recognised by this');
  change(at, 'wiblet.json', '"titleField": "title"', '"plural": "Shows", "titleField": "title"');
  const { schema, digest } = await sound(at);
  assert.equal(schema.plural, 'Shows'); assert.notEqual(digest, was);
});

test('a crop frames the picture in the same place for an editor and for visitors', async () => {
  const p = await sound(gallery), template = await templateOf(p), look = (field: string, value: string) => ({ label: value, ...(field === 'cover' ? { src: 'data:image/png;base64,x' } : {}) });
  const draw = (cover: unknown, purpose: 'preview' | 'public') => template.render({ path: '/exhibitions/one', records: { one: { ...p.fixtures['paper-weather'], cover } }, purpose, look }).html;
  for (const purpose of ['preview', 'public'] as const) {
    assert.match(draw({ asset: 'x', crop: { x: 12, y: 80, zoom: 250 } }, purpose), /<img [^>]*style="object-position:12% 80%;transform-origin:12% 80%;transform:scale\(2.5\)">/);
    assert.match(draw({ asset: 'x', alt: 'Words' }, purpose), /<img src="data:image\/png;base64,x" alt="Words"><\/div>/, 'without one the site’s own framing stands');
  }
  assert.match(draw({ asset: 'x' }, 'public'), /\.frame img\{[^}]*object-fit:cover/);
});

test('a broken import names the file, the line, what is missing and what to do', async t => {
  const at = copy(t);
  change(at, 'template/site.ts', './components/cover.ts', './components/covr.ts');
  assert.deepEqual(await wrong(at), [{ file: 'template/site.ts', line: 1, column: 23, source: "import { cover } from './components/covr.ts';",
    says: 'There is no ./components/covr.ts beside template/site.ts.', fix: `correct the import, or create ${join(at, 'template/components/covr.ts')}. The closest file there is cover.ts.` }]);
});

for (const [what, from, to, says] of [
  ['a package', "'./components/cover.ts'", "'react'", /^react isn’t a file of this project/],
  ['an address', "'./components/cover.ts'", "'https://example.test/cover.js'", /^https:\/\/example\.test\/cover\.js isn’t a file/],
  ['a Node module', "'./components/cover.ts'", "'node:fs'", /^node:fs isn’t a file/],
  ['a folder that is not there', './components/cover.ts', './parts/cover.ts', /^There is no \.\/parts\/cover\.ts/],
] as const) test(`a template cannot import ${what}`, async t => {
  const at = copy(t);
  change(at, 'template/site.ts', from, to);
  const [p] = await wrong(at);
  assert.match(p!.says, says); assert.deepEqual([p!.file, p!.line], ['template/site.ts', 1]);
});

test('nothing outside the folder is read, or shown in a message, whatever a project asks for', async t => {
  const at = copy(t), site = join(at, 'template/site.ts'), was = readFileSync(site, 'utf8'), words = 'invented-words-of-the-host', kept = join(dirname(at), 'elsewhere.json'), { digest } = await sound(gallery);
  mkdirSync(join(at, 'data'));
  /** Tried with one that can be read and one that can’t, as the message about that would have its line. */
  const each = async (what: string, run: () => Promise<Problem[]>, says?: RegExp) => { for (const text of [JSON.stringify({ words }), `{ ${words} }`]) {
    writeFileSync(kept, text); const all = await run(); assert.ok(!JSON.stringify(all).includes(words), what);
    if (says) { assert.equal(all.length, 1, what); assert.match(all[0]!.says, says, what); } else assert.deepEqual(all, [], what);
  } };
  const also = (more: string) => async () => { writeFileSync(site, `${was}\n${more}\n`); const all = await wrong(at); writeFileSync(site, was); return all; };
  // A path made of several strings.
  for (const start of ['../../', `../../../../../../../../../..${dirname(at)}/`, '../data/']) await each(start, also(`export const more = (name: string) => import(\`${start}\${name}.json\`);`), /isn’t of this project/);
  symlinkSync(kept, join(at, 'data/linked.json')); await each('a link', also('export const more = (name: string) => import(`../data/${name}.json`);'), /isn’t of this project/); unlinkSync(join(at, 'data/linked.json'));
  // Where a file says that its lines came from.
  for (const map of ['../../elsewhere.json', kept, `file://${kept}`, '/dev/zero']) await each(map, also(`export const more = 1;\n//# sourceMappingURL=${map}`));
  const inline = { version: 3, names: [], sources: ['../../elsewhere.json'], mappings: Array(was.split('\n').length + 3).fill('AAAA').join(';') };
  writeFileSync(kept, words); writeFileSync(site, `${was}\nexport const more = 1;\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(inline)).toString('base64')}\n`);
  assert.ok(!JSON.stringify(await sound(at)).includes(words)); writeFileSync(site, was);
  // What editors and package managers keep, here and in the folder above.
  writeFileSync(join(at, 'tsconfig.json'), '{ "extends": "../elsewhere.json", /* as an editor allows */ }'); await each('settings', () => wrong(at));
  writeFileSync(join(at, 'tsconfig.json'), '{ "\\u0065xtends": "../elsewhere.json" }'); await each('settings, spelled another way', () => wrong(at));
  for (const name of ['.pnp.cjs', '.pnp.js', '.pnp.data.json', 'package.json']) { symlinkSync(kept, join(at, name)); await each(name, () => wrong(at)); writeFileSync(join(dirname(at), name), `{ ${words} }`); await each(`${name} above`, () => wrong(at)); unlinkSync(join(at, name)); }
  assert.equal((await sound(at)).digest, digest);
  // The manifest, and what it names.
  change(at, 'wiblet.json', '"template/site.ts"', '"../elsewher.json"'); const [p] = await wrong(at); assert.doesNotMatch(p!.fix, /elsewhere/, 'what is beside the project isn’t listed');
  symlinkSync(dirname(at), join(at, 'aside')); change(at, 'wiblet.json', '"../elsewher.json"', '"aside/elsewher.json"'); assert.doesNotMatch((await wrong(at))[0]!.fix, /elsewhere/, 'nor through a link');
  for (const odd of ['fixtures.json/x', `${'x'.repeat(300)}.ts`, 'a\\u0000b.ts']) { change(at, 'wiblet.json', /"template": "[^"]*"/, `"template": "${odd}"`); assert.ok((await wrong(at)).length, odd); }
  unlinkSync(join(at, 'wiblet.json')); symlinkSync(kept, join(at, 'wiblet.json')); await each('the manifest is a link', () => wrong(at), /^This is a link/);
});

test('a file that stops the bundler, or a path that has it look everywhere, holds up nothing after it', async t => {
  const at = copy(t), site = join(at, 'template/site.ts'), was = readFileSync(site, 'utf8');
  writeFileSync(site, '('.repeat(1_000_000)); const [p] = await wrong(at); assert.match(p!.says, /couldn’t be put together/); assert.equal(p!.file, 'template/site.ts');
  // The bundler would go through every folder of the computer for this one, and quote what is wrong with a package.json on the way.
  writeFileSync(site, `${was}\nexport const more = (name: string) => import(\`../../../../../\${name}/none-\${name}.js\`);\n`); mkdirSync(join(dirname(at), 'near')); writeFileSync(join(dirname(at), 'near/package.json'), 'invented words');
  const started = Date.now(), [q] = await wrong(at); assert.match(q!.says, /isn’t of this project/); assert.ok(Date.now() - started < 10_000);
  writeFileSync(site, `import words from './words.txt';\n${was}\nexport { words };\n`); writeFileSync(join(at, 'template/words.txt'), 'word '.repeat(1_100_000));
  assert.match((await wrong(at))[0]!.says, /words\.txt is larger than 5 MB/);
  // A map in a file can use any name for where a line came from.
  const map = { version: 3, names: [], sources: ['../constructor'], mappings: 'AAAA;'.repeat(3) };
  writeFileSync(site, `import './odd.ts';\n${was}`); writeFileSync(join(at, 'template/odd.ts'), `throw new Error('stopped');\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}\n`);
  assert.match((await wrong(at))[0]!.says, /stopped/);
  writeFileSync(site, was); assert.equal((await sound(at)).id, 'ninefold-yard');
});

test('the picture limit also applies when the manifest names a picture as the template', async t => {
  const at = copy(t), file = join(at, 'template/entry.gif');
  change(at, 'wiblet.json', 'template/site.ts', 'template/entry.gif');
  writeFileSync(file, 'GIF89a');
  truncateSync(file, 1_000_006);
  assert.match((await wrong(at))[0]!.says, /entry\.gif is larger than 1 MB/);
});

test('a style sheet with names of its own, and a file that is asked for as words, go in as before', async t => {
  const at = copy(t), was = readFileSync(join(at, 'template/site.ts'), 'utf8');
  writeFileSync(join(at, 'template/a.module.css'), '.wide { width: 9em }'); writeFileSync(join(at, 'template/note.md'), '# Words');
  writeFileSync(join(at, 'template/site.ts'), `import own from './a.module.css';\nimport note from './note.md' with { type: 'text' };\n${was}\nexport const more = [own.wide, note];\n`);
  const { code } = await sound(at); assert.match(code, /wide: "a_wide"/); assert.match(code, /"# Words"/);
});

test('a manifest must be a regular file before opening it', { skip: process.platform === 'win32' }, t => {
  const at = copy(t), file = join(at, 'wiblet.json');
  unlinkSync(file);
  execFileSync('mkfifo', [file]);
  const run = spawnSync(process.execPath, [join(root, 'apps/server/src/wiblet.ts'), 'check', at], { encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' });
  assert.ifError(run.error);
  assert.equal(run.status, 1);
  assert.match(run.stdout + run.stderr, /manifest isn’t a regular file/);
});

test('a very long missing manifest name needs no spelling comparison', t => {
  const at = copy(t);
  change(at, 'wiblet.json', 'template/site.ts', 'template/' + 'x'.repeat(12_000));
  const result = spawnSync(process.execPath, ['apps/server/src/wiblet.ts', 'check', at], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stdout + result.stderr, /isn’t a file here/);
});

test('the end of an unfinished source is where the author left it', async t => {
  const at = copy(t);
  change(at, 'wiblet.json', 'template/site.ts', 'template/x.js');
  writeFileSync(join(at, 'template/x.js'), 'export const a = 1;\nexport const f = () => {');
  const [error] = await wrong(at);
  assert.deepEqual([error?.file, error?.line, error?.column], ['template/x.js', 2, 25]);
});

test('a source name quoted in a map still points at the actual file and line', async t => {
  const at = copy(t), entry = join(at, 'template/site.ts'), was = readFileSync(entry, 'utf8');
  mkdirSync(join(at, 'template/(group)'));
  for (const name of ['[slug].js', 'é.js', 'a#b.js', '(group)/x.js', '100%.js', '%2e%2e.js']) {
    const file = 'template/' + name, source = '  missingFunction();';
    writeFileSync(join(at, file), '// first line\n' + source);
    writeFileSync(entry, `import './${name}';\n${was}`);
    const [error] = await wrong(at);
    assert.deepEqual([error?.file, error?.line, error?.column, error?.source], [file, 2, 3, source]);
  }
});

test('plain, React and CSS inputs keep outside maps out of the trace', async t => {
  const starter = join(root, 'starter/site');
  for (const [from, file, directive] of [
    [gallery, 'template/site.ts', '//# sourceMappingURL=../../outside.map'],
    [starter, 'template/site.tsx', '//@ sourceMappingURL=../../outside.map'],
    [starter, 'template/site.css', '/*# sourceMappingURL=../../outside.map */'],
  ] as const) {
    const at = copy(t, from), source = join(at, file);
    const marker = 'synthetic-map-source.ts';
    writeFileSync(join(dirname(at), 'outside.map'), JSON.stringify({ version: 3, sources: [marker], names: [], mappings: 'AAAA' }));
    writeFileSync(source, readFileSync(source, 'utf8') + '\n' + directive + '\n');
    const project = await sound(at);
    assert.ok(!JSON.stringify(project.trace).includes(marker));
  }
});

test('a file that is asked for as words goes in as words', async t => {
  const at = copy(t), was = readFileSync(join(at, 'template/site.ts'), 'utf8');
  writeFileSync(join(at, 'template/note.md'), '# Words'); writeFileSync(join(at, 'template/site.ts'), `import note from './note.md' with { type: 'text' };\n${was}\nexport const more = [note];\n`);
  assert.match((await sound(at)).code, /"# Words"/);
  writeFileSync(join(at, 'template/big.css'), ' '.repeat(5_000_001)); writeFileSync(join(at, 'template/site.ts'), `import big from './big.css';\n${was}\nexport const more = [big];\n`);
  assert.match((await wrong(at))[0]!.says, /big\.css is larger than 5 MB/);
});

test('an inline map cannot rename a project error or replace its line', async t => {
  const at = copy(t), file = 'template/components/dates.ts', path = join(at, file);
  change(at, file, 'return `<p', 'retrun `<p');
  const text = readFileSync(path, 'utf8');
  const map = { version: 3, names: [], sources: ['../../invented-source.ts'], mappings: text.split('\n').map(() => 'AAAA').join(';') };
  writeFileSync(path, text + '\n//# sourceMappingURL=data:application/json;base64,' + Buffer.from(JSON.stringify(map)).toString('base64') + '\n');
  const [problem] = await wrong(at);
  assert.deepEqual([problem?.file, problem?.line, problem?.source], [file, 13, text.split('\n')[12]]);
  assert.match(problem!.says, /retrun is not defined/);
});

test('only recorded source names can supply a diagnostic location', () => {
  const at = 'site', entry = 'template/site.ts', stack = 'site:0:1:1';
  for (const name of ['../invented.ts', 'constructor', 'toString']) {
    const trace: Trace = { sources: {}, map: { file: 'site.js', version: 3, sources: [name], sourcesContent: [null], names: [], mappings: 'AAAA', sourceRoot: '' } };
    assert.equal(origin({ at, trace }, stack), undefined);
    assert.equal(thrown({ at, entry, trace }, 'Stopped', { message: 'example', stack }).file, join(at, entry));
  }
});

test('the worker preserves a quoted map marker as ordinary text', async t => {
  const at = copy(t);
  change(at, 'template/site.ts', /^/, 'export const marker = "# sourceMappingURL=example.map";\n');
  const project = await sound(at);
  assert.match(project.code, /# sourceMappingURL=example.map/);
});

test('a linked parent never supplies a spelling for a missing import or manifest file', async t => {
  const at = copy(t), outside = join(dirname(at), 'private'), child = join(outside, 'child');
  mkdirSync(child, { recursive: true });
  writeFileSync(join(child, 'fixture-secret-code.ts'), 'export const example = 1;');
  symlinkSync(outside, join(at, 'linked'), 'dir');
  const missing = 'linked/child/fixture-secret-cod.ts';
  change(at, 'template/site.ts', './components/cover.ts', '../' + missing);
  const imported = await wrong(at);
  assert.match(imported[0]!.says, /outside this project/);
  assert.doesNotMatch(JSON.stringify(imported), /fixture-secret-code/);
  const target = join(child, 'fixture-secret-cod.ts');
  const states = [() => writeFileSync(target, 'export const example = 2;'), () => mkdirSync(target), () => symlinkSync(join(child, 'fixture-secret-code.ts'), target)];
  for (const make of states) {
    make(); assert.deepEqual(await wrong(at), imported); rmSync(target, { recursive: true });
  }
  change(at, 'wiblet.json', 'template/site.ts', missing);
  for (const name of [missing, '../private/child/fixture-secret-cod.ts']) {
    if (name !== missing) change(at, 'wiblet.json', missing, name);
    const manifest = await wrong(at);
    assert.match(manifest[0]!.says, /The template names a file outside this project/);
    assert.doesNotMatch(JSON.stringify(manifest), /fixture-secret-code/);
    for (const make of states) {
      make(); assert.deepEqual(await wrong(at), manifest); rmSync(target, { recursive: true });
    }
  }
});

test('a linked content manifest gives no line from the target', t => {
  const at = copy(t), file = join(dirname(at), 'private.json');
  writeFileSync(file, '{ synthetic-private-line }');
  symlinkSync(file, join(at, 'content.json'));
  assert.throws(() => readJson(at, at, 'content.json'), error =>
    error instanceof Broken && /This is a link/.test(error.message) && !error.message.includes('synthetic-private-line'));
});

test('a project cannot reach outside its folder, by path or by link', async t => {
  const at = copy(t), outside = join(dirname(at), 'secret.ts');
  writeFileSync(outside, 'export const cover = () => "";');
  change(at, 'template/site.ts', './components/cover.ts', '../../secret.ts');
  assert.match((await wrong(at))[0]!.says, /outside this project/);
  change(at, 'template/site.ts', '../../secret.ts', './components/cover.ts');
  unlinkSync(join(at, 'template/components/cover.ts')); symlinkSync(outside, join(at, 'template/components/cover.ts'));
  const [linked] = await wrong(at);
  assert.deepEqual([linked!.says, linked!.fix], ['./components/cover.ts is a link.', 'put the file itself there. A link isn’t followed, because an import would leave what it points to behind.']);
  symlinkSync(outside, join(at, 'pictures/linked.svg')); change(at, 'wiblet.json', '"pictures/kite-field.svg"', '"pictures/linked.svg"');
  assert.match((await wrong(at))[0]!.says, /names pictures\/linked\.svg, which is a link/);
  const other = copy(t);
  change(other, 'wiblet.json', '"pictures/kite-field.svg"', '"../../../etc/hostname"');
  assert.match((await wrong(other))[0]!.says, /isn’t a file here|outside this project/);
});

for (const [what, file, from, to, line, says] of [
  ['a comma left out', 'wiblet.json', '"type": "date" },', '"type": "date" }', 14, /isn’t valid JSON/],
  ['another format', 'wiblet.json', '"format": 1', '"format": 2', 2, /reads format 1, not 2/],
  ['a misspelt key', 'wiblet.json', '"display"', '"dispaly"', 11, /can’t have “dispaly”/],
  ['a field without a known type', 'wiblet.json', '"type": "image"', '"type": "picture"', 16, /cover has no type/],
  ['a repeated field', 'wiblet.json', '"id": "room"', '"id": "title"', 15, /Two fields have the ID title/],
  ['a choice from nothing', 'wiblet.json', '"records": "artists"', '"records": "makers"', 12, /which records it chooses from/],
  ['a missing picture', 'wiblet.json', 'pictures/kite-field.svg', 'pictures/kite-feild.svg', 28, /isn’t a file here/],
  ['a plural that is no word', 'wiblet.json', '"titleField": "title"', '"titleField": "title", "plural": " "', 9, /"plural" isn’t one line of text/],
  ['a title field that is not one', 'wiblet.json', '"titleField": "title"', '"titleField": "opens"', 9, /doesn’t name a text field/],
  ['a link to nothing', 'fixtures.json', '"iris-calloway"', '"iris-galloway"', 4, /isn’t among this project’s artists/],
  ['an impossible crop', 'fixtures.json', '"zoom": 180', '"zoom": 18.5', 8, /cover of paper-weather isn’t an image value/],
  ['a day that never was', 'fixtures.json', '2027-05-16', '2027-02-30', 6, /closes of paper-weather isn’t a date/],
  ['a field the schema does not have', 'fixtures.json', '"room": "Upper loft"', '"roof": "Upper loft"', 7, /field the schema doesn’t: roof/],
  ['a slip in the template', 'template/components/dates.ts', 'return `<p', 'retrun `<p', 13, /retrun is not defined/],
  ['a field taken for granted', 'template/components/dates.ts', 'return `<p', 'String((body.opens as string).slice(1)); return `<p', 13, /while it is empty: Cannot read properties of null/],
  ['unfinished code', 'template/components/dates.ts', '} until', ' until', 13, /./],
] as const) test(`check explains ${what}`, async t => {
  const at = copy(t);
  change(at, file, from, to);
  const [p] = await wrong(at);
  assert.match(p!.says, says); assert.deepEqual([p!.file, p!.line], [file, line]); assert.ok(p!.fix && p!.source);
});

for (const [what, file, from, to, says] of [
  ['marks in the public page', 'template/components/marks.ts', "preview ? ` data-wb-occurrence", "true ? ` data-wb-occurrence", /editing marks in what visitors get/],
  ['occurrence IDs in the public page', 'template/components/marks.ts', "}\"` : '';", "}\"` : ` id=\"${text(`${slot}:${id}`)}\"`;", /tells visitors the ID of an editable part/],
  ['two different pages', 'template/site.ts', 'one kettle.', "one kettle.${request.purpose === 'public' ? ' Closed today.' : ''}", /isn’t the same page for an editor/],
  ['a script', 'template/components/page.ts', '<footer>', '<script>1</script><footer>', /has a script/],
  ['a link to no page', 'template/components/page.ts', "'/exhibitions', 'Exhibitions'", "'/shows', 'Exhibitions'", /links to \/shows/],
  ['a part that leads nowhere', 'template/site.ts', "'room', id, 'room'", "'room', id, 'roof'", /leads to no field/],
  ['an unlisted part', 'template/components/marks.ts', 'occurrences.push(', "if (slot !== 'room') occurrences.push(", /marks other parts than it lists/],
] as const) test(`check refuses ${what}`, async t => {
  const at = copy(t);
  change(at, file, from, to);
  assert.ok((await wrong(at)).some(p => says.test(p.says)), String(says));
});

for (const [what, file, from, to, says] of [
  ['picture', 'template/components/page.ts', '<footer>', '<img alt="" src="data:image/avif;base64,AAAA"><footer>', /^\S+ has a picture written into it that can’t be published.*The same is wrong on 5 more/],
  ['picture in a style', 'template/components/page.ts', 'main{', 'main{background:url("data:image/avif;base64,AAAA");', /has a picture written into it/],
  ['font', 'template/components/page.ts', 'const style = `', 'const style = `@font-face{font-family:Own;src:url(data:font/woff2;base64,AAAA)}', /has a font written into it/],
  ['picture only on the page for an address there isn’t', 'template/site.ts', 'Page not found</h1>', 'Page not found</h1><img alt="" src="data:image/avif;base64,AAAA">', /^\/not-found has a picture written into it/],
  ['picture in place of one an entry doesn’t have, only in a list', 'template/site.ts', "${shown.map(([id, body]) => `<li><a href=\"${pathOf(id)}\">${cover(m, request, 'card-cover', id, body)}",
    "${shown.filter(([, body]) => body.opens).map(([id, body]) => `<li><a href=\"${pathOf(id)}\">${cover(m, request, 'card-cover', id, body) || '<img alt=\"\" src=\"data:image/avif;base64,AAAA\">'}", /has a picture written into it/],
  ['picture in place of one an entry doesn’t have', 'template/components/cover.ts', "</div>` : '';\n  const found", "</div>` : '<img alt=\"\" src=\"data:image/avif;base64,AAAA\">';\n  const found", /has a picture written into it/],
] as const) test(`check refuses a ${what} that an editor would see and visitors wouldn’t`, async t => {
  const at = copy(t);
  change(at, file, from, to);
  // The one fixture without a picture, so that nothing but `check` itself tries an entry like that.
  if (what.includes('in place of')) { const all = join(at, 'fixtures.json'); writeFileSync(all, JSON.stringify(Object.fromEntries(Object.entries<any>(JSON.parse(readFileSync(all, 'utf8'))).filter(([, body]) => body.cover?.asset)))); }
  const problems = await wrong(at);
  assert.ok(problems.length && problems.every(p => says.test(p.says) && /keep it as a file in the project.* import it in the template/.test(p.fix)), JSON.stringify(problems));
});

test('a list of pages that isn’t one is said once, however often it is asked for', async t => {
  const at = copy(t);
  change(at, 'template/site.ts', "path: '/exhibitions'", "path: '/exhibi tions'");
  assert.equal((await wrong(at)).filter(p => p.says.startsWith('pages() must')).length, 1);
  for (const instead of ['null', '[null]', 'undefined', 'Object.keys(records).length ? [{ path: "/", label: "Home" }] : undefined']) { const odd = copy(t); change(odd, 'template/site.ts', 'export const pages = (records: Records): Page[] => [', `export const pages = (records: Records): any => ${instead};\nexport const unused = (records: Records): Page[] => [`); assert.deepEqual((await wrong(odd)).map(p => p.says.split(',')[0]).filter(s => s!.startsWith('pages()')), [instead.startsWith('Object') ? 'pages() must give a list of { path' : 'pages() must give at least one { path'], instead); }
});

test('what a page writes into itself is found where a browser would load it, and nowhere else', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=', svg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  for (const html of [`<img src="${png}">`, `<img alt='>' SRC='${png}'>`, `<img src=${png}>`, `<img src="data&#58;image/png,x">`, `<img srcset="/a.png 1x, ${png} 2x">`, `<video poster="${png}">`, `<link rel="icon" href="${png}">`, `<svg><image xlink:href="${png}"/></svg>`,
    `<p style="background:url(${png})">`, `<p style="background:url(&quot;${png}&quot;)">`, `<svg><path fill="url(${png}#a)"/></svg>`, `<style>p{background:URL( "${svg}" )}</style>`, `<style media="print">/* x */p{background:image-set("${png}" 1x)}</style>`,
    `<p style='background:image-set("${png}" 1x)'>`, `<style>p{background:image-set(url(/a.png) type("image/png") 1x, "${png}" 2x)}</style>`, `<img srcset="/a 1x,${png} 2x">`, `<style>p{background:url("\\64 ata:image/png,x")}q{background:\\75rl(x)}</style>`, '<img src="da\nta:image/png,x">', '<img src="&#100ata:image/png,x">',
    `<!--><img src="${png}">`, `<!-- --!><img src="${png}">`, `<style><!-- p{background:url(${png})} --></style>`, `<style>p{background:url(${png})}`, `<title><!--</title><img src="${png}">`, `<svg><title/><image href="${png}"/></svg>`, `<style>.before\\:content-\\[\\'\\'\\]{color:red}p{background:url('${png}')}</style>`]) assert.deepEqual([...embedded(html)], ['picture'], html);
  assert.deepEqual([...embedded(`<style>@font-face{font-family:a;src:local("a"),url('data:font/woff2,x')}p{background:url(${png})}</style>`)].sort(), ['font', 'picture']);
  for (const html of ['<link rel="icon" href="data:,">', '<link rel="icon" href="data:;base64,=">', `<a href="${png}">x</a>`, `<p title="${png}">url(${png})</p>`, `<!-- <img src="${png}"> -->`, '<img src="/media/a.png">', `<style>/* url(${png}) */</style>`, '<p>data: one, two</p>', '<p constructor>x</p>',
    `<img src="/a.png" alt="url(${png})">`, `<meta name="description" content="url(${png})">`, `<title><img src="${png}"></title>`, `<textarea><img src="${png}"></textarea>`, `<style>p::after{content:"url(${png})"}q{content:"${png}"}</style>`,
    // The editor and the preview don't load these either.
    '<link rel="stylesheet" href="data:text/css,p{}">', '<style>@import url("data:text/css,p{}");</style>', '<audio src="data:audio/wav,x"></audio>']) assert.deepEqual([...embedded(html)], [], html);
});

test('what a page writes into itself becomes files, wherever a browser would load it, and words stay words', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=', svg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", woff = `data:application/x-font-woff;charset=utf-8;base64,${Buffer.from('wOFF and the rest').toString('base64')}`;
  const at = (bytes: string | Buffer, end: string) => `/media/${createHash('sha256').update(bytes).digest('hex')}.${end}`, P = at(Buffer.from('iVBORw0KGgo=', 'base64'), 'png'), S = at("<svg xmlns='http://www.w3.org/2000/svg'/>", 'svg'), F = at('wOFF and the rest', 'woff');
  for (const [html, whole, ...types] of [[`<img src="${png}"><img src="${png}">`, `<img src="${P}"><img src="${P}">`, 'image/png'], [`<img srcset="${png}, ${png} 2x">`, `<img srcset="${P}, ${P} 2x">`, 'image/png'], [`<link rel="icon" href="${png}">`, `<link rel="icon" href="${P}">`, 'image/png'],
    [`<style>@font-face{font-family:a;src:url(${woff})}p{background:url( "${svg}" )}</style>`, `<style>@font-face{font-family:a;src:url(${F})}p{background:url( "${S}" )}</style>`, 'font/woff', 'image/svg+xml'], [`<svg><path fill="url(${png}#a)"/></svg>`, `<svg><path fill="url(${P}#a)"/></svg>`, 'image/png'],
    // One address that begins with another.
    ['<img src="data:image/svg+xml,a"><img src="data:image/svg+xml,ab">', `<img src="${at('a', 'svg')}"><img src="${at('ab', 'svg')}">`, 'image/svg+xml', 'image/svg+xml']] as const) {
    const made = asFiles(html); assert.equal(made.html, whole); assert.deepEqual(made.files.map(f => f.type).sort(), [...types].sort()); assert.deepEqual([...embedded(made.html)], []);
  }
  for (const html of [`<p>url(${png})</p>`, '<link rel="icon" href="data:,">', '<img src="/media/a.png">']) assert.deepEqual(asFiles(html), { html, files: [] }, html);
  // Beside one that is shown, the same letters as words, as a link or in a comment stay what they are.
  for (const around of [`<p title="${png}">${png}</p>`, `<a href="${png}">x</a>`, `<!-- ${png} -->`, `<video src="${png}00"></video>`]) assert.equal(asFiles(`${around}<img src="${png}">${around}`).html, `${around}<img src="${P}">${around}`);
  // Entities, comments and escapes before it don't move the place.
  assert.equal(asFiles(`<p title="&amp;&#38;" style="content:'&quot;';/* & */background:url(&quot;${png}&quot;) &amp;">&amp;</p>`).html, `<p title="&amp;&#38;" style="content:'&quot;';/* & */background:url(&quot;${P}&quot;) &amp;">&amp;</p>`);
  assert.equal(asFiles(`<style>/* a */.\\31 a{color:red}/* b */p{background:url(${png})}/* ${png} */</style>`).html, `<style>/* a */.\\31 a{color:red}/* b */p{background:url(${P})}/* ${png} */</style>`);
  // An address is read as a browser reads it, so one that a template escaped is the same. All of it is replaced.
  for (const as of [png.replace(':', '&#58;').replace('/', '&#x2F;').replaceAll('=', '&#61;'), png.replace('data', 'd&#97;ta')]) assert.equal(asFiles(`<b title="&lt;">&lt;</b><img alt="&quot;" src="${as}"><i>&gt;</i>`).html, `<b title="&lt;">&lt;</b><img alt="&quot;" src="${P}"><i>&gt;</i>`);
  assert.equal(asFiles(`<style>p{background:url("\\64 ${png.slice(1)}")}</style>`).html, `<style>p{background:url("${P}")}</style>`); assert.equal(asFiles(`<img src="&newline; ${png}&newline;">`).html, `<img src="&newline; ${P}&newline;">`);
  // What looks like a comment in a string isn’t one.
  assert.equal(asFiles(`<style>p{content:"/*"}q{background:url(${png})}</style>`).html, `<style>p{content:"/*"}q{background:url(${P})}</style>`); assert.equal(asFiles('<style>q{background:url("data:image/svg+xml,a/*b*/c")}</style>').html, `<style>q{background:url("${at('a/*b*/c', 'svg')}")}</style>`);
  // A quote behind a backslash, in the name of a class, begins no string.
  assert.equal(asFiles(`<style>.don\\'t{color:red}/* it's */p{background:url("${png}")}q{content:'x'}</style>`).html, `<style>.don\\'t{color:red}/* it's */p{background:url("${P}")}q{content:'x'}</style>`);
  // A font that is asked for ahead of the style sheet, or after it.
  const [ahead, face] = [`<link rel="preload" as="font" href="${woff}" crossorigin>`, `<style>@font-face{font-family:a;src:url(${woff})}</style>`];
  for (const both of [ahead + face, face + ahead]) assert.equal(asFiles(both).html, both.replaceAll(woff, F));
  // One that can’t go out, beside one it begins with.
  assert.deepEqual([...embedded(asFiles('<img src="data:image/svg+xml,a"><img src="data:image/svg+xml,a%">').html)], ['picture']);
  // None of these can be a file of a site, so they stay to be found.
  for (const [html, what] of [['<img src="data:image/avif;base64,AAAA">', 'picture'], ['<img src="data:text/html,x">', 'picture'], ['<img src="data:image/svg+xml,%">', 'picture'], [`<img src="data:image/png;base64,${'A'.repeat(1_400_000)}">`, 'picture'], ['<img src="data:constructor,x">', 'picture'],
    [`<style>p{background:url("data:image/svg+xml,<svg xmlns=\\"x\\"/>")}</style>`, 'picture'], ['<style>p{background:url("data:image/svg+xml,<svg xmlns=\\27 x\\27 />")}</style>', 'picture'], ['<img src="data:image/svg+xml,<svg>&nbsp;</svg>">', 'picture'], ['<style>p{background:url(data:image/svg+xml,rgb\\(1\\)%22/%3E)}</style>', 'picture'],
    ['<style>@font-face{src:url(data:font/woff2;base64,AAAA)}</style>', 'font'], [`<style>@font-face{src:url(${png})}</style>`, 'font'], [`<img src="${woff}">`, 'picture']] as const) { const made = asFiles(html); assert.deepEqual([made.files, made.html === html, [...embedded(made.html)]], [[], true, [what]], html.slice(0, 80)); }
});

test('a page with thousands of escapes, entities and addresses is read in one go', () => {
  const many = (n: number, what: string) => what.repeat(n), begun = performance.now();
  for (const html of [`<style>${many(40_000, '.\\31 a{background:url(/a.png)}')}</style>`, `<style>${many(40_000, ".a\\'b{color:red}")}</style>`, `<img srcset="${many(40_000, '/a?b=1&amp;c=2 1x, ')}">`, `<p style="${many(20_000, 'background:url(&quot;/a.png&quot;);')}">`]) assert.deepEqual(asFiles(html), { html, files: [] });
  assert.ok(performance.now() - begun < 2_000, `${Math.round(performance.now() - begun)} ms`);
});

test('a template brings its own font and picture as files, and hears what is wrong with one', async t => {
  const p = await sound(quarry), html = (await publicPages(p))[0]!.html, { files } = asFiles(html);
  assert.deepEqual(files.map(f => f.type).sort(), ['font/woff', 'image/svg+xml']); assert.ok(files.some(f => f.bytes.equals(readFileSync(join(quarry, 'brand/letters.woff')))), 'its own bytes');
  const at = join(mkdtempSync(join(tmpdir(), 'wiblet-brand-')), 'site'); t.after(() => rmSync(dirname(at), { recursive: true })); cpSync(quarry, at, { recursive: true });
  const says = async () => { const [first] = await wrong(at); return [first!.file.split('/').slice(-2).join('/'), first!.line, first!.says]; };
  writeFileSync(join(at, 'brand/letters.woff'), 'no font'); assert.deepEqual(await says(), ['template/site.ts', 3, '../brand/letters.woff isn’t the kind of file its name says.']);
  writeFileSync(join(at, 'brand/letters.woff'), Buffer.concat([Buffer.from('wOFF'), Buffer.alloc(1_000_000)])); assert.deepEqual(await says(), ['template/site.ts', 3, '../brand/letters.woff is larger than 1 MB.']);
  writeFileSync(join(at, 'brand/letters.woff'), readFileSync(join(quarry, 'brand/letters.woff')));
  for (const odd of ['', '<!doctype html><p>Not found</p>']) { writeFileSync(join(at, 'brand/mark.svg'), odd); assert.deepEqual(await says(), ['template/site.ts', 4, '../brand/mark.svg isn’t the kind of file its name says.']); }
  rmSync(join(at, 'brand/letters.woff')); assert.match(String((await says())[2]), /^There is no \.\.\/brand\/letters\.woff beside/);
});

test('a template can import a raster of 50 million pixels but no larger, even when the file is small', async t => {
  const fullPng = (w: number, h: number) => png(w, h, { grey: 0, includeRows: true });
  for (const [end, make] of [['png', fullPng], ['jpg', jpeg], ['webp', (w: number, h: number) => webp('VP8X', w, h)]] as const) {
    const at = copy(t, quarry), name = `brand/mark.${end}`;
    change(at, 'template/site.ts', 'brand/mark.svg', name);
    writeFileSync(join(at, name), make(10_000, 5_000));
    assert.deepEqual(await wrong(at), [], end);
    const large = make(10_000, 6_000);
    assert.ok(large.length < 1_000_000);
    writeFileSync(join(at, name), large);
    assert.deepEqual((await wrong(at)).map(p => [p.file, p.line, p.says]),
      [['template/site.ts', 4, `../${name} isn’t the kind of file its name says.`]], end);
  }
});

test('a linked parent folder keeps import errors relative to the project as opened', async t => {
  const at = copy(t), parent = join(dirname(at), 'alias');
  symlinkSync(dirname(at), parent, 'dir');
  const opened = join(parent, 'site');
  change(at, 'template/site.ts', './components/cover.ts', './components/covr.ts');
  const [error] = await wrong(opened);
  assert.equal(error!.file, 'template/site.ts');
  assert.equal(error!.says, 'There is no ./components/covr.ts beside template/site.ts.');
  assert.ok(error!.fix.includes(join(opened, 'template/components/covr.ts')));
});

test('a style sheet comes into a template as words, and one that nothing prints is refused', async t => {
  const at = copy(t); writeFileSync(join(at, 'template/look.css'), 'h1{color:teal}\n'); change(at, 'template/components/page.ts', "import { text }", "import '../look.css';\nimport { text }");
  const [lost] = await wrong(at); assert.deepEqual([lost!.file, lost!.line, lost!.says], ['template/components/page.ts', 1, '../look.css is imported, and nothing prints it.']); assert.match(lost!.fix, /import style from '\.\.\/look\.css'/);
  change(at, 'template/components/page.ts', "import '../look.css';", "import look from '../look.css';"); change(at, 'template/components/page.ts', '</head>', '<style>${look}</style></head>'); assert.match((await publicPages(await sound(at)))[0]!.html, /<style>h1\{color:teal\}\n<\/style>/);
  const code = join(at, 'template/components/page.ts'), sound_ = readFileSync(code, 'utf8');
  for (const never of ["const a = 1; import '../look.css';", "import {} from '../look.css';", "export * from '../look.css';"]) { writeFileSync(code, `${sound_.replace("import look from '../look.css';", never).replace('${look}', '')}`); assert.deepEqual((await wrong(at)).map(p => [p.line, p.says]), [[1, '../look.css is imported, and nothing prints it.']], never); }
  writeFileSync(code, sound_); writeFileSync(join(at, 'template/look.css'), 'p::before{content:"@import url(x)"}'); assert.deepEqual(await wrong(at), []);
  writeFileSync(join(at, 'template/look.css'), 'h1{color:teal}\n@import "other.css";'); const [more] = await wrong(at); assert.deepEqual([more!.file, more!.line, more!.says], ['template/look.css', 2, 'Styles can’t bring another file.']);
});

test('a fault in a record is told at that record, whatever its name', async t => {
  const at = copy(t), fixtures = JSON.parse(readFileSync(join(at, 'fixtures.json'), 'utf8')), [first] = Object.keys(fixtures);
  writeFileSync(join(at, 'fixtures.json'), JSON.stringify({ ...fixtures, title: { ...fixtures[first!], zoom: 1, room: 5 } }, null, 2)); const lines = readFileSync(join(at, 'fixtures.json'), 'utf8').split('\n'), last = (key: string) => lines.findLastIndex(l => l.startsWith(`    "${key}":`)) + 1;
  assert.deepEqual((await wrong(at)).map(p => p.line), [last('zoom'), last('room')]);
});

test('a picture that isn’t one, and words on two lines where a field has one, are refused at their line', async t => {
  const at = copy(t), manifest = JSON.parse(readFileSync(join(at, 'wiblet.json'), 'utf8')), text = () => readFileSync(join(at, 'fixtures.json'), 'utf8');
  const fixtures = JSON.parse(text()), [first, second] = Object.keys(fixtures), title = manifest.schema.titleField;
  writeFileSync(join(at, 'fixtures.json'), JSON.stringify({ ...fixtures, [second!]: { ...fixtures[second!], extra: 1, [title]: 'One\nTwo' }, [first!]: { ...fixtures[first!], aside: fixtures[first!][title] } }, null, 2)); const lines = text().split('\n');
  const found = await wrong(at), on = (key: string, of: string) => { const from = lines.findIndex(l => l.includes(`"${of}": {`)); return lines.findIndex((l, n) => n > from && l.includes(`"${key}":`)) + 1; };
  assert.deepEqual(found.map(p => [p.line, p.says]).sort(), [[on('aside', first!), `${first} has a field the schema doesn’t: aside.`], [on('extra', second!), `${second} has a field the schema doesn’t: extra.`], [on(title, second!), `The ${title} of ${second} has more than one line, and its field has one.`]].sort());
  writeFileSync(join(at, 'fixtures.json'), JSON.stringify(fixtures)); const [picture] = manifest.pictures; writeFileSync(join(at, 'fake.png'), 'words'); writeFileSync(join(at, 'wiblet.json'), JSON.stringify({ ...manifest, pictures: [{ ...picture, file: 'fake.png' }, ...manifest.pictures.slice(1)] }, null, 2));
  assert.deepEqual((await wrong(at)).map(p => p.says), [`The picture ${picture.id} isn’t a picture, or it is damaged or cut off.`]);
  // Whatever a browser would show goes on, whichever way it was saved.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path d="M0 0h3v2z"/></svg>', big = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); big.writeUInt32BE(10_000, 16); big.writeUInt32BE(6_000, 20);
  writeFileSync(join(at, 'fake.png'), big); assert.deepEqual(await wrong(at), []);
  for (const bad of [svg, big.subarray(0, -12)]) { writeFileSync(join(at, 'fake.png'), bad); assert.equal((await wrong(at)).length, 1); }
  change(at, 'wiblet.json', 'fake.png', 'fake.svg');
  for (const good of [`<!-- ${'words '.repeat(1000)} -->${svg}`, svg.replace('<svg xmlns', '<x:svg xmlns:x').replace('</svg>', '</x:svg>'), Buffer.from(`\ufeff${svg}`, 'utf16le')]) { writeFileSync(join(at, 'fake.svg'), good); assert.deepEqual(await wrong(at), []); }
  for (const bad of [big, svg.slice(0, 40), '<svg><path/>', svg.slice(0, -6), svg.replace('<path', '<g><path'), `<root>${svg}</root>`]) {
    writeFileSync(join(at, 'fake.svg'), bad); assert.equal((await wrong(at)).length, 1);
  }
});

test('the letters of the example are what its own program draws', async () => assert.ok((await import(new URL('../../../projects/quarry-steps/brand/letters.mjs', import.meta.url).href) as { letters(): Buffer }).letters().equals(readFileSync(join(quarry, 'brand/letters.woff')))));

test('a project can be ready for a field its site doesn’t have, and is tried with and without it', async () => {
  const p = await sound(quarry), template = await templateOf(p), at = '/exhibitions/slow-granite';
  assert.deepEqual([p.schema.plural, p.schema.ready, p.schema.fields.some(f => f.id === 'artist'), p.targets.every(t => t.kind === 'asset')],
    ['Exhibitions', [{ id: 'artist', label: 'Artist', type: 'choice', sample: 'Iris Calloway' }], false, true]);
  const draw = (body: object, purpose: 'preview' | 'public') => template.render({ path: at, records: { 'slow-granite': { ...p.fixtures['slow-granite'], ...body } }, purpose, look: () => ({ label: 'Oona <Blyth>' }), site: { pages: {}, menus: {}, details: {}, design: {} }, page: null });
  for (const purpose of ['preview', 'public'] as const) assert.doesNotMatch(draw({}, purpose).html, /artist|class="by"/i, 'nothing to see, or to fill in, before the site has the field');
  assert.match(draw({ artist: 'x' }, 'public').html, /<p class="by">Oona &#60;Blyth&#62;<\/p>/);
  assert.match(draw({ artist: null }, 'preview').html, /No artist yet/); assert.doesNotMatch(draw({ artist: null }, 'public').html, /class="by"/);
  assert.deepEqual(draw({ artist: null }, 'preview').occurrences.filter(o => o.fieldIds.includes('artist')).map(o => o.id), ['artist:slow-granite']);
});

const READY = '{ "id": "artist", "label": "Artist", "type": "choice", "sample": "Iris Calloway" }';
for (const [what, file, from, to, says, fix] of [
  ['that stops once the site has the field', 'template/exhibitions.ts', "'No artist yet', named('artist')", "'No artist yet', () => { throw new Error('no artist'); }", /could not be drawn for an editor on a site with artist: no artist/, /correct this line/],
  ['that no page shows', 'template/exhibitions.ts', "Object.hasOwn(body, 'artist') ?", "Object.hasOwn(body, 'nobody') ?", /^No page shows artist/, /take it out of "ready"/],
  ['that is marked on a site without it', 'template/exhibitions.ts', "Object.hasOwn(body, 'artist') ?", "'artist' ?", /leads to no field in the schema/, /only when the record has it/],
  ['that draws two different pages', 'template/exhibitions.ts', "named('artist'), ' class", "v => preview ? 'Someone' : named('artist')(v), ' class", /isn’t the same page for an editor and for visitors\. That is on a site with artist\./, /same way/],
  ['listed twice', 'wiblet.json', READY, `${READY}, ${READY}`, /^artist is a field already, or is in "ready" twice/, /ID of its own/],
  ['the project brings already', 'wiblet.json', READY, READY.replace('"artist"', '"summary"'), /^summary is a field already/, /don’t list it as ready too/],
  ['with the ID of the collection', 'wiblet.json', READY, READY.replace('"artist"', '"exhibition"'), /can’t have the ID exhibition/, /used once on a site/],
  ['with the ID pictures have', 'wiblet.json', READY, READY.replace('"artist"', '"asset"'), /can’t have the ID asset/, /used once on a site/],
  ['with the ID of a list', 'wiblet.json', '"pictures": [', '"records": { "artist": [] }, "pictures": [', /can’t have the ID artist/, /used once on a site/],
  ['of a type no owner can add', 'wiblet.json', '"choice"', '"image"', /has no type an owner can add/, /text, long-text, date or choice/],
  ['with no sample', 'wiblet.json', ', "sample": "Iris Calloway"', '', /needs a "sample"/, /name of something it could link to/],
  ['with a sample that is no date', 'wiblet.json', '"choice"', '"date"', /needs a "sample"/, /2027-03-06/],
  ['with more than it takes', 'wiblet.json', '"sample":', '"records": "artists", "sample":', /can’t have “records”/, /takes id, label, type, sample/],
  ['that isn’t in a list', 'wiblet.json', `[\n      ${READY}\n    ]`, '{}', /"ready" must be a list/, /square brackets/],
  ['filled in by a fixture', 'fixtures.json', '"title": "Slow granite",', '"title": "Slow granite", "artist": "x",', /a field the schema doesn’t: artist/, /leave it out/],
] as const) test(`check refuses a ready field ${what}`, async t => {
  const at = copy(t, quarry);
  change(at, file, from, to);
  const problems = await wrong(at);
  assert.ok(problems.some(p => says.test(p.says) && fix.test(p.fix)), JSON.stringify(problems));
});

test('a design is ready for exactly what its project lists, and otherwise the one it always was', async t => {
  const builds = mkdtempSync(join(tmpdir(), 'wiblet-ready-'));
  t.after(() => rmSync(builds, { recursive: true, force: true }));
  const design = async (at: string) => { const p = await sound(at); return templateDesign(p.id, p.schema, p.code, builds); };
  assert.deepEqual((await design(quarry)).design.contract.fields.artist, { type: 'choice', ready: true });
  assert.ok(Object.values((await design(gallery)).design.contract.fields).every(f => !f.ready));
  assert.doesNotMatch(readFileSync(join(builds, `${(await design(gallery)).id}.mjs`), 'utf8'), /ready/, 'so a site keeps the page design its releases name');
});

test('a build is whole, repeatable, marked as a fixture and never replaces anything else', async t => {
  const at = copy(t), out = join(dirname(at), 'out');
  const first = await build(at, out), second = await build(gallery, join(dirname(at), 'again'));
  assert.equal(first.digest, second.digest, 'the same project gives the same build anywhere');
  const record = JSON.parse(readFileSync(join(out, 'wiblet-build.json'), 'utf8'));
  assert.deepEqual([record.kind, record.publishable, record.site, record.digest, Object.keys(record.files)], ['fixture', false, 'ninefold-yard', first.digest, first.files]);
  for (const file of first.files) {
    const html = readFileSync(join(out, file), 'utf8');
    assert.match(html, /Fixture build\..*can’t be published/); assert.match(html, /noindex/);
    assert.doesNotMatch(html, /data-wb-|https?:\/\/(?!www\.w3\.org)|wiblet-project|template\//);
  }
  // A project that breaks leaves the last build alone.
  change(at, 'template/site.ts', './components/cover.ts', './nowhere.ts');
  await assert.rejects(build(at, out), Broken);
  assert.equal(JSON.parse(readFileSync(join(out, 'wiblet-build.json'), 'utf8')).digest, first.digest);
  await assert.rejects(build(gallery, at), /something else in it/);
  assert.ok(existsSync(join(at, 'wiblet.json')));
});

test('the preview follows changes, keeps the last good page when one breaks it, and mends itself', async t => {
  const at = copy(t), told: string[] = [];
  const shown = await preview(at, { port: 0, tell: said => { told.push(said); } });
  t.after(() => shown.stop());
  const get = (path: string, host = new URL(shown.origin).host) => new Promise<{ status: number; text: string }>((ok, no) => {
    request(`${shown.origin}${path}`, { headers: { host }, agent: false }, r => { let text = ''; r.setEncoding('utf8').on('data', d => { text += d; }).on('end', () => ok({ status: r.statusCode!, text })); }).on('error', no).end();
  });
  const after = async (was: string) => { for (let i = 0; i < 100; i++) { const now = (await get('/_wiblet/version')).text; if (now !== was) return now; await delay(50); } assert.fail('no change was noticed'); };
  let v = (await get('/_wiblet/version')).text;
  assert.match((await get('/exhibitions/paper-weather')).text, /Paper weather[\s\S]*Upper loft/);
  assert.equal((await get('/nowhere')).status, 404);
  assert.equal((await get('/', 'localhost')).status, 403);

  change(at, 'fixtures.json', '"Upper loft"', '"Lower loft"');
  v = await after(v);
  assert.match((await get('/exhibitions/paper-weather')).text, /Lower loft/);

  change(at, 'template/site.ts', './components/cover.ts', './components/covr.ts');
  v = await after(v);
  const stale = await get('/exhibitions/paper-weather');
  assert.match(stale.text, /role="alert"[^>]*>Out of date\. This is the last version that worked\./);
  assert.match(stale.text, /template\/site\.ts:1:23: There is no \.\/components\/covr\.ts/); assert.match(stale.text, /Lower loft/);
  assert.match(told.at(-1)!, /The closest file there is cover\.ts/);

  change(at, 'template/site.ts', './components/covr.ts', './components/cover.ts');
  await after(v);
  const mended = await get('/exhibitions/paper-weather');
  assert.doesNotMatch(mended.text, /Out of date/); assert.match(mended.text, /Lower loft/); assert.match(told.at(-1)!, /^Mended\./);
});

test('the preview shows the pages as an editor has them, with nothing in them, and the project’s own page for an address that isn’t there', async t => {
  // Preview writes editor declarations. Start from a private copy even when
  // a developer has already previewed the starter in the checkout.
  const starter = join(root, 'starter/site'), types = 'wiblet-env.d.ts';
  const at = mkdtempSync(join(tmpdir(), 'wiblet-preview-site-'));
  let shown: Awaited<ReturnType<typeof preview>> | undefined;
  t.after(async () => {
    try { await shown?.stop(); } finally { rmSync(at, { recursive: true, force: true }); }
  });
  cpSync(starter, at, { recursive: true, filter: file => file !== join(starter, types) });
  assert.equal(existsSync(join(at, types)), false);
  shown = await preview(at, { port: 0, tell() {} });
  assert.match(readFileSync(join(at, types), 'utf8'), /^\/\/ Wiblet writes this from wiblet\.json/);
  const { origin } = shown;
  const get = async (path: string) => { const r = await fetch(`${origin}${path}`), text = await r.text(); return { status: r.status, text, body: text.replace(/<div id="wiblet-bar".*?<\/div>/s, '') }; };
  const visitors = await get('/'); assert.doesNotMatch(visitors.body, /data-wb-|outline:2px dashed/); assert.match(visitors.text, /<b>as visitors<\/b>/);
  const lost = await get('/nowhere/<b>'); assert.equal(lost.status, 404); assert.match(lost.body, /<h1>There is no page here<\/h1>/); assert.match(lost.text, /There is no page \/nowhere\/(%3Cb%3E|&#60;b&#62;)\./);
  const editor = await get('/about?as=editor'); assert.match(editor.text, /<b>as an editor<\/b>/); assert.match(editor.body, /outline:2px dashed/); assert.match(editor.body, /data-wb-occurrence="body:about"/);
  assert.match((await get('/')).body, /data-wb-occurrence="heading:home"[^>]*>Make something/, 'and it stays while someone follows links');
  assert.match((await get('/?as=empty')).body, /No opening line yet/); assert.match((await get('/?as=__proto__')).text, /<b>before anything is written<\/b>/);
  assert.doesNotMatch((await get('/?as=visitors')).body, /No opening line yet|data-wb-/);
});

test('a page that stops when nothing is written says so in the preview, which goes on', async t => {
  const at = copy(t); change(at, 'template/site.ts', 'const { path, records } = request,', 'Object.values(request.records).sort((a, b) => (a.title as string).localeCompare(b.title as string)); const { path, records } = request,');
  const shown = await preview(at, { port: 0, tell() {} }); t.after(() => shown.stop());
  const empty = await fetch(`${shown.origin}/?as=empty`); assert.equal(empty.status, 500); assert.match(await empty.text(), /This page stops.*before anything is written: .*localeCompare/s);
  assert.equal((await fetch(`${shown.origin}/?as=visitors`)).status, 200);
});

test('a preview of a project that never worked says why, and shows it once it does', async t => {
  const at = copy(t);
  change(at, 'template/site.ts', './components/cover.ts', './components/covr.ts');
  const shown = await preview(at, { port: 0, tell() {} });
  t.after(() => shown.stop());
  const first = await fetch(`${shown.origin}/`);
  assert.equal(first.status, 500); assert.match(await first.text(), /Nothing to show yet\.[\s\S]*covr\.ts/);
  change(at, 'template/site.ts', './components/covr.ts', './components/cover.ts');
  for (let i = 0; i < 100; i++) { if ((await fetch(`${shown.origin}/`)).status === 200) return; await delay(50); }
  assert.fail('it never mended');
});

test('the commands need only Node, and fail with a status a script can see', async t => {
  const at = copy(t), empty = mkdtempSync(join(tmpdir(), 'wiblet-empty-'));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  // No PATH, so neither Docker nor Git could be found.
  const wiblet = (...args: string[]) => new Promise<{ code: number; out: string }>(ok => { execFile(process.execPath, [join(root, 'apps/server/src/wiblet.ts'), ...args], { cwd: dirname(at), env: { PATH: empty, HOME: empty } }, (error, stdout, stderr) => ok({ code: error ? Number(error.code) : 0, out: stdout + stderr })); });
  assert.deepEqual((await wiblet('check', 'site')).code, 0);
  const built = await wiblet('build', 'site');
  assert.equal(built.code, 0, built.out); assert.match(built.out, /site\/dist: 5 pages, digest [0-9a-f]{64}\n.*can’t be published/);
  change(at, 'template/site.ts', './components/cover.ts', './components/covr.ts');
  const broken = await wiblet('check', 'site');
  assert.equal(broken.code, 1); assert.match(broken.out, /^site\/template\/site\.ts:1:23: There is no/);
  for (const args of [['check'], ['check', 'site', 'more'], ['deploy', 'site'], ['toString']]) { const r = await wiblet(...args); assert.equal(r.code, 1); assert.match(r.out, /Use one of:/); }
  assert.match((await wiblet('check', 'nowhere')).out, /nowhere\/wiblet\.json: There is no such file/);
});

test('a template can’t get at the computer that checks it, and one that never ends is said', async t => {
  const tried = async (code: string) => { const at = copy(t); writeFileSync(join(at, 'template/site.ts'), `${code}\n${readFileSync(join(at, 'template/site.ts'), 'utf8')}`); try { await sound(at); return 'sound'; } catch (error) { return (error as Broken).message; } };
  process.env.WIBLET_TEST_SECRET = 'not-for-templates'; t.after(() => { delete process.env.WIBLET_TEST_SECRET; });
  const [env, net, late, ends] = await Promise.all([tried("const all = process.env;"), tried("await fetch('http://127.0.0.1:1/');"), tried("await import(['node', 'fs'].join(':'));"), tried('await new Promise(() => {});')]);
  assert.match(env, /site\.ts:1:\d+: The template stopped while loading: process is not defined\./); assert.match(net, /fetch is not defined/); assert.match(late, /The template stopped while loading: A page can’t import anything\./);
  assert.match(ends, /The template didn’t finish loading/);
});

test('the update compares the page a release serves at an unknown address', () => {
  const digest = (html?: string) => seen({
    pages: () => [],
    render() { if (!html) throw new Error('No such page'); return { html, occurrences: [] }; },
  }, { parts: null, records: {}, kept: {}, links: [], targets: [] })[0]!.digest;
  for (const html of [undefined, '<h1>A</h1>', '<h1>B</h1>', ' <!doctype html>']) assert.equal(digest(html), digest(NOT_FOUND));
  assert.notEqual(digest('<!DOCTYPE html><h1>A</h1>'), digest('<!DOCTYPE html><h1>B</h1>'));
});
