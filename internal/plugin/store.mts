import { constants as flags, promises as fs } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { validatePlugins } from './validate.mts';

type Pin = ReturnType<typeof validatePlugins>[number];
type Installed = Pin & { state: 'off' };
const digest = /^[0-9a-f]{64}$/;
const limit = 32;
const lock = '.installing';

function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

async function privateDirectory(path: string) {
  const stat = await fs.lstat(path);
  requireThat(stat.isDirectory() && stat.uid === process.getuid?.() && (stat.mode & 0o777) === 0o700,
    'Choose a private directory owned by this account with mode 0700.');
}

async function flush(path: string) {
  const dir = await fs.open(path, flags.O_RDONLY | flags.O_DIRECTORY | flags.O_NOFOLLOW);
  try { await dir.sync(); } finally { await dir.close(); }
}

// The operator supplies a stationary directory under a trusted parent. Node's
// pathname operations cannot hold a parent descriptor across the whole walk.
async function capture(folder: string, stored = false) {
  await privateDirectory(folder);
  const files = new Map<string, Buffer>();
  let entries = 0, left = 4 * 1024 * 1024;
  async function walk(dir: string, prefix: string, depth: number) {
    requireThat(depth <= 8, 'Too many folder levels.');
    const before = await fs.lstat(dir, { bigint: true });
    const stream = await fs.opendir(dir);
    let count = 0;
    for await (const { name } of stream) {
      count++;
      requireThat(++entries <= 256 && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name) && !name.endsWith('.'),
        'Invalid package name or too many entries.');
      const at = join(dir, name), path = prefix + name;
      const was = await fs.lstat(at, { bigint: true });
      if (was.isDirectory()) {
        if (stored) await privateDirectory(at);
        await walk(at, path + '/', depth + 1);
        continue;
      }
      requireThat(was.isFile() && was.nlink === 1n, 'Expected an ordinary file without links.');
      if (stored) requireThat(was.uid === before.uid && (was.mode & 0o777n) === 0o400n, 'Unsafe stored file mode or owner.');
      const size = Number(was.size);
      requireThat(size <= (path === 'plugin.json' ? 65536 : 1048576) && (left -= size) >= 0, 'Package size limit exceeded.');
      const handle = await fs.open(at, flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK);
      try {
        const now = await handle.stat({ bigint: true });
        requireThat(now.isFile() && now.dev === was.dev && now.ino === was.ino && now.ctimeNs === was.ctimeNs &&
          now.nlink === 1n && now.size === was.size, 'Package changed during capture.');
        const bytes = Buffer.alloc(size + 1);
        let n = 0;
        while (n < bytes.length) {
          const { bytesRead } = await handle.read(bytes, n, bytes.length - n, n);
          if (!bytesRead) break;
          n += bytesRead;
        }
        requireThat(n === size && (await handle.stat({ bigint: true })).ctimeNs === now.ctimeNs, 'File changed during capture.');
        files.set(path, bytes.subarray(0, n));
      } finally { await handle.close(); }
    }
    const after = await fs.lstat(dir, { bigint: true });
    requireThat(before.dev === after.dev && before.ino === after.ino && before.ctimeNs === after.ctimeNs, 'Directory changed during capture.');
    requireThat(!stored || count, 'Unexpected empty directory in stored package.');
  }
  await walk(folder, '', 0);
  // One captured map feeds every path, guide, contract, capability and hash
  // check. Reopening by name with a second parser could check different bytes.
  const [pin] = validatePlugins([files]);
  return { files, pin: pin! };
}

/** Read one reviewed retained package, using the same stationary capture as installation.
 * The host supplies an exact trusted digest, never a caller-supplied path. This grants no activation.
 */
export async function captureStoredPackage(store: string, expected: string) {
  requireThat(typeof expected === 'string' && digest.test(expected), 'Expected a reviewed package digest.');
  const root = resolve(store);
  await privateDirectory(root);
  const snapshot = await capture(join(root, 'off-' + expected), true);
  requireThat(snapshot.pin.digest === expected, 'Stored package digest mismatch.');
  return snapshot;
}

