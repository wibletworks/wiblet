import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importSite } from '../src/import.ts';
import { sound, worthALook } from '../src/project.ts';
import { keepTypes, wrongTypes } from '../src/types.ts';

// What a developer starts from, and the types their editor gets: docs/react-pages.md.
const CHECK = fileURLToPath(new URL('../src/wiblet.ts', import.meta.url));
const STARTER = fileURLToPath(new URL('../../../starter/site/', import.meta.url)), TYPES = fileURLToPath(new URL('../site.json', import.meta.url));
const copy = (t: TestContext): string => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-starter-')); t.after(() => rmSync(at, { recursive: true, force: true }));
  cpSync(STARTER, at, { recursive: true }); writeFileSync(join(at, 'tsconfig.json'), JSON.stringify({ extends: TYPES, include: ['.'] })); return at;
};
const change = (at: string, file: string, from: string, to: string) => { const was = readFileSync(join(at, file), 'utf8'); assert.ok(was.includes(from), from); writeFileSync(join(at, file), was.replace(from, () => to)); };

test('the starter is a sound site with nothing to look at, and its types are right', async t => {
  const at = copy(t), p = await sound(at); keepTypes(p);
  assert.deepEqual(await worthALook(p), []); assert.equal(wrongTypes(p), undefined); assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.equal(JSON.parse(readFileSync(join(STARTER, 'tsconfig.json'), 'utf8')).extends, '../../apps/server/site.json', 'and it finds them two folders down, as projects/<name> is');
});

test('an editor is told which fields an entry has, again when they change', async t => {
  const at = copy(t); keepTypes(await sound(at));
  change(at, 'template/pages/workshop.tsx', "entry.date('day')", "entry.date('dya' as never)");
  change(at, 'template/pages/workshop.tsx', 'as never', '');
  change(at, 'template/pages/home.tsx', "text('lead', 'Pottery", "text('lead', 5, 'Pottery");
  const said = wrongTypes({ at, entry: 'template/site.tsx' } as never, 'trusted-local')!;
  assert.equal(said.length, 2, said.join('\n')); assert.match(said.find(s => s.includes('workshop'))!, /workshop\.tsx:\d+:\d+: Argument of type '"dya"' is not assignable to parameter of type '"day"'\.\n {4}const day =/);
  const other = copy(t), fixtures = join(other, 'fixtures.json'); keepTypes(await sound(other)); writeFileSync(fixtures, readFileSync(fixtures, 'utf8').replaceAll('"title":', '"room": null, "title":')); change(other, 'wiblet.json', '"titleField": "title",\n    "fields": [', '"titleField": "title",\n    "fields": [\n      { "id": "room", "label": "Room", "type": "text" },'); change(other, 'template/pages/workshop.tsx', '<h1>{entry.title}</h1>', "<h1>{entry.title}</h1><p>{entry.text('room')}</p>");
  assert.equal(wrongTypes({ at: other, entry: 'template/site.tsx' } as never, 'trusted-local')!.length, 1); const p = await sound(other); keepTypes(p); assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
});

test('a site without a tsconfig.json, or not in React, gets no file and is asked nothing', async t => {
  const at = copy(t); rmSync(join(at, 'tsconfig.json')); rmSync(join(at, 'wiblet-env.d.ts'), { force: true }); const p = await sound(at); keepTypes(p);
  assert.equal(wrongTypes(p), undefined); assert.equal(wrongTypes(p, 'trusted-local'), undefined); assert.throws(() => readFileSync(join(at, 'wiblet-env.d.ts')));
  assert.equal(wrongTypes(await sound(fileURLToPath(new URL('../../../projects/gallery', import.meta.url))), 'trusted-local'), undefined);
});

test('only a file that Wiblet wrote is written over, and never one behind a link', async t => {
  const at = copy(t), file = join(at, 'wiblet-env.d.ts'), p = await sound(at); rmSync(file, { force: true });
  writeFileSync(file, '// mine'); keepTypes(p); assert.equal(readFileSync(file, 'utf8'), '// mine');
  const away = join(copy(t), 'notes.txt'); rmSync(file); symlinkSync(away, file); keepTypes(p); assert.throws(() => readFileSync(away)); rmSync(file); keepTypes(p); assert.match(readFileSync(file, 'utf8'), /"day": 'date'/);
  const kept = '// Wiblet writes this from wiblet.json, synthetic outside file';
  writeFileSync(away, kept); rmSync(file); linkSync(away, file); keepTypes(p);
  assert.equal(readFileSync(away, 'utf8'), kept, 'a hard link is not an editor file of this project');
});

