// How Wiblet talks to Postgres: the website for its plugins, and the admin for itself. Each has a database of its own.
import type { Socket } from 'node:net'
import pg from 'pg'
import type { Database } from './tables.ts'

/** The database can't be reached right now. */
export class DatabaseOff extends Error { code?: string | undefined }

/** Plain JavaScript for what Postgres gives as text to be careful: whole numbers that fit, and days, which have no time to be wrong about. */
const types = { getTypeParser: (id: number, format?: 'text' | 'binary') => (id === 20 ? (value: string) => (Number.isSafeInteger(Number(value)) ? Number(value) : value) : id === 1082 ? (value: string) => value : pg.types.getTypeParser(id, format as 'text')) } as pg.CustomTypesConfig
export const quote = (name: string) => `"${name.replaceAll('"', '""')}"`

/** What went wrong, without what was in the row. Postgres adds that to some of its errors, and it would end up in the log with whatever a visitor typed. */
export function plainly(error: unknown) {
  if (!(error instanceof pg.DatabaseError)) return error as Error
  const { code = '', constraint, table, column, message } = error
  const words = code.startsWith('22') ? `Postgres couldn’t use one of the values${column ? ` for ${column}` : ''} (${code}, ${message.split(':')[0]!.replaceAll(/"[^"]*"/g, '…')})` : message
  return Object.assign(new Error(words), { code, ...(constraint && { constraint }), ...(table && { table }), ...(column && { column }) })
}
/** Postgres takes no NUL and no half of a letter, and a visitor can send both. */
export function clean(value: unknown): unknown {
  if (typeof value === 'string') return value.replaceAll('\0', '').toWellFormed()
  if (Array.isArray(value)) return value.map(clean)
  return value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([name, one]) => [clean(name), clean(one)])) : value
}
/** Longer than Postgres itself lets a question take, so this is only for a connection that has gone quiet. */
const QUIET = 40_000
export const ask = <Row extends pg.QueryResultRow>(one: pg.ClientBase, text: string, values: unknown[] = []) => one.query<Row>({ text, values, query_timeout: QUIET } as pg.QueryConfig)

