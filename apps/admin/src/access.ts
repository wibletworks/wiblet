// The agents and tools that may use Wiblet over MCP. Each one belongs to a person, and stops working when it's removed or the person is.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Me } from './people.ts'
import { Problem } from './problem.ts'

/** How far an agent can go. Each level can do what the ones before it can. */
export const LEVELS = ['read', 'edit', 'publish'] as const
export type Level = (typeof LEVELS)[number]
export const isLevel = (given: unknown): given is Level => LEVELS.includes(given as Level)
export const reaches = (level: Level, needed: Level) => LEVELS.indexOf(level) >= LEVELS.indexOf(needed)

export interface AgentRow {
  id: string
  name: string
  level: Level
  /** Whose it is, once people sign in. */
  person?: { id: string; name: string }
  /** Whether it signed in with OAuth, or has a token that someone copied. */
  kind: 'signed_in' | 'token'
  madeAt: string
  lastUsed?: string
}

const DAY = 24 * 60 * 60_000
/** One that signed in can stay away this long before it has to again. */
export const STAYS = 90 * DAY
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const now = () => new Date().toISOString()

/** The first key is one that an older Wiblet made. It goes in the list with the rest, once. On a server, an agent has to be someone's. */
export function openAccess(db: DatabaseSync, firstKey?: string, needsPerson = false) {
  const isNew = !db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'agents'`).get()
  db.exec('CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, person TEXT REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL, level TEXT NOT NULL, token TEXT UNIQUE, made_at TEXT NOT NULL, last_used TEXT)')
  type Row = Record<string, string | null>
  const SELECT = 'SELECT agents.*, people.name AS whose FROM agents LEFT JOIN people ON people.id = agents.person'
  const read = (row: Row): AgentRow => ({
    id: row.id!, name: row.name!, level: row.level as Level, kind: row.token ? 'token' : 'signed_in', madeAt: row.made_at!,
    ...(row.person && { person: { id: row.person, name: row.whose! } }), ...(row.last_used && { lastUsed: row.last_used }),
  })
  const one = (where: string, value: string) => { const row = db.prepare(`${SELECT} WHERE ${where} = ?`).get(value) as Row | undefined; return row && (row.person || !needsPerson) ? read(row) : undefined }
  function add(name: string, level: Level, person: string | null, token: string | null) {
    const called = name.trim()
    if (!called || called.length > 60) throw new Problem('invalid', 'Give it a name, up to 60 letters.')
    const id = randomUUID()
    db.prepare('INSERT INTO agents VALUES (?, ?, ?, ?, ?, ?, NULL)').run(id, person, called, level, token, now())
    return id
  }
  if (isNew && firstKey) add('Agent', 'publish', (db.prepare('SELECT id FROM people WHERE owner = 1 ORDER BY made_at').get() as Row | undefined)?.id ?? null, digest(firstKey))

  return {
    /** Someone sees their own, and an owner sees everyone's. */
    list(me: Me): AgentRow[] {
      // Whoever these were for has to sign in again anyway, or never came back to finish.
      db.prepare('DELETE FROM agents WHERE token IS NULL AND (last_used < ? OR (last_used IS NULL AND made_at < ?))').run(new Date(Date.now() - STAYS).toISOString(), new Date(Date.now() - DAY).toISOString())
      return (db.prepare(`${SELECT} ORDER BY agents.made_at DESC`).all() as Row[]).map(read).filter(({ person }) => me.owner || person?.id === me.id)
    },
    find: (id: string) => one('agents.id', id),
    findByToken: (token: string) => one('agents.token', digest(token)),
    /** For one that signs in. The one that this person had by that name is it too, from the last time, so that goes. */
    signIn(name: string, level: Level, me: Me) {
      const id = add(name, level, me.id || null, null)
      const before = db.prepare('SELECT id FROM agents WHERE token IS NULL AND name = ? AND person IS ? AND id <> ?').all(name.trim(), me.id || null, id) as { id: string }[]
      for (const one of before) db.prepare('DELETE FROM agents WHERE id = ?').run(one.id)
      return { id, before: before.map((one) => one.id) }
    },
    /** Makes a token, which is only ever shown now. */
    makeToken(name: string, level: Level, me: Me) {
      const token = `wiblet_${randomBytes(32).toString('base64url')}`
      add(name, level, me.id || null, digest(token))
      return token
    },
    used({ id, lastUsed }: AgentRow) { if (!lastUsed || Date.now() - Date.parse(lastUsed) > 60_000) db.prepare('UPDATE agents SET last_used = ? WHERE id = ?').run(now(), id) },
    remove(id: string, me: Me) {
      const found = one('agents.id', id)
      if (!found || !(me.owner || found.person?.id === me.id)) throw new Problem('not_found', 'That agent has already been removed.')
      db.prepare('DELETE FROM agents WHERE id = ?').run(id)
    },
    /** What was connected before anyone signed in belongs to whoever turned sign-in on. */
    adopt: (person: string) => { db.prepare('UPDATE agents SET person = ? WHERE person IS NULL').run(person) },
  }
}
export type Access = ReturnType<typeof openAccess>
