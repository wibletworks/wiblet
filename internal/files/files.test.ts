import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs, { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import { Damaged, fileStore, Full, Missing, TooLarge } from './files.ts';

const base = mkdtempSync(join(tmpdir(), 'wiblet-files-'));
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const fresh = (how?: Parameters<typeof fileStore>[1]) => { const root = join(base, String(n++)); return { root, store: fileStore(root, { spare: 0, ...how }) }; };
const hashOf = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
async function* pieces(...all: (string | Uint8Array)[]) { for (const p of all) yield typeof p === 'string' ? Buffer.from(p) : p; }
const text = async (stream: AsyncIterable<Uint8Array>) => { const all: Uint8Array[] = []; for await (const c of stream) all.push(c); return Buffer.concat(all).toString(); };
const everything = (root: string) => existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory()).map(f => join(f.parentPath, f.name).slice(root.length + 1)).sort() : [];
const DAY = 86_400_000;
const age = (file: string, days: number) => { const at = new Date(Date.now() - days * DAY); utimesSync(file, at, at); };

test('a file is kept under what it holds, and the same one again is one file', async () => {
  const { root, store } = fresh(), hash = hashOf('Price list');
  assert.deepEqual(await store.put(pieces('Price ', 'list'), 100), { hash, size: 10 });
  assert.deepEqual(await store.put(pieces('Price list'), 10), { hash, size: 10 });
  assert.deepEqual(everything(root), [`${hash.slice(0, 2)}/${hash}`]);
  assert.equal(await store.has(hash), true); assert.equal(await store.has(hashOf('x')), false);
  assert.equal(statSync(join(root, hash.slice(0, 2), hash)).mode & 0o077, 0, 'nobody else on this computer can read it');
  const all = []; for await (const f of store.list()) all.push(f);
  assert.deepEqual(all.map(({ hash, size }) => ({ hash, size })), [{ hash, size: 10 }]);
});

test('one that is too large, that breaks off, or that finds the disk full leaves nothing', async () => {
  const { root, store } = fresh();
  let read = 0;
  await assert.rejects(store.put((async function* () { for (;;) { read++; yield Buffer.alloc(1000); } })(), 5000), TooLarge);
  assert.equal(read, 6, 'it stops reading there');
  const lost = new Error('the connection was lost');
  await assert.rejects(store.put((async function* () { yield Buffer.from('half'); throw lost; })(), 100), error => error === lost);
  assert.deepEqual(everything(root), []);
  const full = fresh({ spare: Number.MAX_SAFE_INTEGER });
  await assert.rejects(full.store.put(pieces('x'), 100), Full);
  assert.deepEqual(everything(full.root), []);
});

test('a disk that fills up on the way is told apart from other errors', async () => {
  const { root, store } = fresh(), one = await open(join(base, 'any'), 'w'), handles = Object.getPrototypeOf(one);
  await one.close();
  for (const [code, is] of [['ENOSPC', Full], ['EDQUOT', Full], ['EIO', Error]] as const) {
    const broken = mock.method(handles, 'write', async () => { throw Object.assign(new Error(code), { code }); });
    try { await assert.rejects(store.put(pieces('x'), 100), error => (error as Error).constructor === is); } finally { broken.mock.restore(); }
  }
  assert.deepEqual(everything(root), []);
});

test('part of a file can be read, and never outside it', async () => {
  const { root, store } = fresh(), { hash } = await store.put(pieces('0123456789'), 100);
  const file = await store.open(hash);
  assert.equal(file.size, 10);
  assert.equal(await text(file.read(2, 4)), '234');
  assert.equal(await text((await store.open(hash)).read()), '0123456789');
  await assert.rejects(store.open(hashOf('nothing')), Missing);
  for (const odd of ['', '../x', `${hash}/`, hash.toUpperCase(), `${hash}\n`]) await assert.rejects(store.open(odd), Missing);
  const nobody = mock.method(fs, 'open', async () => { throw Object.assign(new Error('EMFILE'), { code: 'EMFILE' }); });
  try { await assert.rejects(store.open(hash), { code: 'EMFILE' }); } finally { nobody.mock.restore(); } // Not the file’s fault.
  // Something else under its name is not it.
  rmSync(join(root, hash.slice(0, 2), hash)); symlinkSync('/etc/hostname', join(root, hash.slice(0, 2), hash));
  await assert.rejects(store.open(hash), Damaged); await assert.rejects(store.whole(hash), Damaged);
});

