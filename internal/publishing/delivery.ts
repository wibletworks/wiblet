import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs, type ReadStream } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

// What one destination serves, as files. `pointer.json` alone decides that. Nothing here knows about drafts,
// people’s rights or a database, so whatever reads it keeps working when management has stopped.

export interface Page { path: string; label: string; file: string; /** It has a form that sends to this site. Left out if not, so nothing changes for the others. */ sends?: true; /** It has [a place for search results](search.md). Left out if not, for the same reason. */ finds?: true; players?: ('youtube' | 'vimeo')[] }
/** With a `size` it is a large file, such as a document: never read whole into memory, and sent in parts. `name` is what a download of it is called, without its ending. */
export interface Media { path: string; type: string; file: string; size?: number; name?: string }
export type Large = Media & { size: number };
/** Everything a visitor can get, by the SHA-256 of its bytes. Its own digest names the whole release. */
export interface Manifest { format: 1; content: string; design: string; pages: Page[]; media: Media[]; missing: string }
/** Where large files come from, such as [the folder that management keeps them in](../files/README.md). */
export interface Source { open(hash: string): Promise<{ size: number; read(): ReadStream; close(): Promise<void> }> }
/** `files` has every file but the large ones. Those come out of `large` when they are put in place. */
export interface Bundle { digest: string; manifest: Manifest; files: Map<string, Buffer>; large?: Source }
export const largeOf = (manifest: Manifest): Large[] => manifest.media.filter((m): m is Large => m.size !== undefined);

/** One switch. Written before the pointer moves, and live only once the pointer reaches it. */
export interface Activation {
  format: 1;
  generation: number;
  releaseId: string;
  bundle: string;
  /** The reviewed copy it came from and what allowed it. Null only for the empty site a destination starts with. */
  approved: { candidateId: string; digest: string; approval: string; policy: string } | null;
  operationId: string;
  actor: string;
  by: string;
  at: string;
  previous: Link | null;
}
/** Names a file in `records/` and its exact bytes. The pointer is one of these. */
export interface Link { record: string; sha256: string }

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
/** The same text for the same value, whatever order its keys came in. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
export const digestOf = (manifest: Manifest) => sha256(canonical(manifest));

const HASH = /^[0-9a-f]{64}$/;
const RECORD = /^\d{1,15}-[0-9a-f]{16}\.json$/;

/** What is there can’t be trusted or can’t be read. Never the same as nothing published. */
export class Unreadable extends Error {}
/** The destination moved on, or another writer has it. Nothing was switched. */
export class NotSwitched extends Error {}

async function exact(file: string, hash: string): Promise<Buffer> {
  const data = await fs.readFile(file).catch(error => { throw new Unreadable(`${basename(file)}: ${error.code}`); });
  if (sha256(data) !== hash) throw new Unreadable(`${basename(file)} is not what was published`);
  return data;
}

