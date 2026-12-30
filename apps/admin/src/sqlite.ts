// Reads the SQLite file that the admin used to keep everything in, as rows for the tables it has now.
import { existsSync } from 'node:fs'

type Value = string | number | Uint8Array | null
type Row = Record<string, Value>
export interface OldRow { table: string; row: Record<string, unknown> }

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

export function* oldRows(file: string): Generator<OldRow> {
  if (!existsSync(file)) return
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
