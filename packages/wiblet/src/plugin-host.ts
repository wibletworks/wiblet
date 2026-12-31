// Runs a website's plugins, beside the website.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { WebsiteDatabase } from './database.ts'
import { readBody } from './http.ts'
import type { Content, Site } from './index.ts'
import { routeAddress, wordsId } from './plugins.ts'
import type { Block, Gives, Params, Plugin, PluginContext, PluginDescription, PluginEvents, PublishedContent, ScreenPlace, Service, SettingDescription, Settings } from './plugins.ts'

export interface PluginHostOptions {
  database: WebsiteDatabase
  env: NodeJS.ProcessEnv
  mode: PluginContext['mode']
  address: (site: Site) => string | undefined
  /** What people call the website now. */
  name: (site: Site) => string
  /** What people wrote for one of a plugin's parts, by the part's id. */
  words: (site: Site, part: string) => Content
  pages: (site: Site, hiddenToo?: boolean) => { id: string; path: string; title: string }[]
  content: (site: Site) => PublishedContent[]
  /** Draws a page for a visitor, with what the plugins want shown there. */
  page: (site: Site, request: Request, path: string, state: Record<string, unknown>, status?: number) => Promise<Response>
}

/** Whether a page of another website is sending this. Browsers say so, and nothing else does, so it doesn't prove who anyone is. */
function isFromElsewhere({ method, headers }: IncomingMessage) {
  if (method === 'GET' || method === 'HEAD') return false
  const [site, origin] = [headers['sec-fetch-site'], headers.origin]
  if (site) return site !== 'same-origin' && site !== 'none'
  // Older browsers only give the address.
  return !!origin && (!URL.canParse(origin) || new URL(origin).host !== headers.host)
}

/** The names that anything on the website keeps secret. One that two of them use is only as open as the stricter one says. */
const keptSecret = (site: Site) => new Set([site.settings, ...(site.plugins ?? []).map((one) => one.settings)].flatMap((all) => Object.entries(all ?? {}).filter(([, one]) => !one.plain && !one.public).map(([name]) => name)))
export const describeSettings = (settings: Settings = {}, env: NodeJS.ProcessEnv, site: Site): SettingDescription[] => Object.entries(settings).map(([name, { label, title, find, link, optional, onlyLive }]) => {
  const plain = !keptSecret(site).has(name)
  const value = env[name]?.trim()
  return { name, label, ...(title && { title }), ...(find && { find }), ...(link && { link }), ...(optional && { optional }), ...(onlyLive && { onlyLive }), ...(plain && { plain: true, ...(value && { value }) }), set: !!value }
})

/** What a plugin gives for a dashboard, cut to a page's worth. The admin draws it as it is, so anything else is trouble here and not there. */
function asPromised(gives: keyof Gives, answer: Partial<Gives['number'] & Gives['days'] & Gives['rows']>) {
  const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  const { value, note, points, columns, rows } = answer ?? {}
  if (gives === 'number' && isNumber(value)) return { value, ...(note && { note: String(note) }) }
  if (gives === 'days' && Array.isArray(points) && points.every((one) => typeof one?.at === 'string' && !Number.isNaN(Date.parse(one.at)) && isNumber(one.value))) return { points: points.slice(-400) }
  if (gives === 'rows' && Array.isArray(columns) && Array.isArray(rows)) {
    const some = rows.slice(0, 100)
    if (columns.every((one) => typeof one === 'string') && some.every((row) => Array.isArray(row) && row.length === columns.length && row.every((cell) => typeof cell === 'string' || isNumber(cell)))) return { columns, rows: some }
  }
  throw new Error(`This was meant to give ${{ number: 'a number', days: 'a number for each day', rows: 'columns, and rows of words and numbers that fit them' }[gives]}, and it didn’t. Its plugin’s code needs fixing.`)
}

