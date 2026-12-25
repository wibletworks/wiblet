import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs, type ReadStream } from 'node:fs';
import { join } from 'node:path';

// Large files in a folder, each under the SHA-256 of what it holds. It knows nothing of sites, people or a database, and
// never has a whole file in memory. Whoever uses it says what may be added, who may read it and what may go.

/** More than `put` was told to take. */
export class TooLarge extends Error {}
/** No room for it on this disk, or less than has to stay free. */
export class Full extends Error {}
/** There is something under this name that isn’t what the name says, or that can’t be read. */
export class Damaged extends Error {}
export class Missing extends Error {}

export interface Stored { hash: string; size: number }
export interface Opened {
  size: number;
  /** From the first byte to the last of them, both counted from 0 and both given. Use it once, with `pipeline`: reading to the end or destroying it closes the file. */
  read(first?: number, last?: number): ReadStream;
  /** For one that is never read. */
  close(): Promise<void>;
}

const HASH = /^[0-9a-f]{64}$/, HOW_OFTEN = 8_000_000, DAY = 86_400_000;
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;
const absent = (error: unknown): null => { if (code(error) === 'ENOENT') return null; throw error; };
/** A link in its place or a disk that can’t read it is damage. Too many open files, or no right to it, isn’t. */
const broken = (hash: string, error: unknown) => ['ELOOP', 'EIO'].includes(code(error) ?? '') ? new Damaged(`${hash} can’t be read: ${code(error)}`, { cause: error }) : error;
async function flush(folder: string): Promise<void> {
  const dir = await fs.open(folder, constants.O_RDONLY);
  try { await dir.sync(); } finally { await dir.close(); }
}