/** Preview identity and digest with the same reader used on the stored copy. */
export async function lookPlugin(source: string): Promise<Pin> {
  return (await capture(resolve(source))).pin;
}

async function verify(folder: string, expected: string, original?: ReadonlyMap<string, Buffer>) {
  const { pin, files } = await capture(folder, true);
  requireThat(pin.digest === expected, 'Stored package digest mismatch.');
  if (original) {
    requireThat(files.size === original.size, 'Package file count changed.');
    for (const [name, bytes] of original) {
      requireThat(files.get(name)?.equals(bytes), 'Package bytes changed while copying.');
    }
  }
  return pin;
}

function compatible(history: Pin[], pin: Pin) {
  for (const other of history) {
    if (other.id !== pin.id) continue;
    requireThat(other.publisher === pin.publisher, 'Package publisher conflict.');
    requireThat(other.version !== pin.version || other.digest === pin.digest, 'Different bytes for an installed version.');
  }
}

async function inventory(root: string, locked: boolean) {
  const pins: Pin[] = [];
  const stream = await fs.opendir(root);
  for await (const { name } of stream) {
    if (locked && name === lock) continue;
    requireThat(name.startsWith('off-') && digest.test(name.slice(4)) && pins.length < limit,
      'Unexpected store contents, interrupted installation or too many packages.');
    const pin = await verify(join(root, name), name.slice(4));
    compatible(pins, pin);
    pins.push(pin);
  }
  return pins;
}

/** Recheck every record. A concurrent install can cause refusal or a stale list. */
export async function installedOff(store: string): Promise<Installed[]> {
  const root = resolve(store);
  await privateDirectory(root);
  const pins = await inventory(root, false);
  return pins.sort((a, b) => a.digest.localeCompare(b.digest)).map(pin => ({ ...pin, state: 'off' }));
}

async function writeCopy(folder: string, files: Map<string, Buffer>) {
  await fs.mkdir(folder, { mode: 0o700 });
  const dirs = new Set([folder]);
  for (const [path, bytes] of files) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir = folder;
    for (const part of parts) {
      dir = join(dir, part);
      if (!dirs.has(dir)) {
        await fs.mkdir(dir, { mode: 0o700 });
        dirs.add(dir);
      }
    }
    const handle = await fs.open(join(dir, name), 'wx', 0o400);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
  }
  for (const dir of [...dirs].reverse()) await flush(dir);
}

/** The directory entry is the complete off record. No writable index, grants or active pointer. */
export async function installOff(store: string, source: string, reviewedDigest: string): Promise<Installed> {
  requireThat(typeof reviewedDigest === 'string' && digest.test(reviewedDigest), 'Expected a reviewed package digest.');
  const root = resolve(store), input = resolve(source);
  await privateDirectory(root);
  await privateDirectory(input);
  const a = await fs.realpath(root), b = await fs.realpath(input);
  requireThat(a !== b && !a.startsWith(b + sep) && !b.startsWith(a + sep), 'Keep package and store separate.');
  const work = join(root, lock);
  await fs.mkdir(work, { mode: 0o700 });
  try {
    const { files, pin } = await capture(input);
    requireThat(pin.digest === reviewedDigest, 'Package changed since review.');
    const history = await inventory(root, true);
    compatible(history, pin);
    if (!history.some(other => other.digest === reviewedDigest)) {
      requireThat(history.length < limit, 'Package store full.');
      const copy = join(work, 'copy');
      await writeCopy(copy, files);
      await verify(copy, reviewedDigest, files);
      await fs.rename(copy, join(root, 'off-' + reviewedDigest));
      await flush(root);
    }
    return { ...pin, state: 'off' };
  } finally {
    await fs.rm(work, { recursive: true });
    await flush(root);
  }
}