test('types are checked behind a link too, and a long reason stays with its error', async t => {
  const at = copy(t), link = join(copy(t), 'site'); symlinkSync(at, link); change(at, 'template/dates.ts', 'export const inWords', "const back: (f: (n: number) => void) => void = (f: (s: string) => void) => f('x');\nexport const inWords");
  const p = await sound(link); keepTypes(p); const [one, ...no] = wrongTypes(p, 'trusted-local')!; assert.deepEqual(no, []); assert.ok(one!.startsWith(join(link, 'template/dates.ts'))); assert.match(one!, /\n {4}const back[^\n]*\n {4}Types of parameters/);
});

test('an ordinary check inspects no TypeScript project or supplied config', async t => {
  const notRead = new Proxy({}, { get() { assert.fail('ordinary check looked for a TypeScript config'); } });
  assert.equal(wrongTypes(notRead as never), undefined);
  const parent = mkdtempSync(join(tmpdir(), 'wiblet-types-synthetic-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const at = join(parent, 'site'); cpSync(STARTER, at, { recursive: true });
  const marker = 'PRIVATE_SYNTHETIC_OUTSIDE_METADATA_907.ts', config = join(at, 'tsconfig.json');
  writeFileSync(join(parent, 'outside-config.json'), JSON.stringify({ files: [marker], compilerOptions: { types: [] } }));
  writeFileSync(config, JSON.stringify({ extends: '../outside-config.json', include: [] }));
  const p = await sound(at);
  assert.equal(wrongTypes(p), undefined);
  const run = (option?: string, contained = false) => {
    const r = spawnSync(process.execPath, [CHECK, 'check', at, ...(option ? [option] : [])], {
      cwd: parent, env: { PATH: process.env.PATH ?? '', HOME: parent, ...(contained ? { WIBLET_PRIVATE: '/synthetic' } : {}) },
      encoding: 'utf8', timeout: 20_000, maxBuffer: 2 ** 20,
    });
    assert.ifError(r.error);
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const ordinary = run();
  assert.equal(ordinary.status, 0, ordinary.out);
  assert.match(ordinary.out, /Not checked: types, how it looks, accessibility\./);
  assert.doesNotMatch(ordinary.out, /PRIVATE_SYNTHETIC_OUTSIDE_METADATA|TypeScript finds this/);
  // Deliberately trust only this invented fixture. The explicit diagnostic demonstrates why the default cannot run tsc.
  const trusted = run('--trusted-local-types');
  assert.equal(trusted.status, 0, trusted.out);
  assert.match(trusted.out, /TypeScript may read files outside this project/);
  assert.match(trusted.out, /PRIVATE_SYNTHETIC_OUTSIDE_METADATA_907\.ts/);
  const denied = run('--trusted-local-types', true);
  assert.equal(denied.status, 1); assert.match(denied.out, /not an installation or a container/);
  assert.doesNotMatch(denied.out, /PRIVATE_SYNTHETIC_OUTSIDE_METADATA/);
  const mistyped = run('--types');
  assert.equal(mistyped.status, 1); assert.match(mistyped.out, /Use one of:/);
  writeFileSync(config, JSON.stringify({
    extends: '../outside-config.json', files: ['../' + marker], references: [{ path: '../outside-config.json' }],
    compilerOptions: { types: ['../' + marker], typeRoots: ['..'], paths: { secret: ['../' + marker] } },
  }));
  assert.equal(wrongTypes(p), undefined);
  const otherPaths = run();
  assert.equal(otherPaths.status, 0, otherPaths.out);
  assert.match(otherPaths.out, /Not checked: types/);
  assert.doesNotMatch(otherPaths.out, /PRIVATE_SYNTHETIC_OUTSIDE_METADATA|TypeScript finds this/);
  // The ordinary starter still works when its developer explicitly chooses full type checking.
  writeFileSync(config, JSON.stringify({ extends: TYPES, include: ['.'] }));
  const valid = run('--trusted-local-types');
  assert.equal(valid.status, 0, valid.out);
  assert.match(valid.out, /Not checked: how it looks, accessibility\./);
  assert.doesNotMatch(valid.out, /TypeScript finds this|PRIVATE_SYNTHETIC_OUTSIDE_METADATA/);
  const generated = join(at, 'wiblet-env.d.ts');
  rmSync(generated, { force: true }); rmSync(config); symlinkSync(join(parent, 'outside-config.json'), config);
  assert.equal(wrongTypes(p), undefined); assert.equal(wrongTypes(p, 'trusted-local'), undefined);
  keepTypes(p); assert.throws(() => readFileSync(generated), 'a linked config does not ask for a generated file');
  rmSync(config); writeFileSync(config, '{ not valid JSON');
  assert.equal(wrongTypes(p), undefined);
  assert.ok(wrongTypes(p, 'trusted-local')!.length, 'a trusted invalid config has a type diagnostic, not a pass');
  rmSync(config); assert.equal(wrongTypes(p, 'trusted-local'), undefined);
});

test('the starter’s own ID is never imported, as a site keeps its ID for good', async t => {
  await assert.rejects(importSite({} as never, copy(t)), /still has the ID of the starter, my-site, .*Write one of its own in .*wiblet\.json/);
});
