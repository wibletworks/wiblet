import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITS } from '../src/document-library.ts';
import { checkMedia, limitsFrom, openMedia } from '../src/media.ts';

const dir = mkdtempSync(join(tmpdir(), 'wiblet-media-')), ID = '7d5c0c6e-0000-4000-8000-000000000001';
after(() => rmSync(dir, { recursive: true, force: true }));
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
/** A database that knows of these documents. */
const knows = (...texts: string[]) => ({ query: async () => ({ rows: texts.map(t => ({ sha256: hash(t), bytes: String(t.length), names: t })) }) }) as never;

test('the folder is made once and names its installation', async () => {
  const at = join(dir, 'new'), { store, limits, trouble } = await openMedia(at, ID, knows());
  assert.deepEqual([limits, trouble, readFileSync(join(at, 'installation'), 'utf8')], [LIMITS, undefined, `${ID}\n`]);
  await store!.put((async function* () { yield Buffer.from('Price list'); })(), 100);
  const again = await openMedia(at, ID, knows('Price list')); assert.ok(again.store && await again.store.has(hash('Price list')));
  assert.deepEqual(await checkMedia(again.store, knows('Price list', 'Terms')), { count: 2, bytes: 15, missing: ['Terms'], damaged: [] });
  const file = join(at, hash('Price list').slice(0, 2), hash('Price list')); writeFileSync(file, 'Price lisT');
  assert.deepEqual((await checkMedia(again.store, knows('Price list'))).damaged, ['Price list']);
});

test('a folder that is lost or another’s is said, and nothing is written there', async () => {
  const lost = join(dir, 'lost'), said = await openMedia(lost, ID, knows('Price list'));
  assert.equal(said.store, null); assert.match(said.trouble!, /missing or empty/); assert.deepEqual(readdirSync(lost), []);
  const on = await openMedia(lost, ID, knows('Price list'), LIMITS, true); assert.ok(on.store); assert.ok(existsSync(join(lost, 'installation')));
  const theirs = await openMedia(lost, ID.replace('1', '2').replace(/1$/, '2'), knows(), LIMITS, true); assert.equal(theirs.store, null); assert.match(theirs.trouble!, /another installation/);
  writeFileSync(join(dir, 'file'), ''); const none = await openMedia(join(dir, 'file'), ID, knows()); assert.equal(none.store, null); assert.match(none.trouble!, /can’t be used \(E/);
  const down = await openMedia(join(dir, 'down'), ID, { query: async () => { throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); } } as never); assert.match(down.trouble!, /ECONNREFUSED/);
});

test('whoever runs it can allow more or less', () => {
  assert.deepEqual([limitsFrom(undefined, ''), limitsFrom('5', '10000')], [LIMITS, { each: 5_000_000, all: 10_000_000_000 }]);
  for (const odd of ['0', '-1', '1.5', 'x', '201', '99999999']) assert.throws(() => limitsFrom(odd, undefined), /DOCUMENT_MB has to be/, odd);
});


test('it knows its own folder, and what lay unneeded there', async () => {
  const at = join(dir, 'own'), media = await openMedia(at, ID, knows()), h = hash('x'); assert.equal(await media.ours!(), true); assert.deepEqual(await media.unneeded!.read(), {});
  await media.unneeded!.write({ [h]: 5 }); assert.deepEqual(await media.unneeded!.read(), { [h]: 5 }); assert.deepEqual(readdirSync(at).sort(), ['installation', 'unneeded.json']);
  for (const odd of ['null', '[1]', '{"x":1}', `{"${h}":"soon"}`, '{']) { writeFileSync(join(at, 'unneeded.json'), odd); assert.deepEqual(await media.unneeded!.read(), {}, odd); }
  writeFileSync(join(at, 'installation'), 'another\n'); assert.equal(await media.ours!(), false); rmSync(join(at, 'installation')); assert.equal(await media.ours!(), false);
});
