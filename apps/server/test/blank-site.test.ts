import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, linkSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked } from '../src/checked.ts';
import { make } from '../src/git/make.ts';
import { layOut } from '../src/origin/incoming.ts';
import { Broken, sound, worthALook } from '../src/project.ts';
import { asId, idFor, settle, VALID } from '../src/site-id.ts';
import { wrongTypes } from '../src/types.ts';
import { madeFor, VERSION } from '../src/version.ts';

// starter/blank, the project that a developer clones, as Wiblet itself reads it. On its own, with the developer package, it is tried in tools/site-package.
const BLANK = fileURLToPath(new URL('../../../starter/blank', import.meta.url)), read = (...at: string[]) => readFileSync(join(...at), 'utf8');
function copy(t: TestContext, folder = 'lighthouse'): string {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-blank-')), at = join(work, folder);
  t.after(() => rmSync(work, { recursive: true, force: true }));
  cpSync(BLANK, at, { recursive: true, filter: from => !/node_modules|wiblet-env\.d\.ts$/.test(from.slice(BLANK.length)) });
  return at;
}
const change = (file: string, was: string, is: string) => { const text = readFileSync(file, 'utf8'); assert.equal(text.split(was).length, 2, `${file} has “${was}” once`); writeFileSync(file, text.replace(was, () => is)); };
const problems = (at: string) => sound(at).then(() => assert.fail('it was sound'), error => { assert.ok(error instanceof Broken, String(error)); return error as Broken; });

test('it has no ID of its own, and an import would say which line to add', async t => {
  const at = copy(t), { problems: [only, ...more] } = await problems(at);
  assert.deepEqual([only!.says, more], ['The project has no ID yet.', []]);
  assert.match(only!.fix, /^write one in wiblet\.json, such as "id": "lighthouse"\./);
});

test('once it has one, it is sound with nothing worth a look, and its types are right without npm install', async t => {
  const at = copy(t); settle(at);
  const p = await sound(at);
  assert.deepEqual([p.id, p.name, p.pages, p.schema.none], ['lighthouse', 'Lighthouse', ['/'], true]);
  assert.deepEqual(await worthALook(p), []);
  assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.match(await checked(at), /Not checked: types, how it looks, accessibility\.$/, 'TypeScript reads more than the project, so it only runs when its developer lets it');
  assert.match(await checked(at, 'trusted-local'), /^Lighthouse is sound\. 1 page drawn[^]*Home, at \/: Heading \(heading\), Intro \(intro\)\n[^]*Not checked: how it looks, accessibility\.$/);
});

test('a project with only one of schema and fixtures is told of the other', async t => {
  const at = copy(t); settle(at);
  change(join(at, 'wiblet.json'), '"format": 1,', '"format": 1,\n  "fixtures": "fixtures.json",'); writeFileSync(join(at, 'fixtures.json'), '{}');
  assert.match((await problems(at)).message, /The schema needs a "label"[^]*leaves out both "schema" and "fixtures"/);
});

test('naming a site writes an ID that is right, and nothing else changes', async t => {
  const named = (folder: string, name?: string) => { const at = copy(t, folder), was = read(at, 'wiblet.json'), done = settle(at, name === undefined ? {} : { name })!; return { at, was, done, is: JSON.parse(read(at, 'wiblet.json')) as { id: string; name: string }, text: read(at, 'wiblet.json') }; };
  const { at, was, text, done } = named('whatever', 'Café “Lighthouse” & Søn');
  assert.deepEqual(done, { id: 'cafe-lighthouse-s-n', name: 'Café “Lighthouse” & Søn' });
  assert.equal(text, was.replace('""', '"cafe-lighthouse-s-n"').replace('My site', done.name));
  assert.equal(JSON.parse(read(at, 'package.json')).name, done.id);
  assert.equal(settle(at, { name: 'Another' }), undefined);
  assert.equal(read(at, 'wiblet.json'), text);
  // From the folder, whatever it is called.
  for (const [folder, id, name] of [['lighthouse-studio', 'lighthouse-studio', 'Lighthouse studio'], ['2027 Shop!', 'shop', 'Shop'], ['Tin_Roof', 'tin-roof', 'Tin roof']] as const) assert.deepEqual(named(folder).is, { ...named(folder).is, id, name });
  // With nothing to go by, each gets one by chance. Four in a row would never be the same.
  for (const folder of ['my-site', 'wiblet-site', '東京', '2027', 'site']) {
    const some = [1, 2, 3, 4].map(() => named(folder).is);
    for (const one of some) { assert.match(one.id, /^site-[0-9a-f]{6}$/); assert.equal(one.name, 'My site'); } assert.ok(new Set(some.map(one => one.id)).size > 1);
  }
  const tokyo = named('東京', '東京'); assert.match(tokyo.is.id, /^site-/); assert.equal(tokyo.is.name, '東京');
  for (const words of ['A'.repeat(200), '-- 9 a', 'Ünïcode – dash', 'constructor']) { const id = idFor('/nowhere', words); assert.match(id, VALID); assert.equal(id, asId(words)); }
});

