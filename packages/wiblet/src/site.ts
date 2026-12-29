// Runs a website. It has its own process and its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over a few addresses under /_wiblet. The website never calls the admin.
import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createElement } from 'react'
import { createServer as createVite } from 'vite'
import { publishProblems, shapeProblems } from './content.ts'
import { BRIDGE_VERSION, describeSite, type Release, type Site } from './index.ts'
import { draw, isWrittenInCode, placeById, placeByPath, type Place, type Published } from './render.ts'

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

/** The version of published.json. */
const FILE_FORMAT = 1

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
    // One copy of wiblet, shared by this file and the website's code.
    ssr: { external: ['wiblet'] },
    server: { middlewareMode: true, hmr: watch && { server }, ws: watch ? undefined : false, watch: watch ? undefined : null, fs: { deny: ['.wiblet/**', '**/.wiblet/**', '.env', '.env.*', '**/.git/**'] } },
  })
  /** Goes up when the website's code changes, so the admin knows to draw its preview again. */
  let codeVersion = 0
  vite.watcher.on('change', () => { codeVersion++; vite.ws.send({ type: 'full-reload' }) })

  let published: Published = {}
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { format: number; published: Published } | Published
    // The first version of this file was only the published pages, with no format.
    if (typeof saved.format !== 'number') published = saved as Published
    else if (saved.format === FILE_FORMAT) published = saved.published as Published
    else throw new Error(`It was written by a newer Wiblet (format ${saved.format}).`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`The published content in ${file} can't be read, so the website didn't start. Nothing in it was changed. ${(error as Error).message}`)
  }

  const loadSite = async () => (await vite.ssrLoadModule('/src/site.tsx')).default as Site

  /** Swaps the whole file at once, so a crash leaves the old one or the new one and never half of each. */
  const keep = (next: Published) => {
    mkdirSync(data, { recursive: true })
    writeFileSync(`${file}.next`, JSON.stringify({ format: FILE_FORMAT, published: next }, null, 2))
    renameSync(`${file}.next`, file)
    published = next
  }

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await loadSite()
    if (action === 'site' && request.method === 'GET') {
      return send(response, 200, { bridge: BRIDGE_VERSION, site: describeSite(site), codeVersion, live: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])) })
    }
    if (request.method !== 'POST' || !['release', 'preview', 'publish', 'takedown'].includes(action)) return send(response, 404, { message: 'This website doesn’t know that request. The admin and the website may be different versions of Wiblet.' })

    const body = await readJson(request) as Partial<Release> & { page?: string; bridge?: number }
    if (body.bridge !== BRIDGE_VERSION) return send(response, 409, { message: 'The admin and this website are from versions of Wiblet that can’t talk to each other. The website was left as it is.' })
    const id = body.page ?? ''
    const now = Object.hasOwn(published, id) ? published[id] : undefined
    if (action === 'release') return now ? send(response, 200, now) : send(response, 404, { message: `"${id}" isn’t published.` })
    if (action === 'takedown') {
      const { [id]: _, ...rest } = published
      if (now) keep(rest)
      return send(response, 200, { page: id })
    }

    const place = placeById(site, id)
    if (!place) return send(response, 404, { message: `This website has nothing with the id "${id}".` })
    const content = body.content ?? {}
    const problems = shapeProblems(place.fields, content, true)
    if (action === 'publish' && !problems.length) problems.push(...publishProblems(place.fields, content, (entry) => Object.hasOwn(published, entry)))
    if (problems.length) return send(response, 422, { message: 'The content doesn’t fit the page’s fields.', problems })

    // Drawing comes first, so content that breaks the page's code never goes live.
    let html: string
    try {
      html = draw(site, place, content, published)
    } catch (error) {
      return send(response, 422, { message: `The page’s code failed with this content: ${(error as Error).message}` })
    }
    if (action === 'preview') return send(response, 200, { html })

    const { version, publishedAt, by } = body
    if (!version || !publishedAt || !by) return send(response, 422, { message: 'A release needs a version, a time and who published it.' })
    keep({ ...published, [id]: { version, publishedAt, by, content, firstPublishedAt: now?.firstPublishedAt ?? now?.publishedAt ?? publishedAt } })
    send(response, 200, { version })
  }

  async function show(request: IncomingMessage, response: ServerResponse) {
    const path = new URL(request.url ?? '/', 'http://website').pathname.replace(/(.)\/+$/, '$1')
    const site = await loadSite()
    const place = placeByPath(site, path)
    const release = place && published[place.id]
    const visible = place && (release || isWrittenInCode(place))
    const missing: Place = { id: '', path, fields: {}, start: {}, title: () => 'Page not found', component: site.notFound ?? (() => createElement('p', null, 'There is no page here.')) }
    // Only the person building the site gets the reason. A visitor can't tell this from an address that never existed.
    if (watch && place && !place.slug && !visible) missing.component = () => createElement('p', null, `“${place.title(place.start)}” isn’t published, so visitors get a “not found” page here. Preview it and publish it in the admin.`)
    const html = draw(site, visible ? place : missing, release?.content ?? {}, published)
    response.writeHead(visible ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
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
  const hidden = await loadSite().then((site) => Object.keys(site.pages).map((id) => placeById(site, id)!).filter((place) => !isWrittenInCode(place) && !published[place.id]), () => [])
  return {
    /** Pages that visitors can't see yet, by title. */
    unpublished: hidden.map((place) => place.title(place.start)),
    url: `http://localhost:${address.port}`,
    stop: async () => { await vite.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)) },
  }
}
