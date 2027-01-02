// The admin's web server: the screens, the operations behind them, signing in, and the MCP server. It only answers on this computer, unless it's given an address of its own.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { listen, readBody, readJson, send, TooLarge } from 'wiblet/http'
import { mediaOf } from 'wiblet/content'
import { DatabaseOff } from 'wiblet/postgres'
import type { Keys } from 'wiblet/keys'
import { openMedia } from 'wiblet/media'
import { isLevel, openAccess, type AgentRow } from './access.ts'
import { describeApi, offeredTo } from './api.ts'
import { CODE_FILES, codePicture } from './code-pictures.ts'
import { openAdminDatabase, type DatabasePlace } from './database.ts'
import { openGuests } from './guests.ts'
import { openKeeping } from './keeping.ts'
import { openSeo } from './seo.ts'
import { asAgent, openDraftDoor } from './draft-door.ts'
import { DRAFT_FILES } from './drawing.ts'
import { openDeploys } from './deploys.ts'
import { openLive } from './live.ts'
import { openLocal } from './local.ts'
import { answerMcp } from './mcp.ts'
import { asVisitorsHave, everything, hereIs, look, openDrafted, openDrafts, run, type Context } from './operations.ts'
import { openOAuth } from './oauth.ts'
import { renamed } from './activity.ts'
import { publishByItself } from './publishing.ts'
import { openPeople, type Claims, type Details, type Me, type Provider } from './people.ts'
import { Problem, type ProblemCode } from './problem.ts'
import { openProvider } from './provider.ts'
import { openStore } from './store.ts'
import { openTogether } from './together.ts'
import { connectWebsite } from './website.ts'

/** A 20 MB picture, written as text. */
const LARGEST_REQUEST = 28_000_000
const STATUS: Record<ProblemCode, number> = { invalid: 422, not_found: 404, changed_since: 409, website_off: 502, website_refused: 502, signed_out: 401, not_allowed: 403, too_many: 429 }
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

export interface AdminOptions {
  port: number
  /** Which of this computer's addresses to listen on. */
  host?: string | undefined
  /** Where other computers open the admin, such as https://admin.example.com. Nobody gets in there without an account. */
  address?: string | undefined
  /** Where the website is running. */
  websiteUrl: string
  /** Where people open the website, if that's another address. */
  websiteAddress?: string | undefined
  keys: Keys
  /** On a server: where the repository and its builds are kept, and where the draft website is. Without an address for that, there isn't one. */
  /** Where to tell search engines about changes, for the tests. */
  indexNow?: string
  deploys?: { data: string; test?: { address: string; port: number } | undefined } | undefined
  /** Its Postgres database. */
  database: DatabasePlace
  /** Another admin has taken the database, so this one can't do anything any more. */
  lost?: () => void
  /** The folder for the media library's files. */
  media: string
  /** The folder of Wiblet's guides. */
  guides: string
  /** The built screens. */
  screens: string
  /** What to call the person at this computer, until people sign in. */
  owner?: string | undefined
}

