import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, promises as fs, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { fileStore, Damaged, Missing, type FileStore } from '../../../internal/files/files.ts';
import { keepPrivate, Stop } from '../../../internal/bridge/private.ts';
import { LIMITS, type Documents, type Limits, type Unneeded } from './document-library.ts';

// The folder where an installation keeps documents. In Docker it is a volume of its own.

/** What `wiblet start` says when it can’t be used. Everything else goes on. */
export type Media = Documents & { trouble?: string };
type Ask = Pick<Pool, 'query'>;
const known = async (pool: Ask): Promise<{ sha256: string; bytes: number; names: string }[]> =>
  (await pool.query("SELECT d.sha256, max(d.bytes)::float8 AS bytes, string_agg(DISTINCT drafts.target_label(d.site, '_file', d.id), ', ') AS names FROM drafts.documents d WHERE NOT EXISTS (SELECT FROM drafts.document_ends x WHERE x.site = d.site AND x.id = d.id) GROUP BY 1 ORDER BY 3")).rows.map(r => ({ ...r, bytes: Number(r.bytes) }));

/** A folder that is there and marked as this installation’s. */
export function mediaAt(folder: string, installation: string, limits: Limits, how?: { spare: number }): Documents & { store: FileStore } {
  const list = join(folder, 'unneeded.json');
  return { store: fileStore(folder, how), limits,
    ours: async () => await fs.readFile(join(folder, 'installation'), 'utf8').then(text => text.trim(), () => null) === installation,
    unneeded: {
      // One that can’t be read begins every week anew, which keeps too much and loses nothing.
      read: async () => { try { const said = JSON.parse(await fs.readFile(list, 'utf8')); return Object.fromEntries(Object.entries(said).filter((e): e is [string, number] => /^[0-9a-f]{64}$/.test(e[0]) && typeof e[1] === 'number')); } catch { return {}; } },
      write: async (now: Unneeded) => { const fresh = `${list}.${randomUUID()}`; await fs.writeFile(fresh, JSON.stringify(now), { mode: 0o600 }); await fs.rename(fresh, list); },
    } };
}

/**
 * Finds the folder and makes it the first time. It names its installation, as the other volumes do. If it is empty though there are documents, or belongs
 * elsewhere, nothing is written there: the right one may only be missing for now. `goOn` takes an empty one all the same.
 */
export async function openMedia(folder: string, installation: string, pool: Ask, limits: Limits = LIMITS, goOn = false): Promise<Media> {
  const shut = (trouble: string): Media => ({ store: null, limits, trouble });
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const mark = join(folder, 'installation'), named = existsSync(mark) ? readFileSync(mark, 'utf8').trim() : null;
    if (named !== null && named !== installation) return shut('The folder for documents belongs to another installation. Put this one’s back.');
    if (named === null) {
      if (!goOn && (await known(pool)).length) return shut('The folder for documents is missing or empty, though there are documents. Put it back, or go on without them.');
      keepPrivate(mark, `${installation}\n`);
    }
    return mediaAt(folder, installation, limits);
  } catch (error) { return shut(`The folder for documents can’t be used (${String((error as NodeJS.ErrnoException).code ?? (error as Error).name).slice(0, 40)}).`); }
}

/** Reads every document that a library has, and names those that are missing or damaged. */
export async function checkMedia(store: FileStore, pool: Ask): Promise<{ count: number; bytes: number; missing: string[]; damaged: string[] }> {
  const all = await known(pool), missing: string[] = [], damaged: string[] = [];
  for (const { sha256, names } of all) try { await store.whole(sha256); } catch (error) { if (error instanceof Missing) missing.push(names); else if (error instanceof Damaged) damaged.push(names); else throw error; }
  return { count: all.length, bytes: all.reduce((n, d) => n + d.bytes, 0), missing, damaged };
}

/** What the operator allows, in megabytes. */
export function limitsFrom(each: string | undefined, all: string | undefined): Limits {
  const read = (name: string, said: string | undefined, usual: number, most: number) => {
    if (!said) return usual;
    const n = /^\d{1,7}$/.test(said) ? Number(said) * 1_000_000 : 0;
    if (n < 1 || n > most) throw new Stop(`${name} has to be a whole number of megabytes from 1 to ${most / 1_000_000}. Nothing was changed.`);
    return n;
  };
  return { each: read('DOCUMENT_MB', each, LIMITS.each, 200_000_000), all: read('DOCUMENTS_MB', all, LIMITS.all, 1_000_000_000_000) };
}
