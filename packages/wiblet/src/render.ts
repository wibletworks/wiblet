// Works out what's at an address and draws it, from the site's code and what was published. No files and no network.
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { forPage, isSlug, isSeo, tidy } from './content.ts'
import { PublishedEntries, type Collection, type Content, type Entry, type EntryInfo, type Fields, type Release, type SeoDefaults, type Site } from './index.ts'
import { VisitContext } from './plugins.ts'
import { withHead } from './seo.ts'

/** What a website keeps: the live version of each page and entry, by id. */
export type Published = Record<string, Release & { firstPublishedAt?: string }>

export interface Place { id: string; path: string; fields: Fields; start: Content; title: (content: Content) => string; component: ComponentType<any>; seo?: SeoDefaults | ((content: any) => SeoDefaults); slug?: string }

const entryPlace = (collection: Collection<any>, slug: string, id = `${collection.id}/${slug}`): Place => ({
  ...collection,
  id,
  slug,
  path: `${collection.path}/${slug}`,
  title: (content) => String(content[collection.titledBy]),
})

/** An entry keeps its id for good, so what points at it still does once its address has changed. */
export function placeById(site: Site, id: string, published: Published = {}): Place | undefined {
  if (Object.hasOwn(site.pages, id)) return { ...site.pages[id]!, id, title: () => site.pages[id]!.title }
  const [name = '', slug = '', ...rest] = id.split('/')
  return Object.hasOwn(site.collections ?? {}, name) && isSlug(slug) && !rest.length ? entryPlace(site.collections![name]!, published[id]?.slug ?? slug, id) : undefined
}

export function placeByPath(site: Site, path: string, published: Published): Place | undefined {
  const page = Object.keys(site.pages).find((id) => site.pages[id]!.path === path)
  if (page) return placeById(site, page)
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

/** The page's own fields. The ones for search engines are Wiblet's, and go in the head. */
const own = (content: Content) => Object.fromEntries(Object.entries(content).filter(([name]) => !isSeo(name)))

/** Who a page is drawn for. */
export interface Visit { /** Where visitors open the website. Without it, search engines get nothing. */ origin?: string | undefined; query?: string; /** What each plugin wants its components to show. */ state?: Record<string, unknown> }

/** Each collection's entries, worked out once for as long as what's published stays the same. A page may list every one of them. */
const lists = new WeakMap<Published, { site: Site; entries: Map<string, Entry[]> }>()

export function draw(site: Site, place: Place, given: Content, published: Published, change = (content: Content) => content, { origin, query = '', state = {} }: Visit = {}) {
  const info = ({ id, slug = '', path }: Place): EntryInfo => {
    const release = published[id]
    return { id, slug, path, ...(release && { publishedAt: release.publishedAt, firstPublishedAt: release.firstPublishedAt ?? release.publishedAt }) }
  }
  let kept = lists.get(published)
  if (kept?.site !== site) lists.set(published, kept = { site, entries: new Map() })
  const entries = (name: string): Entry[] => { const known = kept!.entries.get(name) ?? find(name); kept!.entries.set(name, known); return [...known] }
  const find = (name: string): Entry[] => Object.keys(published)
    .filter((id) => id.startsWith(`${name}/`))
    .map((id) => placeById(site, id, published))
    .filter((one) => one !== undefined)
    .map((one) => ({ ...info(one), content: own(forPage(one.fields, tidy(one.fields, published[one.id]!.content, one.start, true))) }))
    .sort((a, b) => b.firstPublishedAt!.localeCompare(a.firstPublishedAt!))

  const content = tidy(place.fields, given, place.start, true)
  const page = createElement(place.component, { content: own(change(forPage(place.fields, content))), ...(place.slug && { entry: info(place) }) })
  const html = '<!doctype html>' + renderToStaticMarkup(createElement(VisitContext.Provider, { value: { path: place.path, query, state, addresses: site.pluginAddresses } }, createElement(PublishedEntries.Provider, { value: entries }, createElement(site.layout, { title: place.title(content), path: place.path, children: page }))))
  return origin === undefined ? html : withHead(html, site, place, content, origin, published)
}
