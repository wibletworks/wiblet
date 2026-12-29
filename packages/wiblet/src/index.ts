// What a website's code imports: fields, pages and the site itself.
import type { ComponentType, ReactNode } from 'react'

interface Common {
  label: string
  /** One line under the label, for the person filling it in. */
  help?: string
  /** Fields have to be filled in before publishing unless this is true. */
  optional?: boolean
}
export interface TextField extends Common { kind: 'text'; max?: number }
export interface LongTextField extends Common { kind: 'longText'; max?: number }
export interface LinkField extends Common { kind: 'link' }
export type SimpleField = TextField | LongTextField | LinkField
export interface ListField<F extends Record<string, SimpleField> = Record<string, SimpleField>> extends Common {
  kind: 'list'
  /** What one of them is called, such as "guide". */
  item: string
  max?: number
  fields: F
}
export type Field = SimpleField | ListField
export type Fields = Record<string, Field>

export interface Link { label: string; href: string }
type ValueOf<F> = F extends ListField<infer I> ? ContentOf<I>[] : F extends LinkField ? Link : string
export type ContentOf<F> = { [K in keyof F]: ValueOf<F[K]> }
export type Content = Record<string, unknown>

export const field = {
  /** One line of text. */
  text: (options: Common & { max?: number }): TextField => ({ kind: 'text', ...options }),
  /** Several lines of text. The page gets it as typed, line breaks included. */
  longText: (options: Common & { max?: number }): LongTextField => ({ kind: 'longText', ...options }),
  /** The words of a link and where it goes. */
  link: (options: Common): LinkField => ({ kind: 'link', ...options }),
  /** A list whose items all have the same fields. */
  list: <F extends Record<string, SimpleField>>(options: Common & { item: string; max?: number; fields: F }): ListField<F> => ({ kind: 'list', ...options }),
}

export interface Page {
  title: string
  path: string
  fields: Fields
  start: Content
  component: ComponentType<{ content: any }>
}

interface WrittenInCode { title: string; path: string; component: ComponentType }
interface Editable<F extends Fields> {
  title: string
  path: string
  fields: F
  /** What the page says until it's first published. */
  start: ContentOf<F>
  component: ComponentType<{ content: ContentOf<F> }>
}

/** A page made in React. Give it fields and people can edit its content in the admin. */
export function definePage<const F extends Fields>(page: Editable<F>): Page
export function definePage(page: WrittenInCode): Page
export function definePage(page: WrittenInCode | Editable<Fields>): Page {
  return { fields: {}, start: {}, ...page } as Page
}

export interface LayoutProps { title: string; path: string; children: ReactNode }
export interface Site {
  name: string
  /** The whole document around each page, from <html> down. */
  layout: ComponentType<LayoutProps>
  /** Each page under its id. The id ties a page to its content, so keep it when you rename or move the page. */
  pages: Record<string, Page>
  notFound?: ComponentType
}

export function defineSite(site: Site): Site {
  const paths = new Set<string>()
  for (const [id, page] of Object.entries(site.pages)) {
    if (!page.path.startsWith('/')) throw new Error(`The path of page "${id}" has to start with /`)
    if (page.path.startsWith('/_wiblet')) throw new Error(`Page "${id}" can't use /_wiblet, which Wiblet needs`)
    if (paths.has(page.path)) throw new Error(`Two pages use the path ${page.path}`)
    paths.add(page.path)
  }
  return site
}

/** The part of a site that the admin needs: everything but the React. */
export interface PageDescription { id: string; title: string; path: string; fields: Fields; start: Content }
export interface SiteDescription { name: string; pages: PageDescription[] }
export interface Release { version: string; publishedAt: string; by: string; content: Content }

export const describeSite = (site: Site): SiteDescription => ({
  name: site.name,
  pages: Object.entries(site.pages).map(([id, { title, path, fields, start }]) => ({ id, title, path, fields, start })),
})