/** `spare` bytes of the disk stay free for everything else on it, the database above all. */
export function fileStore(root: string, { spare = 1_000_000_000 }: { spare?: number } = {}) {
  const fresh = join(root, 'new'), folder = (hash: string) => join(root, hash.slice(0, 2)), place = (hash: string) => join(folder(hash), hash);
  const room = async (needs: number) => { const { bavail, bsize } = await fs.statfs(fresh); if (bavail * bsize - needs < spare) throw new Full('too little room on this disk'); };
  /** Puts a whole file from `new/` in its place, over the one that may be there: that is the same, or damaged. */
  const settle = async (from: string, hash: string) => {
    if (await fs.mkdir(folder(hash), { recursive: true, mode: 0o700 })) await flush(root);
    await fs.rename(from, place(hash));
    await flush(folder(hash));
  };
  const found = async (hash: string) => {
    if (!HASH.test(hash)) throw new Missing('not a file name');
    const file = await fs.open(place(hash), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => { if (code(error) === 'ENOENT') throw new Missing(`${hash} isn’t here`); throw broken(hash, error); });
    const is = await file.stat();
    if (is.isFile()) return { file, size: is.size };
    await file.close();
    throw new Damaged(`${hash} is no file`);
  };

  return {
    /**
     * Keeps what comes, up to `limit` bytes. Once this gives a name, it is there whole, and still there after a power cut. If `from` fails, so does this,
     * in its words, and it lets go of `from` whatever happens. When this fails there is no half. A whole one that nothing names can be left, for `remove`.
     */
    async put(from: AsyncIterable<Uint8Array>, limit: number, beforeRename?: (hash: string) => Promise<void>): Promise<Stored> {
      // Asked for its first piece at once, because a stream that fails while nobody listens ends the whole program.
      const source = from[Symbol.asyncIterator](), first = source.next(), at = join(fresh, randomUUID()), hash = createHash('sha256');
      first.catch(() => {});
      let size = 0, asked = 0;
      try {
        await fs.mkdir(fresh, { recursive: true, mode: 0o700 });
        const file = await fs.open(at, 'wx', 0o600);
        try {
          await room(0);
          for (let next = await first; !next.done; next = await source.next()) {
            const piece = next.value;
            if (!((size += piece.length) <= limit)) throw new TooLarge(`more than ${limit} bytes`);
            if (size - asked > HOW_OFTEN) { asked = size; await room(piece.length); }
            hash.update(piece);
            for (let done = 0; done < piece.length;) done += (await file.write(piece, done)).bytesWritten;
          }
          await file.sync();
        } finally { await file.close(); }
        const name = hash.digest('hex');
        await beforeRename?.(name);
        await settle(at, name);
        return { hash: name, size };
      } catch (error) {
        await fs.rm(at, { force: true }).catch(() => {}); // Then `clear` does it.
        throw code(error) === 'ENOSPC' || code(error) === 'EDQUOT' ? new Full('no room on this disk', { cause: error }) : error;
      } finally { await source.return?.().catch(() => {}); }
    },
    /** Its size is right even if something in it has changed since. `whole` finds that out. */
    async open(hash: string): Promise<Opened> {
      const { file, size } = await found(hash);
      return { size, read: (start = 0, end = size - 1) => file.createReadStream(start <= end ? { start, end } : { start: size }), close: () => file.close() };
    },
    /** Reads all of it and gives its size, or says that it is damaged. */
    async whole(hash: string): Promise<number> {
      const { file, size } = await found(hash), sum = createHash('sha256');
      try { for await (const piece of file.createReadStream()) sum.update(piece); } catch (error) { throw broken(hash, error); }
      if (sum.digest('hex') !== hash) throw new Damaged(`${hash} isn’t what was stored`);
      return size;
    },
    has: async (hash: string): Promise<boolean> => HASH.test(hash) && !!(await fs.lstat(place(hash)).catch(absent))?.isFile(),
    /** Each one, with when it was last added. */
    async *list(): AsyncGenerator<Stored & { at: Date }> {
      for (const two of (await fs.readdir(root).catch(absent) ?? []).filter(f => /^[0-9a-f]{2}$/.test(f)).sort()) {
        for (const hash of (await fs.readdir(join(root, two)).catch(absent) ?? []).filter(f => HASH.test(f) && f.startsWith(two)).sort()) {
          const is = await fs.lstat(place(hash)).catch(absent);
          if (is?.isFile()) yield { hash, size: is.size, at: is.mtime };
        }
      }
    },
    /**
     * Takes one away for good, unless someone added it in the last `untouched` milliseconds, even while this runs. Whoever adds a file
     * says elsewhere what it is for, and does that after `put`. This gives them the time. Says whether it is gone.
     */
    async remove(hash: string, untouched: number): Promise<boolean> {
      const old = (is: { mtimeMs: number } | null) => !!is && Date.now() - is.mtimeMs >= untouched, going = join(fresh, `${hash}.${randomUUID()}.going`); // A name of its own, or a second one that runs beside this would put its file over ours.
      if (!HASH.test(hash) || !old(await fs.lstat(place(hash)).catch(absent))) return false;
      await fs.mkdir(fresh, { recursive: true, mode: 0o700 });
      // First out of its place, so that one added from now on is another file. The one we hold may still be new by a hair: then it goes back.
      if (await fs.rename(place(hash), going).then(() => true, absent) === null) return false;
      if (!old(await fs.lstat(going))) { await settle(going, hash); return false; }
      await fs.unlink(going);
      await flush(folder(hash));
      return !await this.has(hash);
    },
    /** What a crash left: halves that nobody has written to for a day, and files that were on their way out, which go back. Run it at the start. */
    async clear(): Promise<void> {
      for (const name of await fs.readdir(fresh).catch(absent) ?? []) {
        const at = join(fresh, name), hash = name.slice(0, 64), is = await fs.lstat(at).catch(absent);
        if (!is?.isFile()) continue;
        // Another program may be doing the same.
        if (name.endsWith('.going') && HASH.test(hash)) { if (await this.has(hash)) await fs.rm(at, { force: true }); else await settle(at, hash).catch(absent); }
        else if (Date.now() - is.mtimeMs > DAY) await fs.rm(at, { force: true });
      }
    },
  };
}
export type FileStore = ReturnType<typeof fileStore>;
