// Works out what's at an address and draws it, from the site's code and what was published. No files and no network.
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { aboutCollection, aboutPage, forPage, isContent, isOwn, isSlug, tidy } from './content.ts'
import { PageAddresses, PublishedEntries, SharedWords, type Collection, type Content, type Entry, type EntryInfo, type Fields, type Media, type Nesting, type Page, type Release, type SeoDefaults, type Site } from './index.ts'
import { above, inReadingOrder, underOf } from './nest.ts'
import { isOnlyCode, isSetting, partId, SITE, TITLE } from './settings.ts'
import { PartWords, VisitContext } from './plugins.ts'
import { withHead, withOwn } from './seo.ts'

/** What a website keeps: the live version of each page and entry, by id. */
export type Published = Record<string, Release & { firstPublishedAt?: string }>

export interface Place { id: string; path: string; fields: Fields; start: Content; title: (content: Content) => string; component: ComponentType<any>; seo?: SeoDefaults | ((content: any) => SeoDefaults); slug?: string; /** Its collection is nested. */ nested?: Nesting; /** For share previews, if it has no picture of its own. */ sharing?: Media | undefined }

/** A site with what people have set in place of what its code says. */
export interface Settled extends Site {
  said: { titles: string; icon?: Media | undefined; sharing?: Media | undefined; hidden: boolean; /** Who it's for, as search engines read it. */ who: Record<string, unknown>; /** Its shared words, as they're kept. */ shared: Content; /** What people wrote for one of a plugin's parts, such as a form, by the part's id. */ words: (part: string) => Content }
}
const settledFrom = new WeakMap<Site, Site>()
const settledFor = new WeakMap<Published, { site: Site; now: Settled }>()
const NOTHING: Published = {}
/** The site with what people have set in the admin in place of what the code says: its name, what each page is called and where it is, and what each collection starts its entries with. One that's settled already stays as it is. */
export function settled(site: Site, published: Published): Settled {
  if (settledFrom.has(site)) return site as Settled
  const known = settledFor.get(published)
  if (known?.site === site) return known.now
  const pages = Object.fromEntries(Object.entries(site.pages).map(([id, page]) => { const content = Object.hasOwn(published, id) ? published[id]!.content : undefined; return [id, content ? { ...page, ...aboutPage(page, content) } : page] }))
  const saysOf = (id: string) => (Object.hasOwn(published, id) ? published[id]!.content : undefined)
  const collections = site.collections && Object.fromEntries(Object.entries(site.collections).map(([id, one]) => {
    const [fields, content] = [site.parts?.[partId(id)]?.fields, saysOf(partId(id))]
    const sharing = fields && content && forPage({ seo_picture: fields.seo_picture! }, tidy({ seo_picture: fields.seo_picture! }, content)).seo_picture
    return [id, { ...aboutCollection(one, fields, content), ...(sharing ? { sharing } : {}) }]
  }))
  const about = site.parts?.[SITE]?.fields ?? {}
  const kept = tidy(about, saysOf(SITE) ?? {}, {}, true)
  const says = forPage(about, kept) as { site_name?: string; site_titles?: string; site_icon?: Media; site_picture?: Media; site_phone?: string; site_email?: string; site_profiles?: { address: string }[]; site_hidden?: boolean }
  const [telephone, email, profiles] = [says.site_phone?.trim(), says.site_email?.trim(), says.site_profiles?.map(({ address }) => address.trim()).filter(Boolean) ?? []]
  const wrote = new Map<string, Content>()
  const words = (id: string) => {
    const part = site.parts?.[id]
    if (!part) throw new Error(`There’s nothing called “${id}” that people can write`)
    const found = wrote.get(id) ?? forPage(part.fields, tidy(part.fields, saysOf(id) ?? {}, part.start, true))
    wrote.set(id, found)
    return found
  }
  const now: Settled = {
    ...site, pages, ...(collections && { collections }), name: says.site_name?.trim() || site.name,
    said: { titles: says.site_titles?.trim() ?? '', icon: says.site_icon, sharing: says.site_picture ?? (site.picture && !site.picture.startsWith('/') ? { src: site.picture, alt: '' } : undefined), hidden: says.site_hidden === true, who: { ...(telephone && { telephone }), ...(email && { email }), ...(profiles.length && { sameAs: profiles }) }, shared: kept, words },
  }
  settledFrom.set(now, site)
  settledFor.set(published, { site, now })
  return now
}