/** Reading only. The public site uses this and nothing else in here. */
export function readDelivery(root: string) {
  /** Large files whose every byte was read, and what they were like on disk then. */
  const sound = new Map<string, string>(), checking = new Map<string, Promise<void>>();
  const record = async (link: Link): Promise<Activation> => {
    if (!RECORD.test(link?.record) || !HASH.test(link?.sha256)) throw new Unreadable('a link to a record is damaged');
    return JSON.parse((await exact(join(root, 'records', link.record), link.sha256)).toString());
  };
  const pointer = async (): Promise<Link | null> => {
    let text: string;
    try { text = await fs.readFile(join(root, 'pointer.json'), 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw new Unreadable('the pointer can’t be read'); }
    try { return JSON.parse(text); } catch { throw new Unreadable('the pointer is damaged'); }
  };
  return {
    /** What is live now, or null when nothing ever was. One read of the pointer, so never half of two releases. */
    async live(): Promise<Activation | null> { const at = await pointer(); return at && record(at); },
    /** Every switch after `generation`, oldest first, found by following the pointer back. */
    async since(generation: number): Promise<Activation[]> {
      const found: Activation[] = [];
      for (let at = await pointer(); at;) {
        const one = await record(at);
        if (one.generation <= generation) break;
        found.unshift(one);
        at = one.previous;
      }
      return found;
    },
    async manifest(digest: string): Promise<Manifest> {
      if (!HASH.test(digest)) throw new Unreadable('a release name is damaged');
      return JSON.parse((await exact(join(root, 'releases', `${digest}.json`), digest)).toString());
    },
    /** Checked on every read, so a changed or half-written file is an error and never an answer. */
    async file(hash: string): Promise<Buffer> {
      if (!HASH.test(hash)) throw new Unreadable('a file name is damaged');
      return exact(join(root, 'files', hash), hash);
    },
    /** A large file, open for reading any part of it. All of it is checked the first time and once more after anything about it changed on disk, because each part is a request of its own. */
    async open(hash: string, size: number): Promise<{ read(first: number, last: number): ReadStream; close(): Promise<void> }> {
      if (!HASH.test(hash)) throw new Unreadable('a file name is damaged');
      const file = await fs.open(join(root, 'files', hash), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => { throw new Unreadable(`${hash}: ${error.code}`); });
      try {
        const signature = async () => {
          const is = await file.stat({ bigint: true });
          if (!is.isFile() || !Number.isSafeInteger(size) || is.size !== BigInt(size)) throw new Unreadable(`${hash} is not what was published`);
          return `${is.dev} ${is.ino} ${is.size} ${is.mtimeNs} ${is.ctimeNs}`;
        };
        const now = await signature();
        if (sound.get(hash) !== now) {
          // Many can ask at once for a file that nobody has asked for yet. They wait for one check.
          const one = `${hash} ${now}`;
          if (!checking.has(one)) checking.set(one, (async () => {
            // A repair can replace the path. Check the descriptor we will actually serve.
            const sum = createHash('sha256'), buffer = Buffer.alloc(65536);
            for (let at = 0; at < size;) {
              const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - at), at);
              if (!bytesRead) throw new Unreadable(`${hash} ended early`);
              sum.update(buffer.subarray(0, bytesRead));
              at += bytesRead;
            }
            if (sum.digest('hex') !== hash || await signature() !== now) throw new Unreadable(`${hash} is not what was published`);
            sound.set(hash, now);
          })().finally(() => checking.delete(one)));
          await checking.get(one);
          if (await signature() !== now) throw new Unreadable(`${hash} changed during the check`);
        }
        return { read: (start, end) => file.createReadStream({ start, end }), close: () => file.close() };
      } catch (error) { await file.close(); throw error; }
    },
    /** Whether a writer that still runs has the lock. If not, a switch that had passed its last check is over: read `live()` after this. */
    async busy(): Promise<boolean> {
      const held = await holder(join(root, 'writer.lock'));
      return !!held && await began(held.pid) === held.began;
    },
  };
}

/** Where a test may stop a switch. */
export type Step = 'staged' | 'recorded' | 'checked' | 'switched';
export interface Next extends Omit<Activation, 'format' | 'generation' | 'releaseId' | 'previous'> {
  /** The generation the approval was given against. */
  expected: number;
}