/** The one that comes with Wiblet starts when something first asks for it, and has to be made before that the very first time. A small server can take a while over it. */
const STARTING = 60_000
export interface Whose { /** Such as "website". */ who: string; /** The setting that has its address. */ setting: string }
export function openPool(url: string | undefined, { who, setting }: Whose) {
  let pool: pg.Pool | undefined
  let stopped = false
  /** What's still under way. */
  const busy = new Set<Promise<unknown>>()
  const settings = { connectionString: url, connectionTimeoutMillis: 5000, types, application_name: 'wiblet', keepAlive: true }
  /** Whether it's on this computer, in a folder, such as the one that comes with Wiblet. */
  const isHere = !!url && !!URL.parse(url)?.searchParams.get('host')?.startsWith('/')
  /** It has answered. After that, one that takes long isn't starting but stuck. */
  let up: Promise<void> | undefined
  const waiting = new Set<pg.Client>()
  async function reach() {
    const one = new pg.Client({ ...settings, ...(isHere && { connectionTimeoutMillis: STARTING }) })
    one.on('error', () => undefined)
    waiting.add(one)
    try { await one.connect() } finally { waiting.delete(one) }
    return one
  }
  const check = () => { if (!url) throw new DatabaseOff(`This ${who} has no database yet. Set ${setting} to the address of one, such as postgres://user:password@host/${who}.`) }
  async function connect() {
    check()
    if (isHere) await (up ??= reach().then((one) => one.end()).catch((error) => { up = undefined; throw error }))
    if (stopped) throw new DatabaseOff(`The ${who} is stopping.`)
    if (pool) return pool.connect()
    pool = new pg.Pool({ ...settings, max: 8, idleTimeoutMillis: 30_000 })
    // One that nobody is using was closed, such as when the database restarts. The next question opens another.
    pool.on('error', () => undefined)
    return pool.connect()
  }
  function off(error: unknown) {
    if (error instanceof DatabaseOff) return error
    // It may have the password in it.
    const { message, code = message === 'timeout expired' ? 'ETIMEDOUT' : undefined } = error as { code?: string; message: string }
    return Object.assign(new DatabaseOff(`The ${who} can’t reach its database${code === '28P01' || code === '28000' ? `, because it didn’t take the user or password in ${setting}` : code === '3D000' ? `, because there’s no database with the name in ${setting}` : ` right now (${code ?? message.split('\n')[0]})`}.`), { code })
  }
  async function hold<Result>(first: string, work: (one: pg.ClientBase) => Promise<Result>, own?: pg.Client) {
    let borrowed: pg.PoolClient | undefined
    try { if (!own) borrowed = await connect() } catch (error) { throw off(error) }
    const one = own ?? borrowed!
    let lost: Error | undefined
    let asked = false
    const lose = (error: Error) => { lost = error }
    one.on('error', lose)
    try {
      await ask(one, `BEGIN; ${first}`)
      const result = await work(one)
      // Postgres gives up on all of it once one question in it failed, even if the code went on.
      asked = true
      if ((await ask(one, 'COMMIT')).command === 'ROLLBACK') throw new Error('Something in the transaction failed, so none of it was kept')
      return result
    } catch (error) {
      if ((error as Error).message === 'Query read timeout' || /^57P/.test((error as { code?: string }).code ?? '')) lost = error as Error
      else await one.query('ROLLBACK').catch((error) => { lost ??= error })
      throw lost && !(error instanceof pg.DatabaseError && error !== lost) ? new DatabaseOff(`The ${who} lost its database in the middle of something. ${asked ? 'That may have been kept, or not, so look before you do it again' : 'None of that was kept'}.`) : error
    } finally { one.off('error', lose); borrowed?.release(lost) }
  }
  return {
    /** All of it happens, or none does. Without a connection of its own, it borrows one. */
    transaction<Result>(first: string, work: (one: pg.ClientBase) => Promise<Result>, own?: pg.Client) {
      const mine = hold(first, work, own)
      busy.add(mine)
      const done = () => { busy.delete(mine) }
      mine.then(done, done)
      return mine
    },
    /** A connection that stays open, for whoever has to be the only one. */
    async line() {
      check()
      try { const one = await reach(); up ??= Promise.resolve(); return one } catch (error) { throw off(error) }
    },
    stop: async () => { stopped = true; for (const one of waiting) (one as unknown as { connection: { stream: Socket } }).connection.stream.destroy(); await Promise.allSettled([...busy]); await pool?.end().catch(() => undefined) },
  }
}

type Run = <Result>(work: (one: pg.ClientBase) => Promise<Result>) => Promise<Result>
/** What code asks a database with. Each question goes where `run` says. */
export function askWith(run: Run, failed: (error: unknown) => Error = plainly, inside = false): Database {
  let last: Promise<unknown> = Promise.resolve()
  /** One in another. If it fails, only what it did is taken back. They take turns, because they share a connection. */
  const part: Run = (work) => {
    const mine = last.then(() => run(async (one) => {
      await ask(one, 'SAVEPOINT part')
      try { const result = await work(one); await ask(one, 'RELEASE part'); return result } catch (error) { await ask(one, 'ROLLBACK TO part; RELEASE part'); throw error }
    }))
    last = mine.catch(() => undefined)
    return mine
  }
  const query = async <Row extends object>(words: string, values: unknown[] = []) => {
    try { return (await run((one) => ask<Row & pg.QueryResultRow>(one, words, values.map(clean)))).rows as Row[] } catch (error) { throw failed(error) }
  }
  return Object.assign(<Row extends object>(words: TemplateStringsArray, ...values: unknown[]) => query<Row>(words.reduce((all, part, index) => `${all}$${index}${part}`), values), {
    query,
    transaction: <Result>(work: (database: Database) => Promise<Result>) => (inside ? part : run)(async (one) => {
      // After this the connection is somebody else's.
      let over = false
      try { return await work(askWith((next) => { if (over) throw new Error('That transaction is over. Wait for everything in it with await'); return next(one) }, failed, true)) } finally { over = true }
    }),
  })
}
