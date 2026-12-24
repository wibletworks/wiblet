import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { adminPool, setUp, type DatabaseSettings } from './database.ts';
import { addPerson, within } from './identity.ts';
import { setUpPublishing } from './releases/setup.ts';

/** This installation's private file, `state.json`. Its ID is in the database too. */
export interface Installation {
  id: string;
  /** Its database has been set up once, so from now on an empty one is a missing one. */
  established: boolean;
  secret: string;
  database: DatabaseSettings;
}
/** What a person compares to know which installation answered. Nothing is allowed because of it, so it isn’t a secret. */
export const nameOf = ({ id }: Pick<Installation, 'id'>) => id.slice(0, 8);
/** Something the operator can act on. Only these are printed whole. */
export class Stop extends Error {}

export const secret = () => randomBytes(24).toString('base64url');
export const freshInstallation = (database: Pick<DatabaseSettings, 'host' | 'port'>): Installation => ({
  id: randomUUID(), established: false, secret: secret(),
  database: { ...database, database: 'postgres', adminPassword: secret(), identityPassword: secret(), draftsPassword: secret() },
});
/** Whole or not at all, and for this account only. `replace` must be asked for. */
export function keepPrivate(file: string, text: string, replace = false): void {
  const half = `${file}.${randomBytes(4).toString('hex')}`;
  const fd = openSync(half, 'wx', 0o600);
  try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  if (replace) renameSync(half, file);
  else try { linkSync(half, file); } finally { unlinkSync(half); }
}
const stateFile = (dir: string) => join(dir, 'state.json');
export function readInstallation<T extends Installation>(dir: string): T | null {
  try { return JSON.parse(readFileSync(stateFile(dir), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
}
export const keepInstallation = (dir: string, state: Installation, replace = false) => keepPrivate(stateFile(dir), JSON.stringify(state, null, 2) + '\n', replace);

const installationSql = readFileSync(new URL('./installation.sql', import.meta.url), 'utf8');
const peopleSql = readFileSync(new URL('./people.sql', import.meta.url), 'utf8');

/** Safe to repeat, also after stopping part-way. Refuses a database that belongs elsewhere before changing anything in it. */
export async function establish(state: Installation): Promise<void> {
  const admin = adminPool(state.database);
  try {
    // PostgreSQL fails one of two that create the same thing at once, so the starting server and the commands take
    // turns. The connection holds the turn, so it ends with the program however that stops. Losing it loses the turn.
    const turn = await admin.connect(), lost = new Promise<never>((_, no) => { turn.on('error', no); });
    lost.catch(() => {});
    try {
      await turn.query("SET statement_timeout = '60s'");
      await turn.query("SELECT pg_advisory_lock(hashtext('wiblet set-up'))").catch(error => {
        throw error.code === '57014' ? new Stop('Another Wiblet command has been setting up the database for a minute. Wait for it, then try again.') : error;
      });
      await Promise.race([inTurn(admin, state), lost]);
    } finally { turn.release(true); }
  } finally { await admin.end(); }
}
async function inTurn(admin: Pool, state: Installation): Promise<void> {
  const known = (await admin.query("SELECT to_regclass('installation.installation') AS found")).rows[0].found
    ? (await admin.query('SELECT id FROM installation.installation')).rows[0]?.id : undefined;
  if (known && known !== state.id) throw new Stop('This database belongs to another installation. Nothing was changed.');
  if (!known && state.established) throw new Stop('This installation’s database is missing or empty. Put its volume back. Nothing was changed.');
  await setUp(state.database, state.secret);
  await setUpPublishing(state.database);
  await admin.query(installationSql);
  await admin.query(peopleSql);
  await admin.query('INSERT INTO installation.installation (id) VALUES ($1) ON CONFLICT DO NOTHING', [state.id]);
  await admin.query('SELECT record_project(id, schema) FROM installation.sites'); // For a site imported before this was recorded.
}

/** Without the letters that look like numbers. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const hashed = (code: string) => createHash('sha256')
  .update(code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')).digest('hex');

/** For the operator’s terminal and nowhere else. It replaces any earlier code. */
export async function newClaimCode(s: DatabaseSettings, which = 'This installation'): Promise<string> {
  const admin = adminPool(s), code = [...randomBytes(12)].map(b => LETTERS[b & 31]).join('').replace(/.{4}(?=.)/g, '$&-');
  try {
    // One statement. The row it holds makes a claim under way finish first.
    const { rowCount } = await admin.query(`WITH open AS (SELECT FROM installation.installation WHERE owner IS NULL FOR UPDATE)
      INSERT INTO installation.claim_code (hash, expires_at) SELECT $1, clock_timestamp() + interval '15 minutes' FROM open
      ON CONFLICT (single) DO UPDATE SET hash = excluded.hash, expires_at = excluded.expires_at, wrong = 0`, [hashed(code)]);
    if (!rowCount) throw new Stop(`${which} has an owner already. They can sign in. Nothing was changed. If you see another name in the browser, docs/setup.md says what to do, under “If another page answers”.`);
    return code;
  } finally { await admin.end(); }
}

export const isClaimed = async (accounts: Pool): Promise<boolean> => (await accounts.query('SELECT installation.claimed() AS yes')).rows[0].yes === true;

/** One line that can be seen, for a person’s name. */
export const isName = (name: unknown): name is string => typeof name === 'string' && /^[^\p{C}\p{Zl}\p{Zp}]{1,100}$/u.test(name.trim()) && /[\p{L}\p{N}]/u.test(name);
export const isPassword = (password: unknown): password is string => typeof password === 'string' && password.length >= 16 && password.length <= 128;

export type Claimed = 'claimed' | 'closed' | 'code' | 'name' | 'email' | 'password';
/** Makes the first person and names them the owner, or changes nothing. Someone else’s claim under way is waited for. */
export async function claim(accounts: Pool, authSecret: string, given: unknown): Promise<Claimed> {
  const { code, name, email, password } = Object(given) as { [key: string]: unknown };
  if (await isClaimed(accounts)) return 'closed';
  // Before the code, so that a slip here doesn't cost a try.
  if (!isName(name)) return 'name';
  if (typeof email !== 'string' || email.length > 200 || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) return 'email';
  if (!isPassword(password)) return 'password';
  const proof = hashed(typeof code === 'string' ? code.slice(0, 100) : '');
  return transaction(accounts, async client => {
    const said = (await client.query('SELECT installation.try_claim($1) AS said', [proof])).rows[0].said;
    if (said !== 'ok') return said;
    let owner: string;
    try { owner = await addPerson(within(client), authSecret, { name: name.trim(), email: email.toLowerCase(), password }); }
    catch (error) { if ((error as { statusCode?: number }).statusCode === 400) return 'email'; throw error; } // The one thing it checks more strictly.
    await client.query('SELECT installation.finish_claim($1, $2)', [proof, owner]);
    return 'claimed';
  });
}
/** All of it or nothing, on one connection. */
export async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = true; // Closing the connection rolls back whatever was open.
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await run(client);
    if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('the transaction did not commit');
    broken = false;
    return result;
  } finally { client.release(broken); }
}
