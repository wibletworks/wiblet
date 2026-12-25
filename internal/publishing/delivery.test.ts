import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { promises as fs, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileStore } from '../files/files.ts';
import { canonical, digestOf, NotSwitched, readDelivery, sha256, Unreadable, writeDelivery, type Bundle, type Manifest, type Next, type Step } from './delivery.ts';

const made: string[] = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true }); });
const place = () => { const dir = mkdtempSync(join(tmpdir(), 'wiblet-delivery-')); made.push(dir); return dir; };

function bundle(words: string): Bundle {
  const page = Buffer.from(`<p>${words}</p>`), picture = Buffer.from('<svg/>'), missing = Buffer.from('<p>Not here</p>');
  const manifest: Manifest = { format: 1, content: sha256(words), design: sha256('design'), pages: [{ path: '/', label: 'Home', file: sha256(page) }],
    media: [{ path: '/media/a.svg', type: 'image/svg+xml', file: sha256(picture) }], missing: sha256(missing) };
  return { digest: digestOf(manifest), manifest, files: new Map([page, picture, missing].map(f => [sha256(f), f])) };
}
const next = (b: Bundle, expected: number, more: Partial<Next> = {}): Next => ({ expected, bundle: b.digest, approved: { candidateId: 'c-1', digest: 'd', approval: '1', policy: 'p1' }, operationId: 'op', actor: 'kit', by: 'Kit', at: '2026-12-24T09:00:00Z', ...more });
const fine = async () => {};
const words = async (root: string) => {
  const site = readDelivery(root), live = await site.live();
  return live && (await site.file((await site.manifest(live.bundle)).pages[0]!.file)).toString();
};

test('nothing is live before the first switch, and each switch is one generation later', async () => {
  const root = place(), [a, b] = [bundle('A'), bundle('B')], site = writeDelivery(root);
  assert.equal(await site.live(), null);
  assert.deepEqual([await site.activate(a, next(a, -1), fine), await site.activate(b, next(b, 0), fine)].map(r => [r.generation, r.releaseId]), [[0, 't-0'], [1, 't-1']]);
  assert.equal(await words(root), '<p>B</p>');
  // The same bytes again are still a later switch, so an approval given before it no longer fits.
  assert.equal((await site.activate(a, next(a, 1), fine)).generation, 2);
  await assert.rejects(site.activate(b, next(b, 0), fine), NotSwitched);
  assert.equal(await words(root), '<p>A</p>');
  assert.deepEqual((await site.since(0)).map(r => r.generation), [1, 2]);
});

test('a refusal at the last moment leaves what was live, and its record counts for nothing', async () => {
  const root = place(), [a, b] = [bundle('A'), bundle('B')], site = writeDelivery(root);
  await site.activate(a, next(a, -1), fine);
  await assert.rejects(site.activate(b, next(b, 0), async () => { throw new Error('approval withdrawn'); }), /withdrawn/);
  assert.equal(await words(root), '<p>A</p>');
  assert.equal(readdirSync(join(root, 'records')).length, 2, 'the record was written');
  assert.deepEqual((await site.since(-1)).map(r => r.generation), [0], 'and nothing reaches it');
  assert.equal((await site.activate(b, next(b, 0, { operationId: 'again' }), fine)).operationId, 'again');
});

test('a changed or missing file is an error, never an answer', async () => {
  const root = place(), a = bundle('A'), site = writeDelivery(root);
  await site.activate(a, next(a, -1), fine);
  const file = join(root, 'files', a.manifest.pages[0]!.file);
  writeFileSync(file, '<p>Changed</p>');
  await assert.rejects(words(root), Unreadable);
  await site.activate(a, next(a, 0), fine); // Going live again puts the right bytes back.
  assert.equal(await words(root), '<p>A</p>');
  const pointer = readFileSync(join(root, 'pointer.json'), 'utf8');
  for (const damaged of ['{', '{}', JSON.stringify({ ...JSON.parse(pointer), sha256: '0'.repeat(64) }), JSON.stringify({ record: '../pointer.json', sha256: '0'.repeat(64) })]) {
    writeFileSync(join(root, 'pointer.json'), damaged);
    await assert.rejects(site.live(), Unreadable);
    await assert.rejects(site.activate(a, next(a, 1), fine), Error, 'an unknown state is never written over');
  }
  writeFileSync(join(root, 'pointer.json'), pointer);
  assert.equal(await words(root), '<p>A</p>');
});