test('a damaged file is said to be, and adding it again mends it', async () => {
  const { root, store } = fresh(), { hash } = await store.put(pieces('0123456789'), 100), at = join(root, hash.slice(0, 2), hash);
  assert.equal(await store.whole(hash), 10);
  chmodSync(at, 0o600); writeFileSync(at, '0123456780');
  await assert.rejects(store.whole(hash), Damaged);
  await store.put(pieces('0123456789'), 100);
  assert.equal(await store.whole(hash), 10);
  await assert.rejects(store.whole(hashOf('x')), Missing);
});

test('removing takes only one that nobody has added lately', async () => {
  const { root, store } = fresh(), { hash } = await store.put(pieces('old'), 100), at = join(root, hash.slice(0, 2), hash);
  assert.equal(await store.remove(hash, DAY), false); assert.equal(await store.has(hash), true);
  age(at, 2);
  await store.put(pieces('old'), 100); // Someone adds it again just before.
  assert.equal(await store.remove(hash, DAY), false); assert.equal(await store.whole(hash), 3);
  age(at, 2);
  assert.equal(await store.remove(hash, DAY), true); assert.deepEqual(everything(root), []);
  assert.equal(await store.remove(hash, DAY), false, 'nor twice');
});

test('adding a file while it is removed never loses it, wherever the two meet', async () => {
  // Another `put` before and after every step that `remove` takes on the disk, one at a time.
  for (const [step, when] of ['lstat', 'mkdir', 'rename', 'unlink'].flatMap(s => [[s, 'before'], [s, 'after']] as const)) for (let nth = 1; nth <= 2; nth++) {
    const { root, store } = fresh(), hash = hashOf('same'), at = join(root, hash.slice(0, 2), hash), real = (fs as any)[step].bind(fs);
    await store.put(pieces('same'), 100); age(at, 2);
    let count = 0, added = false;
    const met = mock.method(fs as any, step, async (...all: unknown[]) => {
      const mine = !added && ++count === nth;
      if (mine) added = true;
      if (mine && when === 'before') await store.put(pieces('same'), 100);
      try { return await real(...all); } finally { if (mine && when === 'after') await store.put(pieces('same'), 100); }
    });
    try { await store.remove(hash, DAY); } finally { met.mock.restore(); }
    if (added) assert.equal(await store.whole(hash), 4, `${when} ${step} ${nth}`);
  }
});

test('two that remove the same file at once don’t lose one that was added between them', async () => {
  const { root, store } = fresh(), hash = hashOf('same'), at = join(root, hash.slice(0, 2), hash);
  await store.put(pieces('same'), 100); age(at, 2);
  const real = { mkdir: fs.mkdir.bind(fs), rename: fs.rename.bind(fs), unlink: fs.unlink.bind(fs) }, gate = () => { let open!: () => void; return { shut: new Promise<void>(r => { open = r; }), open }; };
  const slow = gate(), checked = gate(), first = gate(), leaving = gate();
  let asked = 0, gone = 0;
  const mocks = [mock.method(fs, 'mkdir', async (...a: any[]) => { if (++asked === 1) { checked.open(); await slow.shut; } return (real.mkdir as any)(...a); }), mock.method(fs, 'unlink', async (...a: any[]) => { if (++gone === 1) { leaving.open(); await first.shut; } return (real.unlink as any)(...a); }),
    mock.method(fs, 'rename', async (...a: any[]) => { await (real.rename as any)(...a); if (String(a[1]).endsWith('.going') && gone) { first.open(); await new Promise(r => setTimeout(r, 30)); } })];
  try {
    const second = store.remove(hash, DAY); await checked.shut; // It has seen that the file is old.
    const one = store.remove(hash, DAY); await leaving.shut;
    await store.put(pieces('same'), 100);
    slow.open(); await Promise.all([one, second]);
  } finally { for (const m of mocks) m.mock.restore(); }
  assert.equal(await store.whole(hash), 4);
});

test('it is on disk before it has its name, and its name is on disk before anyone hears of it', async () => {
  const { store } = fresh(), one = await open(join(base, 'any'), 'w'), handles = Object.getPrototypeOf(one), said: string[] = [];
  await one.close();
  const real = { sync: handles.sync, rename: fs.rename.bind(fs), write: handles.write };
  const mocks = [mock.method(handles, 'sync', function (this: unknown) { said.push('flush'); return real.sync.call(this); }), mock.method(fs, 'rename', (a: string, b: string) => { said.push('name'); return real.rename(a, b); }),
    // A system may take fewer bytes than it was given.
    mock.method(handles, 'write', function (this: unknown, data: Uint8Array, from: number) { return real.write.call(this, data, from, Math.min(3, data.length - from)); })];
  let hash: string;
  try { ({ hash } = await store.put(pieces('0123456789'), 100)); } finally { for (const m of mocks) m.mock.restore(); }
  assert.deepEqual(said, ['flush', 'flush', 'name', 'flush']); assert.equal(await store.whole(hash), 10);
});

