// What a website does with each request, the same on your computer and live. It has its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over a few addresses under /_wiblet. The website never calls the admin.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createElement } from 'react'
import { mediaIn, mediaOf, publishProblems, shapeProblems } from './content.ts'
import { readBody, readJson, sameKey, send } from './http.ts'
import type { PageInfo } from './dev.ts'
import { BRIDGE_VERSION, describeSite, mediaInCode, type Content, type Fault, type Local, type Release, type Shown, type Site, type Work } from './index.ts'
import { drawWithFields } from './marks.ts'
import { robots, sitemap } from './seo.ts'
import { mediaCheck, openMedia } from './media.ts'
import { publishedMark, readPublished, writePublished } from './published.ts'
import { draw, isWrittenInCode, placeById, placeByPath, type Place, type Published } from './render.ts'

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
  /** Shows pages that nobody has published, and takes the whole content at once. Whoever runs it decides who can see it. */
  test?: boolean
  /** On your own computer only. */
  dev?: {
    /** Finishes each page, with where it stands. */
    page: (path: string, html: string, info: PageInfo) => Promise<string>
    /** Says what broke. */
    error: (path: string, error: unknown) => Promise<string>
    /** Takes in what people and agents are doing in the admin. */
    hear: (work: Work, site: Site) => Promise<Shown | object>
    /** Where the website's code is. */
    where: (site: Site) => Omit<Local, 'started'>
    draft: (id: string) => Content | undefined
    /** Whether a draft uses a picture. */
    uses: (media: string) => boolean
  }
}

