import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, escapeIdentifier as name, escapeLiteral as text } from 'pg';
import { Stop } from '../../../internal/bridge/private.ts';
import { newReach, reachFile, selfFile, type Reach, type Stage } from './folder.ts';

// Alone holds the Bridge's database server's own password. It makes a database and a login for each stage, and puts how to get there into that
// stage's folder. Nothing asks it for anything: no port, no socket.

export interface Server { host: string; port: number; password: string }
const sql = ['live.sql', 'secrets.sql'].map(name => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')).join(';\n');

const connect = async ({ host, port, password }: Server, database = 'postgres') => {
  const client = new Client({ host, port, user: 'postgres', password, database, connectionTimeoutMillis: 3000, options: '-c statement_timeout=60s -c log_min_error_statement=panic' }); // It sends passwords, which the server would write into its log with a statement that is cut off.
  client.on('error', () => {}); // The next statement says so.
  await client.connect();
  return client;
};
const one = async (client: Client, statement: string, values: unknown[] = []) => Object.values((await client.query(statement, values)).rows[0] ?? {})[0];

/** What a stage’s database is now. `lost` is for a person: nothing was made in its place. */
export type Kept = { is: 'ready' | 'made' } | { is: 'lost'; why: string };

/**
 * One stage, from nothing or from wherever an earlier start was stopped. A database that was finished once is never made again:
 * an empty one there would look healthy, with everything in it gone.
 */
export async function keepStage(server: Server, stage: Stage, folder: string): Promise<Kept> {
  const main = await connect(server);
  try {
    // Two Keepers take turns. The turn ends with the connection.
    await main.query("SELECT pg_advisory_lock(hashtext('wiblet keeper'))");
    let reach = reachFile.read(folder);
    if (reach && (reach.stage !== stage || reach.database !== `wiblet_${stage}` || reach.user !== `wiblet_${stage}_live`)) throw new Stop(`${folder} belongs to ${reach.stage}. Nothing was changed.`);
    if (!reach && selfFile.read(folder)?.admin) return { is: 'lost', why: 'its database login is gone' };
    const database = reach?.database ?? newReach(stage, server).database, there = await one(main, 'SELECT true FROM pg_database WHERE datname = $1', [database]);
    const inside = there ? await nameIn(server, database, stage) : null;
    if (reach?.established && inside !== reach.name) return { is: 'lost', why: !there ? 'its database is gone' : inside ? 'another database is in its place' : 'its database is empty' };
    if (reach && !reach.established && inside && inside !== reach.name) return { is: 'lost', why: 'another database is in its place' };

    const made = !reach?.established;
    // The folder was lost and the database wasn't: it keeps its name, with a new password.
    if (!reach) reachFile.keep(folder, reach = { ...newReach(stage, server), ...(inside ? { name: inside } : {}) });
    if (reach.host !== server.host || reach.port !== server.port) reachFile.keep(folder, reach = { ...reach, host: server.host, port: server.port }, true);
    await makeLogin(main, reach);
    if (!there) await main.query(`CREATE DATABASE ${name(database)}`);
    await main.query(`REVOKE ALL ON DATABASE ${name(database)}, postgres, template1 FROM PUBLIC; GRANT CONNECT ON DATABASE ${name(database)} TO ${name(reach.user)}`);
    const own = await connect(server, database);
    try {
      await own.query(`${sql}; REVOKE ALL ON SCHEMA public FROM PUBLIC; REVOKE ALL ON SCHEMA live FROM PUBLIC; GRANT USAGE ON SCHEMA live TO ${name(reach.user)}; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA live TO ${name(reach.user)}; REVOKE INSERT, UPDATE, DELETE ON live.bridge FROM ${name(reach.user)}`);
      await own.query('INSERT INTO live.bridge (name, stage) VALUES ($1, $2) ON CONFLICT DO NOTHING', [reach.name, stage]);
    } finally { await own.end(); }
    // Last, so that stopping anywhere before it carries on next time.
    if (!reach.established) reachFile.keep(folder, { ...reach, established: true }, true);
    return { is: made ? 'made' : 'ready' };
  } finally { await main.end(); }
}

/** The name inside, or null if there is none yet. */
async function nameIn(server: Server, database: string, stage: Stage): Promise<string | null> {
  const own = await connect(server, database);
  try {
    if (!await one(own, "SELECT to_regclass('live.bridge')::text")) return null;
    const row = (await own.query('SELECT name, stage FROM live.bridge')).rows[0];
    if (row && row.stage !== stage) throw new Stop('This database belongs to another stage. Nothing was changed.');
    return row?.name ?? null;
  } finally { await own.end(); }
}

/** The login can lift every limit but two for itself: how much it may put on the disk while it sorts, and how many connections it has. Live ends what takes too long. */
async function makeLogin(main: Client, { user, password }: Reach) {
  if (!await one(main, 'SELECT true FROM pg_roles WHERE rolname = $1', [user])) await main.query(`CREATE ROLE ${name(user)} NOLOGIN`);
  await main.query(`ALTER ROLE ${name(user)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD ${text(password)};
    ALTER ROLE ${name(user)} RESET ALL; ALTER ROLE ${name(user)} SET temp_file_limit = '256MB'; ALTER ROLE ${name(user)} SET statement_timeout = '8s'; ALTER ROLE ${name(user)} SET idle_in_transaction_session_timeout = '8s'; ALTER ROLE ${name(user)} SET transaction_timeout = '20s'`);
}

/** Every stage, again and again, until `stopped`. A stage that can’t be kept is told once and holds up no other. */
export async function keepAll(server: Server, folders: { [stage in Stage]?: string }, tell: (words: string) => void = console.log, { every = 5000, signal, away = () => {} }: { every?: number; signal?: AbortSignal; /** Each time that the server doesn’t answer. */ away?: () => void } = {}) {
  const said = new Map<string, string>(), say = (about: string, words: string) => { if (said.get(about) !== words) { said.set(about, words); if (words) tell(`${about}: ${words}`); } };
  const done = new Set<string>();
  while (!signal?.aborted) {
    // Once everything is made, whether the server is still there. When it is back, all of it is looked at again.
    if (done.size) await connect(server).then(c => c.end(), () => { done.clear(); });
    for (const [stage, folder] of Object.entries(folders) as [Stage, string][]) if (!done.has(stage)) {
      try {
        const kept = await keepStage(server, stage, folder);
        if (kept.is === 'lost') say(stage, `${kept.why}. Nothing was made in its place. docs/setup.md says what to do, under “If a Bridge is lost”.`);
        else { say(stage, kept.is === 'made' ? 'its database is made.' : 'its database is here.'); done.add(stage); }
      } catch (error) { if (!(error instanceof Stop)) away(); say(stage, error instanceof Stop ? error.message : `waiting for the database (${String((error as NodeJS.ErrnoException).code ?? (error as Error).message).split('\n')[0]}).`); }
    }
    await delay(every, undefined, { signal }).catch(() => {});
  }
}
