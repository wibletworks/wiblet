import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { DOCUMENT_REASONS, DOCUMENTS, kindOf, type DocumentKind, type DocumentReason } from '../src/documents.ts';
import { OFFICE, PDF, docx, odt, zip } from './documents-kit.ts';

const look = (bytes: Buffer, most = Infinity) => { let read = 0; return kindOf({ size: bytes.length, read: async (at, length) => { assert.ok((read += length) <= most, `read ${read} bytes`); return bytes.subarray(at, at + length); } }); };
const is = async (kind: DocumentKind | DocumentReason, ...files: (string | Buffer)[]) => { for (const f of files) assert.equal(await look(Buffer.from(f as string)), kind, String(f).slice(0, 80)); };

test('each kind is known by what it holds', async () => {
  await is('pdf', PDF, `${PDF}\r\n`, PDF.replace('1.4', '2.0'));
  for (const kind of ['docx', 'xlsx', 'pptx'] as const) await is(kind, OFFICE(kind));
  for (const kind of ['odt', 'ods', 'odp'] as const) await is(kind, odt(kind));
  // As other programs write them: names in another order, a note at the end, text that isn’t compressed.
  await is('docx', zip([['word/document.xml', '<x/>'], ['[Content_Types].xml', docx.types]], { note: 'made by a program' }), zip([['[Content_Types].xml', docx.types, 'plain'], ['word/document.xml', '<x/>']]));
  assert.deepEqual(Object.keys(DOCUMENTS), ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);
});

test('anything else is refused, whatever it calls itself', async () => {
  await is('kind', '', 'x', '<!doctype html><script>alert(1)</script>', `<script>alert(1)</script>${PDF}`, ` ${PDF}`, 'MZ\x90\0', '#!/bin/sh', '{\\rtf1}', '\x1f\x8b\x08', '<svg xmlns="http://www.w3.org/2000/svg"/>', '\x89PNG\r\n\x1a\n');
  await is('kind', zip([['index.html', '<script>']]), zip([['mimetype', 'application/epub+zip', 'plain']]), zip([['mimetype', 'text/html', 'plain']]), zip([['[Content_Types].xml', '<Types/>']]), zip([['META-INF/MANIFEST.MF', '']]), zip([]));
  await is('old', Buffer.from('d0cf11e0a1b11ae1', 'hex'));
});

test('one that can run a program is refused', async () => {
  await is('macros', docx([['word/vbaProject.bin', 'x']]), docx([['word/VBAPROJECT.BIN', 'x']]), docx([['word/activeX/activeX1.xml', 'x']]), zip([['[Content_Types].xml', docx.types.replace('openxmlformats-officedocument.wordprocessingml.document.main', 'ms-word.document.macroEnabled.main')], ['word/document.xml', '']]),
    zip([['[Content_Types].xml', docx.types.replace('</Types>', '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>')], ['word/document.xml', ''], ['word/other.bin', '']]),
    odt('odt', [['Basic/Standard/Module1.xml', 'x']]), odt('ods', [['Scripts/python/a.py', 'x']]));
  await is('odt', odt('odt', [['Basic/', ''], ['Basic/script-lc.xml', '']])); // LibreOffice writes the empty list of them into any document.
});

test('one that is cut off or put together wrong is refused', async () => {
  await is('damaged', PDF.slice(0, 60), `${PDF}${'x'.repeat(5000)}`, '%PDF-1.4');
  const whole = OFFICE('docx'), end = whole.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  await is('damaged', whole.subarray(0, whole.length - 30), whole.subarray(0, 200), Buffer.concat([whole, Buffer.from('more')]), Buffer.concat([whole.subarray(0, 40), Buffer.from('x'), whole.subarray(40)]));
  for (const [at, byte] of [[end + 16, 0xff], [end + 19, 0xff], [end + 10, 0xff], [end + 12, 0xff]] as const) { const bent = Buffer.from(whole); bent[at] = byte; await is('damaged', bent); }
  // The list of types says it is short, and isn’t. It is never written out whole.
  const huge = deflateRawSync(Buffer.alloc(200_000_000, 32));
  await is('damaged', zip([['[Content_Types].xml', huge, 'as it is', 1000], ['word/document.xml', '']]));
  await is('damaged', zip([['[Content_Types].xml', docx.types], ['[Content_Types].xml', docx.types], ['word/document.xml', '']]));
});