/** Writing. One process may hold it at a time, and only management does. `letter` begins the name of each release here, as in `t-4`. */
export function writeDelivery(root: string, at: (step: Step) => Promise<void> | void = () => {}, letter = 't') {
  const reader = readDelivery(root);

  return {
    ...reader,

    /** Puts the large files of a release in place before anything else, because that can take minutes and `activate` holds everyone else up. Nothing refers to them yet. */
    async prepare(bundle: Pick<Bundle, 'manifest' | 'large'>): Promise<void> {
      if (!largeOf(bundle.manifest).length) return;
      const files = join(root, 'files');
      await fs.mkdir(files, { recursive: true, mode: 0o755 });
      // Halves that a crash left. A page's is small, and one of these can be 200 MB.
      for (const name of (await fs.readdir(files)).filter(f => f.endsWith('.new'))) if (Date.now() - (await fs.stat(join(files, name)).catch(() => null))?.mtimeMs! > 86_400_000) await fs.rm(join(files, name), { force: true });
      await bring(bundle);
    },

    /**
     * Makes `bundle` live, or changes nothing a visitor gets. `last` runs when everything else is ready and may still refuse, by
     * throwing. If this rejects after `last`, the switch may have happened: read `live()`, never repeat it blindly.
     */
    async activate(bundle: Bundle, next: Next, last: () => Promise<void>): Promise<Activation> {
      for (const dir of ['', 'records', 'releases', 'files']) await fs.mkdir(join(root, dir), { recursive: true, mode: 0o755 });
      const unlock = await lock(join(root, 'writer.lock'));
      try {
        const before = await link(), was = before && await reader.live();
        if ((was?.generation ?? -1) !== next.expected) throw new NotSwitched('the destination has moved on');

        await stage(bundle);
        await at('staged');
        const { expected, ...rest } = next, generation = expected + 1;
        const record: Activation = { format: 1, ...rest, generation, releaseId: `${letter}-${generation}`, previous: before };
        const text = JSON.stringify(record), name = `${generation}-${sha256(text).slice(0, 16)}.json`;
        await durable(join(root, 'records', name), text);
        await at('recorded');

        // The new pointer is on disk first, so only its renaming comes after the last check.
        const put = await ready(join(root, 'pointer.json'), JSON.stringify({ record: name, sha256: sha256(text) } satisfies Link));
        try { await last(); await at('checked'); } catch (error) { await put.drop(); throw error; }
        await put.place();
        await at('switched');
        return record;
      } finally { await unlock(); }
    },
  };

  async function link(): Promise<Link | null> {
    return fs.readFile(join(root, 'pointer.json'), 'utf8').then(text => JSON.parse(text), error => { if (error.code === 'ENOENT') return null; throw error; });
  }

  /** Puts every file in place and reads each one back. A damaged copy is replaced. Until the pointer moves, nothing refers to them. */
  async function stage({ digest, manifest, files, large }: Bundle) {
    const needed = new Set([...manifest.pages, ...manifest.media].filter(f => !('size' in f)).map(f => f.file).concat(manifest.missing)), absent = await wrong(needed);
    for (const hash of needed) {
      const data = files.get(hash);
      if (!data || sha256(data) !== hash) throw new Error('the release is incomplete');
      if (absent.has(hash)) await durable(join(root, 'files', hash), data);
    }
    await bring({ manifest, ...(large ? { large } : {}) });
    const text = canonical(manifest);
    if (sha256(text) !== digest) throw new Error('the release does not match its digest');
    if (await reader.manifest(digest).then(() => false, () => true)) await durable(join(root, 'releases', `${digest}.json`), text);
    const [error] = (await wrong(needed)).values();
    if (error) throw error;
    await reader.manifest(digest);
  }
  /** Puts the large files in place, one at a time, and reads each one back. */
  async function bring({ manifest, large }: Pick<Bundle, 'manifest' | 'large'>): Promise<void> {
    for (const { file, size } of largeOf(manifest)) if (!await there(file, size)) { await copyLarge(large, file, size, join(root, 'files', file)); await (await reader.open(file, size)).close(); }
  }
  async function there(file: string, size: number): Promise<boolean> { try { await (await reader.open(file, size)).close(); return true; } catch (error) { if (error instanceof Unreadable) return false; throw error; } }
  /** Reads every one of these, and gives those that aren’t there or aren’t what their name says. A few at a time: it only reads, so the order doesn’t matter. Writing stays one by one. */
  async function wrong(hashes: Iterable<string>): Promise<Map<string, unknown>> {
    const left = [...hashes], found = new Map<string, unknown>();
    await Promise.all(Array.from({ length: 8 }, async () => { for (let hash; (hash = left.pop());) { const it = hash; await reader.file(it).catch(error => { found.set(it, error); }); } }));
    return found;
  }
}

