import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  change(at, 'template/pages/home.tsx', "text('lead', 'Come", "text('lead', 5, 'Come");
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

test('the starter’s own ID is never imported, as a site keeps its ID for good', async t => {
  await assert.rejects(importSite({} as never, copy(t)), /still has the ID of the starter, my-site, .*Write one of its own in .*wiblet\.json/);
});
