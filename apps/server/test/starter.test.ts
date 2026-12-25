import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importSite } from '../src/import.ts';
import { sound, worthALook } from '../src/project.ts';
import { keepTypes, wrongTypes } from '../src/types.ts';

// What a developer starts from, and the types their editor gets: docs/react-pages.md.
const STARTER = fileURLToPath(new URL('../../../starter/site/', import.meta.url)), TYPES = fileURLToPath(new URL('../site.json', import.meta.url));
const copy = (t: TestContext): string => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-starter-')); t.after(() => rmSync(at, { recursive: true, force: true }));
  cpSync(STARTER, at, { recursive: true }); writeFileSync(join(at, 'tsconfig.json'), JSON.stringify({ extends: TYPES, include: ['.'] })); return at;
};
const change = (at: string, file: string, from: string, to: string) => { const was = readFileSync(join(at, file), 'utf8'); assert.ok(was.includes(from), from); writeFileSync(join(at, file), was.replace(from, () => to)); };

test('the starter is a sound site with nothing to look at, and its types are right', async t => {
  const at = copy(t), p = await sound(at); keepTypes(p);
  assert.deepEqual(await worthALook(p), []); assert.deepEqual(wrongTypes(p), []);
  assert.equal(JSON.parse(readFileSync(join(STARTER, 'tsconfig.json'), 'utf8')).extends, '../../apps/server/site.json', 'and it finds them two folders down, as projects/<name> is');
});

test('an editor is told which fields an entry has, again when they change', async t => {
  const at = copy(t); keepTypes(await sound(at));
  change(at, 'template/pages/workshop.tsx', "entry.date('day')", "entry.date('dya' as never)");
  change(at, 'template/pages/workshop.tsx', 'as never', '');
  change(at, 'template/pages/home.tsx', "text('lead', 'Pottery", "text('lead', 5, 'Pottery");
  const said = wrongTypes({ at, entry: 'template/site.tsx' } as never)!;
  assert.equal(said.length, 2, said.join('\n')); assert.match(said.find(s => s.includes('workshop'))!, /workshop\.tsx:\d+:\d+: Argument of type '"dya"' is not assignable to parameter of type '"day"'\.\n {4}const day =/);
  const other = copy(t), fixtures = join(other, 'fixtures.json'); keepTypes(await sound(other)); writeFileSync(fixtures, readFileSync(fixtures, 'utf8').replaceAll('"title":', '"room": null, "title":')); change(other, 'wiblet.json', '"titleField": "title",\n    "fields": [', '"titleField": "title",\n    "fields": [\n      { "id": "room", "label": "Room", "type": "text" },'); change(other, 'template/pages/workshop.tsx', '<h1>{entry.title}</h1>', "<h1>{entry.title}</h1><p>{entry.text('room')}</p>");
  assert.equal(wrongTypes({ at: other, entry: 'template/site.tsx' } as never)!.length, 1); const p = await sound(other); keepTypes(p); assert.deepEqual(wrongTypes(p), []);
});

test('a site without a tsconfig.json, or not in React, gets no file and is asked nothing', async t => {
  const at = copy(t); rmSync(join(at, 'tsconfig.json')); rmSync(join(at, 'wiblet-env.d.ts'), { force: true }); const p = await sound(at); keepTypes(p);
  assert.equal(wrongTypes(p), undefined); assert.throws(() => readFileSync(join(at, 'wiblet-env.d.ts')));
  assert.equal(wrongTypes(await sound(fileURLToPath(new URL('../../../projects/gallery', import.meta.url)))), undefined);
});

test('only a file that Wiblet wrote is written over, and never one behind a link', async t => {
  const at = copy(t), file = join(at, 'wiblet-env.d.ts'), p = await sound(at); rmSync(file, { force: true });
  writeFileSync(file, '// mine'); keepTypes(p); assert.equal(readFileSync(file, 'utf8'), '// mine');
  const away = join(copy(t), 'notes.txt'); rmSync(file); symlinkSync(away, file); keepTypes(p); assert.throws(() => readFileSync(away)); rmSync(file); keepTypes(p); assert.match(readFileSync(file, 'utf8'), /"day": 'date'/);
});

test('types are checked behind a link too, and a long reason stays with its error', async t => {
  const at = copy(t), link = join(copy(t), 'site'); symlinkSync(at, link); change(at, 'template/dates.ts', 'export const inWords', "const back: (f: (n: number) => void) => void = (f: (s: string) => void) => f('x');\nexport const inWords");
  const p = await sound(link); keepTypes(p); const [one, ...no] = wrongTypes(p)!; assert.deepEqual(no, []); assert.ok(one!.startsWith(join(link, 'template/dates.ts'))); assert.match(one!, /\n {4}const back[^\n]*\n {4}Types of parameters/);
});

test('the starter’s own ID is never imported, as a site keeps its ID for good', async t => {
  await assert.rejects(importSite({} as never, copy(t)), /still has the ID of the starter, my-site, .*Write one of its own in .*wiblet\.json/);
});