const entryPlace = (collection: Collection<any>, slug: string, id = `${collection.id}/${slug}`, path = `${collection.path}/${slug}`): Place => ({
  ...collection,
  id,
  slug,
  path,
  title: (content) => String(content[collection.titledBy]),
})
const slugOf = (id: string, published: Published) => published[id]?.slug ?? id.slice(id.indexOf('/') + 1)
/** The ids of the entries that this one is under, nearest first. */
export const parentsOf = (id: string, published: Published) => above(id, (one) => { const under = underOf(published[one]?.content); return under !== undefined && Object.hasOwn(published, under) ? under : undefined })

/** An entry keeps its id for good, so what points at it still does once its address has changed. */
export function placeById(given: Site, id: string, published: Published = NOTHING): Place | undefined {
  const site = settled(given, published)
  // A draft may call it something else than visitors see.
  if (Object.hasOwn(site.pages, id)) { const page = site.pages[id]!; return { ...page, id, title: (content) => (Object.hasOwn(content, TITLE) ? aboutPage(page, content).title : page.title) } }
  const [name = '', slug = '', ...rest] = id.split('/')
  if (!Object.hasOwn(site.collections ?? {}, name) || !isSlug(slug) || rest.length) return
  const collection = site.collections![name]!
  const own = slugOf(id, published)
  return entryPlace(collection, own, id, collection.nested === true ? [collection.path, ...parentsOf(id, published).map((one) => slugOf(one, published)).reverse(), own].join('/') : undefined)
}

/** What's at each address of the nested collections, worked out once for as long as what's published stays the same. */
const nestedPlaces = new WeakMap<Published, { site: Site; places: Map<string, string> }>()
function idAt(site: Site, path: string, published: Published) {
  let known = nestedPlaces.get(published)
  if (known?.site !== site) nestedPlaces.set(published, known = { site, places: new Map(Object.keys(published).flatMap((id): [string, string][] => { const place = site.collections?.[id.split('/')[0]!]?.nested === true && placeById(site, id, published); return place ? [[place.path, id]] : [] })) })
  return known!.places.get(path)
}

export function placeByPath(given: Site, path: string, published: Published): Place | undefined {
  const site = settled(given, published)
  const page = Object.keys(site.pages).find((id) => site.pages[id]!.path === path)
  if (page) return placeById(site, page)
  const nested = Object.values(site.collections ?? {}).find((one) => one.nested === true && path.startsWith(`${one.path}/`))
  if (nested) {
    const at = idAt(site, path, published)
    if (at) return placeById(site, at, published)
    // Nobody has published anything there. It may still be a draft's address.
    const slugs = path.slice(nested.path.length + 1).split('/')
    const id = `${nested.id}/${slugs.at(-1)}`
    return slugs.every(isSlug) && !published[id] ? entryPlace(nested, slugs.at(-1)!, id, path) : undefined
  }
  const cut = path.lastIndexOf('/')
  const collection = Object.values(site.collections ?? {}).find((one) => one.path === path.slice(0, cut))
  const slug = path.slice(cut + 1)
  if (!collection || !isSlug(slug)) return
  const moved = Object.keys(published).find((id) => published[id]!.slug === slug && id.startsWith(`${collection.id}/`))
  if (moved) return entryPlace(collection, slug, moved)
  return published[`${collection.id}/${slug}`]?.slug ? undefined : entryPlace(collection, slug)
}

/** A page with nothing to write on it lives in the code, so it's public like the code is. Everything else waits to be published. */
export const isWrittenInCode = (place: Place) => !place.slug && isOnlyCode(place.fields)

/** What a page's code gets: its own fields, and its options beside them. The others are Wiblet's: the ones for search engines go in the head. */
const forCode = (fields: Fields, content: Content) => {
  const pick = (which: (name: string) => boolean) => Object.fromEntries(Object.entries(content).filter(([name]) => which(name)))
  return { content: pick((name) => isContent(name, fields[name]!)), options: pick((name) => isOwn(name) && isSetting(fields[name])) }
}

/** Who a page is drawn for. */
export interface Visit { /** Where visitors open the website. Without it, search engines get nothing. */ origin?: string | undefined; query?: string; /** What each plugin wants its components to show. */ state?: Record<string, unknown>; /** When, in milliseconds. */ at?: number }

/** Each collection's entries, worked out once for as long as what's published stays the same. A page may list every one of them. */
const lists = new WeakMap<Published, { site: Site; entries: Map<string, Entry[]> }>()

