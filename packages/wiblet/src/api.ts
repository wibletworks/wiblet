// The website's own API: its published content and its plugins' tools, for other programs. It runs with the website, so it works with the admin off. Nothing is in it unless the site's code says so.
import type { Field, Fields, Content, Site } from './index.ts'
import { API_KEY, toolOf } from './api-rules.ts'
import { eachItem, forPage, isContent, isMany, isOwn, tidy } from './content.ts'
import type { Tool } from './plugins.ts'
import { inReadingOrder } from './nest.ts'
import { parentsOf, settled, type Place, type Published } from './render.ts'
import { isSetting } from './settings.ts'
import { openPages, visiblePages } from './seo.ts'

type Schema = Record<string, unknown>
export interface ApiAnswer { status: number; body: unknown; allow?: string }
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
type Which = (name: string, field: Field) => boolean
/** What the page's code offers as options. */
const isOption: Which = (name, field) => isOwn(name) && isSetting(field)
const hasOptions = ({ fields }: Pick<Place, 'fields'>) => Object.entries(fields).some(([name, field]) => isOption(name, field))
const problem = (status: number, message: string, allow?: string): ApiAnswer => ({ status, body: { message }, ...(allow && { allow }) })

/** The content as its page gets it, but with rich text as the Markdown it's written in, and with whole addresses for pictures. */
function contentOf(place: Place, published: Published, origin = '', which: Which = isContent) {
  const pick = (fields: Fields, given: Content, which: Which = isContent): Content => {
    const its = forPage(fields, given)
    return Object.fromEntries(Object.entries(fields).filter(([name, field]) => which(name, field)).map(([name, field]) => {
      if (field.kind === 'richText') return [name, given[name]]
      if (isMany(field)) return [name, eachItem(field, given[name] as Content[], (fields, item) => pick(fields, item))]
      const picture = its[name] as { src: string; srcSet?: string } | undefined
      if (field.kind === 'media' && picture) return [name, { ...picture, src: picture.src.replace(/^\/(?!\/)/, `${origin}/`), ...(picture.srcSet && { srcSet: picture.srcSet.replaceAll(/(^|, )\/(?!\/)/g, `$1${origin}/`) }) }]
      return [name, its[name]]
    }))
  }
  return pick(place.fields, tidy(place.fields, published[place.id]?.content ?? {}, place.start, true), which)
}

function about(place: Place, published: Published, origin = '') {
  const release = published[place.id]
  const [parent] = place.nested ? parentsOf(place.id, published) : []
  return {
    id: place.id, ...(place.slug && { slug: place.slug }), ...(parent && { parent }), title: place.title({ ...place.start, ...release?.content }), path: place.path, url: `${origin}${encodeURI(place.path)}`,
    ...(release && { publishedAt: release.publishedAt, firstPublishedAt: release.firstPublishedAt ?? release.publishedAt }),
  }
}
const whole = (place: Place, published: Published, origin?: string) => ({ ...about(place, published, origin), content: contentOf(place, published, origin), ...(hasOptions(place) && { options: contentOf(place, published, origin, isOption) }) })

