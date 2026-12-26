import type { Pool, PoolClient } from 'pg';
import { serverOf, urlOf, type Address } from '../git/address.ts';
import type { Shown } from '../git/servers.ts';
import type { Way } from './state.ts';

/** The one row, as origin.sql has it. */
export interface Row { way: Way | null; folder: string | null; address: Address | null; key: string | null; branches: string[] | null; branch: string | null; folders: string[] | null; part: string | null; commit: string | null; /** Only once there is a site. */ before: Omit<Row, 'before'> | null }
export interface KeyRow { id: string; name: string; server: string; public: string; fingerprint: string; sealed: string; made: boolean; lost: boolean; added_by: string; added_at: Date; used_at: Date | null }
export interface ServerRow { server: string; prints: Shown[]; agreed_by: string; agreed_at: Date }
type Db = Pool | PoolClient;

export const readRow = async (db: Db): Promise<Row> => (await db.query('SELECT way, folder, address, key, branches, branch, folders, part, commit, before FROM installation.origin')).rows[0];
/** With `of`, only while that is still the repository. A command and the server share the row. */
export async function writeRow(db: Db, now: Partial<Row>, of?: Address): Promise<boolean> {
  const names = Object.keys(now) as (keyof Row)[]; if (!names.length) return true;
  const values = names.map(name => { const value = now[name]; return value !== null && typeof value === 'object' ? JSON.stringify(value) : value; });
  return !!(await db.query(`UPDATE installation.origin SET ${names.map((name, n) => `${name} = $${n + 1}`).join(', ')}, changed_at = clock_timestamp()${of ? ` WHERE address = $${names.length + 1}::jsonb` : ''}`, [...values, ...(of ? [JSON.stringify(of)] : [])])).rowCount;
}
export const NOTHING: Row = { way: null, folder: null, address: null, key: null, branches: null, branch: null, folders: null, part: null, commit: null, before: null };
/** Where the files are from, whichever key opens it. */
export const place = (r: Row | Omit<Row, 'before'>) => JSON.stringify([r.way, r.folder, r.address && [serverOf(r.address), urlOf(r.address)], r.branch, r.part]);

/** Where files that come in are from: what was chosen when they were looked at, with the commit, or the folder that a command was given. */
export type Source = { row: Row; commit: string | null } | { given: Row };
/** Nobody names another place until this transaction is over. */
const held = async (client: PoolClient): Promise<Row> => { await client.query('SELECT FROM installation.origin FOR UPDATE'); return readRow(client); };
/** Stores that, or stops everything that goes with it. PostgreSQL can leave a change out without an error. */
const keep = async (client: PoolClient, now: Partial<Row>): Promise<true> => { if (!await writeRow(client, now)) throw new Error('where it came from wasn’t stored'); return true; };
/** Keeps it with the site that comes in, in the same transaction, so that neither is ever there without the other. `first` is a site where none was. */
export async function keepSource(client: PoolClient, source: Source, first: boolean): Promise<void> {
  const is = await held(client);
  if ('given' in source) { if (first || is.way !== 'git') await keep(client, source.given); return; }
  // Someone may have named another place meanwhile, in a terminal or another window. A new site is from where it came in. One that was here keeps what they named, and the way back leads to where it is from now.
  const { row, commit } = source, came = { commit, before: null };
  if (place(is) === place(row)) await keep(client, came); else if (first) await keep(client, { ...row, ...came }); else { const { before: _, ...was } = row; await keep(client, { before: { ...was, commit } }); }
}
/** For the files that are here already, given or found once more: what isn’t kept as it should be, as an older Wiblet could leave it. Nothing if it is right, or if someone chose another place. */
function amiss(is: Row, source: Source): Partial<Row> | undefined {
  if ('given' in source) { const { way, folder } = source.given; return is.way === 'git' || is.folder === folder && (is.way === way || is.way === 'new') ? undefined : source.given; }
  return place(is) !== place(source.row) || is.commit === source.commit && !is.before ? undefined : { commit: source.commit, before: null };
}
/** Asked before anything is held, so that whoever only looks waits for nobody. */
export const isAmiss = async (client: PoolClient, source: Source): Promise<boolean> => !!amiss(await readRow(client), source);
/** Puts that right, and says whether it did. The site has to be held, and to have these files. */
export async function mendSource(client: PoolClient, source: Source): Promise<boolean> { const right = amiss(await held(client), source); return !!right && keep(client, right); }
export const readKeys = async (db: Db): Promise<KeyRow[]> => (await db.query('SELECT * FROM installation.git_keys ORDER BY added_at DESC, id')).rows;
export const readServers = async (db: Db): Promise<ServerRow[]> => (await db.query('SELECT * FROM installation.git_servers ORDER BY server')).rows;
export const siteHere = async (db: Db): Promise<{ id: string; name: string } | undefined> => (await db.query('SELECT id, name FROM installation.sites')).rows[0];
export const isOwner = async (db: Db, who: string): Promise<boolean> => (await db.query('SELECT installation.owned_by($1) AS yes', [who])).rows[0].yes === true;
