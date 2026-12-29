// What a website does with each request, the same on your computer and live. It has its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over a few addresses under /_wiblet. The website never calls the admin.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createElement } from 'react'
import { mediaIn, mediaOf, publishProblems, shapeProblems } from './content.ts'
import { readBody, readJson, sameKey, send } from './http.ts'
import { BRIDGE_VERSION, describeSite, type Release, type Site } from './index.ts'
import { drawWithFields } from './marks.ts'
import { mediaCheck, openMedia } from './media.ts'
import { draw, isWrittenInCode, placeById, placeByPath, type Place, type Published } from './render.ts'

/** The version of published.json. */
const FILE_FORMAT = 1

const escape = (words: string) => words.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const notYet = (title: string) => `<p role="status" style="all:initial;position:fixed;inset:auto 16px 16px;z-index:2147483647;width:fit-content;max-width:60ch;margin:0 auto;padding:10px 16px;border-radius:10px;background:#1c1c1f;color:#fff;font:14px/1.45 system-ui,sans-serif;box-shadow:0 4px 16px #0004">“${escape(title)}” isn’t published, so visitors get a “not found” page here. You’re seeing the words that its code starts with.</p>`

export interface WebsiteOptions {
  load: () => Promise<Site>
  /** The key that the admin publishes with. */
  key: string
  /** The folder for the published content. */
  data: string
  /** How many times the code has changed since the website started. */
  changes?: () => number
  /** On your own computer: say why a page is hidden, and what broke. */
  explain?: boolean
  finish?: (path: string, html: string) => Promise<string>
}

export function createWebsite({ load, key, data, changes = () => 0, explain = false, finish }: WebsiteOptions) {
  // Different whenever the code might be, so the admin knows to draw its preview again.
  const started = Date.now()
  const file = join(data, 'published.json')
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

  // Only a picture that something published uses can be seen. The others are on their way in, or left over.
  const folder = join(data, 'media')
  const media = openMedia(folder)
  let shown = new Set(mediaIn(published))
  function clearMedia() {
    if (!existsSync(folder)) return
    for (const name of readdirSync(folder)) if (!shown.has(mediaOf(name) ?? '') && Date.now() - statSync(join(folder, name)).mtimeMs > 60 * 60_000) rmSync(join(folder, name))
  }

  /** Swaps the whole file at once, so a crash leaves the old one or the new one and never half of each. */
  const keep = (next: Published) => {
    mkdirSync(data, { recursive: true })
    writeFileSync(`${file}.next`, JSON.stringify({ format: FILE_FORMAT, published: next }, null, 2))
    renameSync(`${file}.next`, file)
    published = next
    shown = new Set(mediaIn(published))
    clearMedia()
  }

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await load()
    if (action === 'site' && request.method === 'GET') {
      return send(response, 200, { bridge: BRIDGE_VERSION, site: describeSite(site), codeVersion: started + changes(), live: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])) })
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
    if (action === 'publish' && !problems.length) problems.push(...publishProblems(place.fields, content, { entry: (entry) => Object.hasOwn(published, entry), media: media.has }))
    if (problems.length) return send(response, 422, { message: 'The content doesn’t fit the page’s fields.', problems })

    // Drawing comes first, so content that breaks the page's code never goes live.
    let html: string
    try {
      html = action === 'preview' ? drawWithFields(place.fields, (change) => draw(site, place, content, published, change)) : draw(site, place, content, published)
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
    const place = placeByPath(site, path)
    const release = place && published[place.id]
    const visible = place && (release || isWrittenInCode(place))
    const missing: Place = { id: '', path, fields: {}, start: {}, title: () => 'Page not found', component: site.notFound ?? (() => createElement('p', null, 'There is no page here.')) }
    // A visitor can't tell a page that isn't published from an address that never existed. The person building the site sees it, with what its code starts with.
    const early = explain && place && !place.slug && !visible
    let html = draw(site, visible || early ? place : missing, release?.content ?? {}, published)
    if (early) html = html.replace(/(<\/body>|$)/, () => `${notYet(place.title(place.start))}</body>`)
    response.writeHead(visible || early ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    response.end(request.method === 'HEAD' ? undefined : finish ? await finish(path, html) : html)
  }

  return {
    async answer(request: IncomingMessage, response: ServerResponse) {
      const action = /^\/_wiblet\/([a-z]+)$/.exec(request.url ?? '')?.[1]
      const [, own, picture] = /^\/(_wiblet\/)?media\/([^/?]+)/.exec(request.url ?? '') ?? []
      try {
        if (own) return await bridgeMedia(request, response, picture!)
        if (action) return await bridge(request, response, action)
        if (request.method !== 'GET' && request.method !== 'HEAD') return void response.writeHead(405, { allow: 'GET, HEAD' }).end()
        const full = picture && mediaOf(picture)
        if (full && shown.has(full) && media.has(full)) return media.send(request, response, picture)
        await show(request, response)
      } catch (error) {
        console.error(error)
        if (response.headersSent) return void response.end()
        if (action) return send(response, 500, { message: `The website’s code has an error: ${(error as Error).message}` })
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        response.end(explain ? 'This page’s code has an error. The terminal that runs the website shows where.' : 'Something went wrong with this page. Try again in a little while.')
      }
    },
    /** Pages that visitors can't see yet, by title. */
    unpublished: async () => {
      const site = await load()
      return Object.keys(site.pages).map((id) => placeById(site, id)!).filter((place) => !isWrittenInCode(place) && !published[place.id]).map((place) => place.title(place.start))
    },
  }
}
