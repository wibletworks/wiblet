// Works out what's at an address and draws it, from the site's code and what was published. No files and no network.
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { forPage, isOwn, isSlug, tidy } from './content.ts'
import { PublishedEntries, type Collection, type Content, type Entry, type EntryInfo, type Fields, type Nesting, type Release, type SeoDefaults, type Site } from './index.ts'
import { above, inReadingOrder, underOf } from './nest.ts'
import { VisitContext } from './plugins.ts'
import { withHead } from './seo.ts'

/** What a website keeps: the live version of each page and entry, by id. */
export type Published = Record<string, Release & { firstPublishedAt?: string }>

export interface Place { id: string; path: string; fields: Fields; start: Content; title: (content: Content) => string; component: ComponentType<any>; seo?: SeoDefaults | ((content: any) => SeoDefaults); slug?: string; /** Its collection is nested. */ nested?: Nesting }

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
export function placeById(site: Site, id: string, published: Published = {}): Place | undefined {
  if (Object.hasOwn(site.pages, id)) return { ...site.pages[id]!, id, title: () => site.pages[id]!.title }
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

export function placeByPath(site: Site, path: string, published: Published): Place | undefined {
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

/** A page with nothing to edit lives in the code, so it's public like the code is. Everything else waits to be published. */
export const isWrittenInCode = (place: Place) => !place.slug && !Object.keys(place.fields).length

/** The page's own fields. The others are Wiblet's: the ones for search engines go in the head. */
const own = (content: Content) => Object.fromEntries(Object.entries(content).filter(([name]) => isOwn(name)))

/** Who a page is drawn for. */
export interface Visit { /** Where visitors open the website. Without it, search engines get nothing. */ origin?: string | undefined; query?: string; /** What each plugin wants its components to show. */ state?: Record<string, unknown> }

/** Each collection's entries, worked out once for as long as what's published stays the same. A page may list every one of them. */
const lists = new WeakMap<Published, { site: Site; entries: Map<string, Entry[]> }>()

export function draw(site: Site, place: Place, given: Content, published: Published, change = (content: Content) => content, { origin, query = '', state = {} }: Visit = {}) {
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
    .map((one) => ({ ...info(one), content: own(forPage(one.fields, tidy(one.fields, published[one.id]!.content, one.start, true))) }))
    // One that's only being looked at has no time yet.
    .sort((a, b) => (b.firstPublishedAt ?? '~').localeCompare(a.firstPublishedAt ?? '~'))

  const content = tidy(place.fields, given, place.start, true)
  /** Where the draft says it is, which may not be where visitors see it. */
  const nested = () => { const under = parentsOf(place.id, { ...published, [place.id]: { ...published[place.id]!, content } }); return { ...(under[0] && { parent: under[0] }), depth: under.length } }
  const page = createElement(place.component, { content: own(change(forPage(place.fields, content))), ...(place.slug && { entry: info(place, site.collections?.[place.id.split('/')[0]!]?.nested ? nested() : undefined) }) })
  const html = '<!doctype html>' + renderToStaticMarkup(createElement(VisitContext.Provider, { value: { path: place.path, query, state, addresses: site.pluginAddresses } }, createElement(PublishedEntries.Provider, { value: entries }, createElement(site.layout, { title: place.title(content), path: place.path, children: page }))))
  return origin === undefined ? html : withHead(html, site, place, content, origin, published)
}
