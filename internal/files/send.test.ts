import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressed, named, partOf } from './send.ts';

test('a download is called what the person called it, and nothing more', () => {
  assert.equal(named('attachment', 'Price list', 'pdf'), `attachment; filename="Price list.pdf"; filename*=UTF-8''Price%20list.pdf`);
  assert.equal(named('inline', 'Price list.PDF', 'pdf'), named('inline', 'Price list', 'pdf'));
  assert.equal(named('attachment', 'Öffnungszeiten (neu)', 'docx'), `attachment; filename="_ffnungszeiten (neu).docx"; filename*=UTF-8''%C3%96ffnungszeiten%20%28neu%29.docx`);
  for (const odd of ['a"; filename="x.exe', 'a\r\nSet-Cookie: x=1', '../../etc/passwd', 'C:\\x', '\u202egnp.exe', 'x\0y', '%22%0d', '\ud800', '...', '', ' ', 'x'.repeat(5000), '🏺'.repeat(200)]) {
    const said = named('attachment', odd, 'pdf');
    assert.match(said, /^attachment; filename="[\x20-\x7e]{5,160}"; filename\*=UTF-8''[\w.%~-]+$/, odd.slice(0, 20)); assert.equal(said.split('"').length, 3); assert.doesNotMatch(said, /[/\\\r\n]/);
    assert.match(decodeURIComponent(said.split("''")[1]!), /^[^/\\\p{C}]+\.pdf$/u);
  }
});

test('part of a file is what was asked for, and never outside it', () => {
  for (const [asked, is] of [['bytes=0-0', [0, 0]], ['bytes=2-4', [2, 4]], ['bytes=2-', [2, 9]], ['bytes=-3', [7, 9]], ['bytes=-30', [0, 9]], ['bytes=5-500', [5, 9]], ['bytes=9-9', [9, 9]]] as const) assert.deepEqual(partOf(asked, 10), { first: is[0], last: is[1] }, asked);
  for (const none of ['bytes=10-', 'bytes=10-12', 'bytes=-0']) assert.equal(partOf(none, 10), 'none', none);
  // Several parts, other units and nonsense get the whole file, which is always right.
  for (const all of [undefined, '', 'bytes=', 'bytes=-', 'bytes=4-2', 'bytes=0-1,3-4', 'lines=0-1', 'bytes=a-b', 'bytes=1e3-', 'bytes=-1-2', `bytes=${'9'.repeat(40)}-`]) assert.equal(partOf(all, 10), null, String(all));
  assert.equal(partOf('bytes=0-', 0), 'none');
});

test('an address has the name in plain letters, and its ending once', () => {
  assert.deepEqual([['Price list 2027', 'pdf'], ['Café – Menü.PDF', 'pdf'], ['../../x', 'docx'], ['価格表', 'pdf'], ['a'.repeat(200), 'pdf'], ['50% & more?', 'pdf']].map(([a, b]) => addressed(a!, b!)), ['Price-list-2027.pdf', 'Cafe-Menu.pdf', 'x.docx', 'document.pdf', `${'a'.repeat(80)}.pdf`, '50-more.pdf']);
});
