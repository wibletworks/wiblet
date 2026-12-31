// The agents and tools that may use Wiblet over MCP. Each one belongs to a person, and stops working when it's removed or the person is.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Database } from 'wiblet'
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

/** The first key is one that an older Wiblet made. It goes in the list with the rest, once. On a server, an agent has to be someone's. */
export async function openAccess(ask: Database, firstKey?: string, needsPerson = false) {
  interface Row { id: string; person: string | null; whose: string | null; name: string; level: Level; token: string | null; made_at: Date; last_used: Date | null }
  const SELECT = 'SELECT agents.*, people.name AS whose FROM agents LEFT JOIN people ON people.id = agents.person'
  const read = (row: Row): AgentRow => ({
    id: row.id, name: row.name, level: row.level, kind: row.token ? 'token' : 'signed_in', madeAt: row.made_at.toISOString(),
    ...(row.person && { person: { id: row.person, name: row.whose! } }), ...(row.last_used && { lastUsed: row.last_used.toISOString() }),
  })
  const one = async (where: 'agents.id' | 'agents.token', value: string) => { const [row] = await ask.query<Row>(`${SELECT} WHERE ${where} = $1`, [value]); return row && (row.person || !needsPerson) ? read(row) : undefined }
  const nameFor = (name: string) => { const called = name.trim(); if (!called || called.length > 60) throw new Problem('invalid', 'Give it a name, up to 60 letters.'); return called }
  async function add(name: string, level: Level, person: string | null, token: string | null) {
    const called = nameFor(name)
    const id = randomUUID()
    await ask`INSERT INTO agents VALUES (${id}, ${person}, ${called}, ${level}, ${token}, now(), NULL)`
    return id
  }
  if (firstKey && (await ask`INSERT INTO kept VALUES ('first_key', 'true') ON CONFLICT DO NOTHING RETURNING name`).length && !(await ask`SELECT FROM agents LIMIT 1`).length) {
    await add('Agent', 'publish', (await ask<{ id: string }>`SELECT id FROM people WHERE owner ORDER BY made_at LIMIT 1`)[0]?.id ?? null, digest(firstKey))
  }

  return {
    /** Someone sees their own, and an owner sees everyone's. */
    async list(me: Me): Promise<AgentRow[]> {
      // Whoever these were for has to sign in again anyway, or never came back to finish.
      await ask`DELETE FROM agents WHERE token IS NULL AND (last_used < ${new Date(Date.now() - STAYS)} OR (last_used IS NULL AND made_at < ${new Date(Date.now() - DAY)}))`
      return (await ask.query<Row>(`${SELECT} ORDER BY agents.made_at DESC`)).map(read).filter(({ person }) => me.owner || person?.id === me.id)
    },
    find: (id: string) => one('agents.id', id),
    findByToken: (token: string) => one('agents.token', digest(token)),
    /** For one that signs in. The one that this person had by that name is it too, from the last time, so that goes. */
    async signIn(name: string, level: Level, me: Me) {
      const id = await add(name, level, me.id || null, null)
      const before = await ask<{ id: string }>`DELETE FROM agents WHERE token IS NULL AND name = ${name.trim()} AND person IS NOT DISTINCT FROM ${me.id || null} AND id <> ${id} RETURNING id`
      return { id, before: before.map((one) => one.id) }
    },
    /** Makes a token, which is only ever shown now. */
    async makeToken(name: string, level: Level, me: Me) {
      const token = `wiblet_${randomBytes(32).toString('base64url')}`
      await add(name, level, me.id || null, digest(token))
      return token
    },
    async used({ id, lastUsed }: AgentRow) { if (!lastUsed || Date.now() - Date.parse(lastUsed) > 60_000) await ask`UPDATE agents SET last_used = now() WHERE id = ${id}` },
    /** Another name for it, or how far it can go, from its next request on. */
    async change(id: string, name: string, level: Level, me: Me) {
      const before = await one('agents.id', id)
      if (!before || !(me.owner || before.person?.id === me.id)) throw new Problem('not_found', 'That agent has been removed.')
      // It never does more than the person it works for lets it.
      if (before.person && before.person.id !== me.id && !reaches(before.level, level)) throw new Problem('not_allowed', `Only ${before.person.name} can let it do more. You can let it do less.`)
      const called = nameFor(name)
      await ask`UPDATE agents SET name = ${called}, level = ${level} WHERE id = ${id}`
      return { before, now: { ...before, name: called, level } }
    },
    async remove(id: string, me: Me) {
      const found = await one('agents.id', id)
      if (!found || !(me.owner || found.person?.id === me.id)) throw new Problem('not_found', 'That agent has already been removed.')
      await ask`DELETE FROM agents WHERE id = ${id}`
    },
    /** What was connected before anyone signed in belongs to whoever turned sign-in on. */
    adopt: async (person: string) => { await ask`UPDATE agents SET person = ${person} WHERE person IS NULL` },
  }
}
export type Access = Awaited<ReturnType<typeof openAccess>>
