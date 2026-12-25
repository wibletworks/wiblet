import type { Pool, PoolClient } from 'pg';
import type { Address } from '../git/address.ts';
import type { Shown } from '../git/servers.ts';
import type { Way } from './state.ts';

/** The one row, as origin.sql has it. */
export interface Row { way: Way | null; folder: string | null; address: Address | null; key: string | null; branches: string[] | null; branch: string | null; folders: string[] | null; part: string | null; commit: string | null }
export interface KeyRow { id: string; name: string; server: string; public: string; fingerprint: string; sealed: string; made: boolean; lost: boolean; added_by: string; added_at: Date; used_at: Date | null }
export interface ServerRow { server: string; prints: Shown[]; agreed_by: string; agreed_at: Date }
type Db = Pool | PoolClient;

export const readRow = async (db: Db): Promise<Row> => (await db.query('SELECT way, folder, address, key, branches, branch, folders, part, commit FROM installation.origin')).rows[0];
/** With `of`, only while that is still the repository. A command and the server share the row. */
export async function writeRow(db: Db, now: Partial<Row>, of?: Address): Promise<boolean> {
  const names = Object.keys(now) as (keyof Row)[]; if (!names.length) return true;
  const values = names.map(name => { const value = now[name]; return value !== null && typeof value === 'object' ? JSON.stringify(value) : value; });
  return !!(await db.query(`UPDATE installation.origin SET ${names.map((name, n) => `${name} = $${n + 1}`).join(', ')}, changed_at = clock_timestamp()${of ? ` WHERE address = $${names.length + 1}::jsonb` : ''}`, [...values, ...(of ? [JSON.stringify(of)] : [])])).rowCount;
}
export const NOTHING: Row = { way: null, folder: null, address: null, key: null, branches: null, branch: null, folders: null, part: null, commit: null };
export const readKeys = async (db: Db): Promise<KeyRow[]> => (await db.query('SELECT * FROM installation.git_keys ORDER BY added_at DESC, id')).rows;
export const readServers = async (db: Db): Promise<ServerRow[]> => (await db.query('SELECT * FROM installation.git_servers ORDER BY server')).rows;
export const siteHere = async (db: Db): Promise<{ id: string; name: string } | undefined> => (await db.query('SELECT id, name FROM installation.sites')).rows[0];
export const isOwner = async (db: Db, who: string): Promise<boolean> => (await db.query('SELECT installation.owned_by($1) AS yes', [who])).rows[0].yes === true;
/** Whoever claimed it, for what a command does. */
export const claimedBy = async (db: Db): Promise<string | null> => (await db.query('SELECT owner FROM installation.installation')).rows[0]?.owner ?? null;