export async function startAdmin({ port, host: listenOn, address, websiteUrl, websiteAddress, deploys: deploying, indexNow, keys, database: place, lost, media: folder, guides, screens, owner }: AdminOptions) {
  // Something may be looking after this server, and wants to know that it's there while it still waits for the database. /ready says when it can be used.
  let answer: (request: IncomingMessage, response: ServerResponse) => void = ({ url }, response) => (url === '/health' ? send(response, 200, { ok: true }) : send(response, 503, { message: 'Wiblet is still starting. Try again in a moment.' }))
  const server = createServer((request, response) => answer(request, response))
  const url = await listen(server, port, listenOn)
  const database = openAdminDatabase(place)
  const { ask } = database
  let gone = false
  const keeping = await openKeeping({ database, lost: () => { gone = true; lost?.() } }).catch(async (error: unknown) => { server.close(); server.closeAllConnections(); await database.stop(); throw error })
  const store = await openStore(keeping)
  const media = openMedia(folder)
  const website = connectWebsite(websiteUrl, keys.site, websiteAddress)
  const changed = () => { live.changed(); local.changed(); deploys?.drafted() }
  const together = openTogether(store, changed, () => local.changed())
  const local = openLocal(website, media, () => openDrafts({ store, website }), together.people)
  const people = openPeople(ask, (id) => { draftDoor.forget(); live.left(id) })
  const access = await openAccess(ask, address ? undefined : keys.agent, !!address)
  const guests = openGuests(store)
  const draftDoor = openDraftDoor({ people, access, guests })
  const deploys = address && deploying ? openDeploys({ store, media, website, data: deploying.data, test: deploying.test && { ...deploying.test, host: listenOn }, door: { address: `${address}/open-draft`, knows: draftDoor.knows }, here: new URL(address).hostname === 'localhost', changed, drafts: () => openDrafted({ store, website }), follow: () => look(as('Wiblet')), goLive: (build, from) => publishByItself(as('Wiblet'), build, from) }) : undefined
  const seo = openSeo({ store, website, siteKey: keys.site, everything: () => everything(as('Wiblet')), changed, indexNow })
  const context = { deploys, seo, store, people, guests, together, media, startPictures: new Map<string, string | undefined>(), website, guides, changed, onServer: !!address, onlyHere: !address && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(websiteUrl).hostname) }
  const addressOf = ({ headers: { host } }: IncomingMessage) => address ?? `http://${host}`
  const as = (by: string, at = '', owner = false, self?: string): Context => ({ ...context, by, owner, self, address: at })
  /** What an agent's changes are by. */
  const nameOf = ({ name, person }: AgentRow) => (person ? `${name} for ${person.name}` : name)
  const provider = openProvider(async () => (await people.settings()).provider)
  /** What to say to someone whose sign-in elsewhere didn't work, once they're back. */
  const problems = new Map<string, string>()
  /** Who is back from the provider, and still has to show that the account here with their address is theirs. */
  const claimed = new Map<string, { claims: Claims; email: string; until: number }>()
  const claimOf = (request: IncomingMessage) => { const found = claimed.get(read(request, trip) ?? ''); return found && found.until > Date.now() ? found : undefined }

  // Only pages from this admin, opened where it belongs, may use it, signed in or not.
  const isHere = ({ headers: { host = '' } }: IncomingMessage) => (address ? host === new URL(address).host : /^(localhost|127\.0\.0\.1):\d+$/.test(host))
  const isOurs = (request: IncomingMessage) => !request.headers.origin || request.headers.origin === addressOf(request)

  // Other admins on this computer share its cookies, so each one needs a name of its own.
  const cookie = `wiblet_${createHash('sha256').update(keys.site).digest('hex').slice(0, 10)}`
  const read = ({ headers }: IncomingMessage, name: string) => headers.cookie?.split('; ').find((one) => one.startsWith(`${name}=`))?.slice(name.length + 1)
  const session = (request: IncomingMessage) => read(request, cookie)
  /** Without a value, it's forgotten. */
  const remember = (response: ServerResponse, name: string, value = '', seconds = 0) => response.appendHeader('set-cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax;${address?.startsWith('https:') ? ' Secure;' : ''} Max-Age=${value ? seconds : 0}`)
  // Nothing at a neighbouring address, such as the website's, can put one of these in someone's browser.
  const trip = `${address?.startsWith('https:') ? '__Host-' : ''}${cookie}_trip`
  const oauth = openOAuth(ask, access, cookie, keys.site, addressOf)
  const who = async (request: IncomingMessage): Promise<Me | undefined> => (address || await people.signIn() ? people.who(session(request)) : { id: '', name: owner ?? 'You', owner: true })
  const words = <Name extends string>(given: unknown, ...names: Name[]) => Object.fromEntries(names.map((name) => { const value = (given as Record<string, unknown> | null)?.[name]; return [name, typeof value === 'string' ? value : ''] })) as Record<Name, string>
  async function enter(request: IncomingMessage, response: ServerResponse, token: string) {
    const before = await who(request)
    await people.leave(session(request))
    draftDoor.forget()
    remember(response, cookie, token, 30 * 24 * 60 * 60)
    // Every open screen has to show who it is again.
    live.left(before?.id ?? '')
    live.left('')
    changed()
  }

  /** The website's front page as anyone gets it, for beside the sign-in form. Nothing's here until visitors can see one. It's asked for once a minute at most, however many look. */
  let front: { at: number; answer: Promise<{ name?: string; url?: string; html?: string }> } | undefined
  const frontPage = () => {
    if (!front || Date.now() - front.at > 60_000) front = { at: Date.now(), answer: (async () => {
      const response = await fetch(`${websiteUrl}/`, { /* On someone's own computer the website shows drafts, but not to who asks like this. */ headers: { cookie: 'wiblet_see=published' }, signal: AbortSignal.timeout(5000), redirect: 'error' })
      const html = response.ok && response.headers.get('content-type')?.startsWith('text/html') ? await response.text() : ''
      const name = (store.liveSite() ? asVisitorsHave(store, store.liveSite()!) : hereIs(store))?.name
      return html && html.length < 3_000_000 ? { ...(name && { name }), url: website.url, html } : {}
    })().catch(() => ({})) }
    return front.answer
  }

  /** Signing in and out, which has to work for someone who isn't. */
  async function door(request: IncomingMessage, response: ServerResponse, action: string) {
    const now = async (given?: Me) => {
      const me = given ?? await who(request)
      const [{ provider, passwords }, signIn] = [await people.settings(), await people.signIn()]
      return { signIn: !!address || signIn, passwords, ...(context.onlyHere && { onlyHere: true as const }), ...(address && { onServer: true as const, ...(!signIn && { nobodyYet: true as const }) }), ...(provider && { provider: provider.name }), ...(!me && provider && claimOf(request) && { same: claimOf(request)!.email }), ...(me && { me: { ...me, connected: await people.isConnected(me.id) } }) }
    }
    if (action === 'me') {
      const id = read(request, trip)
      const problem = id && problems.get(id)
      if (problem) { problems.delete(id); remember(response, trip) }
      return send(response, 200, { ...await now(), ...(problem && { problem }) })
    }
    const given = await readJson(request, 10_000) ?? {}
    const { token, ...details } = words(given, 'token', 'name', 'email', 'password') satisfies Details & { token: string }
    // A guest gets no session here, only the way into the draft website.
    if (action === 'guest') {
      const { code, to } = words(given, 'code', 'to')
      const url = deploys?.draftLink(guests.enter(code), to || '/')
      if (!url) throw new Problem('website_off', 'Your code is right, but there’s no draft website to look at yet. Try again later.')
      return send(response, 200, { url })
    }
    if (action === 'link') return send(response, 200, await people.link(token))
    if (action === 'elsewhere') {
      const connecting = (given as { connect?: unknown }).connect === true ? (await who(request))?.id : undefined
      // Someone may be on their way to approve an agent, or to a page of the draft website.
      const to = /^\/(approve\/[\w-]+|open-draft(\?to=[\w%.~!*'()-]*)?)$/.exec(words(given, 'to').to)?.[0]
      const { id, url } = await provider.leave(`${addressOf(request)}/signed-in`, { invite: token || undefined, me: connecting, to })
      remember(response, trip, id, 10 * 60)
      return send(response, 200, { url })
    }
    // They're back from the provider, and this shows that the account here with the same address is theirs.
    if (action === 'join_up') {
      const claim = claimOf(request)
      if (!claim) throw new Problem('signed_out', 'That took too long. Start again.')
      const next = details.password ? await people.joinUp(claim.claims, claim.email, details.password) : undefined
      claimed.delete(read(request, trip)!)
      remember(response, trip)
      if (!next) return send(response, 200, { ...await now(), same: undefined })
      const me = await people.who(next)
      await enter(request, response, next)
      return send(response, 200, await now(me))
    }
    if (action === 'sign_out') {
      const before = await who(request)
      await people.leave(session(request))
      draftDoor.forget()
      if (before) live.left(before.id)
      remember(response, cookie)
      return send(response, 200, {})
    }
    if (action === 'start' && address) throw new Problem('not_allowed', 'On a server, the first account is made with the link in Wiblet’s log.')
    const isFirst = !(await people.signIn())
    const next = await (action === 'sign_in' ? people.enter(details.email, details.password) : action === 'start' ? people.start(details) : people.useLink(token, details))
    const me = await people.who(next)
    if (isFirst && me) await access.adopt(me.id)
    await enter(request, response, next)
    return send(response, 200, await now(me))
  }

  /** Someone is back from signing in elsewhere. */
  async function back(request: IncomingMessage, response: ServerResponse) {
    const id = read(request, trip)
    let location = '/'
    try {
      const { claims, to, ...why } = await provider.arrive(id, new URL(request.url!, 'http://admin').search)
      location = to ?? '/'
      if (why.me && (await who(request))?.id !== why.me) throw new Problem('signed_out', 'You were signed out in the meantime. Sign in, then connect it again.')
      const found = await people.enterWith(claims, why)
      if ('same' in found) {
        for (const [one, { until }] of claimed) if (until < Date.now()) claimed.delete(one)
        if (claimed.size > 1000) claimed.clear()
        claimed.set(id!, { claims, email: found.same, until: Date.now() + 10 * 60_000 })
        remember(response, trip, id, 10 * 60)
      } else {
        await enter(request, response, found.session)
        remember(response, trip)
      }
    } catch (error) {
      if (!(error instanceof Problem)) throw error
      if (problems.size > 1000) problems.clear()
      if (id) problems.set(id, error.message)
    }
    response.writeHead(303, { location, 'cache-control': 'no-store' }).end()
  }

  /** How people sign in. An agent can't see or change this, because it has the provider's secret in it. */
  async function settings(request: IncomingMessage, response: ServerResponse, me: Me) {
    if (!me.owner || !(await people.signIn())) throw new Problem('not_allowed', 'Only an owner can change how people sign in.')
    if (request.method === 'POST') {
      const given = (await readJson(request, 10_000) ?? {}) as { passwords?: unknown; everyone?: unknown; remove?: unknown }
      if (typeof given.passwords === 'boolean') await people.setPasswords(given.passwords, me.id)
      else if (given.remove) await people.setProvider(undefined, me.id)
      else if (given.everyone === true) await people.letEveryoneIn()
      else {
        const { name, issuer, clientId, clientSecret } = words(given, 'name', 'issuer', 'clientId', 'clientSecret')
        const before = (await people.settings()).provider
        const next: Provider = { name: name.trim(), issuer: issuer.trim(), clientId: clientId.trim(), clientSecret: clientSecret.trim() || before?.clientSecret || '', everyone: true, domains: [] }
        if (!next.name || !next.issuer || !next.clientId || !next.clientSecret) throw new Problem('invalid', 'Fill in the name, the address, the client ID and the client secret.')
        await people.setProvider(await provider.check(next, `${addressOf(request)}/signed-in`), me.id)
      }
      changed()
    }
    const { provider: now, passwords } = await people.settings()
    return send(response, 200, { passwords, back: `${addressOf(request)}/signed-in`, ...(now && { provider: { name: now.name, issuer: now.issuer, clientId: now.clientId, everyone: !!now.everyone } }) })
  }

  /** What's connected over MCP. An agent can't make itself another way in, so this isn't a tool. */
  async function agents(request: IncomingMessage, response: ServerResponse, me: Me) {
    let token: string | undefined
    if (request.method === 'POST') {
      const given = await readJson(request, 10_000)
      const { name, level, remove, change } = words(given, 'name', 'level', 'remove', 'change')
      if (remove) { await access.remove(remove, me); draftDoor.forget(); await oauth.forget(remove) }
      else if (!isLevel(level)) throw new Problem('invalid', 'Choose what it can do.')
      else if (change) { const { before, now } = await access.change(change, name, level, me); renamed(store, nameOf(before), nameOf(now)); await store.saved() }
      else token = await access.makeToken(name, level, me)
      changed()
    }
    return send(response, 200, {
      url: `${addressOf(request)}/mcp`, agents: await access.list(me), ...(token && { token }),
      tools: (await offeredTo(as(me.name, addressOf(request)), 'publish')).map(({ name, title, level, plugin }) => ({ name, title, level, ...(plugin && { plugin }) })),
    })
  }

  /** Someone says yes or no to an agent that wants to sign in. */
  async function approve(request: IncomingMessage, response: ServerResponse) {
    if (!isOurs(request) || !request.headers.origin) return send(response, 403, { message: 'This came from another website.' })
    const me = await who(request)
    if (!me) throw new Problem('signed_out', 'Sign in to carry on.')
    const given = await readJson(request, 10_000)
    const { answer, name, level } = words(given, 'answer', 'name', 'level')
    if (answer === 'no') return send(response, 200, { url: await oauth.decline(request, response) })
    if (answer === 'yes' && isLevel(level)) { const url = await oauth.approve(request, response, me, name, level); changed(); return send(response, 200, { url }) }
    return send(response, 200, await oauth.asking(request, response, me))
  }

  function showPicture(request: IncomingMessage, response: ServerResponse, picture: string) {
    const full = mediaOf(picture)
    if (full && media.has(full)) return media.send(request, response, picture)
    // A page in the preview can show one that only the website has.
    return response.writeHead(302, { location: `${website.url}/media/${encodeURIComponent(picture)}` }).end()
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://admin').pathname)
    // Whatever looks after a server asks this from inside, where the admin has another address.
    if (path === '/health' || path === '/ready') return send(response, 200, { ok: true })
    if (!isHere(request)) return send(response, 403, { message: `Open the admin at ${address ?? 'localhost'}.` })

    // An agent brings a token. The wiblet command does too, but it asks for one operation at a time, and for pictures.
    const operation = path.startsWith('/api/') ? path.slice(5) : undefined
    const picture = /^\/media\/([^/]+\.[a-z]+)$/.exec(path)?.[1]
    if (path === '/mcp' || (/^Bearer /i.test(request.headers.authorization ?? '') && (operation || picture || path === '/api'))) {
      const agent = await oauth.find(request)
      if (!agent) return oauth.refuse(request, response)
      await access.used(agent)
      if (picture && request.method === 'GET') return showPicture(request, response, picture)
      const context = { ...as(nameOf(agent), addressOf(request)), level: agent.level, worksFor: agent.person?.id, comesAs: asAgent(agent.id) }
      if (path === '/api' && request.method === 'GET') return send(response, 200, await describeApi(context, agent.level))
      if (request.method !== 'POST' || path === '/api') return void response.writeHead(405, { allow: path === '/api' ? 'GET' : 'POST', 'content-type': 'application/json' }).end(JSON.stringify({ message: path === '/api' ? 'GET says what there is to do. Send each one to /api/ and its name.' : 'Send JSON with POST.' }))
      const sent = await readBody(request, LARGEST_REQUEST)
      // One that takes no input can be asked with nothing at all.
      const given: unknown = sent.length || path === '/mcp' ? JSON.parse(sent.toString('utf8')) : {}
      return operation ? send(response, 200, await run(context, operation, given)) : answerMcp(context, request, response, given)
    }

    if (oauth.has(path)) return oauth.answer(request, response, path)
    if (path.startsWith('/.well-known/')) return send(response, 404, { message: 'There’s nothing at this address.' })
    if (/^\/approve\/[\w-]+$/.test(path) && request.method === 'POST') return approve(request, response)

    if (path.startsWith('/api/')) {
      if (!isOurs(request)) return send(response, 403, { message: 'This came from another website.' })
      const json = request.method === 'POST' && request.headers['content-type'] === 'application/json'
      const action = path.slice(5)
      if (action === 'front' && request.method === 'GET') return send(response, 200, await frontPage())
      if ((action === 'me' && request.method === 'GET') || (json && ['sign_in', 'sign_out', 'start', 'link', 'join', 'elsewhere', 'join_up', 'guest'].includes(action))) return door(request, response, action)
      const me = await who(request)
      if (!me) throw new Problem('signed_out', 'Sign in to carry on.')
      if (action === 'sign_in_settings' && (json || request.method === 'GET')) return settings(request, response, me)
      if (action === 'agents' && (json || request.method === 'GET')) return agents(request, response, me)
      if (!json) return send(response, 405, { message: 'Send JSON with POST.' })
      return send(response, 200, await run({ ...as(me.name, addressOf(request), me.owner, me.id), comesAs: people.mark(session(request)) }, action, await readJson(request, LARGEST_REQUEST)))
    }

    // Someone who's signed in can look too. It says what the most trusted token could do.
    if (path === '/api' && request.method === 'GET') {
      const me = await who(request)
      if (!me) throw new Problem('signed_out', 'Sign in to the admin, or send a token as Authorization: Bearer.')
      return send(response, 200, await describeApi(as(me.name, addressOf(request)), 'publish'))
    }

    if (path === '/signed-in' && request.method === 'GET') return back(request, response)
    // The draft website sends everyone here that it doesn't know. Whoever is signed in goes straight back, with a link that only works for a few minutes, and the rest get the sign-in page first.
    if (path === '/open-draft' && request.method === 'GET' && await who(request)) return void response.writeHead(303, { location: deploys?.draftLink(people.mark(session(request)) ?? '', new URL(request.url!, 'http://admin').searchParams.get('to') ?? '/') ?? '/publish', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }).end()
    if (picture && request.method === 'GET') return await who(request) ? showPicture(request, response, picture) : response.writeHead(401).end()

    if (path.startsWith(CODE_FILES) && request.method === 'GET') {
      const found = await who(request) ? await codePicture(context, path.slice(CODE_FILES.length)) : undefined
      if (!found) return response.writeHead(404).end()
      // It's a file from the code, as it is there. If someone opens it by itself, it runs nothing.
      return response.writeHead(200, { 'content-type': found.type, 'cache-control': 'private, max-age=60', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", 'x-content-type-options': 'nosniff' }).end(found.body)
    }

    if (path.startsWith(DRAFT_FILES) && request.method === 'GET') {
      const [, id, name] = /^([^/]+)(\/.+)$/.exec(path.slice(DRAFT_FILES.length)) ?? []
      const found = id && name && await who(request) ? deploys?.drawing.look(id, name) : undefined
      if (!found) return response.writeHead(404).end()
      // It's the website's, on the admin's address. A drawing that someone opens by itself runs nothing.
      return response.writeHead(200, { 'content-type': found.type, 'cache-control': 'private, max-age=3600', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'x-content-type-options': 'nosniff' }).end(found.body)
    }

    const asset = join(screens, normalize(path))
    const file = extname(path) && existsSync(asset) ? asset : join(screens, 'index.html')
    if (extname(path) && file !== asset) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' })
    response.end(readFileSync(file))
  }

  const live = openLive(server, async (request) => (isHere(request) && isOurs(request) ? who(request) : undefined), () => together, (page) => run(as('You'), 'get_page', { page }))
  const firstLink = address && !(await people.signIn()) ? `${address}/join#${await people.firstLink()}` : undefined
  answer = (request, response) => {
    if (gone) return send(response, 503, { message: 'Another Wiblet admin is using this one’s database now, so this one has stopped.' })
    handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.end()
      if (error instanceof Problem) return send(response, STATUS[error.code], { code: error.code, message: error.message, problems: error.problems })
      if (error instanceof DatabaseOff) return send(response, 503, { code: 'database_off', message: error.message })
      if (error instanceof TooLarge) return send(response, 413, { message: error.message })
      if (error instanceof SyntaxError || error instanceof URIError) return send(response, 400, { message: 'That request can’t be read.' })
      console.error(error)
      send(response, 500, { message: 'Wiblet hit a fault of its own. Its terminal shows more.' })
    })
  }
  return {
    url,
    /** For whoever can read a server's log: a link to make the first account with, until someone has. */
    firstLink,
    deploys,
    stop: async () => { await deploys?.stop(); local.stop(); await seo.stop(); live.stop(); server.closeAllConnections(); await new Promise((done) => server.close(done)); together.stop(); await keeping.stop() },
  }
}
