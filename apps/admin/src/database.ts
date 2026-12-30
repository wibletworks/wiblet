// The admin's own Postgres database. The website has another, and neither needs the other's.
import { createHash } from 'node:crypto'
import type pg from 'pg'
import { askWith, clean, openPool, plainly, quote } from 'wiblet/postgres'
import type { Before } from './before.ts'

/** Each is made once, in this order. Add to the end, and never change one. */
const CHANGES = [`
  -- Things there's one of, such as what the website last said about itself. A name for each.
  CREATE TABLE kept (name text PRIMARY KEY, says json NOT NULL);
  CREATE TABLE drafts (page text PRIMARY KEY, content json NOT NULL, revision int NOT NULL, edited_by text NOT NULL, edited_at timestamptz NOT NULL);
  CREATE TABLE documents (page text PRIMARY KEY, state bytea NOT NULL);
  CREATE TABLE versions (version text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY, page text NOT NULL, content json NOT NULL, published_by text NOT NULL, published_at timestamptz NOT NULL, reached_website boolean NOT NULL DEFAULT false);
  CREATE INDEX ON versions (page, published_at DESC, number DESC);
  CREATE TABLE live (page text PRIMARY KEY, version text NOT NULL REFERENCES versions);
  CREATE TABLE entries (id text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY, collection text NOT NULL, slug text NOT NULL, made_by text NOT NULL, made_at timestamptz NOT NULL, deleted_at timestamptz);
  CREATE TABLE media (id text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, size bigint NOT NULL, added_by text NOT NULL, added_at timestamptz NOT NULL, deleted_at timestamptz);
  CREATE TABLE people (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, password text, owner boolean NOT NULL DEFAULT false, made_at timestamptz NOT NULL, last_seen timestamptz);
  CREATE TABLE accounts (issuer text, subject text, person text NOT NULL REFERENCES people ON DELETE CASCADE, PRIMARY KEY (issuer, subject));
  CREATE TABLE sign_in (one boolean PRIMARY KEY DEFAULT true CHECK (one), provider json, passwords boolean NOT NULL DEFAULT true);
  CREATE TABLE sessions (token text PRIMARY KEY, person text NOT NULL REFERENCES people ON DELETE CASCADE, last_seen timestamptz NOT NULL);
  CREATE TABLE links (id text PRIMARY KEY, token text NOT NULL UNIQUE, person text REFERENCES people ON DELETE CASCADE, name text NOT NULL, made_by text NOT NULL, expires_at timestamptz NOT NULL);
  CREATE TABLE agents (id text PRIMARY KEY, person text REFERENCES people ON DELETE CASCADE, name text NOT NULL, level text NOT NULL, token text UNIQUE, made_at timestamptz NOT NULL, last_used timestamptz);
  -- What oidc-provider remembers. The times are seconds, as it counts them.
  CREATE TABLE oauth (model text, id text, number bigint GENERATED ALWAYS AS IDENTITY, says json NOT NULL, agent text, granted text, client text, made_at bigint NOT NULL, until bigint, PRIMARY KEY (model, id));
`]

export interface DatabasePlace {
  url: string | undefined
  /** Its tables are all in here. */
  schema?: string | undefined
  /** Where the admin kept all of this before. It's copied across once, into a database with nothing in it, and left as it is. */
  old?: Before | undefined
}

/** Something about the database that waiting won't change. */
export class DatabaseProblem extends Error {}

export function openAdminDatabase({ url, schema = 'wiblet_admin', old }: DatabasePlace) {
  const pool = openPool(url, { who: 'admin', setting: 'WIBLET_ADMIN_DATABASE_URL' })
  const inside = `SET LOCAL search_path TO ${quote(schema)}; SET LOCAL statement_timeout = '30s'; SET LOCAL idle_in_transaction_session_timeout = '60s'`
  const run = <Result>(work: (one: pg.ClientBase) => Promise<Result>, own?: pg.Client) => pool.transaction(inside, work, own)
  /** Locks go by a number. */
  const number = createHash('sha256').update(schema).digest().readInt32BE()

  /** Makes the tables that aren't there yet, and brings what was in the old file the first time. */
  const prepare = () => run(async (one) => {
    await one.query('SELECT pg_advisory_xact_lock(728195, $1)', [number])
    const { rows: [about] } = await one.query<{ version: number }>("SELECT current_setting('server_version_num')::int AS version")
    if (about!.version < 150_000) throw new DatabaseProblem('Wiblet needs Postgres 15 or newer.')
    await one.query(`CREATE SCHEMA IF NOT EXISTS ${quote(schema)}; CREATE TABLE IF NOT EXISTS changes (number int PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())`)
    const { rows: [{ done } = { done: 0 }] } = await one.query<{ done: number }>('SELECT count(*)::int AS done FROM changes')
    if (done > CHANGES.length) throw new DatabaseProblem('A newer Wiblet has changed the admin’s database, and this one doesn’t know how to use it. Start the newer one, or put back a backup from before.')
    for (const [index, change] of [...CHANGES.entries()].slice(done)) {
      await one.query(change)
      await one.query('INSERT INTO changes (number) VALUES ($1)', [index + 1])
    }
    if (done || !old) return
    let come = 0
    for await (const { table, row } of old.rows()) {
      const names = Object.keys(row)
      try { await one.query(`INSERT INTO ${quote(table)} (${names.map(quote).join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`, Object.values(row).map(clean)) } catch (error) {
        // All of it comes, or none does. Nobody should find out later that a page didn't.
        throw new DatabaseProblem(`Wiblet couldn’t bring what’s in ${old.where} to its new database, so it hasn’t started and nothing has changed. It stopped at something in ${table}: ${plainly(error).message}`)
      }
      come++
    }
    if (come) console.log(`Brought everything from ${old.where} to the admin’s Postgres database. That’s still there, as it was, and isn’t used any more.`)
  })

  return { ask: askWith(run), run, prepare, line: pool.line, number, stop: pool.stop }
}
export type AdminDatabase = ReturnType<typeof openAdminDatabase>
