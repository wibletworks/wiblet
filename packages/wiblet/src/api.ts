// The website's own API: its published content and its plugins' tools, for other programs. It runs with the website, so it works with the admin off. Nothing is in it unless the site's code says so.
import type { Fields, Content, Site } from './index.ts'
import { API_KEY, toolOf } from './api-rules.ts'
import { forPage, tidy } from './content.ts'
import type { Tool } from './plugins.ts'
import { isWrittenInCode, placeById, type Place, type Published } from './render.ts'
import { openPages } from './seo.ts'

type Schema = Record<string, unknown>
export interface ApiAnswer { status: number; body: unknown; /** Other websites may read it, in a visitor's browser. */ open?: boolean; allow?: string }
interface Asked {
  site: Site
  published: Published
  method: string
  /** What comes after /api, without the / in front. */
  path: string
  query: URLSearchParams
  /** Whether it came with the key, or with a wrong one. */
  key: 'none' | 'wrong' | 'right'
  origin: string | undefined
  body: () => Promise<unknown>
  tool: (plugin: string, tool: string, input: object) => Promise<{ answer: unknown } | undefined>
}

const MOST = 100
const problem = (status: number, message: string, more: Partial<ApiAnswer> = {}): ApiAnswer => ({ status, body: { message }, ...more })

/** The content as its page gets it, but with rich text as the Markdown it's written in, and with whole addresses for pictures. */
function contentOf(place: Place, published: Published, origin = '') {
  const pick = (fields: Fields, given: Content): Content => {
    const its = forPage(fields, given)
    return Object.fromEntries(Object.entries(fields).filter(([name]) => !name.startsWith('seo_')).map(([name, field]) => {
      if (field.kind === 'richText') return [name, given[name]]
      if (field.kind === 'list') return [name, (given[name] as Content[]).map((item) => pick(field.fields, item))]
      const picture = its[name] as { src: string; srcSet?: string } | undefined
      if (field.kind === 'media' && picture) return [name, { ...picture, src: picture.src.replace(/^\/(?!\/)/, `${origin}/`), ...(picture.srcSet && { srcSet: picture.srcSet.replaceAll(/(^|, )\/(?!\/)/g, `$1${origin}/`) }) }]
      return [name, its[name]]
    }))
  }
  return pick(place.fields, tidy(place.fields, published[place.id]?.content ?? {}, place.start, true))
}

function about(place: Place, published: Published, origin = '') {
  const release = published[place.id]
  const content = contentOf(place, published, origin)
  return {
    id: place.id, ...(place.slug && { slug: place.slug }), title: place.title({ ...place.start, ...release?.content }), path: place.path, url: `${origin}${encodeURI(place.path)}`,
    ...(release && { publishedAt: release.publishedAt, firstPublishedAt: release.firstPublishedAt ?? release.publishedAt }), content,
  }
}

function inputProblem({ input = {} }: Tool, given: Record<string, unknown>) {
  const odd = Object.keys(given).find((name) => !Object.hasOwn(input, name))
  if (odd) return `There’s no “${odd}” to give. ${Object.keys(input).length ? `It takes: ${Object.keys(input).join(', ')}.` : 'It takes nothing.'}`
  for (const [name, { type, optional }] of Object.entries(input)) {
    if (given[name] === undefined) { if (optional) continue; return `“${name}” is missing.` }
    const wanted = { text: 'string', number: 'number', toggle: 'boolean' }[type]
    if (typeof given[name] !== wanted || type === 'number' && !Number.isFinite(given[name])) return `“${name}” has to be ${{ text: 'text', number: 'a number', toggle: 'true or false' }[type]}.`
  }
}

