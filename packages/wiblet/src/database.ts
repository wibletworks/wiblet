// The website's Postgres database, for its plugins. Each has tables of its own, and Postgres itself keeps the others out of them.
import { createHash } from 'node:crypto'
import pg from 'pg'
import type { Plugin } from './plugins.ts'
import { askWith, clean, openPool, plainly, quote } from './postgres.ts'
import { hasData, schemaOf, sqlOf, type Database, type TableChange } from './tables.ts'

/** The tables aren't ones that this code can work with. */
export class TablesWrong extends Error {}

const hash = (change: TableChange) => createHash('sha256').update(sqlOf(change).trim().replaceAll(/\s+/g, ' ')).digest('base64url').slice(0, 22)

export function openDatabase({ url, before, throwaway }: { url: string | undefined; /** What's in it doesn't matter, so tables that don't fit the code are made again. */ throwaway?: boolean | undefined; /** What a plugin kept before there was a database, row by row. */ before?: (plugin: string, columns: Map<string, Set<string>>) => Iterable<{ table: string; row: Record<string, string | Uint8Array | null> }> }) {
  const pool = openPool(url, { who: 'website', setting: 'WIBLET_DATABASE_URL' })
  const { transaction } = pool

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
  async function bring(one: pg.ClientBase, { name: plugin, title }: Plugin) {
    if (!before) return
    const name = schemaOf(plugin)
    const { rows } = await one.query<{ table: string; column: string; counter: string | null }>("SELECT table_name AS table, column_name AS column, pg_get_serial_sequence(quote_ident(table_schema) || '.' || quote_ident(table_name), column_name) AS counter FROM information_schema.columns WHERE table_schema = $1", [name])
    const columns = new Map<string, Set<string>>()
    for (const { table, column } of rows) columns.set(table, (columns.get(table) ?? new Set()).add(column))
    let [come, left] = [0, 0]
    /** How often the very same row came by, because a table without a key can have it twice. */
    const seen = new Map<string, number>()
    for (const { table, row } of before(plugin, columns)) {
      // Each comes once, so one that was deleted here since stays away.
      const same = createHash('sha256').update(JSON.stringify([table, row])).digest('base64url').slice(0, 32)
      const times = (seen.get(same) ?? 0) + 1
      seen.set(same, times)
      const names = Object.keys(row)
      await one.query('SAVEPOINT row')
      if (!(await one.query('INSERT INTO wiblet.brought (plugin, row) VALUES ($1, $2) ON CONFLICT DO NOTHING', [plugin, times > 1 ? `${same} ${times}` : same])).rowCount) continue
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
    return askWith(async (work) => {
      if (!hasData(plugin)) throw new Error(`${plugin.title} has no tables. Say what they are in its tables`)
      await ready(plugins())
      return transaction(`${become(base, plugin.name)}; SET LOCAL statement_timeout = '30s'; SET LOCAL idle_in_transaction_session_timeout = '60s'`, work)
    }, (error) => {
      const { code } = error as { code?: string }
      if (GONE.has(code ?? '')) prepared = undefined
      const plain = plainly(error)
      if (code === '42501') plain.message += '. A plugin only gets its own tables, and the ones that it names in reads'
      return plain
    })
  }

  return {
    of, ready,
    /** The build from before kept things in SQLite until it stopped. */
    bringTheRest: (plugins: Plugin[]) => transaction(LOCK, async (one) => { for (const plugin of plugins.filter(hasData)) await bring(one, plugin) }),
    stop: pool.stop,
  }
}
export type WebsiteDatabase = ReturnType<typeof openDatabase>