/** What a path asks for: a plugin's tool, or the pages or a collection with maybe one of them. */
function asked({ api = {} }: Site, path: string) {
  const [name = '', ...rest] = path.split('/')
  const what = path.includes('/') && Object.hasOwn(api, path) ? path : name
  return Object.hasOwn(api, what) ? { what, open: api[what] === 'anyone', one: what === path ? undefined : rest.join('/') } : undefined
}
/** Whether other websites may read the answer. */
export const isOpen = (site: Site, path: string) => (path ? !!asked(site, path)?.open : Object.values(site.api ?? {}).includes('anyone'))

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
  if (key === 'wrong') return problem(401, `That isn’t this website’s key. An owner sets ${API_KEY} in the admin, under Secrets, to 24 letters or more.`)
  // Without the key, nobody is told of a page that isn't published or is kept from search engines. Whoever knows of the second kind can open it, here as on the website.
  const listed = () => (key === 'right' ? visiblePages : openPages)(site, published)
  if (!path) {
    const offered = Object.entries(site.api!).filter(([, who]) => who === 'anyone' || key === 'right').map(([what]) => what)
    if (!offered.length) return problem(401, 'This website’s API needs its key, as Authorization: Bearer.')
    return method === 'GET' ? { status: 200, body: describe(site, offered, listed(), settled(site, published).name, origin) } : problem(405, 'GET says what’s here.', 'GET')
  }
  const it = asked(site, path)
  if (!it) return problem(404, `There’s no ${path} in this website’s API. GET /api says what there is.`)
  if (!it.open && key !== 'right') return problem(401, 'That needs the website’s key, as Authorization: Bearer.')
  const { what, one } = it

  const { plugin, tool, called } = toolOf(site.plugins, what)
  if (plugin && tool) {
    if (method !== 'POST') return problem(405, 'Send JSON with POST.', 'POST')
    const input = await body()
    if (typeof input !== 'object' || !input || Array.isArray(input)) return problem(400, 'Send an object, as JSON.')
    const wrong = inputProblem(tool, input as Record<string, unknown>)
    return wrong ? problem(422, wrong) : { status: 200, body: (await use(plugin.name, called, input))?.answer ?? {} }
  }
  if (method !== 'GET') return problem(405, 'Ask for that with GET.', 'GET')

  const belongs = ({ id, slug }: Place) => (what === 'pages' ? !slug : !!slug && id.startsWith(`${what}/`))
  /** An entry goes by what comes after its collection in its address. That's only its last part, unless it's nested. */
  const nameOf = ({ id, slug, path }: Place) => (slug ? path.slice(site.collections![what]!.path.length + 1) : id)
  if (one !== undefined) {
    const place = visiblePages(site, published).find((place) => belongs(place) && nameOf(place) === one)
    return place ? { status: 200, body: whole(place, published, origin) } : problem(404, `Nothing called “${one}” is published there.`)
  }
  const all = listed().filter(belongs)
  if (what === 'pages') return { status: 200, body: { pages: all.map((place) => about(place, published, origin)) } }

  const limit = Number(query.get('limit') ?? 20)
  if (!Number.isInteger(limit) || limit < 1 || limit > MOST) return problem(422, `limit has to be a whole number from 1 to ${MOST}.`)
  // The same order as useEntries: newest first, or as people read them.
  const first = ({ id }: Place) => published[id]!.firstPublishedAt ?? published[id]!.publishedAt
  all.sort((a, b) => first(b).localeCompare(first(a)))
  if (site.collections![what]!.nested) all.splice(0, all.length, ...inReadingOrder(all.toReversed(), ({ id }) => published[id]!.content).map(({ one }) => one))
  const after = query.get('after')
  const start = after ? all.findIndex((place) => nameOf(place) === after) + 1 : 0
  if (after && !start) return problem(422, `“${after}” isn’t one of them any more. Start again without after.`)
  const some = all.slice(start, start + limit)
  return { status: 200, body: { entries: some.map((place) => whole(place, published, origin)), total: all.length, ...(start + limit < all.length && { after: nameOf(some.at(-1)!) }) } }
}

