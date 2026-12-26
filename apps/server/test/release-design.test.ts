import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assets, schema, served } from '../../admin/example/fixture.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { assemble, buildDesign, loadDesign, mismatches, picture, type Content } from '../src/releases/design.ts';

const folder = mkdtempSync(join(tmpdir(), 'wiblet-design-'));
after(() => rmSync(folder, { recursive: true }));
const gallery = fileURLToPath(new URL('../src/releases/gallery.ts', import.meta.url));
const pictures = new Map(assets.map(a => { const { type, bytes } = picture(a.src); return [a.value, { label: a.label, file: sha256(bytes), type, bytes }] as const; }));
const content: Content = { records: served, links: { cover: Object.fromEntries(['tide-lines', 'river-banks'].map(id => { const { bytes: _, ...pinned } = pictures.get(id)!; return [id, pinned]; })), artist: { 'alex-lee': { label: 'Alex Lee' }, 'sam-ray': { label: 'Sam Ray' } } } };
const bytes = async (hash: string) => [...pictures.values()].find(p => p.file === hash)!.bytes;

test('the same content and design give the same release, and a kept design draws it again', async () => {
  const built = await buildDesign(gallery, folder), one = await assemble(built, content, bytes);
  assert.equal((await buildDesign(gallery, folder)).id, built.id);
  const shuffled: Content = { links: content.links, records: Object.fromEntries(Object.entries(served).reverse().map(([id, r]) => [id, Object.fromEntries(Object.entries(r).reverse())])) };
  assert.equal((await assemble(await loadDesign(built.id, folder), shuffled, bytes)).digest, one.digest);
  assert.deepEqual(one.manifest.pages.map(p => p.path), ['/', '/exhibitions', '/exhibitions/banks', '/exhibitions/tides']);
  assert.deepEqual(one.manifest.media.map(m => m.type), ['image/svg+xml', 'image/svg+xml'], 'only the pictures that are used');
  assert.notEqual((await assemble(built, { ...content, records: { ...served, tides: { ...served.tides!, title: 'Other' } } }, bytes)).digest, one.digest);
});

test('a page that names something the copy doesn’t hold can’t be drawn', async () => {
  const built = await buildDesign(gallery, folder);
  await assert.rejects(assemble(built, { ...content, links: { ...content.links, artist: {} } }, bytes), /isn’t in this copy/);
});

test('a missing or different field is named together with the design', async () => {
  const { design } = await buildDesign(gallery, folder);
  assert.deepEqual(mismatches(design, schema), []);
  assert.match(mismatches(design, { ...schema, fields: schema.fields.filter(f => f.id !== 'opens') })[0]!, /“alder-street-gallery” needs a field “opens”/);
});

test('a design can be ready for a field the site may not have, and it has to fit once it is there', async () => {
  const { design } = await buildDesign(gallery, folder), ready = { ...design, contract: { ...design.contract, fields: { ...design.contract.fields, credit: { type: 'text', ready: true as const } } } };
  assert.deepEqual(mismatches(ready, schema), []);
  assert.deepEqual(mismatches(ready, { ...schema, fields: [...schema.fields, { id: 'credit', label: 'Credit', type: 'text' }] }), []);
  assert.match(mismatches(ready, { ...schema, fields: [...schema.fields, { id: 'credit', label: 'Credit', type: 'date' }] })[0]!, /needs “credit” to be text, but on this site it is date/);
});

test('a kept design that was changed is refused', async () => {
  const file = join(folder, 'plain.ts');
  writeFileSync(file, 'export default { contract: { id: "x", fields: {} }, pages: () => [], render: () => null, missing: () => "" };');
  const { id } = await buildDesign(file, folder);
  appendFileSync(join(folder, `${id}.mjs`), '\n');
  await assert.rejects(loadDesign(id, folder), /changed after it was built/);
  await assert.rejects(loadDesign('../plain', folder));
});

test('pictures come out of their data URLs byte for byte, and other things don’t', () => {
  assert.equal(picture('data:image/svg+xml,%3Csvg%2F%3E').bytes.toString(), '<svg/>');
  assert.deepEqual(picture(`data:image/png;base64,${Buffer.from([1, 2, 255]).toString('base64')}`), { type: 'image/png', bytes: Buffer.from([1, 2, 255]) });
  for (const url of ['data:text/html,<script>', 'https://example.test/a.png', '']) assert.throws(() => picture(url));
});

const NONE = '<p>Nothing here</p>', named = { id: '0'.repeat(64), design: { contract: { id: 'x', fields: {} } } };
const oneThatDraws = (html: string, missing: string) => ({ ...named, code: `export default { pages: () => [{ path: '/', label: 'Home' }], render: () => ${JSON.stringify(html)}, missing: () => ${JSON.stringify(missing)} };` });

test('a picture or a font of the design goes out as a file, and one that can’t is refused, because visitors wouldn’t get that', async () => {
  const draw = (html: string, missing = NONE) => assemble(oneThatDraws(html, missing), { records: {}, links: {} }, async () => Buffer.alloc(0));
  await assert.rejects(draw('<img src="data:image/avif;base64,AAAA">'), /wrote a picture into \/ that visitors wouldn’t see/);
  await assert.rejects(draw('<style>@font-face{font-family:a;src:url(data:font/woff2,x)}</style>'), /wrote a font into \//);
  await assert.rejects(draw(NONE, '<img src="data:image/avif;base64,AAAA">'), /wrote a picture into its “not found” page/);
  await draw('<img src="/media/a.png"><svg><path d="M0 0"/></svg>');
  const font = Buffer.from('wOF2 and the rest'), page = `<style>@font-face{font-family:a;src:url(data:font/woff2;base64,${font.toString('base64')})}</style>`, { manifest, files } = await draw(page, page), path = `/media/${sha256(font)}.woff2`;
  assert.deepEqual(manifest.media, [{ path, type: 'font/woff2', file: sha256(font) }], 'once, however many pages have it'); assert.ok(files.get(sha256(font))!.equals(font));
  assert.equal(files.get(manifest.missing)!.toString(), `<style>@font-face{font-family:a;src:url(${path})}</style>`); assert.equal(manifest.pages[0]!.file, manifest.missing);
});

test('only a page with a place for search results says so, and any other release keeps the digest it had', async () => {
  const draw = async (html: string) => (await assemble(oneThatDraws(html, '<div data-wiblet-results></div>'), { records: {}, links: {} }, async () => Buffer.alloc(0))).manifest;
  assert.deepEqual((await draw('<main><div data-wiblet-results></div></main>')).pages.map(p => p.finds), [true]);
  const { pages } = await draw('<p>data-wiblet-results</p>');
  assert.deepEqual(Object.keys(pages[0]!), ['path', 'label', 'file']);
});

test('editing marks are found however a browser would read them, and words about them aren’t marks', async () => {
  const draw = (html: string) => assemble(oneThatDraws(html, NONE), { records: {}, links: {} }, async () => Buffer.alloc(0));
  for (const html of ['<p data-wb-part="x">', '<p/data-wb-part="x">', '<p title="a"data-wb-part="x">', "<p title=it's data-wb-part=x>", '<p title=">" DATA-WB-PART>', '<img\n  alt=""\n  data-wb-occurrence="x">']) await assert.rejects(draw(html), /editing marks/, html);
  for (const html of ['<p title="a data-wb-part">data-wb-part="x"</p>', "<p title='/data-wb-part='>", '<p title=data-wb-part>', '&#60;p data-wb-part>']) await draw(html);
});
