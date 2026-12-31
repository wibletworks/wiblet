// What a website does with each request, the same on your computer and live. It has its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over a few addresses under /_wiblet. The website never calls the admin.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { createElement } from 'react'
import { openAddresses, type Redirect } from './addresses.ts'
import { answerApi, isOpen, type ApiAnswer } from './api.ts'
import { API_KEY } from './api-rules.ts'
import { isSafeHref, isSlug, mediaIn, mediaOf, publishProblems, readablePath, shapeProblems } from './content.ts'
import { readBody, readJson, sameKey, searchKey, send, TooLarge } from './http.ts'
import type { PageInfo } from './dev.ts'
import { BRIDGE_VERSION, describeSite, mediaInCode, type Content, type Fault, type Local, type Release, type Shown, type Site, type Work } from './index.ts'
import { drawWithFields } from './marks.ts'
import { openPages, robots, sitemap } from './seo.ts'
import { mediaCheck, openMedia } from './media.ts'
import { describeSettings, openPlugins } from './plugin-host.ts'
import { openDatabase, TablesWrong } from './database.ts'
import { DatabaseOff, plainly } from './postgres.ts'
import { hasOldRows, oldRows } from './sqlite.ts'
import { forOlderAdmin, type Block, type Params, type ScreenPlace } from './plugins.ts'
import { above, UNDER, underOf } from './nest.ts'
import { publishedMark, readDrafts, readPublished, writeDrafts, writePublished } from './published.ts'
import { draw as drawPage, isWrittenInCode, placeById, placeByPath, placeShowing, settled, type Place, type Published } from './render.ts'
import { ADDRESS, addressTrouble, asSaved, isPart } from './settings.ts'
import { hide, showsOne, takeSecret } from './secrets.ts'
import type { LocalSecrets } from './local-secrets.ts'
import { settings, unset } from './unset.ts'

/** An address the way a header can carry it. */
const inHeader = (address: string) => (/^[\x21-\x7e]+$/.test(address) ? address : encodeURI(readablePath(address)))

export interface WebsiteOptions {
  load: () => Promise<Site>
  /** The key that the admin publishes with. */
  key: string
  /** The folder for the published content. */
  data: string
  /** How many times the code has changed since the website started. */
  changes?: () => number
  /** Where visitors open it, if the code or the request shouldn't decide. */
  address?: string | undefined
  /** The address of the website's Postgres database. It only needs one if a plugin has tables. */
  database?: string | undefined
  /** Its tables are made again if they don't fit the code. Only for a database that Wiblet made for trying things. */
  throwaway?: boolean | undefined
  /** Where plugins find their settings. */
  env?: NodeJS.ProcessEnv
  /** The addresses of the stylesheets that the code imports without saying where they go. Every page gets them. */
  styles?: () => string[]
  /** Shows pages that nobody has published, and takes the whole content at once. Whoever runs it decides who can see it. */
  test?: boolean
  /** It runs on the person's own computer, not a public server, so the address a request carries can be trusted even with no address set. */
  local?: boolean
  /** Whether it draws drafts. A website on a server doesn't, because a slow one would hold up its visitors. The admin has a process of its own for that. */
  preview?: boolean
  /** Whether its code has changed since it was built, if this is a build that someone is trying beside its code. */
  older?: (() => boolean) | undefined
  /** Where an owner's secrets are kept, if the website runs from its code. On a server that's up to host.ts. */
  secrets?: LocalSecrets | undefined
  /** On your own computer only. */
  dev?: {
    /** Finishes each page, with where it stands. */
    page: (path: string, html: string, info: PageInfo) => Promise<string>
    /** Says what broke. */
    error: (path: string, error: unknown, clean: (words: string) => string) => Promise<string>
    /** Takes in what people and agents are doing in the admin. */
    hear: (work: Work, site: Site, published: Published) => Promise<Shown | object>
    /** Where the website's code is. */
    where: (site: Site) => Omit<Local, 'started'>
    draft: (id: string) => Content | undefined
    /** Whether a draft uses a picture. */
    uses: (media: string) => boolean
  }
}

/** Says which website this is, in a corner that never gets in the way of what's under it. The website's own styles don't reach it. */
function withLabel(html: string, words: string) {
  const at = html.lastIndexOf('</body>')
  const label = `<wiblet-label style="all:initial;position:fixed;z-index:2147483647;left:16px;bottom:16px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:6px 12px;border-radius:20px;background:#1c1c1f;color:#fff;box-shadow:0 0 0 1px #fff3,0 4px 14px #0005;font:500 13px/1.4 system-ui,sans-serif;pointer-events:none">${words}<style>@media print { wiblet-label { display: none !important } }</style></wiblet-label>`
  return at < 0 ? html : html.slice(0, at) + label + html.slice(at)
}

/** What's published, as settings are kept now. */
const asKept = (published: Published): Published => Object.fromEntries(Object.entries(published).map(([id, one]) => { const content = asSaved(one.content); return [id, content === one.content ? one : { ...one, content }] }))