const text = { type: 'string' }
const PICTURE = { type: 'object', properties: { src: text, alt: text, width: { type: 'number' }, height: { type: 'number' }, srcSet: text, sizes: text }, required: ['src', 'alt'] }
/** What a page's fields give, as JSON Schema. */
function schemaOf(fields: Fields, which: Which = isContent): Schema {
  const all = Object.entries(fields).filter(([name, field]) => which(name, field))
  // These say nothing until there's one.
  const needed = all.filter(([, one]) => !['media', 'date', 'number'].includes(one.kind) && !(one.kind === 'choice' && one.optional)).map(([name]) => name)
  return {
    type: 'object', ...(needed.length && { required: needed }),
    properties: Object.fromEntries(all.map(([name, one]) => {
      const description = one.help ? `${one.label}. ${one.help}` : one.label
      const kind: Schema = one.kind === 'list' ? { type: 'array', items: schemaOf(one.fields) }
        : one.kind === 'sections' ? { type: 'array', items: { anyOf: Object.entries(one.of).map(([section, { title, fields }]) => { const { properties, required = [], ...its } = schemaOf(fields as Fields) as { properties: object; required?: string[] }; return { ...its, title, required: ['section', ...required], properties: { section: { const: section }, ...properties } } }) } }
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
function describe(site: Site, offered: string[], listed: Place[], name: string, origin = '') {
  const api = site.api!
  const answer = (schema: Schema) => ({ 200: { description: 'What it gives', content: { 'application/json': { schema } } }, default: { description: 'What went wrong', content: { 'application/json': { schema: { type: 'object', properties: { message: text }, required: ['message'] } } } } })
  const said = { id: text, title: text, path: text, url: text, publishedAt: { ...text, format: 'date-time' }, firstPublishedAt: { ...text, format: 'date-time' } }
  const safe = (what: string) => (api[what] === 'anyone' ? { security: [] } : {})
  const at = (name: string, description: string) => ({ name, in: 'path', required: true, description, schema: text })
  const paths: Record<string, object> = {}
  for (const what of offered) {
    if (what === 'pages') {
      paths['/api/pages'] = { get: { operationId: 'pages', summary: 'List the pages', ...safe(what), responses: answer({ type: 'object', properties: { pages: { type: 'array', items: { type: 'object', properties: said, required: ['id', 'title', 'path', 'url'] } } }, required: ['pages'] }) } }
      for (const { id, title, fields, slug } of listed) if (!slug) paths[`/api/pages/${id}`] = { get: { operationId: `pages_${id}`, summary: `Read ${title({})}`, ...safe(what), responses: answer({ type: 'object', properties: { ...said, content: schemaOf(fields), ...(hasOptions({ fields }) && { options: schemaOf(fields, isOption) }) }, required: ['id', 'title', 'path', 'url', 'content'] }) } }
    } else if (Object.hasOwn(site.collections ?? {}, what)) {
      const { title, item, fields, nested } = site.collections![what]!
      const entry = { type: 'object', properties: { ...said, slug: text, ...(nested && { parent: { ...text, description: `The id of the ${item} that it’s under` } }), content: schemaOf(fields), ...(hasOptions({ fields }) && { options: schemaOf(fields, isOption) }) }, required: ['id', 'slug', 'title', 'path', 'url', 'publishedAt', 'firstPublishedAt', 'content'] }
      paths[`/api/${what}`] = { get: {
        operationId: what, summary: `List ${title}`, description: `${nested ? 'In reading order: each one, then everything under it' : 'Newest first'}. If there are more, after says where the next ones start.`, ...safe(what),
        parameters: [{ name: 'limit', in: 'query', description: `How many at once, up to ${MOST}`, schema: { type: 'integer', minimum: 1, maximum: MOST, default: 20 } }, { name: 'after', in: 'query', description: 'What after said in the last answer', schema: text }],
        responses: answer({ type: 'object', properties: { entries: { type: 'array', items: entry }, total: { type: 'integer' }, after: text }, required: ['entries', 'total'] }),
      } }
      paths[`/api/${what}/{slug}`] = { get: { operationId: `${what}_one`, summary: `Read one ${item}`, ...safe(what), parameters: [at('slug', nested === true ? 'Its address after the collection’s, such as one/under-it' : 'The last part of its address')], responses: answer(entry) } }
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
    openapi: '3.1.0', info: { title: name, version: '1', description: 'What this website publishes, for other programs.' }, ...(origin && { servers: [{ url: origin }] }),
    ...(Object.values(api).includes('key') && { security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer', description: 'The website’s own key' } } } }), paths,
  }
}