export async function answerApi({ site, published, method, path, query, key, origin, body, tool: use }: Asked): Promise<ApiAnswer> {
  const api = site.api!
  if (key === 'wrong') return problem(401, `That isn’t this website’s key. An owner sets ${API_KEY} in the admin, under Secrets, to 24 letters or more.`)
  const may = (what: string) => Object.hasOwn(api, what) && (api[what] === 'anyone' || key === 'right')
  if (!path) {
    const offered = Object.keys(api).filter(may)
    if (!offered.length) return problem(401, 'This website’s API needs its key, as Authorization: Bearer.')
    if (method !== 'GET') return problem(405, 'GET says what’s here.', { allow: 'GET' })
    return { status: 200, body: describe(site, offered, origin), open: offered.some((what) => api[what] === 'anyone') }
  }
  const [name = '', ...rest] = path.split('/')
  const isTool = method === 'POST' || !Object.hasOwn(api, name) && Object.hasOwn(api, path)
  const what = isTool ? path : name
  if (!Object.hasOwn(api, what)) return problem(404, `There’s no ${what} in this website’s API. GET /api says what there is.`)
  const open = api[what] === 'anyone'
  if (!may(what)) return problem(401, 'That needs the website’s key, as Authorization: Bearer.')

  if (isTool) {
    const { plugin, tool, called } = toolOf(site.plugins, what)
    if (!plugin || !tool) return problem(405, 'Ask for that with GET.', { open, allow: 'GET' })
    if (method !== 'POST') return problem(405, 'Send JSON with POST.', { open, allow: 'POST' })
    const input = await body()
    if (typeof input !== 'object' || !input || Array.isArray(input)) return problem(400, 'Send an object, as JSON.', { open })
    const wrong = inputProblem(tool, input as Record<string, unknown>)
    if (wrong) return problem(422, wrong, { open })
    return { status: 200, body: (await use(plugin.name, called, input))?.answer ?? {}, open }
  }
  if (method !== 'GET') return problem(405, 'Ask for that with GET.', { open, allow: 'GET' })

  // Nobody is told of a page that's kept out of search engines, but whoever knows of it can open it here too.
  const listed = () => {
    const all = openPages(site, published)
    const seen = new Set(all.map(({ id }) => id))
    if (key === 'right') for (const id of [...Object.keys(site.pages), ...Object.keys(published)]) { const place = !seen.has(id) && placeById(site, id, published); if (place && (published[id] || isWrittenInCode(place))) all.push(place) }
    return all.filter(({ slug, id }) => (name === 'pages' ? !slug : !!slug && id.startsWith(`${name}/`)))
  }
  const visible = (place: Place | undefined) => place && (published[place.id] || isWrittenInCode(place)) ? place : undefined
  if (rest.length > 1) return problem(404, 'There’s nothing at that address.', { open })
  if (rest[0]) {
    const place = name === 'pages' ? (Object.hasOwn(site.pages, rest[0]) ? visible(placeById(site, rest[0])) : undefined)
      : visible(Object.keys(published).filter((id) => id.startsWith(`${name}/`)).map((id) => placeById(site, id, published)).find((one) => one?.slug === rest[0]))
    return place ? { status: 200, body: about(place, published, origin), open } : problem(404, `Nothing called “${rest[0]}” is published there.`, { open })
  }
  if (name === 'pages') return { status: 200, body: { pages: listed().map((place) => { const { content: _, ...one } = about(place, published, origin); return one }) }, open }

  const limit = Number(query.get('limit') ?? 20)
  if (!Number.isInteger(limit) || limit < 1 || limit > MOST) return problem(422, `limit has to be a whole number from 1 to ${MOST}.`, { open })
  // The same order as useEntries: newest first.
  const first = ({ id }: Place) => published[id]!.firstPublishedAt ?? published[id]!.publishedAt
  const all = listed().sort((a, b) => first(b).localeCompare(first(a)))
  const after = query.get('after')
  const start = after ? all.findIndex(({ slug }) => slug === after) + 1 : 0
  if (after && !start) return problem(422, `“${after}” isn’t one of them any more. Start again without after.`, { open })
  const some = all.slice(start, start + limit)
  return { status: 200, body: { entries: some.map((place) => about(place, published, origin)), total: all.length, ...(start + limit < all.length && { after: some.at(-1)!.slug }) }, open }
}

const text = { type: 'string' }
const PICTURE = { type: 'object', properties: { src: text, alt: text, width: { type: 'number' }, height: { type: 'number' }, srcSet: text, sizes: text }, required: ['src', 'alt'] }
/** What a page's fields give, as JSON Schema. */
function schemaOf(fields: Fields): Schema {
  const all = Object.entries(fields).filter(([name]) => !name.startsWith('seo_'))
  // These say nothing until there's one.
  const needed = all.filter(([, one]) => !['media', 'date', 'number'].includes(one.kind) && !(one.kind === 'choice' && one.optional)).map(([name]) => name)
  return {
    type: 'object', ...(needed.length && { required: needed }),
    properties: Object.fromEntries(all.map(([name, one]) => {
      const description = one.help ? `${one.label}. ${one.help}` : one.label
      const kind: Schema = one.kind === 'list' ? { type: 'array', items: schemaOf(one.fields) }
        : one.kind === 'media' ? PICTURE
        : one.kind === 'link' ? { type: 'object', properties: { label: text, href: text }, required: ['label', 'href'] }
        : one.kind === 'toggle' ? { type: 'boolean' }
        : one.kind === 'number' ? { type: 'number' }
        : one.kind === 'date' ? { type: 'string', format: 'date' }
        : one.kind === 'choice' ? { enum: Object.keys(one.options) }
        : text
      return [name, { ...kind, description: one.kind === 'richText' ? `${description}, as Markdown` : one.kind === 'entry' ? `${description}: the id of an entry, or nothing` : description }]
    })),
  }
}

