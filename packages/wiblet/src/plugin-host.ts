// Runs a website's plugins, beside the website.
import { mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readBody } from './http.ts'
import type { Site } from './index.ts'
import type { Block, Params, Plugin, PluginContext, PluginDescription, PluginEvents, ScreenPlace, Service } from './plugins.ts'

export interface PluginHostOptions {
  data: string
  env: NodeJS.ProcessEnv
  mode: PluginContext['mode']
  address: (site: Site) => string | undefined
  pages: (site: Site) => { id: string; path: string }[]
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

export function openPlugins({ data, env, mode, address, pages, page }: PluginHostOptions) {
  /** By plugin, and kept while the code changes. */
  const databases = new Map<string, DatabaseSync>()
  function database(name: string) {
    const open = databases.get(name)
    if (open) return open
    const folder = join(data, 'plugins')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const made = new DatabaseSync(join(folder, `${name}.db`), { timeout: 5000 })
    made.exec('PRAGMA journal_mode = WAL')
    databases.set(name, made)
    return made
  }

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
      get database() { return database(plugin.name) },
      settings: Object.fromEntries(Object.keys(plugin.settings ?? {}).map((name) => [name, env[name]?.trim() || undefined])),
      use<Offer>({ id }: Service<Offer>) {
        const from = site.plugins?.find((one) => one.offers?.some(({ service }) => service.id === id))
        if (!from) return
        if (!made.has(id)) made.set(id, from.offers!.find(({ service }) => service.id === id)!.make(contextOf(site, from)))
        return made.get(id) as Offer
      },
      emit(name, detail) { for (const one of site.plugins ?? []) { const hear = one.on?.[name] as ((detail: PluginEvents[typeof name], context: PluginContext) => void | Promise<void>) | undefined; if (hear) context.later(() => hear(detail, contextOf(site, one))) } },
      site: { name: site.name, address: address(site), pages: () => pages(site) },
      mode,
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
      name: one.name, title: one.title, screens: Object.keys(one.screens ?? {}) as ScreenPlace[],
      tools: Object.fromEntries(Object.entries(one.tools ?? {}).map(([name, { run: _, ...tool }]) => [name, tool])),
      settings: Object.entries(one.settings ?? {}).map(([name, setting]) => ({ name, ...setting, set: !!env[name]?.trim() })),
    })),
    /** What the admin asks a plugin for. */
    async screen(site: Site, name: string, place: ScreenPlace, params: Params): Promise<Block[] | undefined> {
      const plugin = find(site, name)
      return plugin?.screens?.[place]?.(contextOf(site, plugin), params)
    },
    async tool(site: Site, name: string, tool: string, input: unknown, by: string): Promise<{ answer: unknown } | undefined> {
      const plugin = find(site, name)
      const found = plugin && Object.hasOwn(plugin.tools ?? {}, tool) ? plugin.tools![tool]! : undefined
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
    /** Something sent to a plugin's own address. */
    async answer(site: Site, request: IncomingMessage, response: ServerResponse, origin: string) {
      const url = new URL(request.url ?? '/', origin)
      const [, name = '', route = ''] = /^\/_plugins\/([a-z0-9-]+)\/([\w./-]+)$/.exec(url.pathname) ?? []
      const plugin = find(site, name)
      const found = plugin && Object.hasOwn(plugin.routes ?? {}, route) ? plugin.routes![route]! : undefined
      if (!found) return void response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('There’s nothing here.')
      const { run, fromElsewhere } = typeof found === 'function' ? { run: found } : found
      if (!fromElsewhere && isFromElsewhere(request)) return void response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end('This can only be sent from its own website.')
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
      let body: Buffer | undefined
      try { body = hasBody ? await readBody(request, 1_000_000) : undefined } catch { return void response.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end('That’s too much to send at once.') }
      const headers = new Headers(Object.entries(request.headers).flatMap(([key, value]): [string, string][] => (value === undefined || key.startsWith(':') ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])))
      const answer = await run(new Request(url, { method: request.method!, headers, ...(body && { body: new Uint8Array(body) }) }), contextOf(site, plugin!))
      response.writeHead(answer.status, [...answer.headers].flat())
      response.end(Buffer.from(await answer.arrayBuffer()))
    },
    /** Once there's nothing left to do. */
    async idle() { while (busy.size) await Promise.all(busy) },
    stop() { for (const one of databases.values()) one.close(); databases.clear() },
  }
}