test('it goes on asking whether there is room, and lets go of what it was given', async () => {
  const { root, store } = fresh({ spare: 1000 }); let asked = 0, let_go = 0;
  const room = mock.method(fs, 'statfs', async () => ({ bsize: 1, bavail: ++asked > 2 ? 10 : 1e12 }) as any);
  try { await assert.rejects(store.put((async function* () { try { for (;;) yield Buffer.alloc(1_000_000); } finally { let_go++; } })(), 1e12), Full); } finally { room.mock.restore(); }
  assert.equal(let_go, 1); assert.deepEqual(everything(root), []);
  // One that has failed before anyone reads it is an ordinary error.
  await assert.rejects(store.put(createReadStream(join(base, 'none')), 100), { code: 'ENOENT' });
  await assert.rejects(store.put(pieces('x'), NaN), TooLarge);
  await assert.rejects(store.put(pieces('xx'), 1), TooLarge); assert.equal((await store.put(pieces('x'), 1)).size, 1);
  const { hash } = await store.put(pieces(), 0); assert.equal(await text((await store.open(hash)).read()), '');
});

test('no file stays open', { skip: process.platform !== 'linux' }, async () => {
  const held = () => readdirSync('/proc/self/fd').length, { store } = fresh(), { hash } = await store.put(pieces('0123456789'), 100), before = held();
  for (let i = 0; i < 4; i++) { // More, and the clearing of memory would hide what was left open.
    await store.put(pieces('0123456789'), 100); await store.put(pieces('more than that'), 3).catch(() => {}); await store.whole(hash);
    await text((await store.open(hash)).read(5, 2)); await (await store.open(hash)).close();
    const left = (await store.open(hash)).read(); left.destroy(); await new Promise<void>(ok => left.once('close', () => ok()));
  }
  assert.ok(held() <= before + 1);
});

test('what a crash left is cleared, and one that was being removed comes back', async () => {
  const { root, store } = fresh(), { hash } = await store.put(pieces('kept'), 100), at = join(root, hash.slice(0, 2), hash);
  writeFileSync(join(root, 'new', 'half'), 'x'); writeFileSync(join(root, 'new', 'old-half'), 'x'); age(join(root, 'new', 'old-half'), 2);
  renameSync(at, join(root, 'new', `${hash}.x.going`));
  mkdirSync(join(root, 'new', 'folder')); age(join(root, 'new', 'folder'), 2);
  writeFileSync(join(root, 'installation'), 'someone else’s'); // Not ours to judge.
  await store.clear();
  assert.deepEqual(everything(root), [`${hash.slice(0, 2)}/${hash}`, 'installation', 'new/half'].sort(), 'one that is still being written stays');
  const all = []; for await (const f of store.list()) all.push(f.hash);
  assert.deepEqual(all, [hash]);
  await fresh().store.clear(); // Nothing there yet.
});

test('a program that is killed while it writes leaves no file that looks whole', async () => {
  const { root, store } = fresh(), code = `import { fileStore } from ${JSON.stringify(new URL('./files.ts', import.meta.url).href)};
    await fileStore(process.argv[1], { spare: 0 }).put((async function* () { for (;;) { yield Buffer.alloc(100_000); process.stdout.write('.'); await new Promise(r => setTimeout(r, 1)); } })(), 1e12);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code, root], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(ok => child.stdout.once('data', ok)); child.kill('SIGKILL'); await new Promise(ok => child.once('exit', ok));
  for await (const _ of store.list()) assert.fail('it is listed');
  assert.equal(everything(root).length, 1);
});

test('a large file never lies in memory whole', () => {
  // 300 MB written, checked and read by a program that may use 64 MB.
  const root = join(base, 'large'), code = `import { fileStore } from ${JSON.stringify(new URL('./files.ts', import.meta.url).href)};
    const store = fileStore(process.argv[1], { spare: 0 }), piece = Buffer.alloc(1_000_000, 7);
    const { hash } = await store.put((async function* () { for (let i = 0; i < 300; i++) yield piece; })(), 300_000_000);
    await store.whole(hash); let size = 0; for await (const c of (await store.open(hash)).read()) size += c.length;
    process.stdout.write(size + ' ' + Math.round(process.resourceUsage().maxRSS / 1000));`;
  const [size, most] = execFileSync(process.execPath, ['--max-old-space-size=48', '--input-type=module', '-e', code, root], { encoding: 'utf8' }).split(' ').map(Number);
  assert.equal(size, 300_000_000); assert.ok(most! < 200, `${most} MB`);
  rmSync(root, { recursive: true });
});