test('a site that Wiblet makes gets the same ID as one that a developer names, and never one from a folder that is gone', t => {
  const projects = mkdtempSync(join(tmpdir(), 'wiblet-made-')); t.after(() => rmSync(projects, { recursive: true, force: true }));
  const made = (name: string) => { const said = make(name, { from: BLANK, projects }); assert.ok('id' in said, JSON.stringify(said)); const at = join(projects, said.folder), is = JSON.parse(read(at, 'wiblet.json')) as { id: string; name: string };
    assert.deepEqual([is.id, is.name, JSON.parse(read(at, 'package.json')).name], [said.id, name, said.id]); assert.equal(execFileSync('git', ['show', 'HEAD:wiblet.json'], { cwd: at, encoding: 'utf8' }), read(at, 'wiblet.json')); rmSync(at, { recursive: true }); return said; };
  assert.deepEqual(made('Café “Lighthouse” & Søn'), { folder: 'cafe-lighthouse-s-n', id: 'cafe-lighthouse-s-n' });
  // These say nothing of the site, or have no letter from a to z.
  for (const [name, folder] of [['My site', 'my-site'], ['Website', 'website'], ['灯台', 'site'], ['2027', 'site']] as const) { const one = made(name); assert.equal(one.folder, folder); assert.match(one.id, /^site-[0-9a-f]{6}$/, name); }
});

test('one that comes from Git without an ID is told of one that says nothing of where Wiblet keeps its copy', async t => {
  const at = copy(t), files = (readdirSync(at, { recursive: true }) as string[]).filter(f => statSync(join(at, f)).isFile() && !f.split('/').some(p => p.startsWith('.'))), { problems: [only] } = await problems(layOut(join(at, '..', 'incoming'), files, files.map(f => readFileSync(join(at, f)))));
  assert.equal(only!.says, 'The project has no ID yet.'); assert.match(only!.fix, /such as "id": "site-[0-9a-f]{6}"\./);
});

test('it leaves a project alone that it can’t name without a doubt', t => {
  const at = copy(t), file = join(at, 'wiblet.json');
  // An ID further down isn’t the site’s.
  writeFileSync(file, '{ "format": 1, "name": "Tin Roof", "template": "template/site.tsx", "pictures": [{ "id": "", "label": "Roof", "file": "roof.svg" }] }');
  assert.equal(settle(at)!.id, 'tin-roof');
  assert.deepEqual([JSON.parse(readFileSync(file, 'utf8')).id, JSON.parse(readFileSync(file, 'utf8')).pictures[0].id], ['tin-roof', '']);
  for (const text of ['not JSON', '[]', 'null', '{ "id": 3 }', '{ "id": "UPPER" }']) { writeFileSync(file, text); assert.equal(settle(at), undefined); assert.equal(readFileSync(file, 'utf8'), text); }
  for (const text of ['{ "id": "", "name": null }', '{ "id": "", "name": {} }']) { writeFileSync(file, text); assert.equal(settle(at), undefined); }
  // However a program wrote the name, there is one of it afterwards.
  writeFileSync(file, '{"id":"","name":"Caf\\u00e9 \\/ Bar","format":1}'); assert.equal(settle(at)!.name, 'Café / Bar'); assert.equal(readFileSync(file, 'utf8'), '{"id":"cafe-bar","name":"Caf\\u00e9 \\/ Bar","format":1}');
  writeFileSync(file, '\ufeff{\r\n  "id": "",\r\n  "name": "My site"\r\n}\r\n'); assert.equal(settle(at, { name: '$& "x" \\ y' })!.id, 'x-y'); assert.equal(readFileSync(file, 'utf8'), '\ufeff{\r\n  "id": "x-y",\r\n  "name": "$& \\"x\\" \\\\ y"\r\n}\r\n');
  // What a link leads to isn’t this project’s.
  const other = join(at, 'other.json'); writeFileSync(other, '{ "id": "", "name": "Tin Roof" }'); rmSync(file); symlinkSync(other, file); assert.equal(settle(at), undefined); assert.equal(readFileSync(other, 'utf8'), '{ "id": "", "name": "Tin Roof" }');
  rmSync(file); linkSync(other, file); assert.equal(settle(at), undefined); assert.match(readFileSync(other, 'utf8'), /"id": ""/, 'a file with a name elsewhere too is left as it is');
  rmSync(file); writeFileSync(file, '{ "id": "", "name": "Tin\\u001b[31m Roof" }'); assert.equal(settle(at), undefined); writeFileSync(file, '{ "id": "", "name": "" }'); assert.equal(settle(at)!.id, 'lighthouse');
  assert.equal(settle(join(at, 'nowhere')), undefined);
});

