// Who may use the admin. Nobody has to sign in until the first person makes an account, and from then on everybody does.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Problem } from './problem.ts'

/** An owner decides who else may come in. Everyone can do the rest. */
export interface Me { id: string; name: string; owner: boolean }
export interface PersonRow extends Me { /** Only an owner, or the person themselves, is shown an email address. */ email?: string; madeAt: string; lastSeen?: string; /** They have an account at the provider that they sign in with. */ connected: boolean }
/** Where people have accounts already, such as Authentik. */
export interface Provider {
  name: string
  issuer: string
  clientId: string
  clientSecret: string
  /** Anyone with a verified email address at one of these can make an account by themselves. */
  domains: string[]
}
/** What the provider says about someone. */
export interface Claims { issuer: string; subject: string; name: string | undefined; email: string | undefined; verified: boolean }
export interface InviteRow { id: string; name: string; madeBy: string; expiresAt: string }

const DAY = 24 * 60 * 60_000
/** Someone who comes back within this stays signed in. */
const SIGNED_IN = 30 * DAY
const LINK_LASTS = 7 * DAY
const TRIES = 5
const TRIES_OVER = 15 * 60_000
const SHORTEST = 10

const now = () => new Date().toISOString()
/** The database never has a link or a session itself, only enough to know one again. */
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
/** Each try takes 64 MB and a moment, so only a few run at once. Nobody can keep the admin busy with wrong ones. */
const AT_ONCE = 2
const IN_LINE = 20
const newToken = () => randomBytes(32).toString('base64url')
let running = 0
const line: (() => void)[] = []
async function stretch(password: string, salt: Buffer) {
  if (line.length >= IN_LINE) throw new Problem('too_many', 'Too many people are signing in at once. Try again in a moment.')
  if (running >= AT_ONCE) await new Promise<void>((go) => line.push(go)); else running++
  try {
    return await new Promise<Buffer>((done, failed) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 }, (error, key) => (error ? failed(error) : done(key))))
  } finally {
    const next = line.shift()
    if (next) next(); else running--
  }
}
async function hash(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await stretch(password, salt)).toString('base64')}`
}
async function matches(password: string, saved: string) {
  const [salt = '', key = ''] = saved.split('.')
  return timingSafeEqual(await stretch(password, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'))
}

export interface Details { name: string; email: string; password: string }
/** Names that Wiblet shows itself, so nobody can pass for them. */
const isTaken = (name: string) => /^(agent|you)$/i.test(name.trim())
const tidyEmail = (email: string) => email.trim().toLowerCase()
function check({ name, email, password }: Partial<Details>) {
  if (name !== undefined) {
    if (!name.trim() || name.trim().length > 60) throw new Problem('invalid', 'Give a name, up to 60 letters.')
    if (isTaken(name)) throw new Problem('invalid', `Choose another name. Wiblet uses “${name.trim()}” itself.`)
  }
  if (email !== undefined && !/^[^\s@]+@[^\s@]+$/.test(tidyEmail(email))) throw new Problem('invalid', 'That doesn’t look like an email address.')
  if (password !== undefined && (password.length < SHORTEST || password.length > 200)) throw new Problem('invalid', `Choose a password of at least ${SHORTEST} characters.`)
}

export function openPeople(db: DatabaseSync, left: (id: string) => void = () => {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT, owner INTEGER NOT NULL DEFAULT 0, made_at TEXT NOT NULL, last_seen TEXT);
    CREATE TABLE IF NOT EXISTS accounts (issuer TEXT NOT NULL, subject TEXT NOT NULL, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, PRIMARY KEY (issuer, subject));
    CREATE TABLE IF NOT EXISTS sign_in (one INTEGER PRIMARY KEY CHECK (one = 1), provider TEXT, passwords INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, last_seen TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, person TEXT REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL, made_by TEXT NOT NULL, expires_at TEXT NOT NULL);
  `)
  type Row = Record<string, string | number | null>
  const wrong = new Map<string, { times: number; until: number }>()
  const nobody = hash(newToken())
  const row = (sql: string, ...values: string[]) => db.prepare(sql).get(...values) as Row | undefined
  const count = () => Number(row('SELECT count(*) AS all_of_them FROM people')!.all_of_them)

  function startSession(person: string) {
    const token = newToken()
    db.prepare('DELETE FROM sessions WHERE last_seen < ?').run(new Date(Date.now() - SIGNED_IN).toISOString())
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), person, now())
    return token
  }
  const settings = () => { const found = row('SELECT provider, passwords FROM sign_in'); return { provider: found?.provider ? JSON.parse(String(found.provider)) as Provider : undefined, passwords: found?.passwords !== 0 } }
  function saveSettings(provider: Provider | undefined, passwords: boolean) {
    db.prepare('INSERT INTO sign_in VALUES (1, ?, ?) ON CONFLICT DO UPDATE SET provider = excluded.provider, passwords = excluded.passwords').run(provider ? JSON.stringify(provider) : null, passwords ? 1 : 0)
  }
  const needPasswords = () => { const { provider, passwords } = settings(); if (!passwords) throw new Problem('invalid', `People sign in with ${provider?.name} here, not with a password.`) }
  const connect = ({ issuer, subject }: Claims, person: string) => { db.prepare('INSERT INTO accounts VALUES (?, ?, ?)').run(issuer, subject, person) }
  const isConnected = (person: string) => { const { provider } = settings(); return !!provider && !!row('SELECT 1 FROM accounts WHERE person = ? AND issuer = ?', person, provider.issuer) }
  const owners = () => Number(row('SELECT count(*) AS all_of_them FROM people WHERE owner = 1')!.all_of_them)
  function insert({ name, email }: Pick<Details, 'name' | 'email'>, password: string | null) {
    const id = randomUUID()
    if (row('SELECT 1 FROM people WHERE email = ?', tidyEmail(email))) throw new Problem('invalid', 'Someone already signs in with that email address.')
    db.prepare('INSERT INTO people VALUES (?, ?, ?, ?, ?, ?, NULL)').run(id, name.trim(), tidyEmail(email), password, count() ? 0 : 1, now())
    return id
  }
  const findLink = (token: string) => {
    const link = row('SELECT * FROM links WHERE token = ? AND expires_at > ?', digest(token), now())
    if (!link) throw new Problem('not_found', 'This link has been used, cancelled, or is more than 7 days old. Ask for a new one.')
    return link
  }
  function makeLink(name: string, madeBy: string, person?: string) {
    const token = newToken()
    db.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), digest(token), person ?? null, name, madeBy, new Date(Date.now() + LINK_LASTS).toISOString())
    return token
  }
  const person = (id: string) => {
    const found = row('SELECT id, name, owner FROM people WHERE id = ?', id)
    if (!found) throw new Problem('not_found', `There is no person with the id "${id}". list_people lists them.`)
    return { id: String(found.id), name: String(found.name), owner: !!found.owner }
  }

  return {
    /** Whether people have to sign in. */
    signIn: () => count() > 0,
    // An owner sees everyone's email address, and everyone sees their own; others get names only, never the team's addresses. With no viewer (a trusted local caller, such as the password-reset command) all are shown.
    list: (viewer?: { owner?: boolean; id?: string }): PersonRow[] => (db.prepare('SELECT * FROM people ORDER BY made_at').all() as Row[]).map((one) => ({ id: String(one.id), name: String(one.name), owner: !!one.owner, ...(!viewer || viewer.owner || viewer.id === String(one.id) ? { email: String(one.email) } : {}), madeAt: String(one.made_at), connected: isConnected(String(one.id)), ...(one.last_seen && { lastSeen: String(one.last_seen) }) })),
    invites: (): InviteRow[] => (db.prepare('SELECT id, name, made_by, expires_at FROM links WHERE person IS NULL AND expires_at > ? ORDER BY expires_at').all(now()) as Row[]).map((one) => ({ id: String(one.id), name: String(one.name), madeBy: String(one.made_by), expiresAt: String(one.expires_at) })),
    /** A link to make the first account with, for an admin that other computers can reach. Only the newest one works. */
    firstLink() { db.prepare('DELETE FROM links').run(); return makeLink('', '') },
    /** Makes the first account, which turns sign-in on. */
    async start(details: Details) {
      check(details)
      const password = await hash(details.password)
      if (count()) throw new Problem('invalid', 'Someone has already turned sign-in on. Sign in, or ask them for an invite.')
      return startSession(insert(details, password))
    },
    async enter(email: string, password: string) {
      needPasswords()
      const who = tidyEmail(email)
      const before = wrong.get(who)
      if (before && before.until < Date.now()) wrong.delete(who)
      else if (before && before.times >= TRIES) throw new Problem('too_many', 'That’s too many tries. Wait 15 minutes, then try again.')
      // Counted first, so that many at once don't get more tries.
      if (wrong.size > 10_000) wrong.clear()
      wrong.set(who, { times: (wrong.get(who)?.times ?? 0) + 1, until: Date.now() + TRIES_OVER })
      const found = row('SELECT id, password FROM people WHERE email = ?', who)
      // It takes as long for an address that nobody has, so it doesn't say which ones exist.
      const right = await matches(password.slice(0, 200), String(found?.password ?? await nobody))
      if (!found?.password || !right) throw new Problem('signed_out', 'The email address or the password is wrong.')
      wrong.delete(who)
      return startSession(String(found.id))
    },
    /** Lets in someone that the provider knows, if they were invited, already have an account here, or match the owner's rule. */
    enterWith(claims: Claims, { invite, me }: { invite?: string | undefined; me?: string | undefined }) {
      const { provider } = settings()
      if (!provider) throw new Problem('invalid', 'This Wiblet has no other account to sign in with.')
      const known = row('SELECT person FROM accounts WHERE issuer = ? AND subject = ?', claims.issuer, claims.subject)
      if (known && me && known.person !== me) throw new Problem('invalid', `That ${provider.name} account already belongs to someone else here.`)
      if (known) return startSession(String(known.person))
      if (me) { person(me); connect(claims, me); return startSession(me) }
      const { email, verified } = claims
      const name = claims.name && !isTaken(claims.name) ? claims.name.slice(0, 60) : undefined
      if (invite) {
        const link = findLink(invite)
        if (link.person) throw new Problem('invalid', 'That link is for choosing a new password.')
        if (!email) throw new Problem('invalid', `${provider.name} didn’t give Wiblet your email address, so it can’t make you an account.`)
        const id = insert({ name: name ?? String(link.name), email }, null)
        connect(claims, id)
        db.prepare('DELETE FROM links WHERE id = ?').run(link.id!)
        return startSession(id)
      }
      if (email && verified) {
        const same = row('SELECT id FROM people WHERE email = ?', tidyEmail(email))
        if (same) { connect(claims, String(same.id)); return startSession(String(same.id)) }
        if (provider.domains.includes(tidyEmail(email).split('@').at(-1)!)) { const id = insert({ name: name ?? email.split('@')[0]!, email }, null); connect(claims, id); return startSession(id) }
      }
      throw new Problem('signed_out', verified || !email ? `You don’t have an account here yet. Ask an owner for an invite, and sign in with ${provider.name} from there.`
        : `${provider.name} says your email address isn’t verified, so Wiblet can’t tell who you are by it. If you have a password here, sign in with it and connect ${provider.name} on the People screen. If you don’t, ask an owner for an invite.`)
    },
    settings,
    /** A new one has to have been tried first. */
    setProvider(provider: Provider | undefined, by?: string) {
      if (!provider && by && !row('SELECT password FROM people WHERE id = ?', by)?.password) throw new Problem('invalid', 'You don’t have a password here yet, so you couldn’t sign in without it. Make yourself a new password first.')
      // Nobody has connected an account at a different provider yet, so passwords have to work again.
      const { provider: before, passwords } = settings()
      saveSettings(provider, provider && provider.issuer === before?.issuer ? passwords : true)
    },
    setPasswords(on: boolean, by: string) {
      const { provider } = settings()
      if (!on && !isConnected(by)) throw new Problem('invalid', provider ? `Sign in with ${provider.name} yourself first, so you know that it works.` : 'Set up another way to sign in first.')
      saveSettings(provider, on)
    },
    isConnected,
    /** Who a session belongs to. */
    who(token: string | undefined): Me | undefined {
      const found = token ? row('SELECT people.id, people.name, people.owner, sessions.last_seen FROM sessions JOIN people ON people.id = sessions.person WHERE token = ? AND sessions.last_seen > ?', digest(token), new Date(Date.now() - SIGNED_IN).toISOString()) : undefined
      if (!found) return undefined
      if (Date.now() - Date.parse(String(found.last_seen)) > 60_000) {
        db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(now(), digest(token!))
        db.prepare('UPDATE people SET last_seen = ? WHERE id = ?').run(now(), found.id!)
      }
      return { id: String(found.id), name: String(found.name), owner: !!found.owner }
    },
    leave: (token: string | undefined) => { if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(token)) },
    invite(name: string, by: string) {
      if (!count()) throw new Problem('invalid', 'Turn on sign-in first, by making an account of your own on the People screen.')
      check({ name })
      return makeLink(name.trim(), by)
    },
    cancelInvite(id: string) {
      if (!db.prepare('DELETE FROM links WHERE id = ? AND person IS NULL').run(id).changes) throw new Problem('not_found', 'That invite has already been used or cancelled.')
    },
    /** A link for someone to choose a new password with. */
    passwordLink(id: string, by: string) { needPasswords(); const { name } = person(id); return { name, token: makeLink(name, by, id) } },
    link(token: string) { const { name, person } = findLink(token); return { name: String(name), for: person ? 'password' as const : count() ? 'join' as const : 'first' as const } },
    async useLink(token: string, details: Details) {
      needPasswords()
      const { person } = findLink(token)
      check(person ? { password: details.password } : details)
      const password = await hash(details.password)
      // It works once, even for two people at the same moment.
      const { id } = findLink(token)
      const who = person ? String(person) : insert(details, password)
      db.prepare('DELETE FROM links WHERE id = ?').run(id!)
      if (person) {
        db.prepare('UPDATE people SET password = ? WHERE id = ?').run(password, String(person))
        // Whoever knew the old one is out everywhere.
        db.prepare('DELETE FROM sessions WHERE person = ?').run(String(person))
        wrong.delete(String(row('SELECT email FROM people WHERE id = ?', String(person))!.email))
        left(String(person))
      }
      return startSession(who)
    },
    remove(id: string) {
      const found = person(id)
      if (found.owner && owners() === 1) throw new Problem('invalid', `${found.name} is the only owner. Make someone else an owner first.`)
      db.prepare('DELETE FROM people WHERE id = ?').run(id)
      left(id)
      return found
    },
    setOwner(id: string, owner: boolean) {
      const found = person(id)
      if (!owner && found.owner && owners() === 1) throw new Problem('invalid', `${found.name} is the only owner. Make someone else an owner first.`)
      db.prepare('UPDATE people SET owner = ? WHERE id = ?').run(owner ? 1 : 0, id)
      return { ...found, owner }
    },
  }
}
export type People = ReturnType<typeof openPeople>
