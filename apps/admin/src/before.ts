// What an admin kept somewhere else before, as rows for the tables it has now: in the SQLite file from before there was Postgres, or in the database that comes with Wiblet, when it moves to a server.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { startLocalDatabase } from 'wiblet/local-database'
import { openAdminDatabase } from './database.ts'

type Value = string | number | Uint8Array | null
type Row = Record<string, Value>
export interface OldRow { table: string; row: Record<string, unknown> }
export interface Before { /** Where it is, to tell people. */ where: string; rows: () => Iterable<OldRow> | AsyncIterable<OldRow> }

/** The tables that are the same as they were, in an order where nothing points at what isn't there yet. */
const SAME: Record<string, string[]> = {
  drafts: ['page', 'content', 'revision', 'edited_by', 'edited_at'],
  documents: ['page', 'state'],
  versions: ['version', 'page', 'content', 'published_by', 'published_at', 'reached_website'],
  live: ['page', 'version'],
  entries: ['id', 'collection', 'slug', 'made_by', 'made_at', 'deleted_at'],
  media: ['id', 'name', 'size', 'added_by', 'added_at', 'deleted_at'],
  people: ['id', 'name', 'email', 'password', 'owner', 'made_at', 'last_seen'],
  accounts: ['issuer', 'subject', 'person'],
  sign_in: ['provider', 'passwords'],
  sessions: ['token', 'person', 'last_seen'],
  links: ['id', 'token', 'person', 'name', 'made_by', 'expires_at'],
  agents: ['id', 'person', 'name', 'level', 'token', 'made_at', 'last_used'],
  oauth: ['model', 'id', 'says', 'agent', 'granted', 'client', 'made_at', 'until'],
}

/** The newest that there is in the admin's folder, for a database that has nothing in it yet. */
export function before(data: string, isLocal: boolean): Before | undefined {
  const [folder, file] = [join(data, 'admin-database'), join(data, 'wiblet.db')]
  if (!isLocal && existsSync(folder)) return { where: folder, async *rows() {
    let any = false
    for await (const one of fromLocal(folder)) { any = true; yield one }
    // It may have been stopped before it had anything from the older file.
    if (!any && existsSync(file)) yield* fromSqlite(file)
  } }
  if (existsSync(file)) return { where: file, rows: () => fromSqlite(file) }
}

async function* fromLocal(folder: string): AsyncGenerator<OldRow> {
  const { url, stop } = await startLocalDatabase(folder)
  const database = openAdminDatabase({ url })
  try {
    await database.prepare()
    for (const [table, columns] of [...Object.entries(SAME), ['kept', ['name', 'says']] as const]) {
      const rows = await database.ask.query<Record<string, unknown>>(`SELECT ${columns.join(', ')} FROM ${table}${/^(versions|entries|media|oauth)$/.test(table) ? ' ORDER BY number' : ''}`)
      for (const row of rows) if (row.name !== 'holder' || table !== 'kept') yield { table, row: Object.fromEntries(Object.entries(row).map(([name, value]) => [name, /^(content|says|provider)$/.test(name) && value !== null ? JSON.stringify(value) : value])) }
    }
  } finally { await database.stop(); await stop() }
}

export function* fromSqlite(file: string): Generator<OldRow> {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const old = new DatabaseSync(file, { readOnly: true })
  try {
    const has = new Set((old.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(({ name }) => name))
    const all = (table: string) => (has.has(table) ? old.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate() as Iterable<Row> : [])
    for (const [table, columns] of Object.entries(SAME)) {
      for (const row of all(table)) yield { table, row: Object.fromEntries(columns.filter((name) => name in row).map((name) => [name, row[name] instanceof Uint8Array ? Buffer.from(row[name]) : row[name]])) }
    }
    // What there's one of has a name now, in place of a table.
    const kept = (name: string, says: unknown): OldRow => ({ table: 'kept', row: { name, says: JSON.stringify(says) } })
    const read = (value: Value | undefined) => (value ? JSON.parse(String(value)) as unknown : undefined)
    for (const row of all('website')) yield kept('website', read(row.description))
    for (const row of all('seo_check')) yield kept('seo_check', read(row.result))
    for (const row of all('seo_telling')) yield kept('seo_telling', { on: !!row.is_on, last: read(row.last) })
    const ignored = [...all('seo_ignored')]
    if (ignored.length) yield kept('seo_ignored', Object.fromEntries(ignored.map(({ key, by, at }) => [key, { by, at }])))
    if (has.has('agents')) yield kept('first_key', true)
    for (const { address, branch, folder } of all('repository')) yield kept('repository', { address, branch, folder })
    const builds = [...all('builds')]
    if (builds.length) yield kept('builds', builds.map((row) => ({ id: row.id, commit: row.commit_id, message: row.message, author: row.author, committedAt: row.committed_at, startedAt: row.started_at, state: row.state, ...(row.log && { log: row.log }), ...(row.problems && { problems: read(row.problems) }) })).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))))
  } finally { old.close() }
}