export function openPlugins({ database, env, mode, address, name: nameOf, words, pages, content, page }: PluginHostOptions) {
  /** What's still being done for visitors who have their answer already. */
  const busy = new Set<Promise<void>>()
  let last: { site: Site; contexts: Map<Plugin, PluginContext> } | undefined
  function contextOf(site: Site, plugin: Plugin): PluginContext {
    if (last?.site !== site) last = { site, contexts: new Map() }
    const { contexts } = last
    const known = contexts.get(plugin)
    if (known) return known
    const made = new Map<string, unknown>()
    const context: PluginContext = {
      database: database.of(plugin, () => site.plugins ?? []),
      content() { if (!plugin.reads?.includes('content')) throw new Error(`${plugin.title} asked for what’s published. Put "content" in its reads first`); return content(site) },
      settings: Object.fromEntries(Object.keys(plugin.settings ?? {}).map((name) => [name, env[name]?.trim() || undefined])),
      use<Offer>({ id }: Service<Offer>) {
        const from = site.plugins?.find((one) => one.offers?.some(({ service }) => service.id === id))
        if (!from) return
        if (!made.has(id)) made.set(id, from.offers!.find(({ service }) => service.id === id)!.make(contextOf(site, from)))
        return made.get(id) as Offer
      },
      emit(name, detail) { for (const one of site.plugins ?? []) { const hear = one.on?.[name] as ((detail: PluginEvents[typeof name], context: PluginContext) => void | Promise<void>) | undefined; if (hear) context.later(() => hear(detail, contextOf(site, one))) } },
      site: { get name() { return nameOf(site) }, address: address(site), pages: ({ hidden } = {}) => pages(site, hidden) },
      mode,
      words: (name) => words(site, wordsId(plugin.name, name)) as any,
      addressOf: (route) => routeAddress(site.pluginAddresses, plugin.name, route),
      page: (request, path, state, status) => page(site, request, path, { [plugin.name]: state }, status),
      later(work) {
        const done = new Promise<void>((next) => setImmediate(next)).then(work).catch((error: unknown) => console.error(`The plugin ${plugin.title} failed.`, error))
        busy.add(done)
        void done.then(() => busy.delete(done))
      },
    }
    contexts.set(plugin, context)
    return context
  }
  const find = (site: Site, name: string) => site.plugins?.find((one) => one.name === name)

  return {
    describe: (site: Site): PluginDescription[] => (site.plugins ?? []).map((one) => ({
      name: one.name, title: one.title, ...(one.about && { about: one.about }), screens: Object.keys(one.screens ?? {}) as ScreenPlace[], ...(one.pages && { pages: Object.entries(one.pages).map(([name, { title, inside }]) => ({ name, title, ...(inside && { inside }) })) }),
      tools: Object.fromEntries(Object.entries(one.tools ?? {}).map(([name, { run: _, ...tool }]) => [name, tool])),
      ...(one.data && { data: Object.fromEntries(Object.entries(one.data).map(([name, { run: _, ...data }]) => [name, data])) }),
      settings: describeSettings(one.settings, env, site),
      ...(one.reads?.length && { reads: one.reads }),
    })),
    /** What the admin asks a plugin for. */
    async screen(site: Site, name: string, place: ScreenPlace, params: Params, owner = false, page?: string): Promise<Block[] | undefined> {
      const plugin = find(site, name)
      const show = page === undefined ? plugin?.screens?.[place] : Object.hasOwn(plugin?.pages ?? {}, page) ? plugin!.pages![page]!.show : undefined
      return show?.(contextOf(site, plugin!), params, { owner })
    },
    /** What a dashboard shows. It's a page's worth at most. */
    async data(site: Site, name: string, wanted: string, input: unknown): Promise<{ answer: unknown } | undefined> {
      const plugin = find(site, name)
      const found = Object.hasOwn(plugin?.data ?? {}, wanted) ? plugin!.data![wanted]! : undefined
      if (!found) return
      return { answer: asPromised(found.gives, await found.run(contextOf(site, plugin!), input)) }
    },
    async tool(site: Site, name: string, tool: string, input: unknown, by: string, owner = false): Promise<{ answer: unknown } | undefined> {
      const plugin = find(site, name)
      const found = plugin && Object.hasOwn(plugin.tools ?? {}, tool) ? plugin.tools![tool]! : undefined
      // An admin from before there were any doesn't know to ask for an owner, so it's checked here too.
      if (found?.onlyOwners && !owner) throw new Error('Only an owner can do that, on the plugin’s screen in the admin.')
      return found && { answer: await found.run(contextOf(site, plugin!), input, by) ?? {} }
    },
    /** Finishes a page with what every plugin puts on it. */
    finish(site: Site, html: string, visit: { path: string; title: string }) {
      const parts = (site.plugins ?? []).flatMap((one) => (one.everyPage ? [one.everyPage(contextOf(site, one), visit)] : []))
      const draw = (what: 'head' | 'end') => renderToStaticMarkup(createElement(Fragment, null, ...parts.map((one) => one[what])))
      const [head, end] = [draw('head'), draw('end')]
      const put = (words: string, before: string) => { const at = html.lastIndexOf(before); if (words && at >= 0) html = html.slice(0, at) + words + html.slice(at) }
      put(end, '</body>')
      if (head) { const at = html.indexOf('</head>'); if (at >= 0) html = html.slice(0, at) + head + html.slice(at) }
      return html
    },
    /** Something sent to a plugin's own address, or to the one that the website's code gave it. */
    async answer(site: Site, request: IncomingMessage, response: ServerResponse, origin: string, to?: string) {
      // What's asked for can name another host, and only the website says which one it is.
      const asked = new URL(request.url ?? '/', 'http://website')
      const url = new URL(origin)
      Object.assign(url, { pathname: asked.pathname, search: asked.search })
      const [, name = '', route = ''] = /^([a-z0-9-]+)\/([\w./-]+)$/.exec(to ?? url.pathname.replace(/^\/_plugins\//, '')) ?? []
      const plugin = find(site, name)
      const found = plugin && Object.hasOwn(plugin.routes ?? {}, route) ? plugin.routes![route]! : undefined
      if (!found) return void response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('There’s nothing here.')
      const { run, fromElsewhere } = typeof found === 'function' ? { run: found } : found
      if (!fromElsewhere && isFromElsewhere(request)) return void response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end('This can only be sent from its own website.')
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
      let body: Buffer | undefined
      try { body = hasBody ? await readBody(request, 1_000_000) : undefined } catch { return void response.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end('That’s too much to send at once.') }
      const headers = new Headers(Object.entries(request.headers).flatMap(([key, value]): [string, string][] => (value === undefined || key.startsWith(':') ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])))
      const answer = await run(new Request(url, { method: request.method === 'HEAD' ? 'GET' : request.method!, headers, ...(body && { body: new Uint8Array(body) }) }), contextOf(site, plugin!))
      // Everything under /_plugins/ is kept out of search by robots.txt.
      if (to && !answer.headers.has('x-robots-tag')) response.setHeader('x-robots-tag', 'noindex')
      response.writeHead(answer.status, [...answer.headers].flat())
      response.end(Buffer.from(await answer.arrayBuffer()))
    },
    /** Once there's nothing left to do. */
    async idle() { while (busy.size) await Promise.all(busy) },
  }
}