test('it says once which Wiblet it is for, and another one says so and goes on', async t => {
  assert.equal(JSON.parse(read(BLANK, 'package.json')).devDependencies.wiblet, `https://github.com/wibletworks/wiblet/releases/download/v${VERSION}/wiblet-${VERSION}.tgz`, 'starter/blank is for this Wiblet: change both together');
  const at = copy(t), said = (wiblet: unknown, mine: string) => { writeFileSync(join(at, 'package.json'), JSON.stringify({ devDependencies: { wiblet } })); return madeFor(at, mine); };
  for (const same of ['0.3.0', '^0.3.1', '~0.3', 'https://example.test/wiblet-0.3.2.tgz', 'file:../wiblet-0.3.0.tgz', 'file:/home/me/v2.1/wiblet-0.3.0.tgz', 'https://192.168.1.5/wiblet-0.3.0.tgz', 'link:../../node-22.15/wiblet', 'github:wibletworks/wiblet#v0.3.0', '0.3.0-beta.1', '>0.0.9', 'workspace:*', 'latest', '*', undefined, 7]) assert.equal(said(same, '0.3.4'), '', String(same));
  assert.equal(said('0.3.0', '0.2.9'), 'This project was made with Wiblet 0.3, and this is 0.2, which is older. If something in it isn’t known here, bring Wiblet up to date first.');
  for (const other of ['https://example.test/wiblet-0.3.0.tgz', 'github:wibletworks/wiblet#v0.3.0']) assert.match(said(other, '0.4.0'), /with Wiblet 0\.3, and this is 0\.4, which is newer/);
  assert.match(said('^0.3.0', '1.0.0'), /made with Wiblet 0\.3, and this is 1\.0, which is newer\. .* to 1\.0\.0 and run npm install/);
  for (const text of ['not JSON', 'null', '[]', '{ "devDependencies": null }']) { writeFileSync(join(at, 'package.json'), text); assert.equal(madeFor(at), ''); }
  // It is a stranger’s, before anyone looked at it. So a link isn’t followed, wherever it leads.
  const its = join(at, 'package.json'), other = join(at, '../other.json'); writeFileSync(other, '{ "devDependencies": { "wiblet": "99.0.0" } }');
  for (const to of [other, '/dev/zero']) { rmSync(its); symlinkSync(to, its); assert.equal(madeFor(at), ''); }
  rmSync(its); writeFileSync(its, `{ "devDependencies": { "wiblet": "99.0.0" }, "more": "${'x'.repeat(1_000_000)}" }`); assert.equal(madeFor(at), '');
  rmSync(join(at, 'package.json')); assert.equal(madeFor(at), '');
  // Something that this Wiblet doesn’t know is told with it.
  writeFileSync(join(at, 'package.json'), '{ "devDependencies": { "wiblet": "99.0.0" } }'); settle(at);
  assert.match(await checked(at), /is sound\.[^]*This project was made with Wiblet 99\.0/);
  change(join(at, 'wiblet.json'), '"format": 1,', '"format": 1,\n  "tomorrow": true,');
  assert.match((await problems(at)).message, /The manifest can’t have “tomorrow”[^]*This project was made with Wiblet 99\.0, and this is .*, which is older\./);
});

test('its own folder is under the MIT licence, and brings nothing of Wiblet’s own', () => {
  assert.match(read(BLANK, 'LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 Jayden Nawotka\n/);
  assert.ok(!existsSync(join(dirname(BLANK), 'blank/dist')));
});