/** The page that shows what's set about the whole website, a collection or a part of a plugin: the home page, the newest entry, or a page that it's on. An example stands in for an entry if there's none, and the part by itself for a page, or else the home page. */
export function placeShowing(given: Site, part: string, published: Published): { place: Place; content: Content } | undefined {
  const site = settled(given, published)
  const own = site.parts?.[part]?.plugin
  if (own) {
    const { on, alone } = site.plugins!.find((one) => one.name === own.name)!.words![own.words]!
    const [path] = on?.() ?? []
    const place = path === undefined ? undefined : placeByPath(site, path, published)
    if (place) return { place, content: published[place.id]?.content ?? {} }
    if (alone) return { place: { id: '', path: '/', fields: {}, start: {}, title: () => site.parts![part]!.title, component: alone }, content: {} }
  }
  const collection = Object.values(site.collections ?? {}).find((one) => partId(one.id) === part)
  const newest = collection && Object.keys(published).filter((id) => id.startsWith(`${collection.id}/`)).sort((a, b) => published[b]!.publishedAt.localeCompare(published[a]!.publishedAt))[0]
  const home = Object.keys(site.pages).find((id) => site.pages[id]!.path === '/') ?? Object.keys(site.pages)[0]
  const place = newest ? placeById(site, newest, published) : collection ? entryPlace(collection, 'example') : (part === SITE || own) && home !== undefined ? placeById(site, home, published) : undefined
  return place && { place, content: published[place.id]?.content ?? {} }
}

export function draw(given: Site, place: Place, says: Content, published: Published, change = (content: Content) => content, { origin, query = '', state = {}, at = Date.now() }: Visit = {}, /** The same for what every page has, or for a part of a plugin. */ changed?: { part: string; change: (content: Content) => Content }) {
  const site = settled(given, published)
  const info = ({ id, slug = '', path }: Place, nested?: { parent?: string; depth: number }): EntryInfo => {
    const release = published[id]
    return { id, slug, path, ...nested, ...(release && { publishedAt: release.publishedAt, firstPublishedAt: release.firstPublishedAt ?? release.publishedAt }) }
  }
  let kept = lists.get(published)
  if (kept?.site !== site) lists.set(published, kept = { site, entries: new Map() })
  const entries = (name: string): Entry[] => { const known = kept!.entries.get(name) ?? find(name); kept!.entries.set(name, known); return [...known] }
  const find = (name: string): Entry[] => {
    if (!site.collections?.[name]?.nested) return newest(name)
    const all = newest(name).reverse()
    return inReadingOrder(all, ({ id }) => published[id]!.content).map(({ one, parent, depth }) => ({ ...one, ...(parent && { parent }), depth }))
  }
  const newest = (name: string): Entry[] => Object.keys(published)
    .filter((id) => id.startsWith(`${name}/`))
    .map((id) => placeById(site, id, published))
    .filter((one) => one !== undefined)
    .map((one) => ({ ...info(one), ...forCode(one.fields, forPage(one.fields, tidy(one.fields, published[one.id]!.content, one.start, true))) }))
    // One that's only being looked at has no time yet.
    .sort((a, b) => (b.firstPublishedAt ?? '~').localeCompare(a.firstPublishedAt ?? '~'))

  const content = tidy(place.fields, says, place.start, true)
  /** Where the draft says it is, which may not be where visitors see it. */
  const nested = () => { const under = parentsOf(place.id, { ...published, [place.id]: { ...published[place.id]!, content } }); return { ...(under[0] && { parent: under[0] }), depth: under.length } }
  const page = createElement(place.component, { ...forCode(place.fields, change(forPage(place.fields, content))), ...(place.slug && { entry: info(place, site.collections?.[place.id.split('/')[0]!]?.nested ? nested() : undefined) }) })
  const code = settledFrom.get(site) ?? site
  const addressOf = (page: Page | Collection<any, any>) => {
    const id = Object.keys(code.pages).find((id) => code.pages[id] === page)
    if (id === undefined) return ('item' in page && site.collections?.[page.id]?.path) || page.path
    return id === place.id ? place.path : site.pages[id]!.path
  }
  let words: Content | undefined
  const shared = (from: object) => {
    if (from !== site.shared) throw new Error('useShared was given something that isn’t the website’s shared. Put what defineShared gave you in defineSite, as shared')
    const found = forPage(site.shared!.fields, site.said.shared)
    return words ??= changed?.part === SITE ? changed.change(found) : found
  }
  let changedWords: Content | undefined
  const wordsOf = (part: string) => (changed?.part === part ? changedWords ??= changed.change(site.said.words(part)) : site.said.words(part))
  const html = '<!doctype html>' + renderToStaticMarkup(createElement(VisitContext.Provider, { value: { path: place.path, query, state, at, addresses: site.pluginAddresses } }, createElement(PublishedEntries.Provider, { value: entries }, createElement(PageAddresses.Provider, { value: addressOf }, createElement(SharedWords.Provider, { value: shared }, createElement(PartWords.Provider, { value: wordsOf }, createElement(site.layout, { title: place.title(content), path: place.path, site: { name: site.name }, children: page })))))))
  const own = withOwn(html, site, place, content)
  return origin === undefined ? own : withHead(own, site, place, content, origin, published)
}
