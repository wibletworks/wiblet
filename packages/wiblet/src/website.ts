// What a website does with each request, the same on your computer and live. It has its own copy of what was published, so it never needs the admin to be on.
// The admin talks to it over a few addresses under /_wiblet. The website never calls the admin.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createElement } from 'react'
import { publishProblems, shapeProblems } from './content.ts'
import { readJson, sameKey, send } from './http.ts'
import { BRIDGE_VERSION, describeSite, type Release, type Site } from './index.ts'
import { draw, isWrittenInCode, placeById, placeByPath, type Place, type Published } from './render.ts'

/** The version of published.json. */
const FILE_FORMAT = 1

export interface WebsiteOptions {
  load: () => Promise<Site>
  /** The key that the admin publishes with. */
  key: string
  /** The folder for the published content. */
  data: string
  /** Goes up when the website's code changes, so the admin knows to draw its preview again. */
  codeVersion?: () => number
  /** On your own computer: say why a page is hidden, and what broke. */
  explain?: boolean
  finish?: (path: string, html: string) => Promise<string>
}

export function createWebsite({ load, key, data, codeVersion = () => 0, explain = false, finish }: WebsiteOptions) {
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

  /** Swaps the whole file at once, so a crash leaves the old one or the new one and never half of each. */
  const keep = (next: Published) => {
    mkdirSync(data, { recursive: true })
    writeFileSync(`${file}.next`, JSON.stringify({ format: FILE_FORMAT, published: next }, null, 2))
    renameSync(`${file}.next`, file)
    published = next
  }

  async function bridge(request: IncomingMessage, response: ServerResponse, action: string) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const site = await load()
    if (action === 'site' && request.method === 'GET') {
      return send(response, 200, { bridge: BRIDGE_VERSION, site: describeSite(site), codeVersion: codeVersion(), live: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])) })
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
    const site = await load()
    const place = placeByPath(site, path)
    const release = place && published[place.id]
    const visible = place && (release || isWrittenInCode(place))
    const missing: Place = { id: '', path, fields: {}, start: {}, title: () => 'Page not found', component: site.notFound ?? (() => createElement('p', null, 'There is no page here.')) }
    // Only the person building the site gets the reason. A visitor can't tell this from an address that never existed.
    if (explain && place && !place.slug && !visible) missing.component = () => createElement('p', null, `“${place.title(place.start)}” isn’t published, so visitors get a “not found” page here. Preview it and publish it in the admin.`)
    const html = draw(site, visible ? place : missing, release?.content ?? {}, published)
    response.writeHead(visible ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    response.end(request.method === 'HEAD' ? undefined : finish ? await finish(path, html) : html)
  }

  return {
    async answer(request: IncomingMessage, response: ServerResponse) {
      const action = /^\/_wiblet\/([a-z]+)$/.exec(request.url ?? '')?.[1]
      try {
        if (action) return await bridge(request, response, action)
        if (request.method !== 'GET' && request.method !== 'HEAD') return void response.writeHead(405, { allow: 'GET, HEAD' }).end()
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