/** Whole and on disk, or not there. A reader sees the old file or the new one. */
export const durable = async (file: string, data: string | Buffer) => (await ready(file, data)).place();
async function ready(file: string, data: string | Buffer): Promise<{ place(): Promise<void>; drop(): Promise<void> }> {
  const fresh = `${file}.${randomUUID()}.new`;
  const handle = await fs.open(fresh, 'wx', 0o644);
  // A half that was never put in place isn’t left behind, or a full disk would fill with them.
  const undo = async (error: unknown): Promise<never> => { await fs.unlink(fresh).catch(() => {}); throw error; };
  try { await handle.writeFile(data); await handle.sync(); } catch (error) { await undo(error); } finally { await handle.close(); }
  return {
    async place() {
      await fs.rename(fresh, file).catch(undo);
      const dir = await fs.open(dirname(file), constants.O_RDONLY);
      try { await dir.sync(); } finally { await dir.close(); }
    },
    drop: () => fs.unlink(fresh),
  };
}

/** Puts a large file at `to`, whole and on disk or not at all. What comes has to be what its name says. */
export async function copyLarge(from: Source | undefined, hash: string, size: number, to: string): Promise<void> {
  if (!from) throw new Error('the release is incomplete');
  const source = await from.open(hash), fresh = `${to}.${randomUUID()}.new`, sum = createHash('sha256');
  try {
    const file = await fs.open(fresh, 'wx', 0o644).catch(async error => { await source.close(); throw error; });
    try {
      for await (const piece of source.read() as AsyncIterable<Buffer>) { sum.update(piece); for (let done = 0; done < piece.length;) done += (await file.write(piece, done)).bytesWritten; }
      if (source.size !== size || sum.digest('hex') !== hash) throw new Unreadable(`${hash} is not what was added`);
      await file.sync();
    } finally { await file.close(); }
    await fs.rename(fresh, to);
    const dir = await fs.open(dirname(to), constants.O_RDONLY);
    try { await dir.sync(); } finally { await dir.close(); }
  } catch (error) { await fs.rm(fresh, { force: true }).catch(() => {}); throw error; }
}

const run = promisify(execFile);
/** When a process began, or null if there is none. With its number, that names it even after the number is used again. */
async function began(pid: number): Promise<string | null> {
  if (process.platform === 'linux') { // Read here, because a container may have no `ps`. The clock ticks count from the start of this computer, so that is named too.
    const gone = (error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT' || error.code === 'ESRCH') return null; throw error; };
    const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(gone);
    const [state, ...rest] = stat?.slice(stat.lastIndexOf(')') + 2).split(' ') ?? []; // The name before it can hold anything.
    return !state || 'ZX'.includes(state) ? null : `${(await fs.readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim()} ${rest[18]}`;
  }
  return run('ps', ['-o', 'stat=', '-o', 'lstart=', '-p', String(pid)], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
    .then(({ stdout }) => /^\s*([^\sZ])\S*\s+(.+?)\s*$/.exec(stdout)?.[2] ?? null, error => { if (error.code === 1) return null; throw error; }); // Z has ended and only waits to be cleared away.
}

/** Who has the lock, or null. */
async function holder(file: string): Promise<{ pid: number; began: string } | null> {
  const text = await fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (text === null) return null;
  try { const { pid, began } = JSON.parse(text); if (Number.isInteger(pid) && typeof began === 'string') return { pid, began }; } catch { /* Said below. */ }
  throw new Unreadable('writer.lock is damaged');
}
/**
 * A paused writer still holds this, so it can’t wake and overwrite someone who went on without it. Only a writer that no
 * longer runs loses it. Two processes taking over from the same dead one at once are kept apart by the caller’s own lock.
 */
async function lock(file: string): Promise<() => Promise<void>> {
  const mine = JSON.stringify({ pid: process.pid, began: await began(process.pid), id: randomUUID() });
  const fresh = `${file}.${randomUUID()}.new`, handle = await fs.open(fresh, 'wx', 0o644);
  try { await handle.writeFile(mine); await handle.sync(); } finally { await handle.close(); }
  try {
    for (let tries = 0; ; tries++) {
      try { await fs.link(fresh, file); break; } // Never there without its contents.
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || tries > 1) throw new NotSwitched('another writer has this destination'); }
      const theirs = await holder(file);
      if (!theirs) continue;
      if (await began(theirs.pid) === theirs.began) throw new NotSwitched('another writer has this destination');
      await fs.unlink(file);
    }
  } finally { await fs.unlink(fresh); }
  return async () => { if (await fs.readFile(file, 'utf8').catch(() => null) === mine) await fs.unlink(file); };
}
