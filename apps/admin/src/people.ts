// Who may use the admin. Nobody has to sign in until the first person makes an account, and from then on everybody does.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { Database } from 'wiblet'
import { clean } from 'wiblet/postgres'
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
  /** Everyone that the provider lets in can make an account by themselves. Without it, which is only so for one that was set up before Wiblet worked like this, they need an invite. */
  everyone?: true
  /** Always empty now. An older Wiblet needs it to be there, if someone goes back to one. */
  domains: string[]
}
/** What the provider says about someone. */
export interface Claims { issuer: string; subject: string; name: string | undefined; email: string | undefined }
export interface InviteRow { id: string; name: string; madeBy: string; expiresAt: string }

const DAY = 24 * 60 * 60_000
/** Someone who comes back within this stays signed in. */
const SIGNED_IN = 30 * DAY
const LINK_LASTS = 7 * DAY
const TRIES = 5
const TRIES_OVER = 15 * 60_000
const SHORTEST = 10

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
/** As the database has it, so two ways to write one address don't get twice the tries. */
const tidyEmail = (email: string) => (clean(email) as string).trim().toLowerCase()
function check({ name, email, password }: Partial<Details>) {
  if (name !== undefined) {
    if (!name.trim() || name.trim().length > 60) throw new Problem('invalid', 'Give a name, up to 60 letters.')
    if (isTaken(name)) throw new Problem('invalid', `Choose another name. Wiblet uses “${name.trim()}” itself.`)
  }
  if (email !== undefined && !/^[^\s@]+@[^\s@]+$/.test(tidyEmail(email))) throw new Problem('invalid', 'That doesn’t look like an email address.')
  if (password !== undefined && (password.length < SHORTEST || password.length > 200)) throw new Problem('invalid', `Choose a password of at least ${SHORTEST} characters.`)
}