test('only the parts that say what it is are read', async () => {
  const large = 'x'.repeat(3_000_000);
  assert.equal(await look(Buffer.from(PDF.replace('stream', `stream ${large}`)), 5000), 'pdf');
  assert.equal(await look(docx([['word/media/a.bin', Buffer.from(large), 'plain']]), 200_000), 'docx');
});

test('any damage gives an answer, soon', async () => {
  const whole = [Buffer.from(PDF), OFFICE('xlsx'), odt('odt')];
  let seed = 7; const next = (n: number) => (seed = (seed * 1103515245 + 12345) >>> 0) % n;
  const from = performance.now();
  for (let i = 0; i < 6000; i++) {
    const bent = Buffer.from(whole[i % 3]!); for (let k = next(4) + 1; k--;) bent[next(bent.length)] = next(256);
    const said = await look(bent.subarray(0, next(5) ? undefined : next(bent.length)));
    assert.ok(said in DOCUMENTS || said in DOCUMENT_REASONS);
  }
  assert.ok(performance.now() - from < 10_000);
  for (const words of Object.values(DOCUMENT_REASONS)) assert.match(words, /^[A-Z].*\.$/);
});

test('one with a password, a hidden macro or an odd beginning is told apart as well', async () => {
  const of = (data: Buffer | string) => { const b = Buffer.from(data as string); return kindOf({ size: b.length, read: async (at, length) => b.subarray(at, at + length) }); };
  assert.equal(await of(odt('odt', [['META-INF/manifest.xml', '<m:file-entry><m:encryption-data m:checksum="x"/></m:file-entry>']])), 'locked'); assert.equal(await of(odt('odt', [['META-INF/manifest.xml', '<m:file-entry/>']])), 'odt');
  assert.equal(await of(zip([['[Content_Types].xml', docx.types.replace('<Default ', '<Override PartName="/word/a.bin" ContentType="application/vnd.ms-office.vba&#80;roject"/><Default ')], ['word/a.bin', 'x']])), 'damaged');
  assert.equal(await of(OFFICE('xlsx', [['xl/macrosheets/sheet1.xml', '<x/>']])), 'macros'); assert.equal(await of(zip([['[Content_Types].xml', docx.types.replaceAll('"', "'")], ['word/document.xml', '<x/>']])), 'docx');
  assert.equal(await of(`\r\n${PDF}`), 'pdf'); assert.equal(await of(`<html>${PDF}`), 'kind');
});

test('every part must be unlocked and the manifest must describe a main part that exists', async () => {
  const file = (types: string) => zip([['[Content_Types].xml', types], ['word/document.xml', '<x/>']]);
  const local = docx();
  local.writeUInt16LE(1, local.indexOf('PK\x03\x04', 4) + 6);
  await is('locked', local, docx([['extra', 'secret', 'locked']]), odt('odt', [['extra', 'secret', 'locked']]),
    zip([['[Content_Types].xml', docx.types, 'locked'], ['word/document.xml', '']]));
  await is('kind', zip([['[Content_Types].xml', docx.types]]), zip([['mimetype', DOCUMENTS.odt.type]]),
    file(`<!--${docx.types}-->`), file(docx.types.replace('<Override ', '<!--<Override ').replace('</Types>', '--></Types>')),
    file(docx.types.replace('word/document.xml', 'word/other.xml')), file(docx.types.replace('Override', 'Default')));
});