test('of many files, exactly those that are lost or damaged are written again, and each is read back', async () => {
  const root = place(), site = writeDelivery(root), one = bundle('One'), files = new Map(one.files);
  const pages = Array.from({ length: 100 }, (_, n) => { const page = Buffer.from(`<p>Page ${n}</p>`); files.set(sha256(page), page); return { path: `/${n}`, label: `${n}`, file: sha256(page) }; });
  const manifest = { ...one.manifest, pages }, many: Bundle = { digest: digestOf(manifest), manifest, files };
  await site.activate(many, next(many, -1), fine);
  const at = (n: number) => join(root, 'files', pages[n]!.file), kept = statSync(at(50)).ino;
  for (const n of [0, 41, 99]) writeFileSync(at(n), 'Changed');
  rmSync(at(7));
  await site.activate(many, next(many, 0), fine);
  for (const { file } of pages) assert.deepEqual(await site.file(file), files.get(file));
  assert.equal(statSync(at(50)).ino, kept, 'what was right stays as it is');
  files.delete(pages[60]!.file);
  await assert.rejects(site.activate(many, next(many, 1), fine), /incomplete/);
  assert.equal((await site.live())!.generation, 1);
});

test('a file that goes bad right after it was written stops the switch', async () => {
  const root = place(), site = writeDelivery(root), one = bundle('One'), files = new Map(one.files);
  await site.activate(one, next(one, -1), fine);
  const pages = Array.from({ length: 50 }, (_, n) => { const page = Buffer.from(`<p>Page ${n}</p>`); files.set(sha256(page), page); return { path: `/${n}`, label: `${n}`, file: sha256(page) }; });
  const manifest = { ...one.manifest, pages }, many: Bundle = { digest: digestOf(manifest), manifest, files }, first = join(root, 'files', pages[0]!.file);
  // Files are written one after the other, so the first is there, whole, long before the last. Nothing else reads it again before the switch.
  let over = false, bad = false;
  const damage = (async () => { while (!over && !existsSync(first)) await new Promise(done => setImmediate(done)); if (!over) { assert.ok(!existsSync(join(root, 'files', pages[49]!.file))); writeFileSync(first, 'Changed'); bad = true; } })();
  const said = await site.activate(many, next(many, 0), fine).then(() => 'switched', (error: unknown) => error); over = true; await damage;
  assert.ok(bad); assert.ok(said instanceof Unreadable, String(said));
  assert.equal(await words(root), '<p>One</p>');
});

test('a release with a wrong or absent file is never staged as live', async () => {
  const root = place(), a = bundle('A'), site = writeDelivery(root);
  for (const files of [new Map(), new Map([...a.files].map(([k]) => [k, Buffer.from('other')]))]) await assert.rejects(site.activate({ ...a, files }, next(a, -1), fine), /incomplete/);
  await assert.rejects(site.activate({ ...a, digest: bundle('B').digest }, next(a, -1), fine), /digest/);
  assert.equal(await site.live(), null);
});

test('the digest does not depend on the order of keys', () => {
  assert.equal(canonical({ b: 1, a: [{ d: 1, c: 2 }] }), '{"a":[{"c":2,"d":1}],"b":1}');
});

/** A writer in its own process, which stops itself dead at one step. */
async function writer(root: string, step: Step, signal: 'SIGKILL' | 'SIGSTOP') {
  const script = join(root, `${step}.mjs`), b = bundle('B');
  writeFileSync(script, `import { writeDelivery } from ${JSON.stringify(new URL('./delivery.ts', import.meta.url).href)};
    const files = new Map(${JSON.stringify([...b.files].map(([k, v]) => [k, v.toString()]))}.map(([k, v]) => [k, Buffer.from(v)]));
    const site = writeDelivery(${JSON.stringify(root)}, async s => { if (s === '${step}') { process.stdout.write('here'); await new Promise(r => setTimeout(r, 50)); process.kill(process.pid, '${signal}'); await new Promise(r => setTimeout(r, 200)); } });
    await site.activate({ digest: ${JSON.stringify(b.digest)}, manifest: ${JSON.stringify(b.manifest)}, files }, ${JSON.stringify(next(b, 0))}, async () => {});`);
  const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(child.stdout, 'data');
  return child;
}

for (const [step, live] of [['staged', 'A'], ['recorded', 'A'], ['checked', 'A'], ['switched', 'B']] as const) test(`a writer killed when it has ${step} leaves ${live} live, and the next one can go on`, async () => {
  const root = place(), [a, c] = [bundle('A'), bundle('C')], site = writeDelivery(root);
  await site.activate(a, next(a, -1), fine);
  await once(await writer(root, step, 'SIGKILL'), 'exit');
  assert.equal(await words(root), `<p>${live}</p>`);
  assert.equal(await site.busy(), false, 'the dead have no turn');
  const now = (await site.live())!.generation;
  assert.equal(now, live === 'B' ? 1 : 0);
  if (live === 'B') await assert.rejects(site.activate(c, next(c, 0), fine), NotSwitched, 'something approved against A can’t replace B');
  await site.activate(c, next(c, now), fine);
  assert.equal(await words(root), '<p>C</p>');
});

