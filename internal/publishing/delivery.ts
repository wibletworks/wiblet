import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

// What one destination serves, as files. `pointer.json` alone decides that. Nothing here knows about drafts,
// people’s rights or a database, so whatever reads it keeps working when management has stopped.

export interface Page { path: string; label: string; file: string; /** It has a form that sends to this site. Left out if not, so nothing changes for the others. */ sends?: true }
export interface Media { path: string; type: string; file: string }
/** Everything a visitor can get, by the SHA-256 of its bytes. Its own digest names the whole release. */
export interface Manifest { format: 1; content: string; design: string; pages: Page[]; media: Media[]; missing: string }
export interface Bundle { digest: string; manifest: Manifest; files: Map<string, Buffer> }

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
  async function stage({ digest, manifest, files }: Bundle) {
    const needed = new Set([...manifest.pages, ...manifest.media].map(f => f.file).concat(manifest.missing)), absent = await wrong(needed);
    for (const hash of needed) {
      const data = files.get(hash);
      if (!data || sha256(data) !== hash) throw new Error('the release is incomplete');
      if (absent.has(hash)) await durable(join(root, 'files', hash), data);
    }
    const text = canonical(manifest);
    if (sha256(text) !== digest) throw new Error('the release does not match its digest');
    if (await reader.manifest(digest).then(() => false, () => true)) await durable(join(root, 'releases', `${digest}.json`), text);
    const [error] = (await wrong(needed)).values();
    if (error) throw error;
    await reader.manifest(digest);
  }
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