/** The part of the API that whoever asks can use, as OpenAPI. */
function describe(site: Site, offered: string[], origin = '') {
  const api = site.api!
  const answer = (schema: Schema) => ({ 200: { description: 'What it gives', content: { 'application/json': { schema } } }, default: { description: 'What went wrong', content: { 'application/json': { schema: { type: 'object', properties: { message: text }, required: ['message'] } } } } })
  const listed = { id: text, title: text, path: text, url: text, publishedAt: { ...text, format: 'date-time' }, firstPublishedAt: { ...text, format: 'date-time' } }
  const safe = (what: string) => (api[what] === 'anyone' ? { security: [] } : {})
  const at = (name: string, description: string) => ({ name, in: 'path', required: true, description, schema: text })
  const paths: Record<string, object> = {}
  for (const what of offered) {
    if (what === 'pages') {
      paths['/api/pages'] = { get: { operationId: 'pages', summary: 'List the pages', ...safe(what), responses: answer({ type: 'object', properties: { pages: { type: 'array', items: { type: 'object', properties: listed, required: ['id', 'title', 'path', 'url'] } } }, required: ['pages'] }) } }
      for (const [id, { title, fields }] of Object.entries(site.pages)) paths[`/api/pages/${id}`] = { get: { operationId: `pages_${id}`, summary: `Read ${title}`, ...safe(what), responses: answer({ type: 'object', properties: { ...listed, content: schemaOf(fields) }, required: ['id', 'title', 'path', 'url', 'content'] }) } }
    } else if (Object.hasOwn(site.collections ?? {}, what)) {
      const { title, item, fields } = site.collections![what]!
      const entry = { type: 'object', properties: { ...listed, slug: text, content: schemaOf(fields) }, required: ['id', 'slug', 'title', 'path', 'url', 'publishedAt', 'firstPublishedAt', 'content'] }
      paths[`/api/${what}`] = { get: {
        operationId: what, summary: `List ${title}`, description: 'Newest first. If there are more, after says where the next ones start.', ...safe(what),
        parameters: [{ name: 'limit', in: 'query', description: `How many at once, up to ${MOST}`, schema: { type: 'integer', minimum: 1, maximum: MOST, default: 20 } }, { name: 'after', in: 'query', description: 'What after said in the last answer', schema: text }],
        responses: answer({ type: 'object', properties: { entries: { type: 'array', items: entry }, total: { type: 'integer' }, after: text }, required: ['entries', 'total'] }),
      } }
      paths[`/api/${what}/{slug}`] = { get: { operationId: `${what}_one`, summary: `Read one ${item}`, ...safe(what), parameters: [at('slug', 'The last part of its address')], responses: answer(entry) } }
    } else {
      const { tool, plugin } = toolOf(site.plugins, what)
      const input = Object.entries(tool!.input ?? {})
      const needed = input.filter(([, one]) => !one.optional).map(([name]) => name)
      paths[`/api/${what}`] = { post: {
        operationId: what.replaceAll(/[/-]/g, '_'), summary: tool!.title, description: tool!.description, tags: [plugin!.title], ...safe(what),
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, ...(needed.length && { required: needed }), properties: Object.fromEntries(input.map(([name, { type, description }]) => [name, { type: { text: 'string', number: 'number', toggle: 'boolean' }[type], description }])) } } } },
        responses: answer({}),
      } }
    }
  }
  return {
    openapi: '3.1.0', info: { title: site.name, version: '1', description: 'What this website publishes, for other programs.' }, ...(origin && { servers: [{ url: origin }] }),
    ...(Object.values(api).includes('key') && { security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer', description: 'The website’s own key' } } } }), paths,
  }
}
