import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileStore } from '../../../internal/files/files.ts';
import { addColleague } from '../src/colleague.ts';
import { forServing, draftsPool } from '../src/database.ts';
import { sweep } from '../src/document-library.ts';
import { importSite } from '../src/import.ts';
import { mediaAt } from '../src/media.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { docx, PDF } from './documents-kit.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Documents over HTTP, on an installation with an imported site. Ada owns it, and Kit may create.
const dir = mkdtempSync(join(tmpdir(), 'wiblet-documents-')), entry = join(dir, 'main.ts'), media = join(dir, 'media'), limits = { each: 50_000, all: 120_000 }, kept = mediaAt(media, 'this', limits, { spare: 0 });
mkdirSync(media); writeFileSync(join(media, 'installation'), 'this\n');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { email: 'kit@example.test', password: 'synthetic password 2' }, SITE = 'ninefold-yard';
let state: Installation, on: Running, owner: string, other: string;
const get = (cookie: string | undefined, path: string) => on.http('GET', path, { cookie }), post = (cookie: string | undefined, path: string, body: unknown, more: object = {}) => on.http('POST', path, { cookie, body, ...more });
const add = (cookie: string | undefined, operationId: string, body: Buffer | string, name = 'Price list', more: object = {}) => post(cookie, `/api/documents?${new URLSearchParams({ name, operationId })}`, body, { 'content-type': 'application/octet-stream', ...more });
const documents = async (cookie: string) => (await get(cookie, '/api/documents')).json.documents as any[];
const pdf = (words: string, size = 0) => PDF.replace('Price list', words).replace('stream\n', `stream\n${'%'.repeat(size)}\n`);
const files = () => existsSync(media) ? readdirSync(media, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => f.name) : [];
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
before(async () => {
  state = await bare(); on = await run(state, entry, { documents: kept });
  assert.equal((await post(undefined, '/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  owner = await on.signIn(ada); await addColleague(state.database, state.secret, SITE, kit); other = await on.signIn(kit);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(dir, { recursive: true, force: true }); });

test('a document is added once, listed for everyone who uses the site, and comes back as it was', async () => {
  const made = await add(other, 'one', PDF, ' Price list '), { id } = made.json;
  assert.deepEqual([made.status, made.json], [201, { id, label: 'Price list', type: 'pdf', bytes: PDF.length }]);
  assert.deepEqual((await Promise.all([add(other, 'one', PDF), add(other, 'one', PDF)])).map(r => r.json), [made.json, made.json]);
  assert.deepEqual([(await add(other, 'one', pdf('Other'))).status, (await add(other, 'one', PDF, 'Port')).json], [409, { error: 'mismatch' }]);
  const all = (await get(owner, '/api/documents')).json;
  assert.deepEqual([all.mayAdd, all.limits, { ...all.documents[0], at: '' }], [true, limits, { id, label: 'Price list', revision: 0, type: 'pdf', bytes: PDF.length, at: '', by: 'Kit Example', mayRemove: true, used: false, uses: [] }]);
  const file = await get(owner, `/api/documents/${id}/file`);
  assert.equal(file.text, PDF); assert.deepEqual(['content-type', 'content-length', 'content-disposition', 'x-content-type-options', 'cache-control'].map(h => file.headers[h]), ['application/pdf', String(PDF.length), `inline; filename="Price list.pdf"; filename*=UTF-8''Price%20list.pdf`, 'nosniff', 'no-store']);
  const word = (await add(owner, 'word', docx(), 'Terms')).json; assert.equal(word.type, 'docx');
  const sent = await get(owner, `/api/documents/${word.id}/file`); assert.match(sent.headers['content-disposition'], /^attachment; filename="Terms\.docx"/);
  assert.equal((await post(owner, `/api/documents/${id}`, { base: 0, label: 'Prices' })).json.status, 'saved'); assert.match((await get(other, `/api/documents/${id}/file`)).headers['content-disposition'], /Prices\.pdf/);
  for (const odd of [{ base: 1 }, { base: '1', label: 'x' }, { base: 1, label: 'x', type: 'exe' }, null]) assert.deepEqual((await post(owner, `/api/documents/${id}`, odd)).json, { status: 'invalid' });
});

test('nobody else gets one, by any address', async () => {
  const [{ id }] = await documents(owner) as [any], at = `/api/documents/${id}`;
  for (const path of ['/api/documents', `${at}/file`]) assert.equal((await get(undefined, path)).status, 401, path);
  assert.equal((await add(undefined, 'x', PDF)).status, 401); assert.equal((await add(owner, 'x', PDF, 'x', { origin: 'http://elsewhere.example' })).status, 403);
  assert.equal((await on.http('GET', `${at}/file`, { cookie: owner, 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const path of ['/api/documents/none/file', '/api/documents/..%2f..%2fstate.json/file', `${at}/other`, at, `/api/documents/${hash(PDF)}/file`]) assert.equal((await get(owner, path)).status, 404, path);
});

test('what isn’t a document, or has no room, is refused in words, and leaves nothing on the disk', async () => {
  const before = files().length, refused = async (body: Buffer | string, name?: string) => { const r = await add(owner, 'no', body, name); assert.match(r.json.message, /^[A-Z].*\.$/, r.text); return [r.status, r.json.error, r.json.message]; };
  assert.deepEqual((await refused('<!doctype html><script>', 'list.pdf')).slice(0, 2), [422, 'kind']); assert.deepEqual((await refused('')).slice(0, 2), [422, 'empty']); assert.deepEqual((await refused(PDF.slice(0, 50))).slice(0, 2), [422, 'damaged']);
  assert.deepEqual((await refused(docx([['word/vbaProject.bin', 'x']]))).slice(0, 2), [422, 'macros']); assert.deepEqual((await refused(PDF, 'a\nb')).slice(0, 2), [422, 'name']);
  assert.deepEqual(await refused(pdf('x', 60_000)), [413, 'too-large', 'A document can take up 50 kB at most. Many programs can save a PDF smaller, for example for the web.']);
  assert.equal((await add(owner, 'no', Buffer.alloc(8_000_000, 37))).status, 413, 'with an answer, and not a broken connection');
  assert.equal(files().length, before);
  const [one, two] = [await add(owner, 'a', pdf('a', 49_000)), await add(owner, 'b', pdf('b', 49_000))]; assert.deepEqual([one.status, two.status], [201, 201]);
  const full = await refused(pdf('c', 49_000)); assert.deepEqual([full[0], full[1]], [507, 'all']); assert.match(full[2]!, /120 kB/);
  for (const { json: { id } } of [one, two]) assert.equal((await post(owner, `/api/documents/${id}/remove`, {})).json.status, 'removed');
});

test('an upload that breaks off leaves nothing, and a slow one is waited for', async () => {
  const before = files().length, at = new URL(on.origin), begin = (operationId: string) => request({ host: '127.0.0.1', port: at.port, method: 'POST', path: `/api/documents?name=Slow&operationId=${operationId}`, headers: { host: at.host, origin: on.origin, cookie: owner, 'content-type': 'application/octet-stream', 'content-length': PDF.length } });
  const lost = begin('lost'); lost.on('error', () => {}); lost.write(PDF.slice(0, 100)); await new Promise(r => setTimeout(r, 200)); lost.destroy();
  for (let i = 0; i < 50 && files().length > before; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(files().length, before);
  const slow = begin('slow'), answered = new Promise<number>(ok => slow.on('response', res => { res.resume(); ok(res.statusCode!); }));
  slow.write(PDF.slice(0, 100)); await new Promise(r => setTimeout(r, 300)); slow.end(PDF.slice(100)); assert.equal(await answered, 201);
});

test('a full disk and a folder that is gone are said, and nothing else stops', async () => {
  const none = await run(state, entry, { documents: { store: null, limits } }), full = await run(state, entry, { documents: { store: fileStore(media, { spare: Number.MAX_SAFE_INTEGER }), limits } });
  try {
    for (const [server, status, error] of [[none, 503, 'away'], [full, 507, 'disk']] as const) {
      const cookie = owner, r = await server.http('POST', '/api/documents?name=x&operationId=y', { cookie, body: PDF, 'content-type': 'application/octet-stream' });
      assert.deepEqual([r.status, r.json.error], [status, error]); assert.ok((await server.http('GET', '/api/documents', { cookie })).json.documents.length); assert.equal((await server.http('GET', '/api/pictures', { cookie })).status, 200);
    }
  } finally { await none.stop(); await full.stop(); }
});

test('the bytes go a week after nothing has them any more, and never before', async () => {
  const pool = draftsPool(forServing(state.database)), at = (h: string) => join(media, h.slice(0, 2), h), old = (h: string) => utimesSync(at(h), new Date(0), new Date(0)), DAY = 86_400_000, now = Date.now();
  const after = (days: number) => sweep(pool, kept, () => now + days * DAY), left = () => files().filter(f => /^[0-9a-f]{64}$/.test(f)).length;
  try {
    const [stays, goes, orphan] = ['stays', 'goes', 'orphan'].map(w => pdf(w)) as [string, string, string];
    await add(owner, 'stays', stays); const { id } = (await add(owner, 'goes', goes)).json; await kept.store.put((async function* () { yield Buffer.from(orphan); })(), 1e6);
    for (const f of [stays, goes, orphan]) old(hash(f)); const all = left();
    assert.deepEqual([await after(0), await after(6), left()], [0, 0, all], 'one that nobody ever named has its week too, because this database may be an earlier copy');
    // A day later it is needed again, so its week begins anew.
    const later = (await add(owner, 'orphan', orphan)).json; old(hash(orphan)); assert.equal(await after(7), 0);
    for (const one of [id, later.id]) assert.equal((await post(owner, `/api/documents/${one}/remove`, {})).json.status, 'removed'); assert.equal((await get(owner, `/api/documents/${id}/file`)).status, 404);
    assert.equal(await after(8), 0, 'they were taken out only now'); await on.admin.query('ALTER TABLE drafts.document_ends DISABLE TRIGGER keep_pictures'); await on.admin.query("UPDATE drafts.document_ends SET at = at - interval '2 days'");
    assert.deepEqual([await after(9), await after(15)], [0, 0]); assert.equal(await sweep(pool, { ...kept, ours: async () => false }, () => now + 99 * DAY), 0, 'not in a folder that isn’t ours');
    assert.equal(await after(16), 2); assert.ok(!existsSync(at(hash(goes)))); assert.ok(existsSync(at(hash(stays)))); assert.equal(left(), all - 2);
    writeFileSync(join(media, 'unneeded.json'), '{"half'); assert.equal(await after(99), 0, 'a list that can’t be read begins anew');
  } finally { await pool.end(); }
});

test('one that is refused leaves nothing behind, and takes nothing from a document with the same bytes', async () => {
  const small = await run(state, entry, { documents: { ...kept, limits: { each: 50_000, all: 1 } } }), before = files().length;
  try {
    const cookie = owner, send = (operation: string, body: string | Buffer) => small.http('POST', `/api/documents?name=x&operationId=${operation}`, { cookie, body, 'content-type': 'application/octet-stream' });
    assert.deepEqual((await Promise.all(Array.from({ length: 8 }, (_, n) => send(`full-${n}`, pdf(`full ${n % 2}`, 20_000))))).map(r => r.status), Array(8).fill(507)); assert.equal(files().length, before);
  } finally { await small.stop(); }
  // As a later version could be, which takes less than this one.
  const odd = Buffer.from('not a document'); await kept.store.put((async function* () { yield odd; })(), 1e6);
  assert.match((await on.admin.query("SELECT drafts.add_document($1, (SELECT owner FROM installation.installation), 'odd', 'Odd', 'pdf', $2, $3, 1000000000) AS said", [SITE, odd.length, hash(odd)])).rows[0].said, /^new /);
  assert.equal((await add(owner, 'odd-again', odd)).json.error, 'kind'); assert.ok(await kept.store.has(hash(odd)));
});

test('a folder that goes away while it runs takes no document, and no new one is made in its place', async () => {
  renameSync(media, `${media}-away`);
  try { const r = await add(owner, 'gone', pdf('gone')); assert.deepEqual([r.status, r.json.error, existsSync(media)], [503, 'away', false]); } finally { renameSync(`${media}-away`, media); }
  assert.equal((await add(owner, 'gone', pdf('gone'))).status, 201);
});

test('a request that never ends is ended, and an answer that takes long isn’t', async () => {
  const quick = await run(state, entry, { documents: { ...kept, limits: { each: 30_000_000, all: 90_000_000 } }, patience: 400 }), at = new URL(quick.origin);
  try {
    const cookie = owner, big = pdf('big', 20_000_000), made = await quick.http('POST', '/api/documents?name=Big&operationId=big', { cookie, body: big, 'content-type': 'application/octet-stream' }); assert.equal(made.status, 201, made.text);
    // Someone on a slow line reads for longer than a request may take to arrive.
    const got = await new Promise<number>((ok, no) => { let n = 0, first = true; request({ host: '127.0.0.1', port: at.port, path: `/api/documents/${made.json.id}/file`, headers: { host: at.host, cookie } }, res => { res.on('data', d => { n += d.length; if (first) { first = false; res.pause(); setTimeout(() => res.resume(), 1200); } }).on('close', () => ok(n)); }).on('error', no).end(); });
    assert.equal(got, big.length);
    for (const who of [undefined, cookie]) { // Without a session it has no time of its own, and with one a name that can’t be used has none either.
      const began = Date.now(); await new Promise<void>(ok => { const r = request({ host: '127.0.0.1', port: at.port, method: 'POST', path: '/api/documents?name=%0A&operationId=x', headers: { host: at.host, origin: quick.origin, ...(who ? { cookie: who } : {}), 'content-type': 'application/octet-stream', 'content-length': 1_000_000 } }); r.on('response', res => { res.resume(); }); r.on('error', () => {}); r.on('close', () => ok()); r.write('x'); const drip = setInterval(() => r.destroyed ? clearInterval(drip) : r.write('x'), 100); r.once('close', () => clearInterval(drip)); });
      assert.ok(Date.now() - began < 5000);
    }
  } finally { await quick.stop(); }
});

test('a refusal finishing cleanup cannot remove an identical concurrent upload', { timeout: 20_000 }, async () => {
  const barrier = () => {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
  };
  const removing = barrier(), release = barrier(), arrived = barrier();
  const body = pdf('same bytes in two requests');
  const small = await run(state, entry, { documents: { ...kept, limits: { each: limits.each, all: 1 },
    store: { ...kept.store, async remove(name: string, age: number) {
      removing.resolve(); await release.promise; return kept.store.remove(name, age);
    } } } });
  const normal = await run(state, entry, { documents: { ...kept, limits: { ...limits, all: 90_000_000 }, store: { ...kept.store,
    put: (from: AsyncIterable<Uint8Array>, limit: number, before?: (key: string) => Promise<void>) =>
      kept.store.put(from, limit, async key => { assert.ok(before); arrived.resolve(); await before(key); }) } } });
  const send = async (server: Running, operation: string) => server.http('POST', `/api/documents?name=x&operationId=${operation}`, {
    cookie: owner, body, 'content-type': 'application/octet-stream',
  });
  try {
    const rejected = send(small, 'race-small');
    await Promise.race([removing.promise, rejected.then(r => assert.fail('cleanup skipped: ' + r.status))]);
    const accepted = send(normal, 'race-normal');
    await Promise.race([arrived.promise, accepted.then(r => assert.fail('reservation skipped: ' + r.status))]);
    release.resolve();
    assert.equal((await rejected).status, 507);
    const made = await accepted;
    assert.equal(made.status, 201);
    assert.equal((await get(owner, `/api/documents/${made.json.id}/file`)).text, body);
  } finally { release.resolve(); await Promise.all([small.stop(), normal.stop()]); }
});
