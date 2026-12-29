// Runs a website. It has its own process and its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over three addresses under /_wiblet. The website never calls the admin.
import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer as createVite } from 'vite'
import { publishProblems, shapeProblems, tidy } from './content.ts'
import { describeSite, type Content, type Page, type Release, type Site } from './index.ts'

export interface SiteOptions {
  /** The website's folder. Its site is the default export of src/site.tsx. */
  root: string
  port: number
  /** The key that the admin publishes with. */
  key: string
  /** Where the published content is kept. */
  data?: string
  /** Reload open pages when the code changes. */
  watch?: boolean
}

const digest = (text: string) => createHash('sha256').update(text).digest()
/** Compares two keys without giving away, by how long it takes, how much of one was right. */
export const sameKey = (given: string | undefined, key: string) => timingSafeEqual(digest(given ?? ''), digest(`Bearer ${key}`))

export async function readJson(request: IncomingMessage, limit = 1_000_000): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('That is too much to send at once.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const send = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
}

export async function startSite({ root, port, key, data = join(root, '.wiblet'), watch = true }: SiteOptions) {
  const file = join(data, 'published.json')
  const server = createServer()
  const vite = await createVite({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'warn',
    server: { middlewareMode: true, hmr: watch && { server }, ws: watch ? undefined : false, watch: watch ? undefined : null, fs: { deny: ['.wiblet/**', '**/.wiblet/**', '.env', '.env.*', '**/.git/**'] } },
  })
  if (watch) vite.watcher.on('change', () => vite.ws.send({ type: 'full-reload' }))

  let published: Record<string, Release> = {}
  try {
    published = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`The published content in ${file} can't be read.`, { cause: error })
  }

  const loadSite = async () => (await vite.ssrLoadModule('/src/site.tsx')).default as Site

  const renderPage = (site: Site, page: Page, content: Content) => '<!doctype html>' + renderToStaticMarkup(
    createElement(site.layout, { title: page.title, path: page.path, children: createElement(page.component, { content: tidy(page.fields, content, page.start) }) }),
  )

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await loadSite()
    if (action === 'site' && request.method === 'GET') return send(response, 200, { site: describeSite(site), live: published })
    if (request.method !== 'POST' || (action !== 'preview' && action !== 'publish')) return send(response, 404, { message: 'There is nothing here.' })

    const body = await readJson(request) as Partial<Release> & { page?: string }
    const page = body.page && Object.hasOwn(site.pages, body.page) ? site.pages[body.page] : undefined
    if (!page) return send(response, 404, { message: `This website has no page with the id "${body.page}".` })
    const content = body.content ?? {}
    const problems = shapeProblems(page.fields, content, true)
    if (action === 'publish' && !problems.length) problems.push(...publishProblems(page.fields, content))
    if (problems.length) return send(response, 422, { message: 'The content doesn’t fit the page’s fields.', problems })

    // Rendering comes first, so content that breaks the page's code never goes live.
    let html: string
    try {
      html = renderPage(site, page, content)
    } catch (error) {
      return send(response, 422, { message: `The page’s code failed with this content: ${(error as Error).message}` })
    }
    if (action === 'preview') return send(response, 200, { html })

    if (!body.version || !body.publishedAt || !body.by) return send(response, 422, { message: 'A release needs a version, a time and who published it.' })
    const next = { ...published, [body.page!]: { version: body.version, publishedAt: body.publishedAt, by: body.by, content } }
    mkdirSync(data, { recursive: true })
    writeFileSync(`${file}.next`, JSON.stringify(next, null, 2))
    renameSync(`${file}.next`, file)
    published = next
    send(response, 200, { version: body.version })
  }

  async function show(request: IncomingMessage, response: ServerResponse) {
    const path = new URL(request.url ?? '/', 'http://website').pathname.replace(/(.)\/+$/, '$1')
    const site = await loadSite()
    const found = Object.entries(site.pages).find(([, page]) => page.path === path)
    const missing = (site.notFound ?? (() => createElement('p', null, 'There is no page here.'))) as Page['component']
    const [id, page] = found ?? ['', { title: 'Page not found', path, fields: {}, start: {}, component: missing } satisfies Page]
    const html = renderPage(site, page, published[id]?.content ?? page.start)
    response.writeHead(found ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    response.end(request.method === 'HEAD' ? undefined : watch ? await vite.transformIndexHtml(path, html) : html)
  }

  server.on('request', (request, response) => {
    const fail = (error: unknown) => {
      vite.ssrFixStacktrace(error as Error)
      console.error(error)
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('This page’s code has an error. The terminal that runs the website shows where.')
    }
    const action = /^\/_wiblet\/([a-z]+)$/.exec(request.url ?? '')?.[1]
    if (action) bridge(request, response, action).catch((error) => { console.error(error); send(response, 500, { message: `The website’s code has an error: ${(error as Error).message}` }) })
    else vite.middlewares(request, response, () => { show(request, response).catch(fail) })
  })
  await new Promise<void>((done, failed) => server.once('error', failed).listen(port, '127.0.0.1', done))
  const address = server.address() as { port: number }
  return {
    url: `http://localhost:${address.port}`,
    stop: async () => { await vite.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)) },
  }
}
