import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Connection } from '../connected/connection.ts';
import { documentConnection, isDocument, sized, type Document, type Shelf } from '../connected/document-connection.ts';
import { arranged, DocumentsScreen, found } from '../connected/documents.tsx';
import { DOCUMENTS, libraryOf, unfinished } from '../connected/picture-library.tsx';
import { Uploads } from '../connected/uploads.ts';

const settle = () => new Promise(r => setTimeout(r, 5));
const one = (more: Partial<Document> = {}): Document => ({ id: 'list', label: 'Price list', revision: 0, type: 'pdf', bytes: 412_000, at: '2026-12-24T10:15:00Z', by: 'Kit', mayRemove: true, used: false, uses: [], ...more });
const shelf = (...documents: Document[]): Shelf => ({ mayAdd: true, limits: { each: 20_000_000, all: 2_000_000_000 }, documents });
/** Answers in place of the connection, which has its own tests. */
function wire(answer: (path: string, sent: any) => unknown) {
  const asks: { path: string; sent: any }[] = [];
  return { asks, documents: documentConnection({ exchange: async (path, sent) => { asks.push({ path, sent }); const a = await answer(path, sent); if (a instanceof Error) throw a; return Array.isArray(a) ? { status: a[0], said: a[1] } : { status: 200, said: a }; } }) };
}

test('a list in any other shape is no list', async () => {
  const good = shelf(one({ uses: [{ id: 'tides', collection: 'exhibition', field: 'prices', title: '', away: true }] }), one({ id: 'two' }));
  assert.deepEqual(await wire(() => good).documents.list(), good);
  for (const odd of [[503, {}], null, {}, { ...good, limits: {} }, { ...good, mayAdd: 1 }, shelf({ ...one(), id: '../x' }), shelf({ ...one(), at: 'soon' }), shelf({ ...one(), uses: [{ id: 'a' }] as never }), new Error('offline')]) await assert.rejects(wire(() => odd).documents.list(), JSON.stringify(odd));
});
test('one that is too large is refused before it is sent, and the server’s words are passed on', async () => {
  const w = wire(path => path === '/api/documents' ? { ...shelf(), limits: { each: 10, all: 100 } } : [201, { id: 'new' }]);
  const said = await w.documents.add(new Blob(['x'.repeat(11)]), 'Big', 'a'); assert.equal(said.status, 'refused'); assert.match((said as { message: string }).message, /1 kB at most/); assert.deepEqual(w.asks.map(a => a.path), ['/api/documents']);
  const file = new Blob(['x']); assert.deepEqual(await w.documents.add(file, 'Price & list', 'op-1'), { status: 'added', id: 'new' }); assert.deepEqual(w.asks.at(-1), { path: '/api/documents?name=Price+%26+list&operationId=op-1', sent: { file } });
  for (const [a, expected] of [[[422, { error: 'macros', message: 'It has macros.' }], { status: 'refused', message: 'It has macros.' }], [[507, { error: 'all', message: 'No room.' }], { status: 'refused', message: 'No room.' }], [[409, { error: 'mismatch' }], { status: 'refused' }], [[403, { error: 'denied' }], { status: 'denied' }],
    [[503, {}], { status: 'unknown' }], [[201, {}], { status: 'unknown' }], [new Error('offline'), { status: 'unknown' }]] as const) assert.deepEqual(await wire((_, sent) => sent ? a : shelf()).documents.add(file, 'x', 'y'), expected, JSON.stringify(a));
});
test('a name and a removal give only what the server clearly said', async () => {
  const w = wire(() => ({ status: 'saved', revision: 1 })); assert.deepEqual(await w.documents.rename('list', 0, 'Prices'), { status: 'saved' }); assert.deepEqual(w.asks[0], { path: '/api/documents/list', sent: { json: { base: 0, label: 'Prices' } } });
  assert.deepEqual(await wire(() => ({ status: 'invalid', issues: { label: 'Give this a name.' } })).documents.rename('list', 0, ''), { status: 'invalid', issues: { label: 'Give this a name.' } });
  const uses = [{ id: 'tides', field: 'prices', title: 'Tides' }];
  assert.deepEqual(await wire(() => ({ status: 'used', uses, more: true })).documents.remove('list'), { status: 'used', uses, more: true }); assert.deepEqual(await wire(() => ({ status: 'removed' })).documents.remove('list'), { status: 'removed' });
  for (const odd of [new Error('offline'), [503, {}], { status: 'fine' }, { status: 'used' }]) { assert.deepEqual(await wire(() => odd).documents.remove('list'), { status: 'unknown' }); assert.deepEqual(await wire(() => odd).documents.rename('list', 0, 'x'), { status: 'unknown' }); }
});
test('files are told apart by what they are called, and a place for a picture takes no document', async () => {
  for (const name of ['a.pdf', 'A.PDF', 'b.docx', 'c.doc', 'd.xlsm', 'e.pptx', 'f.odt', 'g.rtf', 'h.pages']) assert.ok(isDocument({ name }), name);
  for (const name of ['a.png', 'pdf', 'pdf.jpg', 'a.svg', 'a.zip']) assert.ok(!isDocument({ name }), name);
  const sent: string[] = [], uploads = new Uploads({ prepare: async f => { sent.push(`prepare ${f.name}`); return f; }, pictures: { add: async (_, name) => { sent.push(`picture ${name}`); return { status: 'added', id: 'p' }; } }, documents: { add: async (_, name) => { sent.push(`document ${name}`); return { status: 'added', id: 'd' }; } } });
  uploads.add([new File(['x'], 'Price list.pdf'), new File(['x'], 'Sea.png'), new File(['x'], '.docx')], true); uploads.add([new File(['x'], 'Other.pdf')]);
  while (uploads.get().some(u => u.state !== 'added')) await settle();
  assert.deepEqual(sent.filter(x => !x.startsWith('document')), ['prepare Sea.png', 'picture Sea', 'prepare Other.pdf', 'picture Other']); assert.deepEqual(sent.filter(x => x.startsWith('document')), ['document Price list', 'document Document']);
  assert.deepEqual(uploads.get().map(u => [u.id, !!u.document]), [['d', true], ['p', false], ['d', true], ['p', false]]);
});
test('they are found by name, kind and use, and put in order', () => {
  const all = [one({ id: 'a', label: 'Café menu', bytes: 5 }), one({ id: 'b', label: 'Terms', type: 'docx', at: '2026-12-25T10:15:00Z', uses: [{ id: 't', field: 'f', title: 'Tides' }] })], ids = (words: string) => found(all, words).map(d => d.id).join('');
  assert.deepEqual(['', 'cafe', 'word', 'tides', 'pdf menu', 'x'].map(ids), ['ab', 'a', 'b', 'b', 'a', '']);
  assert.deepEqual((['new', 'name', 'unused', 'large'] as const).map(o => arranged(all, o).map(d => d.id).join('')), ['ba', 'ab', 'ab', 'ba']); assert.deepEqual([1, 412_000, 20_000_000, 1_250_000].map(n => sized(n)), ['1 kB', '412 kB', '20 MB', '1.3 MB']);
});
test('a name that isn’t saved holds the tab, and the screen draws before anything is known', () => {
  const link = { exchange: async () => ({ status: 200, said: shelf() }), keep: () => ({ load: () => null }) } as unknown as Connection;
  assert.equal(unfinished(link), false); libraryOf(link).names.set('list', { words: { label: 'Prices', credit: '', alt: '' }, base: { label: 'Price list', credit: '', alt: '', revision: 0 }, clash: [] }); assert.equal(unfinished(link), true);
  const html = renderToStaticMarkup(<DocumentsScreen link={link} at={DOCUMENTS} adds place={() => ({ href: '#', field: '', kind: '' })} />); assert.match(html, /Reading the documents/); assert.doesNotMatch(html, /No documents yet/);
});