export function openPeople(ask: Database, left: (id: string) => void = () => {}) {
  interface Row { id: string; name: string; email: string; password: string | null; owner: boolean; made_at: Date; last_seen: Date | null }
  interface Link { id: string; person: string | null; name: string; made_by: string; expires_at: Date }
  const wrong = new Map<string, { times: number; until: number }>()
  const nobody = hash(newToken())
  /** For whatever looks before it changes something. Nobody else changes who's here until it's done. */
  const alone = <Result>(work: (ask: Database) => Promise<Result>) => ask.transaction(async (ask) => { await ask`LOCK TABLE people IN SHARE ROW EXCLUSIVE MODE`; return work(ask) })
  const some = async (ask: Database) => !!(await ask`SELECT FROM people LIMIT 1`).length

  async function startSession(ask: Database, person: string) {
    const token = newToken()
    await ask`DELETE FROM sessions WHERE last_seen < ${new Date(Date.now() - SIGNED_IN)}`
    await ask`INSERT INTO sessions VALUES (${digest(token)}, ${person}, now())`
    return token
  }
  async function settingsIn(ask: Database) {
    const [found] = await ask<{ provider: Provider | null; passwords: boolean }>`SELECT provider, passwords FROM sign_in`
    return { provider: found?.provider ?? undefined, passwords: found?.passwords ?? true }
  }
  const settings = () => settingsIn(ask)
  const saveSettings = async (provider: Provider | undefined, passwords: boolean) => { await ask`INSERT INTO sign_in (provider, passwords) VALUES (${provider ? JSON.stringify(provider) : null}, ${passwords}) ON CONFLICT (one) DO UPDATE SET provider = excluded.provider, passwords = excluded.passwords` }
  const needPasswords = async () => { const { provider, passwords } = await settings(); if (!passwords) throw new Problem('invalid', `People sign in with ${provider?.name} here, not with a password.`) }
  const connect = async (ask: Database, { issuer, subject }: Claims, person: string) => { await ask`INSERT INTO accounts VALUES (${issuer}, ${subject}, ${person})` }
  /** Who was removed, so that they don't come back by themselves. An invite lets them in again. */
  type KeptOut = { email: string; accounts: { issuer: string; subject: string }[] }[]
  const keptOut = async (ask: Database) => (await ask<{ says: KeptOut }>`SELECT says FROM kept WHERE name = 'kept_out'`)[0]?.says ?? []
  const letBack = async (ask: Database, email: string) => { const out = await keptOut(ask); if (out.some((one) => one.email === tidyEmail(email))) await keepOut(ask, out.filter((one) => one.email !== tidyEmail(email))) }
  const keepOut = async (ask: Database, who: KeptOut) => { await ask`INSERT INTO kept VALUES ('kept_out', ${JSON.stringify(who)}) ON CONFLICT (name) DO UPDATE SET says = excluded.says` }
  const isConnected = async (person: string) => !!(await ask`SELECT FROM accounts JOIN sign_in ON issuer = provider ->> 'issuer' WHERE person = ${person}`).length
  const onlyOwner = async (ask: Database, id: string) => !(await ask`SELECT FROM people WHERE owner AND id <> ${id} LIMIT 1`).length
  async function insert(ask: Database, { name, email }: Pick<Details, 'name' | 'email'>, password: string | null) {
    const id = randomUUID()
    if ((await ask`SELECT FROM people WHERE email = ${tidyEmail(email)}`).length) throw new Problem('invalid', 'Someone already signs in with that email address.')
    await ask`INSERT INTO people VALUES (${id}, ${name.trim()}, ${tidyEmail(email)}, ${password}, ${!(await some(ask))}, now(), NULL)`
    return id
  }
  async function findLink(ask: Database, token: string) {
    const [link] = await ask<Link>`SELECT * FROM links WHERE token = ${digest(token)} AND expires_at > now()`
    if (!link) throw new Problem('not_found', 'This link has been used, cancelled, or is more than 7 days old. Ask for a new one.')
    return link
  }
  async function makeLink(name: string, madeBy: string, person?: string) {
    const token = newToken()
    await ask`INSERT INTO links VALUES (${randomUUID()}, ${digest(token)}, ${person ?? null}, ${name}, ${madeBy}, ${new Date(Date.now() + LINK_LASTS)})`
    return token
  }
  async function person(ask: Database, id: string): Promise<Me> {
    const [found] = await ask<Me>`SELECT id, name, owner FROM people WHERE id = ${id}`
    if (!found) throw new Problem('not_found', `There is no person with the id "${id}". list_people lists them.`)
    return found
  }

  /** Does something as whoever has this address, if the password is theirs. */
  async function prove<Result>(email: string, password: string, then: (ask: Database, id: string) => Promise<Result>) {
    const who = tidyEmail(email)
    const before = wrong.get(who)
    if (before && before.until < Date.now()) wrong.delete(who)
    else if (before && before.times >= TRIES) throw new Problem('too_many', 'That’s too many tries. Wait 15 minutes, then try again.')
    // Counted first, so that many at once don't get more tries.
    if (wrong.size > 10_000) for (const [one, { until }] of wrong) if (until < Date.now()) wrong.delete(one)
    wrong.set(who, { times: (wrong.get(who)?.times ?? 0) + 1, until: Date.now() + TRIES_OVER })
    const [found] = await ask<Pick<Row, 'id' | 'password'>>`SELECT id, password FROM people WHERE email = ${who}`
    // It takes as long for an address that nobody has, so it doesn't say which ones exist.
    const right = await matches(password.slice(0, 200), found?.password ?? await nobody)
    if (!found?.password || !right) throw new Problem('signed_out', 'The email address or the password is wrong.')
    return ask.transaction(async (ask) => {
      // They may have a new one since it was looked at, and then this was the old one.
      if (!(await ask`SELECT FROM people WHERE id = ${found.id} AND password = ${found.password} FOR SHARE`).length) throw new Problem('signed_out', 'The email address or the password is wrong.')
      wrong.delete(who)
      return then(ask, found.id)
    })
  }

  return {
    /** Whether people have to sign in. */
    signIn: () => some(ask),
    // An owner sees everyone's email address, and everyone sees their own; others get names only, never the team's addresses. With no viewer (a trusted local caller, such as the password-reset command) all are shown.
    list: async (viewer?: { owner?: boolean | undefined; id?: string | undefined }): Promise<PersonRow[]> => (await ask<Row & { connected: boolean }>`SELECT *, EXISTS (SELECT FROM accounts JOIN sign_in ON issuer = provider ->> 'issuer' WHERE person = people.id) AS connected FROM people ORDER BY made_at`)
      .map(({ id, name, owner, email, made_at, last_seen, connected }) => ({ id, name, owner, ...(!viewer || viewer.owner || viewer.id === id ? { email } : {}), madeAt: made_at.toISOString(), connected, ...(last_seen && { lastSeen: last_seen.toISOString() }) })),
    invites: async (): Promise<InviteRow[]> => (await ask<Link>`SELECT * FROM links WHERE person IS NULL AND expires_at > now() ORDER BY expires_at`).map(({ id, name, made_by, expires_at }) => ({ id, name, madeBy: made_by, expiresAt: expires_at.toISOString() })),
    /** A link to make the first account with, for an admin that other computers can reach. Only the newest one works. */
    async firstLink() { await ask`DELETE FROM links`; return makeLink('', '') },
    /** Makes the first account, which turns sign-in on. */
    async start(details: Details) {
      check(details)
      const password = await hash(details.password)
      return alone(async (ask) => {
        if (await some(ask)) throw new Problem('invalid', 'Someone has already turned sign-in on. Sign in, or ask them for an invite.')
        return startSession(ask, await insert(ask, details, password))
      })
    },
    async enter(email: string, password: string) {
      await needPasswords()
      return prove(email, password, (ask, id) => startSession(ask, id))
    },
    /** Lets in someone that the provider knows. It says who to be in place of a session, if they first have to show that an account here is theirs. */
    enterWith: (claims: Claims, { invite, me }: { invite?: string | undefined; me?: string | undefined }): Promise<{ session: string } | { same: string }> => alone(async (ask) => {
      const { provider } = await settingsIn(ask)
      if (!provider || !(await some(ask))) throw new Problem('invalid', 'This Wiblet has no other account to sign in with.')
      const [known] = await ask<{ person: string }>`SELECT person FROM accounts WHERE issuer = ${claims.issuer} AND subject = ${claims.subject}`
      if (known && me && known.person !== me) throw new Problem('invalid', `That ${provider.name} account already belongs to someone else here.`)
      if (known) return { session: await startSession(ask, known.person) }
      if (me) { await person(ask, me); await connect(ask, claims, me); return { session: await startSession(ask, me) } }
      const link = invite ? await findLink(ask, invite) : undefined
      if (link?.person) throw new Problem('invalid', 'That link is for choosing a new password.')
      const { email } = claims
      if (!email || !/^[^\s@]+@[^\s@]+$/.test(tidyEmail(email))) throw new Problem('invalid', `${provider.name} didn’t give Wiblet your email address, so it can’t make you an account. An owner can let it, with the scope “email”.`)
      // The provider may let people choose their own address, so having the same one doesn't make it theirs.
      const [same] = await ask<{ password: string | null }>`SELECT password FROM people WHERE email = ${tidyEmail(email)}`
      if (same?.password) return { same: tidyEmail(email) }
      const out = await keptOut(ask)
      const isOut = (one: KeptOut[number]) => one.email === tidyEmail(email) || one.accounts.some(({ issuer, subject }) => issuer === claims.issuer && subject === claims.subject)
      if (!link && out.some(isOut)) throw new Problem('signed_out', 'An owner took you off this Wiblet. Ask them for an invite to come back.')
      if (same) throw new Problem('signed_out', `Someone here already uses ${email}, with another account. Ask an owner to look at who that is.`)
      if (!link && !provider.everyone) throw new Problem('signed_out', `You don’t have an account here yet. Ask an owner for an invite, and sign in with ${provider.name} from there.`)
      const name = [claims.name, link?.name, email.split('@')[0], email].map((one) => one?.trim().slice(0, 60).trim()).find((one) => one && !isTaken(one))!
      const id = await insert(ask, { name, email }, null)
      await connect(ask, claims, id)
      if (link) await ask`DELETE FROM links WHERE id = ${link.id}`
      if (out.some(isOut)) await keepOut(ask, out.filter((one) => !isOut(one)))
      return { session: await startSession(ask, id) }
    }),
    /** Connects what the provider said about someone to the account with that address, once they've shown that it's theirs. This works with passwords turned off too. */
    joinUp: (claims: Claims, email: string, password: string) => prove(email, password, async (ask, id) => {
      await ask`INSERT INTO accounts VALUES (${claims.issuer}, ${claims.subject}, ${id}) ON CONFLICT DO NOTHING`
      if ((await ask<{ person: string }>`SELECT person FROM accounts WHERE issuer = ${claims.issuer} AND subject = ${claims.subject}`)[0]?.person !== id) throw new Problem('invalid', 'That account already belongs to someone else here.')
      return startSession(ask, id)
    }),
    settings,
    /** A new one has to have been tried first. */
    async setProvider(provider: Provider | undefined, by?: string) {
      const { provider: before, passwords } = await settings()
      if (provider?.issuer !== before?.issuer && before && by && !(await ask`SELECT FROM people WHERE id = ${by} AND password IS NOT NULL`).length) throw new Problem('invalid', 'You don’t have a password here yet, so you couldn’t sign in without it. Make yourself a new password first.')
      // Nobody has connected an account at a different provider yet, so passwords have to work again.
      await saveSettings(provider, provider && provider.issuer === before?.issuer ? passwords : true)
    },
    /** For one that was set up when people still needed an invite. */
    async letEveryoneIn() { const { provider, passwords } = await settings(); if (provider) await saveSettings({ ...provider, everyone: true, domains: [] }, passwords) },
    async setPasswords(on: boolean, by: string) {
      const { provider } = await settings()
      if (!on && !(await isConnected(by))) throw new Problem('invalid', provider ? `Sign in with ${provider.name} yourself first, so you know that it works.` : 'Set up another way to sign in first.')
      await saveSettings(provider, on)
    },
    isConnected,
    /** Who a session belongs to. */
    async who(token: string | undefined): Promise<Me | undefined> {
      if (!token) return undefined
      const [found] = await ask<Me & { seen: Date }>`SELECT people.id, people.name, people.owner, sessions.last_seen AS seen FROM sessions JOIN people ON people.id = sessions.person WHERE token = ${digest(token)} AND sessions.last_seen > ${new Date(Date.now() - SIGNED_IN)}`
      if (!found) return undefined
      const { seen, ...me } = found
      if (Date.now() - seen.getTime() > 60_000) {
        await ask`UPDATE sessions SET last_seen = now() WHERE token = ${digest(token)}`
        await ask`UPDATE people SET last_seen = now() WHERE id = ${me.id}`
      }
      return me
    },
    /** What the draft website knows a session by, which is no use for signing in. */
    mark: (token: string | undefined) => token && digest(token),
    /** Whether the session with that mark still is one. */
    stays: async (mark: string) => !!(await ask`SELECT FROM sessions WHERE token = ${mark} AND last_seen > ${new Date(Date.now() - SIGNED_IN)}`).length,
    leave: async (token: string | undefined) => { if (token) await ask`DELETE FROM sessions WHERE token = ${digest(token)}` },
    async invite(name: string, by: string) {
      if (!(await some(ask))) throw new Problem('invalid', 'Turn on sign-in first, by making an account of your own on the People screen.')
      check({ name })
      return makeLink(name.trim(), by)
    },
    async changeInvite(id: string, name: string) {
      check({ name })
      if (!(await ask`UPDATE links SET name = ${name.trim()} WHERE id = ${id} AND person IS NULL AND expires_at > now() RETURNING id`).length) throw new Problem('not_found', 'That invite has already been used or cancelled.')
    },
    async cancelInvite(id: string) {
      if (!(await ask`DELETE FROM links WHERE id = ${id} AND person IS NULL RETURNING id`).length) throw new Problem('not_found', 'That invite has already been used or cancelled.')
    },
    /** A link for someone to choose a new password with. */
    async passwordLink(id: string, by: string) { await needPasswords(); const { name } = await person(ask, id); return { name, token: await makeLink(name, by, id) } },
    async link(token: string) { const { name, person } = await findLink(ask, token); return { name, for: person ? 'password' as const : await some(ask) ? 'join' as const : 'first' as const } },
    async useLink(token: string, details: Details) {
      await needPasswords()
      const { person } = await findLink(ask, token)
      check(person ? { password: details.password } : details)
      const password = await hash(details.password)
      const session = await alone(async (ask) => {
        // It works once, even for two people at the same moment.
        const { id } = await findLink(ask, token)
        await ask`DELETE FROM links WHERE id = ${id}`
        if (!person) { const id = await insert(ask, details, password); await letBack(ask, details.email); return startSession(ask, id) }
        const [{ email } = { email: '' }] = await ask<{ email: string }>`UPDATE people SET password = ${password} WHERE id = ${person} RETURNING email`
        // Whoever knew the old one is out everywhere.
        await ask`DELETE FROM sessions WHERE person = ${person}`
        wrong.delete(email)
        return startSession(ask, person)
      })
      if (person) left(person)
      return session
    },
    change: (id: string, { name, email }: { name?: string | undefined; email?: string | undefined }) => alone(async (ask) => {
      check({ ...(name !== undefined && { name }), ...(email !== undefined && { email }) })
      const before = await person(ask, id)
      if (email !== undefined && (await ask`SELECT FROM people WHERE email = ${tidyEmail(email)} AND id <> ${id}`).length) throw new Problem('invalid', 'Someone already signs in with that email address.')
      if (name !== undefined) await ask`UPDATE people SET name = ${name.trim()} WHERE id = ${id}`
      if (email !== undefined) await ask`UPDATE people SET email = ${tidyEmail(email)} WHERE id = ${id}`
      return { before, now: await person(ask, id) }
    }),
    async remove(id: string) {
      const gone = await alone(async (ask) => {
        const found = await person(ask, id)
        if (found.owner && await onlyOwner(ask, id)) throw new Problem('invalid', `${found.name} is the only owner. Make someone else an owner first.`)
        const [{ email } = { email: '' }] = await ask<{ email: string }>`SELECT email FROM people WHERE id = ${id} FOR UPDATE`
        const accounts = await ask<{ issuer: string; subject: string }>`SELECT issuer, subject FROM accounts WHERE person = ${id}`
        const out = await keptOut(ask)
        await keepOut(ask, [...out.filter((one) => one.email !== email), { email, accounts: [...out.find((one) => one.email === email)?.accounts ?? [], ...accounts.map(({ issuer, subject }) => ({ issuer, subject }))] }])
        await ask`DELETE FROM people WHERE id = ${id}`
        return found
      })
      left(id)
      return gone
    },
    setOwner: (id: string, owner: boolean) => alone(async (ask) => {
      const found = await person(ask, id)
      if (!owner && found.owner && await onlyOwner(ask, id)) throw new Problem('invalid', `${found.name} is the only owner. Make someone else an owner first.`)
      await ask`UPDATE people SET owner = ${owner} WHERE id = ${id}`
      return { ...found, owner }
    }),
  }
}
export type People = ReturnType<typeof openPeople>
