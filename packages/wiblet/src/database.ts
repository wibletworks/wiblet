// The website's Postgres database, for its plugins. Each has tables of its own, and Postgres itself keeps the others out of them.
import { createHash } from 'node:crypto'
import pg from 'pg'
import type { Plugin } from './plugins.ts'
import { hasData, schemaOf, sqlOf, type Database, type TableChange } from './tables.ts'

/** The database can't be reached right now. Its pages still work without it. */
export class DatabaseOff extends Error {}
/** The tables aren't ones that this code can work with. */
export class TablesWrong extends Error {}

/** Plain JavaScript for what Postgres gives as text to be careful: whole numbers that fit, and days, which have no time to be wrong about. */
const types = { getTypeParser: (id: number, format?: 'text' | 'binary') => (id === 20 ? (value: string) => (Number.isSafeInteger(Number(value)) ? Number(value) : value) : id === 1082 ? (value: string) => value : pg.types.getTypeParser(id, format as 'text')) } as pg.CustomTypesConfig
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`
const hash = (change: TableChange) => createHash('sha256').update(sqlOf(change).trim().replaceAll(/\s+/g, ' ')).digest('base64url').slice(0, 22)

export function openDatabase({ url, fill, throwaway }: { url: string | undefined; /** What's in it doesn't matter, so tables that don't fit the code are made again. */ throwaway?: boolean | undefined; /** Runs once a plugin's tables are first made. */ fill?: (plugin: string, columns: Map<string, Set<string>>, add: (table: string, row: Record<string, unknown>) => Promise<void>) => Promise<void> }) {
  let pool: pg.Pool | undefined
  const connect = () => {
    if (!url) throw new DatabaseOff('This website has no database yet. Set WIBLET_DATABASE_URL to the address of one, such as postgres://user:password@host/website')
    if (pool) return pool
    pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000, types, application_name: 'wiblet' })
    // One that nobody is using was closed, such as when the database restarts. The next question opens another.
    pool.on('error', () => undefined)
    return pool
  }
  async function client() {
    try { return await connect().connect() } catch (error) {
      if (error instanceof DatabaseOff) throw error
      // It may have the password in it.
      const { code, message } = error as { code?: string; message: string }
      throw new DatabaseOff(`The website can’t reach its database${code === '28P01' || code === '28000' ? ', because it didn’t take the user or password in WIBLET_DATABASE_URL' : code === '3D000' ? ', because there’s no database with the name in WIBLET_DATABASE_URL' : ` right now (${code ?? message.split('\n')[0]})`}.`)
    }
  }
  async function transaction<Result>(first: string, work: (one: pg.PoolClient) => Promise<Result>) {
    const one = await client()
    let lost: Error | undefined
    const lose = (error: Error) => { lost = error }
    one.on('error', lose)
    try {
      await one.query(`BEGIN; ${first}`)
      const result = await work(one)
      await one.query('COMMIT')
      return result
    } catch (error) {
      await one.query('ROLLBACK').catch((error) => { lost ??= error })
      throw lost && !(error instanceof pg.DatabaseError) ? new DatabaseOff('The website lost its database in the middle of something. None of that was kept.') : error
    } finally { one.off('error', lose); one.release(lost) }
  }

  const role = (base: string, plugin: string) => `${base}_${schemaOf(plugin)}`
  /** Settings end with the transaction, so whoever gets the connection next starts afresh. That also holds behind a pooler. */
  const become = (base: string, plugin: string) => `SET LOCAL ROLE ${quote(role(base, plugin))}; SET LOCAL search_path TO ${quote(schemaOf(plugin))}`

  function fits({ title }: Plugin, changes: TableChange[], done: { hash: string; breaks_older: boolean }[]) {
    const wrong = changes.findIndex((change, index) => done[index] && done[index].hash !== hash(change))
    if (wrong >= 0) throw new TablesWrong(`Change ${wrong + 1} to the tables of ${title} says something else than when it was made here. Put it back as it was, and add a new change after it.`)
    // An older build finds more than it knows about. That's fine, unless one of those was made to break it.
    if (done.slice(changes.length).some((one) => one.breaks_older)) throw new TablesWrong(`The tables of ${title} were changed for a newer build, in a way that this one can’t work with. Use a newer build.`)
  }

  let base = ''
  /** Makes the tables that these plugins don't have yet, and lets each read what it asked for. All of it happens, or none does. */
  async function prepare(plugins: Plugin[]) {
    const mine = plugins.filter(hasData)
    if (!mine.length) return
    await transaction("SET LOCAL lock_timeout = '20s'; SELECT pg_advisory_xact_lock(728194)", async (one) => {
      const { rows: [about] } = await one.query<{ name: string; version: number }>("SELECT current_database() AS name, current_setting('server_version_num')::int AS version")
      if (about!.version < 150_000) throw new TablesWrong('Wiblet needs Postgres 15 or newer.')
      base = about!.name
      await one.query('CREATE SCHEMA IF NOT EXISTS wiblet; CREATE TABLE IF NOT EXISTS wiblet.table_changes (plugin text, number int, hash text NOT NULL, breaks_older boolean NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (plugin, number))')
      for (const plugin of mine) {
        const [name, who] = [schemaOf(plugin.name), role(base, plugin.name)]
        if (who.length > 63) throw new TablesWrong(`The database’s name and the plugin’s name “${plugin.name}” are too long together. Postgres takes 63 letters.`)
        if (!(await one.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [who])).rowCount) {
          await one.query(`CREATE ROLE ${quote(who)} NOLOGIN`).catch((error: { code?: string }) => { throw error.code === '42501' ? new TablesWrong('Wiblet keeps each plugin to its own tables with a role for each, and this database’s user can’t make roles. Let it, with: ALTER ROLE … CREATEROLE') : error })
          await one.query(`GRANT ${quote(who)} TO CURRENT_USER${about!.version >= 160_000 ? ' WITH SET TRUE, INHERIT TRUE' : ''}`)
        }
        await one.query(`CREATE SCHEMA IF NOT EXISTS ${quote(name)} AUTHORIZATION ${quote(who)}`)
        // A backup that was put into a new server has the tables, and nobody they belong to.
        const { rows: [owner] } = await one.query<{ mine: boolean }>('SELECT pg_get_userbyid(nspowner) = $2 AS mine FROM pg_namespace WHERE nspname = $1', [name, who])
        if (!owner!.mine) {
          await one.query(`ALTER SCHEMA ${quote(name)} OWNER TO ${quote(who)}`)
          const { rows } = await one.query<{ name: string }>("SELECT c.oid::regclass::text AS name FROM pg_class c WHERE relnamespace = $1::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'S') AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE objid = c.oid AND deptype IN ('i', 'a') AND relkind = 'S')", [quote(name)])
          for (const { name } of rows) await one.query(`ALTER TABLE ${name} OWNER TO ${quote(who)}`)
        }
        let { rows: done } = await one.query<{ number: number; hash: string; breaks_older: boolean }>('SELECT number, hash, breaks_older FROM wiblet.table_changes WHERE plugin = $1 ORDER BY number', [plugin.name])
        const changes = plugin.tables ?? []
        try { fits(plugin, changes, done) } catch (error) {
          if (!throwaway) throw error
          await one.query(`DROP SCHEMA ${quote(name)} CASCADE; CREATE SCHEMA ${quote(name)} AUTHORIZATION ${quote(who)}`)
          await one.query('DELETE FROM wiblet.table_changes WHERE plugin = $1', [plugin.name])
          done = []
        }
        for (const [index, change] of [...changes.entries()].slice(done.length)) {
          await one.query(`${become(base, plugin.name)}; ${sqlOf(change)}`).catch((error: Error) => { throw new TablesWrong(`Change ${index + 1} to the tables of ${plugin.title} failed: ${error.message}`) })
          await one.query('RESET ROLE; RESET search_path')
          await one.query('INSERT INTO wiblet.table_changes (plugin, number, hash, breaks_older) VALUES ($1, $2, $3, $4)', [plugin.name, index + 1, hash(change), typeof change !== 'string'])
        }
        if (!done.length && changes.length && fill) {
          const columns = new Map<string, Set<string>>()
          const { rows } = await one.query<{ table: string; column: string; counter: string | null }>('SELECT table_name AS table, column_name AS column, pg_get_serial_sequence(quote_ident(table_schema) || $2 || quote_ident(table_name), column_name) AS counter FROM information_schema.columns WHERE table_schema = $1', [name, '.'])
          for (const { table, column } of rows) columns.set(table, (columns.get(table) ?? new Set()).add(column))
          await fill(plugin.name, columns, async (table, row) => { const names = Object.keys(row); await one.query(`INSERT INTO ${quote(name)}.${quote(table)} (${names.map(quote).join(', ')}) OVERRIDING SYSTEM VALUE VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`, Object.values(row)) })
          // What counts by itself carries on after the highest.
          for (const { table, column, counter } of rows) if (counter) await one.query(`SELECT setval($1, max(${quote(column)})) FROM ${quote(name)}.${quote(table)} HAVING count(*) > 0`, [counter])
        }
      }
      // It's only ever let in to more here. The build that's running may still read something that this one doesn't.
      for (const plugin of mine) for (const wanted of plugin.reads ?? []) {
        if (wanted === 'content') continue
        const [name, table] = wanted.split('.') as [string, string]
        if (!(await one.query('SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2', [name, table])).rowCount) throw new TablesWrong(`${plugin.title} reads “${wanted}”, and there’s no such table.`)
        const who = quote(role(base, plugin.name))
        await one.query(`GRANT USAGE ON SCHEMA ${quote(name)} TO ${who}; GRANT SELECT ON ${quote(name)}.${quote(table)} TO ${who}`)
      }
    })
  }

  let prepared: { what: string; done: Promise<void> } | undefined
  /** Ready for these plugins. It looks once for each set of changes, and again after it failed. */
  function ready(plugins: Plugin[]) {
    const what = JSON.stringify(plugins.filter(hasData).map(({ name, tables, reads }) => [name, tables, reads]))
    if (prepared?.what === what) return prepared.done
    const mine = { what, done: prepare(plugins) }
    prepared = mine
    mine.done.catch(() => { if (prepared === mine) prepared = undefined })
    return mine.done
  }

  /** What one plugin gets. It can only ask as itself. */
  function of(plugin: Plugin, plugins: () => Plugin[]): Database {
    const from = (run: <Result>(work: (one: pg.PoolClient) => Promise<Result>) => Promise<Result>): Database => {
      const query = async <Row extends object>(words: string, values: unknown[] = []) => {
        try { return (await run((one) => one.query<Row & pg.QueryResultRow>(words, values))).rows as Row[] } catch (error) {
          if (!(error instanceof pg.DatabaseError)) throw error
          // Postgres adds the row to some of these, and that would end up in the log with whatever a visitor typed.
          const { code, constraint, message } = error
          throw Object.assign(new Error(code === '42501' ? `${message}. A plugin only gets its own tables, and the ones that it names in reads` : message), { code, ...(constraint && { constraint }) })
        }
      }
      return Object.assign(<Row extends object>(words: TemplateStringsArray, ...values: unknown[]) => query<Row>(words.reduce((all, part, index) => `${all}$${index}${part}`), values), {
        query,
        transaction: <Result>(work: (database: Database) => Promise<Result>) => run((one) => work(from((inside) => inside(one)))),
      })
    }
    return from(async (work) => {
      if (!hasData(plugin)) throw new Error(`${plugin.title} has no tables. Say what they are in its tables`)
      await ready(plugins())
      return transaction(`${become(base, plugin.name)}; SET LOCAL statement_timeout = '30s'; SET LOCAL idle_in_transaction_session_timeout = '60s'`, work)
    })
  }

  return { of, ready, needed: (plugins: Plugin[]) => plugins.some(hasData), stop: async () => { await pool?.end().catch(() => undefined) } }
}
export type WebsiteDatabase = ReturnType<typeof openDatabase>