test('a document that went from its place is said to have, and one that takes long keeps no picture waiting', async () => {
  let there = false, go = () => {}; const slow = new Promise<void>(ok => { go = ok; }), moved = Object.assign(new File(['x'], 'Gone.pdf'), { slice: () => ({ arrayBuffer: async () => { if (!there) throw new Error('NotReadableError'); return new ArrayBuffer(1); } }) });
  const uploads = new Uploads({ prepare: async f => f, pictures: { add: async () => ({ status: 'added', id: 'p' }) }, documents: { add: async (_, name) => { if (name === 'Gone') { there = false; return { status: 'unknown' }; } await slow; return { status: 'added', id: 'd' }; } } });
  uploads.add([moved], true); await settle(); assert.match(uploads.get()[0]!.problem!, /changed or moved after you chose it\. Choose it again/); uploads.clear(); assert.equal(uploads.get().length, 0);
  there = true; const [key] = uploads.add([moved], true); await settle(); assert.equal(uploads.get()[0]!.state, 'unclear'); uploads.again(key!); await settle(); assert.match(uploads.get()[0]!.problem!, /Look under Documents/); uploads.clear();
  uploads.add([new File(['x'], 'Slow.pdf'), new File(['x'], 'Sea.png')], true); await settle(); assert.deepEqual(uploads.get().map(u => u.state), ['sending', 'added']); go(); await settle(); assert.equal(uploads.get()[0]!.state, 'added');
});