test('a damaged lock is named, and nobody goes past it', async () => {
  const root = place(), a = bundle('A'), site = writeDelivery(root);
  await site.activate(a, next(a, -1), fine);
  writeFileSync(join(root, 'writer.lock'), '');
  await assert.rejects(site.activate(a, next(a, 0), fine), (e: Error) => e instanceof Unreadable && /writer\.lock is damaged/.test(e.message));
  await assert.rejects(site.busy(), Unreadable);
  assert.equal(await words(root), '<p>A</p>');
});

test('a switch needs no other program, as in a container without one', { skip: process.platform !== 'linux' }, async () => {
  const { PATH } = process.env, root = place();
  process.env.PATH = '/nowhere';
  try { await writeDelivery(root).activate(bundle('A'), next(bundle('A'), -1), fine); } finally { process.env.PATH = PATH; }
  assert.equal(await words(root), '<p>A</p>');
});

test('a paused writer keeps its turn, so nobody can go past it and be overwritten', async () => {
  const root = place(), [a, c] = [bundle('A'), bundle('C')], site = writeDelivery(root);
  await site.activate(a, next(a, -1), fine);
  const paused = await writer(root, 'recorded', 'SIGSTOP');
  await new Promise(r => setTimeout(r, 200));
  await assert.rejects(site.activate(c, next(c, 0), fine), NotSwitched);
  assert.equal(await site.busy(), true);
  const gone = once(paused, 'exit');
  paused.kill('SIGCONT'); await gone;
  assert.equal(await words(root), '<p>B</p>');
  await assert.rejects(site.activate(c, next(c, 0), fine), NotSwitched);
});

test('a large file is copied from where it is kept, checked, and never read whole by who sends it', async () => {
  const root = place(), kept = place(), bytes = Buffer.alloc(300_000, 'price '), hash = sha256(bytes), b = bundle('A'), store = fileStore(kept, { spare: 0 });
  await store.put((async function* () { yield bytes; })(), 1e6);
  const manifest: Manifest = { ...b.manifest, media: [...b.manifest.media, { path: `/files/${hash}/Price-list.pdf`, type: 'application/pdf', file: hash, size: bytes.length, name: 'Price list' }] }, large: Bundle = { ...b, manifest, digest: digestOf(manifest), large: store };
  const site = writeDelivery(root), part = async (size = bytes.length) => { const open = await readDelivery(root).open(hash, size), got: Buffer[] = []; for await (const p of open.read(6, 11)) got.push(p as Buffer); return Buffer.concat(got).toString(); };
  await assert.rejects(site.activate({ ...large, large: undefined } as never, next(large, -1), fine), /incomplete/); assert.equal(await site.live(), null);
  await site.activate(large, next(large, -1), fine); assert.equal(await part(), 'price '); await assert.rejects(part(5), Unreadable);
  // A reader that has checked it notices a change, and going live again mends it.
  const reader = readDelivery(root), file = join(root, 'files', hash); await (await reader.open(hash, bytes.length)).close();
  writeFileSync(file, Buffer.alloc(bytes.length, 'x')); await assert.rejects(reader.open(hash, bytes.length), Unreadable);
  await site.activate(large, next(large, 0), fine); assert.equal(await part(), 'price '); await (await reader.open(hash, bytes.length)).close();
  // Brought beforehand it is all there, and another place can have it too.
  const ahead = place(), early = writeDelivery(ahead); await early.prepare(large); assert.equal(await early.live(), null); assert.deepEqual(readdirSync(join(ahead, 'files')), [hash]); await early.activate({ ...large, large: undefined } as never, next(large, -1), fine); await writeDelivery(place()).prepare(b);
  // Once it is there, the place it came from isn’t needed. One that holds something else is no source, and leaves nothing behind.
  await site.activate({ ...large, large: undefined } as never, next(large, 1), fine);
  writeFileSync(join(kept, hash.slice(0, 2), hash), Buffer.alloc(bytes.length, 'y')); rmSync(file);
  await assert.rejects(site.activate(large, next(large, 2), fine), Unreadable); assert.deepEqual(readdirSync(join(root, 'files')).filter(f => f.endsWith('.new') || f === hash), []);
  assert.equal((await site.live())!.generation, 2);
});

test('a repair after open cannot vouch for the damaged file already in hand', async t => {
  const root = place(), reader = readDelivery(root), hash = sha256('RIGHT FILE');
  const path = join(root, 'files', hash), repair = join(root, 'repair');
  await fs.mkdir(join(root, 'files'));
  writeFileSync(path, 'WRONG FILE');
  writeFileSync(repair, 'RIGHT FILE');
  const open = fs.open.bind(fs);
  let replaced = false;
  t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const file = await open(...args);
    if (args[0] === path && !replaced) {
      replaced = true;
      await fs.rename(repair, path);
    }
    return file;
  });
  await assert.rejects(reader.open(hash, 10).then(file => file.close()), Unreadable);
  assert.ok(replaced);
  const good = await reader.open(hash, 10);
  let part = '';
  for await (const piece of good.read(1, 4)) part += piece;
  assert.equal(part, 'IGHT');
});