export function createWebsite({ load, key, data, changes = () => 0, address, env = settings, database: databaseUrl, throwaway, test, dev, local, older, secrets, styles = () => [], preview = true }: WebsiteOptions) {
  // Different whenever the code might be, so the admin knows to draw its preview again.
  const started = Date.now()
  const read = () => asKept(readPublished(data))
  let published = read()
  let mark = publishedMark(data)
  /** On the draft website, what people haven't published yet, as if they had. */
  let drafts = test ? readDrafts(data) : {}
  /** What its pages show. Everywhere else, that's what's published. */
  const withDrafts = () => (test ? { ...published, ...Object.fromEntries(Object.entries(drafts).map(([id, one]) => [id, { ...one, ...(published[id] && { publishedAt: published[id].publishedAt, ...(published[id].firstPublishedAt && { firstPublishedAt: published[id].firstPublishedAt }) }) }])) } : published)
  let seen: Published = withDrafts()

  // Only a picture that something published uses can be seen, or the code does. The others are on their way in, or left over.
  const folder = join(data, 'media')
  const media = openMedia(folder)
  let shown = new Set(mediaIn([published, drafts]))
  const canShow = (id: string) => shown.has(id) || mediaInCode().includes(id) || !!dev?.uses(id)
  function clearMedia() {
    if (!existsSync(folder)) return
    for (const name of readdirSync(folder)) if (!canShow(mediaOf(name) ?? '') && Date.now() - statSync(join(folder, name)).mtimeMs > 60 * 60_000) rmSync(join(folder, name))
  }

  const take = (next: Published) => {
    published = asKept(next)
    mark = publishedMark(data)
    seen = withDrafts()
    shown = new Set(mediaIn([published, drafts]))
    clearMedia()
  }
  const keep = (next: Published) => { writePublished(data, next); take(next) }
  /** On your own computer, wiblet pull may have just brought new content. */
  const lookAgain = () => { if (dev && publishedMark(data) !== mark) take(read()) }

  /** What's set for the website that visitors mustn't see, as the code that ran last names it. */
  let hidden: Record<string, string | undefined> = {}
  let open = new Set<string>()
  const learn = (site: Site) => { open = new Set([site, ...site.plugins ?? []].flatMap(({ settings = {} }) => Object.entries(settings)).filter(([, one]) => one.public).map(([name]) => name)); hidden = Object.fromEntries([site, ...site.plugins ?? []].flatMap(({ settings = {} }) => Object.entries(settings)).filter(([, one]) => !one.public).map(([name]) => [name, env[name]?.trim()])); return site }
  const known = async () => learn(await load())
  /** With those that were just set too, because the code may not have run since, or not at all. */
  const masks = () => ({ ...hidden, ...Object.fromEntries(Object.entries(secrets?.values() ?? {}).filter(([name]) => !open.has(name))) })
  /** What an error said, without any of those in it. */
  const said = (error: unknown) => hide(error instanceof Error ? error.message : String(error), masks())
  const report = (error: unknown, before = '') => console.error(...(before ? [before] : []), hide(inspect(error), masks()))
  /** The same for everything in an answer. */
  const clean = (answer: object) => { const all = masks(); return JSON.parse(JSON.stringify(answer), (_, one: unknown) => (typeof one === 'string' ? hide(one, all) : one)) as object }

  /** What has gone wrong for visitors since it started, by page, so the admin can say so. */
  const faults = new Map<string, Fault>()
  function note(path: string, error: unknown) {
    const message = said(error)
    const count = (faults.get(path)?.count ?? 0) + 1
    faults.delete(path)
    faults.set(path, { path, message: message.slice(0, 500), at: new Date().toISOString(), count })
    if (faults.size > 20) faults.delete(faults.keys().next().value!)
  }

  /** Everything that visitors can see. */
  const visiblePlaces = (site: Site, all = false, content = published) => [...Object.keys(site.pages).map((id) => placeById(site, id, content)!).filter((place) => all || content[place.id] || isWrittenInCode(place)), ...Object.keys(content).filter((id) => id.includes('/')).flatMap((id) => placeById(site, id, content) ?? [])]

  const addresses = openAddresses(data)
  let looked: { site: Site; published: Published } | undefined
  /** After a new build or anything published, pages may have moved. */
  const lookForMoves = (site: Site) => { if (looked?.site !== site || looked.published !== published) { addresses.look([...visiblePlaces(site), ...Object.entries(site.pluginAddresses ?? {}).map(([path, to]) => ({ id: `/_plugins/${to}`, path }))]); looked = { site, published } } }

  const draw = (...page: Parameters<typeof drawPage>) => {
    const html = drawPage(...page)
    const at = html.indexOf('</head>')
    return at < 0 ? html : html.slice(0, at) + styles().map((href) => `<link rel="stylesheet" href="${encodeURI(href)}"/>`).join('') + html.slice(at)
  }

  /** Draws a page with all that a visitor gets, to see whether the code can. */
  class Shows extends Error {}
  /** Two pages at one address, by the names that people know them by. Nothing if there are none. */
  function clash(site: Site, content: Published) {
    const at = new Map<string, Place>()
    for (const place of visiblePlaces(site, false, content)) {
      const other = at.get(place.path)
      if (other) return `“${place.title(content[place.id]?.content ?? {})}” and “${other.title(content[other.id]?.content ?? {})}” would both be at ${place.path}.`
      at.set(place.path, place)
    }
  }
  /** The parts of plugins that no page had, for as long as the website stays the same. */
  let nowhere: { site: Site; published: Published; parts: Set<string> } | undefined
  /** A plugin only knows which page a part of it is on once that page was drawn, and whoever draws drafts may not have done that yet. */
  function findPageOf(site: Site, part: string, around: Published) {
    const own = site.parts![part]!.plugin!
    const { on } = site.plugins!.find((one) => one.name === own.name)!.words![own.words]!
    if (nowhere?.site !== site || nowhere.published !== published) nowhere = { site, published, parts: new Set() }
    if (!on || on().length || nowhere.parts.has(part)) return
    for (const one of visiblePlaces(site, false, around)) {
      try { tryOut(site, one, around[one.id]?.content ?? {}, around) } catch { /* It says so where someone looks at that page. */ }
      if (on().length) return
    }
    nowhere.parts.add(part)
  }

  function tryOut(site: Site, place: Place, content: Content, around = published) {
    // Plugins are asked while the page is drawn, and they have to find what it's drawn with.
    const before = seen
    seen = around
    let html: string
    try { html = plugins.finish(site, draw(site, place, content, around, undefined, { origin: address ?? site.address ?? 'http://localhost' }), { path: place.path, title: place.title(content) }) } finally { seen = before }
    const shows = showsOne(html, hidden)
    if (shows) throw new Shows(`The page would show visitors the value of ${shows}. If they may see it, say public: true beside its label in the code`)
    return html
  }
  /** Draws everything that visitors can see, and says what the code fails on. */
  async function check(site: Site, content = published, all = test) {
    const problems: { id: string; path: string; message: string; shows?: true }[] = []
    const at = new Map<string, Place>()
    for (const place of visiblePlaces(site, all, content)) {
      // Someone may have moved a page to where new code puts another one.
      const other = at.get(place.path)
      if (other) problems.push({ id: place.id, path: place.path, message: `“${place.title(content[place.id]?.content ?? {})}” and “${other.title(content[other.id]?.content ?? {})}” are both at ${place.path}. Give one of them another address, on its page in the admin or in the code.` })
      at.set(place.path, place)
      // Visitors may be waiting.
      await new Promise((done) => setImmediate(done))
      try { tryOut(site, place, content[place.id]?.content ?? {}, content) } catch (error) { problems.push({ id: place.id, path: place.path, message: said(error), ...(error instanceof Shows && { shows: true }) }) }
    }
    return problems
  }

  /** The address a request carries. Fine for reading the request's own URL, but not to be trusted for what search engines are told. */
  const requestOrigin = ({ headers }: IncomingMessage) => `${String(headers['x-forwarded-proto'] ?? 'http').split(',')[0]!.trim()}://${headers.host ?? 'localhost'}`
  // Anyone can send any Host, so on a public server the request's own address isn't trusted for canonical links or the sitemap. localhost is, and so is the person's own machine.
  const isLoopback = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\]|::1)(:\d+)?$/i.test(host)
  /** Where visitors open the website, for search engines. The configured address wins; otherwise the request's address, but only where it can be trusted. Undefined means Wiblet won't guess, so it leaves canonical and the sitemap out rather than point them at an address an attacker chose. */
  const originFor = (site: Site, request: IncomingMessage): string | undefined => {
    const configured = address ?? site.address
    if (configured) return configured.replace(/\/+$/, '')
    return dev || test || local || isLoopback(request.headers.host) ? requestOrigin(request) : undefined
  }

  /** The page of this website that someone came from. Other websites are their own business. */
  function linkedFrom({ headers }: IncomingMessage) {
    const from = headers.referer && URL.canParse(headers.referer) ? new URL(headers.referer) : undefined
    return from?.host === headers.host ? from?.pathname : undefined
  }

  /** Says which secrets are set, and takes in a new one. It never gives one back. The code may not even run without one, so this doesn't wait for it. */
  async function bridgeSecrets(request: IncomingMessage, response: ServerResponse, { about, folder, onServer, set }: LocalSecrets) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const url = new URL(request.url!, 'http://website')
    const name = url.pathname.split('/')[3]
    if (!name && request.method === 'GET') return send(response, 200, { secrets: about((url.searchParams.get('names') ?? '').split(',')), folder })
    if (!name || request.method !== 'POST') return send(response, 404, { message: 'This website doesn’t know that request.' })
    const { value: given, by = 'Someone' } = await readJson(request, 1_000_000).catch(() => ({})) as { value?: unknown; by?: string }
    const one = takeSecret(name, given)
    if ('wrong' in one) return send(response, 422, { message: one.wrong })
    if (one.value !== undefined && onServer(name)) return send(response, 422, { message: `${name} is set in ${about([name])[name]?.in === '.env' ? 'the website’s .env' : 'the terminal that the website was started from'}, and that wins. Take it out there first.` })
    try { set(name, one.value, String(by).slice(0, 200)) } catch (error) {
      report(error)
      return send(response, 500, { message: 'Nothing was changed, because secrets.json in the website’s .wiblet folder can’t be read or saved. The terminal shows more.' })
    }
    // Someone who's building the website may want to see what's wrong, so this one stays either way.
    const problems = await known().then((site) => check(site, seen, true), (error: unknown) => [{ path: '', message: said(error) }])
    send(response, 200, { secrets: about([name]), problems: problems.map(({ path, message }) => ({ path, message: hide(message, { [name]: one.value }) })) })
  }

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await known()
    if (action === 'site' && request.method === 'GET') {
      const needs = mediaInCode().filter((id) => !media.has(id))
      return send(response, 200, { bridge: BRIDGE_VERSION, site: { ...describeSite(site), ...(site.plugins?.length && { plugins: plugins.describe(site) }), ...(site.settings && { settings: describeSettings(site.settings, env, site) }) }, ...(needs.length && { needs }), ...(faults.size && { faults: [...faults.values()].reverse() }), codeVersion: started + changes(), ...(older?.() && { older: true as const }), live: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])), ...(dev && { local: { started, ...dev.where(site) } satisfies Local }) })
    }
    if (action === 'check' && request.method === 'GET') {
      const trouble = await prepare(site)
      return send(response, 200, { problems: await check(site), ...(trouble && { trouble }) })
    }
    if (action === 'content' && request.method === 'GET') return send(response, 200, { published })
    if (action === 'addresses' && request.method === 'GET') { lookForMoves(site); return send(response, 200, addresses.list()) }
    // The process that visitors get draws no drafts, because a slow one would hold them up.
    if (action === 'preview' && !preview) return send(response, 404, { message: 'This website draws no drafts. Wiblet’s admin does, in a process of its own.' })
    if (request.method !== 'POST' || !['release', 'preview', 'try', 'publish', 'takedown', 'redirect', 'plugin', ...(dev ? ['work'] : []), ...(test ? ['content', 'drafts'] : [])].includes(action)) return send(response, 404, { message: 'This website doesn’t know that request. The admin and the website may be different versions of Wiblet.' })

    const body = await readJson(request, test ? 100_000_000 : undefined) as Partial<Release> & Omit<Work, 'drafts'> & { page?: string; early?: boolean; bridge?: number; published?: Published; redirects?: Redirect[]; drafts?: Record<string, { content: Content; slug?: string } | null>; all?: boolean; from?: string; to?: string | null; remove?: boolean; plugin?: string; tool?: string; data?: string; everywhere?: boolean; only?: string[]; input?: unknown; screen?: ScreenPlace; params?: Params; owner?: boolean; /** Which kinds of blocks the admin knows. */ draws?: number }
    if (body.bridge !== BRIDGE_VERSION) return send(response, 409, { message: 'The admin and this website are from versions of Wiblet that can’t talk to each other. The website was left as it is.' })
    if (dev && action === 'work') return send(response, 200, await dev.hear(body as Work, site, published))
    // A draft website gets what's live, whether or not it fits the new code. Seeing how it does is what the test is for.
    if (test && action === 'content') { keep(body.published ?? {}); addresses.replace(body.redirects ?? []); return send(response, 200, { problems: await check(site) }) }
    // It shows what people haven't published yet as well, but a build is only held to what's published.
    if (test && action === 'drafts') {
      const next = body.all ? {} : { ...drafts }
      // One that was there keeps its place in a list, and a new one comes first, as it will once it's published.
      for (const [id, one] of Object.entries(body.drafts ?? {})) if (one) next[id] = { publishedAt: drafts[id]?.publishedAt ?? new Date().toISOString(), version: 'draft', by: '', ...one }; else delete next[id]
      writeDrafts(data, drafts = next)
      take(published)
      return send(response, 200, {})
    }
    if (action === 'plugin') {
      const { plugin = '', tool, data: wanted, input = {}, screen = 'menu', page, params = {}, by = 'Someone', owner, draws = 1 } = body
      try {
        if (!tool && !wanted && screen !== 'start') await drawAll(site)
        const answer = wanted ? await plugins.data(site, plugin, wanted, input) : tool ? await plugins.tool(site, plugin, tool, input, by, owner === true) : await plugins.screen(site, plugin, screen, params, owner === true, page)
        return answer ? send(response, 200, clean(tool || wanted ? answer : { blocks: draws < 2 ? forOlderAdmin(answer as Block[]) : answer })) : send(response, 404, { message: 'This website’s plugins don’t have that.' })
      } catch (error) {
        // The admin asks again and again while a screen is open, so the log only says it when it's news.
        const message = said(error)
        if (troubles.get(plugin) !== message) { troubles.set(plugin, message); report(error, `The plugin ${plugin} said:`) }
        return send(response, 422, { message })
      }
    }
    if (action === 'redirect') {
      const { from: given = '', to = null, by = 'Someone' } = body
      const from = readablePath(given)
      lookForMoves(site)
      if (body.remove) { addresses.remove(from); addresses.forget(from); return send(response, 200, addresses.list()) }
      if (!/^\/[^/?#\s][^?#\s]*$/.test(from) || from.endsWith('/')) return send(response, 422, { message: 'The old address has to be one on this website, such as /old-page, with nothing after a ? or #.' })
      if (to !== null && !/^(\/|https?:)/i.test(to) || to && !isSafeHref(to)) return send(response, 422, { message: 'Start the new address with /, for a page on this website, or with https://.' })
      const at = placeByPath(site, from, published)
      if (Object.hasOwn(site.pluginAddresses ?? {}, from)) return send(response, 422, { message: `A plugin has a page at ${from}, so nobody would be sent on from it. Change its address in the website’s code first.` })
      if (at && (published[at.id] || isWrittenInCode(at))) return send(response, 422, { message: `There’s a page at ${from}, so nobody would be sent on from it. Take it down or move it first.` })
      if (!addresses.set(from, to, by)) return send(response, 422, { message: 'That would send visitors round in a circle.' })
      return send(response, 200, addresses.list())
    }
    const id = body.page ?? ''
    const now = Object.hasOwn(published, id) ? published[id] : undefined
    if (action === 'release') return now ? send(response, 200, now) : send(response, 404, { message: `"${id}" isn’t published.` })
    if (action === 'takedown') {
      const { [id]: _, ...rest } = published
      if (now) keep(rest)
      return send(response, 200, { page: id })
    }

    if (body.slug !== undefined && (!isSlug(body.slug) || !id.includes('/'))) return send(response, 422, { message: 'That can’t be the end of an address.' })
    const content = body.content ?? {}
    /** As it would be with this. */
    const around: Published = { ...published, [id]: { ...now!, ...(body.slug && { slug: body.slug }), content } }
    /** What's set about the website or a collection is drawn on a page that shows it. */
    const part = isPart(id) && Object.hasOwn(site.parts ?? {}, id) ? site.parts![id] : undefined
    if (part?.plugin && action === 'preview') findPageOf(site, id, around)
    const shows = part && placeShowing(site, id, around)
    const place: Place | undefined = part ? { ...shows?.place ?? { path: part.path, component: () => null }, id, fields: part.fields, start: part.start, title: () => part.title } : placeById(site, id, around)
    // It's for code that's about to go live. Nobody sees it before that, and the new code is only let in if it can draw it.
    if (!place && action === 'publish' && body.early) {
      const { version, publishedAt, by, slug } = body
      if (!/^_?[a-z][\w-]{0,80}(\.[\w-]{1,80})?(\/[a-z0-9-]{1,80})?$/i.test(id) || !version || !publishedAt || !by) return send(response, 422, { message: 'A release needs a page, a version, a time and who published it.' })
      keep({ ...published, [id]: { version, publishedAt, by, content, ...(slug && { slug }), firstPublishedAt: publishedAt } })
      return send(response, 200, { version })
    }
    if (!place) return send(response, 404, { message: `This website has nothing with the id "${id}".` })
    const problems = shapeProblems(place.fields, content, true)
    // The same version again only says more about what's live already, such as who wrote it.
    if (action === 'publish' && !problems.length && (!now || body.version !== now.version)) problems.push(...publishProblems(place.fields, content, { entry: (entry) => Object.hasOwn(published, entry), media: media.has }))
    if (action === 'publish' && place.nested && above(id, (one) => underOf(around[one]?.content)).length === 0 && underOf(content)) problems.push({ field: UNDER, message: 'What this is under is live under this one. Publish that first, or move this somewhere else.' })
    if (part && action === 'publish' && !problems.length) {
      const address = String(content[ADDRESS] ?? part.path)
      const wrong = (address !== part.path ? addressTrouble(address) : undefined) ?? clash(site, around) ?? Object.keys(site.pluginAddresses ?? {}).filter((one) => id !== '_site' && one.startsWith(`${address}/`)).map((one) => `A plugin has a page at ${one}.`)[0]
      if (wrong) problems.push({ field: ADDRESS, message: `${wrong} Choose another address.` })
    }
    if (problems.length) return send(response, 422, { message: 'The content doesn’t fit the page’s fields.', problems })

    // The admin keeps a copy of what's live beside the process that draws drafts, and may have just changed it.
    if (['preview', 'try'].includes(action) && publishedMark(data) !== mark) take(read())
    // How it would go for visitors if this were live: on the page itself, or on every page, because others may show it too.
    if (action === 'try') {
      const before = published
      const next = { ...before, [id]: { version: '', by: '', publishedAt: new Date().toISOString(), content, ...(body.slug && { slug: body.slug }), ...(now && { firstPublishedAt: now.firstPublishedAt ?? now.publishedAt }) } }
      const trouble = (place: Place, around: Published) => { try { tryOut(site, place, around[place.id]?.content ?? {}, around); return } catch (error) { return { id: place.id, path: place.path, message: said(error), ...(unset.size && { unset: [...unset] }) } } }
      if (preview) return send(response, 200, { broken: (body.everywhere ? visiblePlaces(site, false, next) : [shows?.place ?? place]).flatMap((one) => trouble(one, next) ?? []) })
      if (!body.only) return send(response, 404, { message: 'This website draws no drafts. Wiblet’s admin does, in a process of its own.' })
      // Where visitors are, it only draws what couldn't be drawn anywhere else, such as a page that needs one of this website's settings. Visitors get their turn in between.
      const broken = []
      for (const one of visiblePlaces(site, false, next).filter(({ id }) => body.only?.includes(id))) {
        await new Promise((done) => setImmediate(done))
        const found = trouble(one, next)
        // One that's broken for visitors already doesn't stop another from going live.
        if (found && (one.id === id || !trouble(placeById(site, one.id, before) ?? one, before))) broken.push(found)
      }
      return send(response, 200, { broken })
    }
    // Drawing comes first, so content that breaks the page's code never goes live.
    let html: string
    const visit = { origin: originFor(site, request), at: Date.now() }
    try {
      // In a nested collection the page shows where it is, so that goes by what this says.
      const beside = place.nested ? around : published
      html = part ? !shows ? '' : action === 'preview' ? drawWithFields(part.fields, (change) => draw(site, shows.place, shows.content, around, undefined, visit, { part: id, change })) : tryOut(site, shows.place, shows.content, around)
        : action === 'preview' ? drawWithFields(place.fields, (change) => draw(site, place, content, beside, change, visit)) : tryOut(site, place, content, beside)
    } catch (error) {
      return send(response, 422, { message: `The page’s code failed with this content: ${said(error)}`, ...(unset.size && { unset: [...unset] }) })
    }
    if (action === 'preview') return send(response, 200, { html })

    const { version, publishedAt, by, slug } = body
    const there = part ? undefined : placeByPath(site, place.path, published)
    if (action === 'publish' && !part && Object.hasOwn(site.pluginAddresses ?? {}, place.path)) return send(response, 422, { message: `A plugin has a page at ${place.path}. Choose another address.` })
    if (action === 'publish' && there && there.id !== id && (published[there.id] || isWrittenInCode(there))) return send(response, 422, { message: `Another page is at ${place.path}. Change one of their addresses first.` })
    if (!version || !publishedAt || !by) return send(response, 422, { message: 'A release needs a version, a time and who published it.' })
    keep({ ...published, [id]: { version, publishedAt, by, content, ...(slug && { slug }), firstPublishedAt: now?.firstPublishedAt ?? now?.publishedAt ?? publishedAt } })
    lookForMoves(site)
    send(response, 200, { version })
  }

  /** The admin sends each picture before the page that uses it, and can read them back if it loses its own. */
  async function bridgeMedia(request: IncomingMessage, response: ServerResponse, id: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    if (!mediaOf(id)) return send(response, 422, { message: 'That isn’t a picture’s id.' })
    if (request.method === 'PUT') {
      const file = await readBody(request, 30_000_000)
      if (mediaOf(id) === id && !id.includes(`-${mediaCheck(file)}-`)) return send(response, 422, { message: 'The picture didn’t arrive whole. Try again.' })
      media.write(id, file)
      return send(response, 200, { id })
    }
    if (!media.has(id)) return send(response, 404, { message: 'This website doesn’t have that picture.' })
    media.send(request, response, id)
  }

  /** What each plugin last had trouble with. */
  const troubles = new Map<string, string>()
  const database = openDatabase({ url: databaseUrl, throwaway, before: oldRows(join(data, 'plugins')) })
  const plugins = openPlugins({
    database, env, mode: test ? 'test' : dev ? 'local' : 'live',
    address: (site) => address ?? site.address,
    name: (site) => settled(site, seen).name,
    // On someone's own computer, forms go by the drafts that they see.
    words: (site, part) => settled(site, dev ? withSettings(site, seen) : seen).said.words(part),
    pages: (site, hiddenToo) => (hiddenToo ? visiblePlaces(site, false, seen) : openPages(site, seen)).map((one) => ({ id: one.id, path: one.path, title: one.title(seen[one.id]?.content ?? one.start) })),
    content: (site) => visiblePlaces(site, false, seen).map((place) => { const release = seen[place.id]; const content = release?.content ?? place.start; return { id: place.id, path: place.path, title: place.title(content), content, ...(release && { publishedAt: release.publishedAt }) } }),
    // Drawing a page for a plugin goes the same way as for any visitor.
    async page(site, { headers, url }, path, state, status = 200) {
      const seen: { status: number; headers: Record<string, string>; body: string } = { status: 200, headers: {}, body: '' }
      const response = { writeHead(status: number, headers: Record<string, string>) { Object.assign(seen, { status, headers }); return response }, end(body = '') { seen.body = body } }
      await show({ method: 'GET', url: path + new URL(url).search, headers: { host: headers.get('host') ?? undefined, 'x-forwarded-proto': headers.get('x-forwarded-proto') ?? undefined, cookie: headers.get('cookie') ?? undefined } } as unknown as IncomingMessage, response as unknown as ServerResponse, site, { state, status })
      return new Response(seen.body, { status: seen.status, headers: { ...seen.headers, 'cache-control': 'no-store' } })
    },
  })

  /** Some plugins only know what a page has on it once it's been drawn, such as which one has a form. So all of them are, once for this code. */
  const drawnOnce = new WeakMap<Site, Promise<unknown>>()
  const drawAll = (site: Site) => { if (!drawnOnce.has(site)) drawnOnce.set(site, check(site, seen, false)); return drawnOnce.get(site) }

  async function prepare(site: Site) {
    try { await database.ready(site.plugins ?? []); return } catch (error) {
      if (error instanceof DatabaseOff || error instanceof TablesWrong) return error.message
      console.error(plainly(error))
      return 'The tables that its plugins need couldn’t be made. The website’s log shows more.'
    }
  }

  /** The website's own API, if its code has one. */
  async function answerAsApi(request: IncomingMessage, response: ServerResponse, site: Site, path: string) {
    const what = path.slice('/api/'.length)
    const cors = isOpen(site, what) ? { 'access-control-allow-origin': '*' } : {}
    // A browser asks first, before another website may send something.
    if (request.method === 'OPTIONS') return void response.writeHead(204, { ...cors, ...(isOpen(site, what) && { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' }) }).end()
    const wanted = env[API_KEY]?.trim() ?? ''
    const given = /^bearer\s+(.*)$/i.exec(request.headers.authorization ?? '')?.[1]?.trim()
    // One that's short could be guessed.
    const key = given === undefined ? 'none' : wanted.length >= 24 && sameKey(`Bearer ${given}`, wanted) ? 'right' : 'wrong'
    let answer: ApiAnswer & { text: string }
    try {
      const said = await answerApi({
        site, published: seen, method: request.method === 'HEAD' ? 'GET' : request.method ?? 'GET', path: what, query: new URL(request.url ?? '/', 'http://website').searchParams, origin: originFor(site, request), key,
        body: async () => { const sent = await readBody(request, 1_000_000); try { return sent.length ? JSON.parse(sent.toString('utf8')) as unknown : {} } catch { return } },
        tool: (plugin, tool, input) => plugins.tool(site, plugin, tool, input, 'The website’s API'),
      })
      answer = { ...said, text: JSON.stringify(clean(said.body as object)) }
    } catch (error) {
      report(error, `The API said no to ${path}:`)
      const [status, message] = error instanceof TooLarge ? [413, 'That’s more than 1 MB. Send less at once.'] : error instanceof DatabaseOff ? [503, 'The website can’t reach its database. Try again in a moment.']
        // What an error says is for whoever looks after the website.
        : key === 'right' ? [422, said(error)] : [500, 'That didn’t work. The website’s log says why.']
      answer = { status, body: undefined, text: JSON.stringify({ message }) }
    }
    response.writeHead(answer.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...cors, ...(answer.allow && { allow: answer.allow }) }).end(answer.text)
  }

  /** What's published, with what the drafts say of each page's settings. */
  const withSettings = (site: Site, content: Published): Published => ({ ...content, ...Object.fromEntries([...Object.keys(site.pages), ...Object.keys(site.parts ?? {})].flatMap((id) => { const draft = dev?.draft(id); return draft ? [[id, { version: 'draft', by: '', publishedAt: '', ...content[id], content: draft }]] : [] })) })

  const pathOf = (request: IncomingMessage) => readablePath(new URL(request.url ?? '/', 'http://website').pathname).replace(/(.)\/+$/, '$1')

  async function show(request: IncomingMessage, response: ServerResponse, given: Site, { state, status }: { state?: Record<string, unknown>; status?: number } = {}) {
    const url = new URL(request.url ?? '/', 'http://website')
    const path = pathOf(request)
    const origin = originFor(given, request)
    if (path === `/${searchKey(key)}.txt`) return void response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(searchKey(key))
    if (path === '/robots.txt' || path === '/sitemap.xml') {
      // With no trusted address, an empty sitemap and a sitemap-less robots.txt, rather than ones built from a Host anyone could send.
      const words = path.endsWith('xml') ? (origin ? sitemap(given, seen, origin) : '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n') : robots(origin)
      return void response.writeHead(200, { 'content-type': path.endsWith('xml') ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-cache' }).end(request.method === 'HEAD' ? undefined : words)
    }
    lookForMoves(given)
    // The person building the site sees where a draft puts each page too.
    const asVisitors = !!dev && /(?:^|; )wiblet_see=published(?:;|$)/.test(request.headers.cookie ?? '')
    const site = dev && !asVisitors ? settled(given, withSettings(given, seen)) : settled(given, seen)
    const place = placeByPath(site, path, seen)
    const release = place && seen[place.id]
    const visible = place && (release || isWrittenInCode(place))
    const missing: Place = { id: '', path, fields: {}, start: {}, title: () => 'Page not found', component: site.notFound ?? (() => createElement('p', null, 'There is no page here.')) }
    // A visitor can't tell a page that isn't published from an address that never existed. The person building the site sees it, and every draft.
    // The corner of the local preview has a button for this.
    const draft = place && !asVisitors ? dev?.draft(place.id) : undefined
    const early = (dev && !asVisitors || test) && place && (draft || !place.slug) && !visible
    const lead = visible || early ? undefined : addresses.find(path)
    if (lead?.to) return void response.writeHead(301, { location: inHeader(url.search && !/[?#]/.test(lead.to) ? lead.to + url.search : lead.to), 'cache-control': 'no-cache' }).end()
    if (!visible && !early && !lead && !dev && request.method === 'GET') addresses.notFound(path, linkedFrom(request))
    const [what, content] = visible || early ? [place, draft ?? release?.content ?? {}] : [missing, {}]
    const visit = { origin: what.id ? origin : undefined, query: url.search, at: Date.now(), ...(state && { state }) }
    const drawn = dev && !asVisitors ? drawWithFields(what.fields, (change) => draw(site, what, content, seen, change, visit)) : draw(site, what, content, seen, undefined, visit)
    const finished = plugins.finish(given, drawn, { path, title: what.title(content) })
    const html = test ? withLabel(finished, what !== place ? 'Draft website' : !published[what.id] && !isWrittenInCode(what) ? 'Draft website: this page isn’t live yet' : drafts[what.id] ? 'Draft website: this page has changes that aren’t live' : 'Draft website') : finished
    // By default no other site may show this one in a frame, which stops click-through tricks. A site that wants to be embedded lists the origins that may in its `embed`.
    const frame = site.embed?.length ? { 'content-security-policy': `frame-ancestors ${site.embed.join(' ')}` } : { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' }
    response.writeHead(status ?? (visible || early) ? status ?? 200 : lead ? 410 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...frame })
    if (request.method === 'HEAD') return void response.end()
    // There's a page, or a draft of one, and only visitors don't see it.
    const hidden = asVisitors && place && !visible && (!place.slug || !!dev?.draft(place.id))
    response.end(dev ? await dev.page(path, html, { id: what.id, title: what === place ? what.title(content) : hidden ? place.title(dev.draft(place.id) ?? place.start) : place ? what.title(content) : 'Nothing', asVisitors, state: early || hidden && !lead ? 'not_published' : !visible ? 'missing' : draft ? 'draft' : release ? 'live' : 'code' }) : html)
  }

  return {
    async answer(request: IncomingMessage, response: ServerResponse) {
      const action = /^\/_wiblet\/([a-z]+)(?:\?|$)/.exec(request.url ?? '')?.[1]
      const [, own, picture] = /^\/(_wiblet\/)?media\/([^/?]+)/.exec(request.url ?? '') ?? []
      try {
        lookAgain()
        secrets?.look()
        if (secrets && /^\/_wiblet\/secrets(?=[/?]|$)/.test(request.url ?? '')) return await bridgeSecrets(request, response, secrets)
        if (own) return await bridgeMedia(request, response, picture!)
        if (action) return await bridge(request, response, action)
        if (request.url?.startsWith('/_plugins/')) { const site = await known(); return await plugins.answer(site, request, response, originFor(site, request) ?? requestOrigin(request)) }
        const site = await known()
        const path = pathOf(request)
        const to = /^\/(?![/\\])/.test(request.url ?? '') && Object.hasOwn(site.pluginAddresses ?? {}, path) ? site.pluginAddresses![path] : undefined
        if (site.api && /^\/api(\/|$)/.test(path)) return await answerAsApi(request, response, site, path)
        if (to) { lookForMoves(site); return await plugins.answer(site, request, response, originFor(site, request) ?? requestOrigin(request), to) }
        if (request.method !== 'GET' && request.method !== 'HEAD') return void response.writeHead(405, { allow: 'GET, HEAD' }).end()
        const full = picture && mediaOf(picture)
        if (full && canShow(full) && media.has(full)) return media.send(request, response, picture)
        await show(request, response, site)
      } catch (error) {
        // The preview says it in fewer words, with the place in the code, and only once.
        if (!dev && !action && !own) note((request.url ?? '/').split('?')[0]!.slice(0, 200), error)
        const fault = dev ? await dev.error(request.url ?? '/', error, (words) => hide(words, masks())) : void report(error)
        if (response.headersSent) return void response.end()
        if (action) return send(response, 500, { message: `The website’s code has an error: ${said(error)}` })
        response.writeHead(500, { 'content-type': `text/${dev ? 'html' : 'plain'}; charset=utf-8`, 'cache-control': 'no-store' })
        response.end(fault ?? (test ? `This page’s code failed, with what’s published or a draft that it uses: ${said(error)}` : undefined) ?? 'Something went wrong with this page. Try again in a little while.')
      }
    },
    /** Makes the tables that its plugins need, and says why if it can't. */
    prepare: async () => prepare(await load()),
    /** What its plugins kept in SQLite while the build from before was still running. */
    async bringTheRest() {
      const { plugins: all = [] } = await load()
      if (hasOldRows(join(data, 'plugins'), all.map((one) => one.name))) await database.bringTheRest(all).catch((error: unknown) => console.error(plainly(error)))
    },
    stop: () => database.stop(),
    idle: () => plugins.idle(),
    /** Pages that visitors can't see yet, by title. */
    unpublished: async () => {
      const site = await load()
      return Object.keys(site.pages).map((id) => placeById(site, id, published)!).filter((place) => !isWrittenInCode(place) && !published[place.id]).map((place) => place.title(place.start))
    },
  }
}
