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

/** What went wrong, without what was in the row. Postgres adds that to some of its errors, and it would end up in the log with whatever a visitor typed. */
export function plainly(error: unknown) {
  if (!(error instanceof pg.DatabaseError)) return error as Error
  const { code = '', constraint, table, column, message } = error
  const words = code.startsWith('22') ? `Postgres couldn’t use one of the values${column ? ` for ${column}` : ''} (${code}, ${message.split(':')[0]!.replaceAll(/"[^"]*"/g, '…')})` : code === '42501' ? `${message}. A plugin only gets its own tables, and the ones that it names in reads` : message
  return Object.assign(new Error(words), { code, ...(constraint && { constraint }), ...(table && { table }), ...(column && { column }) })
}
/** Postgres takes no NUL and no half of a letter, and a visitor can send both. */
function clean(value: unknown): unknown {
  if (typeof value === 'string') return value.replaceAll('\0', '').toWellFormed()
  if (Array.isArray(value)) return value.map(clean)
  return value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([name, one]) => [clean(name), clean(one)])) : value
}
/** Longer than Postgres itself lets a question take, so this is only for a connection that has gone quiet. */
const QUIET = 40_000

export function openDatabase({ url, before, throwaway }: { url: string | undefined; /** What's in it doesn't matter, so tables that don't fit the code are made again. */ throwaway?: boolean | undefined; /** What a plugin kept before there was a database, row by row. */ before?: (plugin: string, columns: Map<string, Set<string>>) => Iterable<{ table: string; row: Record<string, string | Uint8Array | null> }> }) {
  let pool: pg.Pool | undefined
  const connect = () => {
    if (!url) throw new DatabaseOff('This website has no database yet. Set WIBLET_DATABASE_URL to the address of one, such as postgres://user:password@host/website')
    if (pool) return pool
    pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000, types, application_name: 'wiblet', keepAlive: true })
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
  const ask = <Row extends pg.QueryResultRow>(one: pg.PoolClient, text: string, values: unknown[] = []) => one.query<Row>({ text, values, query_timeout: QUIET } as pg.QueryConfig)
  async function transaction<Result>(first: string, work: (one: pg.PoolClient) => Promise<Result>) {
    const one = await client()
    let lost: Error | undefined
    const lose = (error: Error) => { lost = error }
    one.on('error', lose)
    try {
      await ask(one, `BEGIN; ${first}`)
      const result = await work(one)
      // Postgres gives up on all of it once one question in it failed, even if the code went on.
      if ((await one.query('COMMIT')).command === 'ROLLBACK') throw new Error('Something in the transaction failed, so none of it was kept')
      return result
    } catch (error) {
      if ((error as Error).message === 'Query read timeout') lost = error as Error
      else await one.query('ROLLBACK').catch((error) => { lost ??= error })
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

  /** Brings what the plugin kept in SQLite, and hasn't been brought yet. The build from before may have kept more since the last time. */
  async function bring(one: pg.PoolClient, { name: plugin, title }: Plugin) {
    if (!before) return
    const name = schemaOf(plugin)
    const { rows } = await one.query<{ table: string; column: string; counter: string | null }>("SELECT table_name AS table, column_name AS column, pg_get_serial_sequence(quote_ident(table_schema) || '.' || quote_ident(table_name), column_name) AS counter FROM information_schema.columns WHERE table_schema = $1", [name])
    const columns = new Map<string, Set<string>>()
    for (const { table, column } of rows) columns.set(table, (columns.get(table) ?? new Set()).add(column))
    let [come, left] = [0, 0]
    for (const { table, row } of before(plugin, columns)) {
      // Each comes once, so one that was deleted here since stays away.
      const id = createHash('sha256').update(JSON.stringify([table, row])).digest('base64url').slice(0, 32)
      if (!(await one.query('INSERT INTO wiblet.brought (plugin, row) VALUES ($1, $2) ON CONFLICT DO NOTHING', [plugin, id])).rowCount) continue
      const names = Object.keys(row)
      await one.query('SAVEPOINT row')
      try {
        await one.query(`INSERT INTO ${quote(name)}.${quote(table)} (${names.map(quote).join(', ')}) OVERRIDING SYSTEM VALUE VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')}) ON CONFLICT DO NOTHING`, Object.values(row).map(clean))
        come++
      } catch (error) {
        if (!(error instanceof pg.DatabaseError)) throw error
        left++
        await one.query('ROLLBACK TO row')
      }
    }
    // What counts by itself carries on after the highest.
    if (come) for (const { table, column, counter } of rows) if (counter) await one.query(`SELECT setval($1, greatest(max(${quote(column)}), 1, (SELECT last_value FROM ${counter}))) FROM ${quote(name)}.${quote(table)} HAVING count(*) > 0`, [counter])
    if (come) console.log(`Brought ${come} ${come === 1 ? 'row' : 'rows'} of the plugin ${title} from its old database.`)
    if (left) console.error(`${left} ${left === 1 ? 'row' : 'rows'} of the plugin ${title} didn’t fit, and stayed in its old database.`)
  }

  const LOCK = "SET LOCAL lock_timeout = '20s'; SELECT pg_advisory_xact_lock(728194)"
  let base = ''
  /** Makes the tables that these plugins don't have yet, and lets each read what it asked for. All of it happens, or none does. */
  async function prepare(plugins: Plugin[]) {
    const mine = plugins.filter(hasData)
    if (!mine.length) return
    await transaction(LOCK, async (one) => {
      const { rows: [about] } = await one.query<{ name: string; version: number }>("SELECT current_database() AS name, current_setting('server_version_num')::int AS version")
      if (about!.version < 150_000) throw new TablesWrong('Wiblet needs Postgres 15 or newer.')
      base = about!.name
      await one.query('CREATE SCHEMA IF NOT EXISTS wiblet; CREATE TABLE IF NOT EXISTS wiblet.table_changes (plugin text, number int, hash text NOT NULL, breaks_older boolean NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (plugin, number)); CREATE TABLE IF NOT EXISTS wiblet.brought (plugin text, row text, PRIMARY KEY (plugin, row))')
      for (const plugin of mine) {
        const [name, who] = [schemaOf(plugin.name), role(base, plugin.name)]
        if (who.length > 63) throw new TablesWrong(`The database’s name and the plugin’s name “${plugin.name}” are too long together. Postgres takes 63 letters.`)
        if (!(await one.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [who])).rowCount) {
          await one.query(`CREATE ROLE ${quote(who)} NOLOGIN`).catch((error: { code?: string }) => { throw error.code === '42501' ? new TablesWrong('Wiblet keeps each plugin to its own tables with a role for each, and this database’s user can’t make roles. Let it, with: ALTER ROLE … CREATEROLE') : error })
          await one.query(`GRANT ${quote(who)} TO CURRENT_USER${about!.version >= 160_000 ? ' WITH SET TRUE, INHERIT TRUE' : ''}`)
        }
        await one.query(`CREATE SCHEMA IF NOT EXISTS ${quote(name)} AUTHORIZATION ${quote(who)}`)
        // A backup that was put back has the tables, and says nothing about whose they are.
        const { rows: lost } = await one.query<{ what: string }>(`
          SELECT 'SCHEMA ' || quote_ident(nspname) AS what FROM pg_namespace WHERE oid = $1::regnamespace AND nspowner <> $2::regrole
          UNION ALL SELECT 'TABLE ' || c.oid::regclass FROM pg_class c WHERE relnamespace = $1::regnamespace AND relowner <> $2::regrole AND (relkind IN ('r', 'p', 'v', 'm') OR relkind = 'S' AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = 'pg_class'::regclass AND objid = c.oid AND deptype IN ('i', 'a')))
          UNION ALL SELECT 'TYPE ' || t.oid::regtype FROM pg_type t LEFT JOIN pg_class c ON c.oid = typrelid WHERE typnamespace = $1::regnamespace AND typowner <> $2::regrole AND (typtype IN ('e', 'd', 'r') OR c.relkind = 'c')
          UNION ALL SELECT 'ROUTINE ' || p.oid::regprocedure FROM pg_proc p WHERE pronamespace = $1::regnamespace AND proowner <> $2::regrole`, [quote(name), quote(who)])
        for (const { what } of lost) await one.query(`ALTER ${what} OWNER TO ${quote(who)}`)
        let { rows: done } = await one.query<{ number: number; hash: string; breaks_older: boolean }>('SELECT number, hash, breaks_older FROM wiblet.table_changes WHERE plugin = $1 ORDER BY number', [plugin.name])
        const changes = plugin.tables ?? []
        try { fits(plugin, changes, done) } catch (error) {
          if (!throwaway) throw error
          await one.query(`DROP SCHEMA ${quote(name)} CASCADE; CREATE SCHEMA ${quote(name)} AUTHORIZATION ${quote(who)}`)
          for (const table of ['table_changes', 'brought']) await one.query(`DELETE FROM wiblet.${table} WHERE plugin = $1`, [plugin.name])
          done = []
        }
        for (const [index, change] of [...changes.entries()].slice(done.length)) {
          await one.query(`${become(base, plugin.name)}; ${sqlOf(change)}`).catch((error: Error) => { throw new TablesWrong(`Change ${index + 1} to the tables of ${plugin.title} failed: ${plainly(error).message}`) })
          await one.query('RESET ROLE; RESET search_path')
          await one.query('INSERT INTO wiblet.table_changes (plugin, number, hash, breaks_older) VALUES ($1, $2, $3, $4)', [plugin.name, index + 1, hash(change), typeof change !== 'string'])
        }
        await bring(one, plugin)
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

  /** The tables or the roles aren't what they were, such as after a backup was put back. */
  const GONE = new Set(['3F000', '42P01', '42501', '42704', '22023'])
  /** What one plugin gets. It can only ask as itself. */
  function of(plugin: Plugin, plugins: () => Plugin[]): Database {
    const from = (run: <Result>(work: (one: pg.PoolClient) => Promise<Result>) => Promise<Result>): Database => {
      const query = async <Row extends object>(words: string, values: unknown[] = []) => {
        try { return (await run((one) => ask<Row & pg.QueryResultRow>(one, words, values.map(clean)))).rows as Row[] } catch (error) {
          if (GONE.has((error as { code?: string }).code ?? '')) prepared = undefined
          throw plainly(error)
        }
      }
      return Object.assign(<Row extends object>(words: TemplateStringsArray, ...values: unknown[]) => query<Row>(words.reduce((all, part, index) => `${all}$${index}${part}`), values), {
        query,
        transaction: <Result>(work: (database: Database) => Promise<Result>) => run(async (one) => {
          // After this the connection is somebody else's.
          let over = false
          try { return await work(from((inside) => { if (over) throw new Error('That transaction is over. Wait for everything in it with await'); return inside(one) })) } finally { over = true }
        }),
      })
    }
    return from(async (work) => {
      if (!hasData(plugin)) throw new Error(`${plugin.title} has no tables. Say what they are in its tables`)
      await ready(plugins())
      return transaction(`${become(base, plugin.name)}; SET LOCAL statement_timeout = '30s'; SET LOCAL idle_in_transaction_session_timeout = '60s'`, work)
    })
  }

  return {
    of, ready,
    /** The build from before kept things in SQLite until it stopped. */
    bringTheRest: (plugins: Plugin[]) => transaction(LOCK, async (one) => { for (const plugin of plugins.filter(hasData)) await bring(one, plugin) }),
    stop: async () => { await pool?.end().catch(() => undefined) },
  }
}
export type WebsiteDatabase = ReturnType<typeof openDatabase>