export function createWebsite({ load, key, data, changes = () => 0, address, test, dev }: WebsiteOptions) {
  // Different whenever the code might be, so the admin knows to draw its preview again.
  const started = Date.now()
  let published = readPublished(data)
  let mark = publishedMark(data)

  // Only a picture that something published uses can be seen, or the code does. The others are on their way in, or left over.
  const folder = join(data, 'media')
  const media = openMedia(folder)
  let shown = new Set(mediaIn(published))
  const canShow = (id: string) => shown.has(id) || mediaInCode().includes(id) || !!dev?.uses(id)
  function clearMedia() {
    if (!existsSync(folder)) return
    for (const name of readdirSync(folder)) if (!canShow(mediaOf(name) ?? '') && Date.now() - statSync(join(folder, name)).mtimeMs > 60 * 60_000) rmSync(join(folder, name))
  }

  const take = (next: Published) => {
    published = next
    mark = publishedMark(data)
    shown = new Set(mediaIn(published))
    clearMedia()
  }
  const keep = (next: Published) => { writePublished(data, next); take(next) }
  /** On your own computer, wiblet pull may have just brought new content. */
  const lookAgain = () => { if (dev && publishedMark(data) !== mark) take(readPublished(data)) }

  /** What has gone wrong for visitors since it started, by page, so the admin can say so. */
  const faults = new Map<string, Fault>()
  function note(path: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    const count = (faults.get(path)?.count ?? 0) + 1
    faults.delete(path)
    faults.set(path, { path, message: message.slice(0, 500), at: new Date().toISOString(), count })
    if (faults.size > 20) faults.delete(faults.keys().next().value!)
  }

  /** Draws everything that visitors can see, and says what the code fails on. */
  function check(site: Site) {
    const places = [...Object.keys(site.pages).map((id) => placeById(site, id)!).filter((place) => test || published[place.id] || isWrittenInCode(place)), ...Object.keys(published).filter((id) => id.includes('/')).flatMap((id) => placeById(site, id) ?? [])]
    return places.flatMap((place) => { try { draw(site, place, published[place.id]?.content ?? {}, published); return [] } catch (error) { return [{ id: place.id, path: place.path, message: (error as Error).message }] } })
  }

  /** Where visitors open the website. Search engines need one address for each page, so it's best if someone has said. */
  const originFor = (site: Site, { headers }: IncomingMessage) => (address ?? site.address ?? `${String(headers['x-forwarded-proto'] ?? 'http').split(',')[0]!.trim()}://${headers.host ?? 'localhost'}`).replace(/\/+$/, '')

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await load()
    if (action === 'site' && request.method === 'GET') {
      const needs = mediaInCode().filter((id) => !media.has(id))
      return send(response, 200, { bridge: BRIDGE_VERSION, site: describeSite(site), ...(needs.length && { needs }), ...(faults.size && { faults: [...faults.values()].reverse() }), codeVersion: started + changes(), live: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])), ...(dev && { local: { started, ...dev.where(site) } satisfies Local }) })
    }
    if (action === 'check' && request.method === 'GET') return send(response, 200, { problems: check(site) })
    if (request.method !== 'POST' || !['release', 'preview', 'publish', 'takedown', ...(dev ? ['work'] : []), ...(test ? ['content'] : [])].includes(action)) return send(response, 404, { message: 'This website doesn’t know that request. The admin and the website may be different versions of Wiblet.' })

    const body = await readJson(request, test ? 100_000_000 : undefined) as Partial<Release> & Work & { page?: string; bridge?: number; published?: Published }
    if (body.bridge !== BRIDGE_VERSION) return send(response, 409, { message: 'The admin and this website are from versions of Wiblet that can’t talk to each other. The website was left as it is.' })
    if (dev && action === 'work') return send(response, 200, await dev.hear(body, site))
    // A test website gets what's live, whether or not it fits the new code. Seeing how it does is what the test is for.
    if (test && action === 'content') { keep(body.published ?? {}); return send(response, 200, { problems: check(site) }) }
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
    if (action === 'publish' && !problems.length) problems.push(...publishProblems(place.fields, content, { entry: (entry) => Object.hasOwn(published, entry), media: media.has }))
    if (problems.length) return send(response, 422, { message: 'The content doesn’t fit the page’s fields.', problems })

    // Drawing comes first, so content that breaks the page's code never goes live.
    let html: string
    try {
      html = action === 'preview' ? drawWithFields(place.fields, (change) => draw(site, place, content, published, change, originFor(site, request))) : draw(site, place, content, published)
    } catch (error) {
      return send(response, 422, { message: `The page’s code failed with this content: ${(error as Error).message}` })
    }
    if (action === 'preview') return send(response, 200, { html })

    const { version, publishedAt, by } = body
    if (!version || !publishedAt || !by) return send(response, 422, { message: 'A release needs a version, a time and who published it.' })
    keep({ ...published, [id]: { version, publishedAt, by, content, firstPublishedAt: now?.firstPublishedAt ?? now?.publishedAt ?? publishedAt } })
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

  async function show(request: IncomingMessage, response: ServerResponse) {
    const path = new URL(request.url ?? '/', 'http://website').pathname.replace(/(.)\/+$/, '$1')
    const site = await load()
    const origin = originFor(site, request)
    if (path === '/robots.txt' || path === '/sitemap.xml') return void response.writeHead(200, { 'content-type': path.endsWith('xml') ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-cache' }).end(request.method === 'HEAD' ? undefined : path.endsWith('xml') ? sitemap(site, published, origin) : robots(origin))
    const place = placeByPath(site, path)
    const release = place && published[place.id]
    const visible = place && (release || isWrittenInCode(place))
    const missing: Place = { id: '', path, fields: {}, start: {}, title: () => 'Page not found', component: site.notFound ?? (() => createElement('p', null, 'There is no page here.')) }
    // A visitor can't tell a page that isn't published from an address that never existed. The person building the site sees it, and every draft.
    const draft = place && dev?.draft(place.id)
    const early = (dev || test) && place && (draft || !place.slug) && !visible
    const [what, content] = visible || early ? [place, draft ?? release?.content ?? {}] : [missing, {}]
    const html = dev ? drawWithFields(what.fields, (change) => draw(site, what, content, published, change, what.id ? origin : undefined)) : draw(site, what, content, published, undefined, what.id ? origin : undefined)
    response.writeHead(visible || early ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    if (request.method === 'HEAD') return void response.end()
    response.end(dev ? await dev.page(path, html, { id: what.id, title: place ? what.title(content) : 'Nothing', state: early ? 'not_published' : !visible ? 'missing' : draft ? 'draft' : release ? 'live' : 'code' }) : html)
  }

  return {
    async answer(request: IncomingMessage, response: ServerResponse) {
      const action = /^\/_wiblet\/([a-z]+)$/.exec(request.url ?? '')?.[1]
      const [, own, picture] = /^\/(_wiblet\/)?media\/([^/?]+)/.exec(request.url ?? '') ?? []
      try {
        lookAgain()
        if (own) return await bridgeMedia(request, response, picture!)
        if (action) return await bridge(request, response, action)
        if (request.method !== 'GET' && request.method !== 'HEAD') return void response.writeHead(405, { allow: 'GET, HEAD' }).end()
        const full = picture && mediaOf(picture)
        if (full && canShow(full) && media.has(full)) return media.send(request, response, picture)
        await show(request, response)
      } catch (error) {
        // The preview says it in fewer words, with the place in the code, and only once.
        if (!dev && !action && !own) note((request.url ?? '/').split('?')[0]!.slice(0, 200), error)
        const fault = dev ? await dev.error(request.url ?? '/', error) : void console.error(error)
        if (response.headersSent) return void response.end()
        if (action) return send(response, 500, { message: `The website’s code has an error: ${(error as Error).message}` })
        response.writeHead(500, { 'content-type': `text/${dev ? 'html' : 'plain'}; charset=utf-8`, 'cache-control': 'no-store' })
        response.end(fault ?? 'Something went wrong with this page. Try again in a little while.')
      }
    },
    /** Pages that visitors can't see yet, by title. */
    unpublished: async () => {
      const site = await load()
      return Object.keys(site.pages).map((id) => placeById(site, id)!).filter((place) => !isWrittenInCode(place) && !published[place.id]).map((place) => place.title(place.start))
    },
  }
}
