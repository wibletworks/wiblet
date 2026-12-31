// What a website's code imports: fields, pages, collections and the site itself.
import { createContext, createElement, useContext, type ComponentType, type ReactNode } from 'react'
import { API_KEY, checkApi, type ApiAccess } from './api-rules.ts'
import { checkPlugins, wordsId, type Plugin, type PluginDescription, type SettingDescription, type Settings, type Target } from './plugins.ts'

export type { ApiAccess } from './api-rules.ts'
export * from './plugins.ts'
export { RichText, type RichParts } from './rich-text.ts'
export type { Database, TableChange } from './tables.ts'

import { everyField, fit, isDay, isMediaId, isStartPicture, mediaSource, type MediaChoice } from './content.ts'
import { ORDER, UNDER } from './nest.ts'
import { ADDRESS, isAbout, isPart, isSetting, partId, SITE, TITLE } from './settings.ts'
import type { Block } from './rich.ts'

interface Common {
  label: string
  /** One line under the label, for the person filling it in. */
  help?: string
  /** Fields have to be filled in before publishing unless this is true. */
  optional?: boolean
  /** What someone is asked before they switch it on, for a toggle that does something they may not expect. */
  sure?: string
  /** Only a setting has this: what it says until someone changes it in the admin. Wiblet fills it in, from the page's start. */
  start?: unknown
}
export interface TextField extends Common { kind: 'text'; max?: number }
export interface LongTextField extends Common { kind: 'longText'; max?: number }
/** Headings, lists, links, pictures and the like. The website's code decides how each one looks. */
export interface RichTextField extends Common { kind: 'richText' }
export interface LinkField extends Common { kind: 'link' }
/** Points at one entry of a collection. The page gets its id, for useEntry. */
export interface EntryField extends Common { kind: 'entry'; readonly collection: string }
/** One picture from the media library, with a description of it. */
export interface MediaField extends Common {
  kind: 'media'
  /** It adds nothing to the words around it, so nobody has to describe it. */
  decorative?: boolean
}
/** On or off. */
export interface ToggleField extends Common { kind: 'toggle' }
/** A day, without a time. */
export interface DateField extends Common { kind: 'date' }
export interface NumberField extends Common { kind: 'number'; min?: number; max?: number; /** No halves. */ whole?: boolean }
/** One of a few things that the code knows about. */
export interface ChoiceField<Names extends string = string, Optional extends boolean = boolean> extends Common {
  kind: 'choice'
  /** What the page's code gets, and what people read for it. */
  options: { readonly [Name in Names]: string }
  /** What each one looks like, if they're colours, as CSS writes it. */
  colours?: { readonly [Name in Names]: string }
  optional?: Optional
}
export type SimpleField = TextField | LongTextField | RichTextField | LinkField | EntryField | MediaField | ToggleField | DateField | NumberField | ChoiceField
export interface ListField<F extends Record<string, SimpleField> = Record<string, SimpleField>> extends Common {
  kind: 'list'
  /** What one of them is called, such as "guide". */
  item: string
  max?: number
  fields: F
}
/** What there is to know about a kind of section without its React. */
export interface SectionKind<F extends Fields = Fields> { title: string; /** One line for whoever is choosing one. */ help?: string; fields: F; start: Content }
/** A part of a page, built once in React and used wherever someone wants it. */
export interface Section<F extends Fields = Fields> extends SectionKind<F> { component: ComponentType<{ content: any }> }
/** Sections of a page, of any of these kinds and in any order. */
export interface SectionsField<Kinds extends Record<string, SectionKind> = Record<string, SectionKind>> extends Common { kind: 'sections'; max?: number; of: Kinds }
export type Field = SimpleField | ListField | SectionsField
export type Fields = Record<string, Field>

export interface Link { label: string; href: string }
/** What a page gets for a picture. It's what an <img> takes, so <img {...content.photo} /> works. */
export interface Media { src: string; srcSet?: string; alt: string; width?: number; height?: number }
/** What a page gets for rich text. Give it to RichText, or go through its blocks, such as for a list of its headings. */
export interface RichContent { readonly blocks: Block<Media>[]; /** The words alone. */ readonly text: string }
export type RichBlock = Block<Media>
/** One section, as the page's code gets it. <Sections> draws them all, or the code goes through them itself. */
export type SectionOf<Kinds extends Record<string, SectionKind>> = { [K in keyof Kinds]: { section: K; content: ContentOf<Kinds[K]['fields']>; component: ComponentType<{ content: any }> } }[keyof Kinds]
type ValueOf<F> = F extends SectionsField<infer S> ? SectionOf<S>[] : F extends ListField<infer I> ? ContentOf<I>[] : F extends RichTextField ? RichContent : F extends LinkField ? Link : F extends MediaField ? Media | undefined : F extends ToggleField ? boolean
  : F extends DateField ? string | undefined : F extends NumberField ? number | undefined : F extends ChoiceField<infer Names, infer Optional> ? Names | (true extends Optional ? undefined : never) : string
export type ContentOf<F> = { [K in keyof F]: ValueOf<F[K]> }
/** A picture file in the website's code, for a slot to start with: what importing the file gives, or its address in the public folder. */
export interface StartPicture { src: string; alt: string; width?: number; height?: number }
type StartValue<F> = F extends SectionsField<infer S> ? { [K in keyof S]: { section: K } & Partial<StartOf<S[K]['fields']>> }[keyof S][] : F extends ListField<infer I> ? StartOf<I>[] : F extends RichTextField ? string : F extends MediaField ? StartPicture : F extends DateField ? `${number}-${number}-${number}` : NonNullable<ValueOf<F>>
/** Fields that can start with nothing. */
type CanWait = MediaField | DateField | NumberField | ChoiceField
export type StartOf<F> = { [K in keyof F as F[K] extends CanWait ? never : K]: StartValue<F[K]> } & { [K in keyof F as F[K] extends CanWait ? K : never]?: StartValue<F[K]> }
export type Content = Record<string, unknown>

/** Every picture from the library that the website's code uses. The admin sends these to the website. */
const inCode = new Set<string>()
export const mediaInCode = () => [...inCode]
/** Pictures from Wiblet's media library, by a name of your own. Each one is what an <img> takes, and what a media field can start with. `wiblet media` writes these for you, in src/media.ts. */
export function defineMedia<const Names extends Record<string, MediaChoice>>(pictures: Names): { readonly [Name in keyof Names]: Media } {
  return Object.fromEntries(Object.entries(pictures).map(([name, { id, alt }]) => {
    if (!isMediaId(id)) throw new Error(`The picture “${name}” has an id that isn’t from the media library: ${id}`)
    inCode.add(id)
    return [name, mediaSource(id, alt)]
  })) as { [Name in keyof Names]: Media }
}

type ChoiceOptions<Options> = Omit<Common, 'optional'> & { options: Options }
const choice = (options: ChoiceOptions<Record<string, string>> & { optional?: boolean }): ChoiceField => ({ kind: 'choice', ...options })
interface Colour { label: string; value: string }
type ColourOptions<Colours> = Omit<Common, 'optional'> & { from: Colours }
const colour = ({ from, ...options }: ColourOptions<Record<string, Colour>> & { optional?: boolean }): ChoiceField => {
  const each = (what: keyof Colour) => Object.fromEntries(Object.entries(from).map(([name, one]) => [name, one[what]]))
  return { kind: 'choice', ...options, options: each('label'), colours: each('value') }
}
export const field = {
  /** One line of text. */
  text: (options: Common & { max?: number }): TextField => ({ kind: 'text', ...options }),
  /** Several lines of text. The page gets it as typed, line breaks included. */
  longText: (options: Common & { max?: number }): LongTextField => ({ kind: 'longText', ...options }),
  /** Words with headings, lists, links and pictures. It's written as Markdown in code, and the page draws it with <RichText>. */
  richText: (options: Common): RichTextField => ({ kind: 'richText', ...options }),
  /** The words of a link and where it goes. */
  link: (options: Common): LinkField => ({ kind: 'link', ...options }),
  /** One entry of a collection, picked by its title. */
  entry: ({ from, ...options }: Common & { from: Collection<any> }): EntryField => ({ kind: 'entry', ...options, get collection() { return from.id } }),
  /** One picture, chosen from the media library. The page gets undefined until there is one. */
  media: (options: Common & { decorative?: boolean }): MediaField => ({ kind: 'media', ...options }),
  /** A box to tick. The page gets true or false. */
  toggle: (options: Common): ToggleField => ({ kind: 'toggle', ...options }),
  /** A day, picked from a calendar. The page gets it as "2026-12-30", or undefined until there is one. showDate writes it out. */
  date: (options: Common): DateField => ({ kind: 'date', ...options }),
  /** A number. The page gets undefined until there is one. */
  number: (options: Common & { min?: number; max?: number; whole?: boolean }): NumberField => ({ kind: 'number', ...options }),
  /** One of a few options, such as { left: 'On the left', right: 'On the right' }. The page gets its name, "left". It starts on the first one, unless it's optional. */
  choice: choice as {
    <const Options extends Readonly<Record<string, string>>>(options: ChoiceOptions<Options> & { optional: true }): ChoiceField<keyof Options & string, true>
    <const Options extends Readonly<Record<string, string>>>(options: ChoiceOptions<Options> & { optional?: false }): ChoiceField<keyof Options & string, false>
  },
  /** One of the website's own colours, such as { ink: { label: 'Ink', value: '#1c1c1f' } }. The page gets its name, "ink", so the stylesheet decides what it means. */
  colour: colour as {
    <const Colours extends Readonly<Record<string, Colour>>>(options: ColourOptions<Colours> & { optional: true }): ChoiceField<keyof Colours & string, true>
    <const Colours extends Readonly<Record<string, Colour>>>(options: ColourOptions<Colours> & { optional?: false }): ChoiceField<keyof Colours & string, false>
  },
  /** A list whose items all have the same fields. */
  list: <F extends Record<string, SimpleField>>(options: Common & { item: string; max?: number; fields: F }): ListField<F> => ({ kind: 'list', ...options }),
  /** Sections that people and agents add, fill in and put in order, from the kinds that the code has: field.sections({ label: 'Sections', of: { hero, quote } }). Draw them with <Sections of={content.sections} />. */
  sections: <const Kinds extends Record<string, Section<any>>>(options: Common & { max?: number; of: Kinds }): SectionsField<Kinds> => ({ kind: 'sections', ...options }),
}

/** One kind of section. Give it to field.sections of each page that may have it. */
export function defineSection<const F extends Fields>(section: {
  title: string
  /** One line for whoever is choosing one. */
  help?: string
  fields: F
  /** What a new one says. */
  start?: Partial<StartOf<F>>
  component: ComponentType<{ content: ContentOf<F> }>
}): Section<F> {
  for (const [name, { kind }] of Object.entries(section.fields)) {
    if (name === 'section' || name.startsWith('seo_')) throw new Error(`The section “${section.title}” has a field called “${name}”, which needs another name`)
    if (kind === 'sections') throw new Error(`The section “${section.title}” can’t have sections of its own. Give it a list, or make them sections of the page`)
  }
  if (hasPicture(section.start)) throw new Error(`The section “${section.title}” can’t start with a picture. Whoever adds one chooses it`)
  return { start: {}, ...section }
}
const hasPicture = (value: unknown): boolean => isStartPicture(value) || typeof value === 'object' && value !== null && Object.values(value).some(hasPicture)

/** Draws a page's sections, one after the other. */
export const Sections = ({ of }: { of: readonly { content: unknown; component: ComponentType<{ content: any }> }[] }): ReactNode => of.map(({ component, content }, index) => createElement(component, { key: index, content }))

/** Writes out a day from a date field, such as "30 December 2026". It's the same day wherever the server is. Without one it's empty. */
export function showDate(day: string | undefined, language = 'en', how: Intl.DateTimeFormatOptions = { dateStyle: 'long' }) {
  // Only the day itself is changed. In a preview it comes with marks around it, which say which field it's from.
  return (day ?? '').replace(/\d{4}-\d\d-\d\d/, (one) => (isDay(one) ? new Intl.DateTimeFormat(language, { ...how, timeZone: 'UTC' }).format(new Date(one)) : one))
}

/** What search engines and share previews get while nobody has written anything for them in the admin. */
export interface SeoDefaults {
  /** The whole title, in place of the one that the layout makes. */
  title?: string
  description?: string
  /** The address of a picture file, such as /share.png. */
  picture?: string
  /** Keeps the page out of search engines and the sitemap. */
  hidden?: boolean
  /** What this is, in schema.org's words, such as { '@type': 'Event', startDate }. A post is an Article without it. False says nothing. */
  structured?: Record<string, unknown> | false
}

export interface Page {
  title: string
  path: string
  fields: Fields
  options?: Fields
  start: Content
  source?: string
  seo?: SeoDefaults | ((content: any) => SeoDefaults)
  component: ComponentType<{ content: any; options: any }>
}

interface WrittenInCode<O extends Fields> {
  title: string
  path: string
  /** The file its words are in, from the top of the repository. The admin and agents are told to change it there. */
  source?: string
  /** What people can choose about the page in the admin, such as a switch or a colour. Each works as its start says until someone changes it, so nobody has to publish the page first. */
  options?: O
  start?: OptionStart<O>
  seo?: SeoDefaults
  component: ComponentType<{ options: ContentOf<O> }>
}
/** What options start with. One that's left out is off, empty, or the first of its choices. */
type OptionStart<O> = Partial<StartOf<O>>
interface Editable<F extends Fields, O extends Fields> {
  title: string
  path: string
  fields: F
  /** What people can choose about the page beside its words, such as a switch or a colour. They're with the page's settings in the admin. */
  options?: O
  /** What the draft says before anyone edits it. Visitors see nothing until the page is published. */
  start: StartOf<F> & OptionStart<O>
  /** Only if the page’s own words and first picture aren’t the right ones. */
  seo?: SeoDefaults | ((content: ContentOf<F>) => SeoDefaults)
  component: ComponentType<{ content: ContentOf<F>; options: ContentOf<O> }>
}

/** A page made in React. Give it fields and people can edit its content in the admin. Its name, its address and what search engines get are settings there either way. */
export function definePage<const F extends Fields, const O extends Fields = {}>(page: Editable<F, O>): Page
export function definePage<const O extends Fields = {}>(page: WrittenInCode<O>): Page
// Again, because TypeScript explains a mistake by the last one, and it's nearly always in a page with fields.
export function definePage<const F extends Fields, const O extends Fields = {}>(page: Editable<F, O>): Page
export function definePage(page: WrittenInCode<any> | Editable<Fields, any>): Page {
  return { fields: {}, start: {}, ...page } as Page
}

export interface EntryInfo {
  id: string
  /** The last part of its address. */
  slug: string
  path: string
  /** When what visitors see was published. A preview of a new entry has neither time. */
  publishedAt?: string
  firstPublishedAt?: string
  /** In a nested collection, the id of the entry that this one is under. */
  parent?: string
  /** In a nested collection, how many entries this one is under. */
  depth?: number
}
export interface Entry<C = Content, O = Content> extends EntryInfo { content: C; /** What people chose about it, for a collection with options. */ options: O }

/** What useEntries gives for each entry of a collection, for a component that takes one or a list: EntryOf<typeof posts>[]. */
export type EntryOf<From extends Collection<any>> = Entry<ContentOf<From['fields']>, ContentOf<NonNullable<From['options']>>>

/** Entries can be under each other. With true, an entry's address starts with the one that it's under: /services/lighting/moving-heads. With 'flat' they all stay side by side, /services/moving-heads, so an address never changes when an entry is moved. */
export type Nesting = true | 'flat'

/** A template in code, for content that people add to: posts, projects, people. */
export interface Collection<F extends Fields = Fields, O extends Fields = Fields> {
  /** Its name in the site's collections. defineSite fills it in. */
  id: string
  title: string
  item: string
  path: string
  titledBy: string
  nested?: Nesting
  fields: F
  options?: O
  start: Content
  seo?: SeoDefaults | ((content: any) => SeoDefaults)
  component: ComponentType<{ content: any; options: any; entry: EntryInfo }>
}
type TextNames<F> = { [K in keyof F]: F[K] extends TextField ? K : never }[keyof F] & string

/** Give it fields and one template. People and agents make the entries, without touching the code. */
export function defineCollection<const F extends Fields, const O extends Fields = {}>(collection: {
  title: string
  /** What one of them is called, such as "post". */
  item: string
  /** Where they live. An entry's address is this, then its own last part: /blog/first-post. */
  path: string
  fields: F
  /** The text field that names an entry in the admin and in the browser's tab. */
  titledBy: TextNames<F>
  /** Lets people and agents put entries under each other, and in the order they like, such as the sections and pages of a guide. True puts each one's address under its parent's, and 'flat' keeps them side by side. */
  nested?: Nesting
  /** What people can choose about an entry beside its words, such as a switch or a colour. Each works as its start says until someone changes it. */
  options?: O
  /** What each new entry starts with. */
  start?: Partial<StartOf<F>> & OptionStart<O>
  /** Only if an entry’s own words and first picture aren’t the right ones. */
  seo?: SeoDefaults | ((content: ContentOf<F>) => SeoDefaults)
  component: ComponentType<{ content: ContentOf<F>; options: ContentOf<O>; entry: EntryInfo }>
}): Collection<F, O> {
  return { id: '', start: {}, ...collection }
}

/** How a page finds published entries. The website sets this from its own copy. */
export const PublishedEntries = createContext<(collection: string) => Entry[]>(() => [])

/** The published entries of a collection, newest first. In a nested one they're in reading order: each entry, then everything under it. */
export const useEntries = <F extends Fields, O extends Fields = {}>(collection: Collection<F, O>) => useContext(PublishedEntries)(collection.id) as Entry<ContentOf<F>, ContentOf<O>>[]
/** One published entry, by the id that field.entry gives. It's undefined when none is chosen, or the chosen one isn't published. */
export const useEntry = <F extends Fields, O extends Fields = {}>(collection: Collection<F, O>, id: string) => useEntries(collection).find((entry) => entry.id === id)

/** An entry of a nested collection, with the ones under it. */
export type Branch<C = Content, O = Content> = Entry<C, O> & { children: Branch<C, O>[] }
/** The published entries of a nested collection as a tree, in the order that people gave them. Use it for a menu. */
export function useTree<F extends Fields, O extends Fields = {}>(collection: Collection<F, O>): Branch<ContentOf<F>, ContentOf<O>>[] {
  const top: Branch<ContentOf<F>, ContentOf<O>>[] = []
  const known = new Map<string, Branch<ContentOf<F>, ContentOf<O>>>()
  // One comes after the one it's under.
  for (const entry of useEntries(collection)) { const one = { ...entry, children: [] }; known.set(one.id, one); (known.get(one.parent ?? '')?.children ?? top).push(one) }
  return top
}
/** The entries that one of a nested collection is under, from the top down, such as for a trail of links above its title. */
export function useParents<F extends Fields, O extends Fields = {}>(collection: Collection<F, O>, { parent }: Pick<EntryInfo, 'parent'>): Entry<ContentOf<F>, ContentOf<O>>[] {
  const known = new Map(useEntries(collection).map((one) => [one.id, one]))
  const all: Entry<ContentOf<F>, ContentOf<O>>[] = []
  for (let one = known.get(parent ?? ''); one; one = known.get(one.parent ?? '')) all.unshift(one)
  return all
}

/** Where each page is now, by the page as the code has it. The website sets this. */
export const PageAddresses = createContext<(page: Page | Collection<any, any>) => string>(({ path }) => path)
/** Where a page or a collection is, for a link to it: <a href={useAddress(contact)}>. People can change an address in the admin, and this goes along. Its path in the code is only what it started with. */
export const useAddress = (page: Page | Collection<any, any>) => useContext(PageAddresses)(page)

/** Words, links and pictures that aren't on one page, such as the menu, the footer and what a missing page says. */
export interface Shared<F extends Fields = Fields> { fields: F; start: Content }
/** What people can change about the parts that every page has. Put it in defineSite as shared, and read it with useShared in the layout or any component. */
export const defineShared = <const F extends Fields>(shared: { fields: F; /** What each one says until someone changes it in the admin. */ start: StartOf<F> }): Shared<F> => shared
/** The website sets this. */
export const SharedWords = createContext<((shared: Shared<any>) => Content) | undefined>(undefined)
/** What people wrote for the parts that every page has: const { menu, footer } = useShared(shared). */
export function useShared<F extends Fields>(shared: Shared<F>): ContentOf<F> {
  const read = useContext(SharedWords)
  if (!read) throw new Error('useShared only works while Wiblet draws a page')
  return read(shared) as ContentOf<F>
}

export interface LayoutProps { title: string; path: string; /** What people call the website now. */ site: { name: string }; children: ReactNode }
/** What's set about the whole website or a collection, as the admin gets it. */
export interface Part { title: string; path: string; fields: Fields; start: Content; /** It's a part of a plugin, such as a form. */ plugin?: { name: string; words: string; what: string; called?: string; page?: Target } }
export interface Site {
  /** What it starts as. People can change it in the admin, and the layout gets what it is now as site.name. */
  name: string
  /** The words, links and pictures that every page has, from defineShared. */
  shared?: Shared<any>
  /** How each page's title in the browser and in search results is made, such as '{page} | {site}'. The home page has only the website's name. Left out, that's up to the layout, until someone sets it in the admin. */
  titles?: string
  /** What's set about the website and each collection. defineSite fills it in. */
  parts?: Record<string, Part>
  /** Where visitors open it, such as https://www.example.com, for search engines. WIBLET_SITE_ADDRESS says so too, and wins. */
  address?: string
  /** Other sites that may show this one inside a frame. By default none can, which stops click-through tricks. Give full origins, such as ['https://partner.example']. */
  embed?: readonly string[]
  /** The picture for share previews of pages that have none, such as /share.png. */
  picture?: string
  /** Who the website is for, in schema.org's words, such as { '@type': 'LocalBusiness', telephone }. Its name and address are there already. */
  structured?: Record<string, unknown>
  /** The whole document around each page, from <html> down. */
  layout: ComponentType<LayoutProps>
  /** Each page under its id. The id ties a page to its content, so keep it when you rename or move the page. */
  pages: Record<string, Page>
  /** Each collection under its id, which ties it to its entries. */
  collections?: Record<string, Collection<any>>
  notFound?: ComponentType
  /** Code that adds something to the website, such as forms(). It runs with the website, so only add what you trust. */
  plugins?: Plugin[]
  /** Addresses of the website's own for what plugins show visitors, such as { '/basket': 'shop/basket' }: the plugin's name and its route. The one under /_plugins/ keeps working. */
  pluginAddresses?: Record<string, string>
  /** What other programs can ask this website for, at /api: 'pages', a collection's name, or a plugin's tool such as 'posthog/page_visits'. 'anyone' can, or only whoever sends the website's key, WEBSITE_API_KEY. What isn't here isn't in the API. */
  api?: Record<string, ApiAccess>
  /** What the website's own code reads from process.env, such as a shop's key, so the admin can ask an owner for it. */
  settings?: Settings
}

/** The fields that Wiblet gives every page and entry. They work empty. */
const SEO: Fields = {
  seo_title: field.text({ label: 'Title in search results', help: 'Left empty, it’s the page’s own title.', optional: true, max: 60 }),
  seo_description: field.longText({ label: 'Description in search results', help: 'One or two sentences on what’s here. Left empty, it’s the first words of the page.', optional: true, max: 160 }),
  seo_picture: field.media({ label: 'Picture for sharing', help: 'Shows when someone shares the page. Left empty, it’s the page’s first picture.', optional: true }),
  seo_hidden: field.toggle({ label: 'Keep this out of search engines', help: 'Anyone with the address can still open it.', optional: true }),
}

/** What people can change about any page: what it's called and where it is. The home page stays where it is. */
const about = ({ title, path }: Page): Fields => ({
  [TITLE]: { ...field.text({ label: 'Page name', help: 'What the browser’s tab, search engines and this admin call it.', max: 80 }), start: title },
  ...(path !== '/' && { [ADDRESS]: { ...field.text({ label: 'Address', help: 'Such as /about. Once it’s published, the old address leads to the new one.' }), start: path } }),
})

/** The fields that say where an entry of a nested collection is. People don't fill these in. They move the entry. */
const nest = (from: Collection<any>): Fields => ({
  [UNDER]: field.entry({ label: 'What it’s under', from, optional: true }),
  [ORDER]: field.number({ label: 'Place in the list', optional: true }),
})

/** What people can change about the whole website. */
const aboutSite = ({ name, titles = '', picture, shared }: Site): Fields => {
  for (const [one, { kind }] of Object.entries<Field>(shared?.fields ?? {})) {
    if (one.startsWith('site_')) throw new Error(`“${one}” in shared needs another name, because Wiblet’s own start with site_`)
    if (/^(seo|nest|page)_/.test(one)) throw new Error(`“${one}” in shared needs another name, because Wiblet’s own fields start with seo_, nest_ and page_`)
    if (kind === 'sections') throw new Error(`“${one}” in shared can’t be sections. Make it a list, or put it on a page`)
  }
  const with_ = (field: Field, start?: unknown): Field => ({ ...field, start: fit(field, start) })
  return {
    site_name: with_(field.text({ label: 'Website’s name', help: 'For search engines, share previews and this admin.', max: 80 }), name),
    site_icon: with_(field.media({ label: 'Icon', help: 'The small square in the browser’s tab. Left empty, it’s the one in the website’s code.', optional: true, decorative: true })),
    ...Object.fromEntries(Object.entries(shared?.fields ?? {} as Fields).map(([one, field]) => [one, with_(field as Field, shared!.start[one])])),
    site_titles: with_(field.text({ label: 'Title of each page', help: 'Such as {page} | {site}, with the page’s name and the website’s. The home page only has the website’s. Left empty, the website’s code decides.', optional: true }), titles),
    site_picture: with_(field.media({ label: 'Picture for sharing', help: 'For pages that have no picture of their own.', optional: true, decorative: true }), picture?.startsWith('/') ? { src: picture, alt: '' } : undefined),
    site_phone: with_(field.text({ label: 'Phone number for search engines', help: 'They can show it beside the website’s name. Write it as people dial it from abroad, such as +61 2 5550 1234.', optional: true })),
    site_email: with_(field.text({ label: 'Email address for search engines', optional: true })),
    site_profiles: with_(field.list({ label: 'Your pages elsewhere', help: 'Such as on Instagram or LinkedIn. Search engines read these to know it’s the same people. Visitors don’t see them.', item: 'page', optional: true, fields: { address: field.text({ label: 'Address' }) } })),
    site_hidden: with_(field.toggle({ label: 'Keep the whole website out of search engines', help: 'Asks Google and the others to leave out every page. Anyone with an address can still open it.', sure: 'Every page of this website goes out of Google and other search engines, within days or weeks of publishing this. Coming back takes as long. Do you want that?', optional: true })),
  }
}
/** What people can change about a collection. Its entries go along, unless someone chose something else for one of them. */
const aboutCollection = ({ title, item, path, fields, options = {} }: Collection<any, any>): Fields => ({
  [TITLE]: { ...field.text({ label: 'Collection’s name', help: 'What this admin calls it.', max: 80 }), start: title },
  [ADDRESS]: { ...field.text({ label: 'Address', help: `Each ${item} is under it, such as ${path}/first. Once it’s published, all of them move and their old addresses lead to the new ones.` }), start: path },
  ...Object.fromEntries(Object.keys(options).map((name) => [name, fields[name] as Field])),
  seo_picture: { ...SEO.seo_picture!, help: `For each ${item} that has no picture of its own.`, decorative: true, start: { id: '', alt: '' } } as Field,
  seo_hidden: { ...(fields.seo_hidden as Field), label: `Keep each ${item} out of search engines`, help: `Unless its own page says otherwise. Anyone with the address can still open it.` },
})
const partFrom = (title: string, path: string, fields: Fields): Part => ({ title, path, fields, start: Object.fromEntries(Object.entries(fields).map(([name, one]) => [name, one.start])) })

export function defineSite(site: Site): Site {
  for (const one of [...Object.values(site.pages), ...Object.values(site.collections ?? {})]) {
    // The same page may be in two sites, so what an earlier one added goes first.
    const own = Object.fromEntries(Object.entries(one.fields as Fields).filter(([name, field]) => !Object.hasOwn(SEO, name) && name !== UNDER && name !== ORDER && !isSetting(field)))
    const options = one.options ?? {}
    for (const name of [...Object.keys(own), ...Object.keys(options)]) {
      if (/^(seo|nest)_/.test(name)) throw new Error(`The field “${name}” needs another name, because Wiblet’s own fields start with seo_ and nest_`)
      if (isAbout(name)) throw new Error(`The field “${name}” needs another name, because Wiblet has one called that`)
    }
    for (const [name, { kind }] of Object.entries(options)) {
      if (Object.hasOwn(own, name)) throw new Error(`“${one.title}” has a field and an option that are both called “${name}”. Give one of them another name`)
      if (kind === 'sections') throw new Error(`The option “${name}” of “${one.title}” can’t be sections. Make it one of the fields`)
    }
    const hidden = typeof one.seo === 'object' && !!one.seo.hidden
    one.fields = {
      ...own, ...Object.fromEntries(Object.entries(options).map(([name, field]) => [name, { ...field, start: fit(field, one.start[name]) }])),
      ...(!('item' in one) && about(one)), ...SEO, seo_hidden: { ...SEO.seo_hidden!, start: hidden }, ...('nested' in one && one.nested && nest(one)),
    }
    one.start = { ...one.start, ...Object.fromEntries(Object.entries(one.fields as Fields).flatMap(([name, field]) => (isSetting(field) ? [[name, field.start]] : []))) }
  }
  const paths = new Set<string>()
  const parts = Object.entries<{ path: string; fields: Fields }>({ ...site.pages, ...site.collections })
  if (parts.length < Object.keys(site.pages).length + Object.keys(site.collections ?? {}).length) throw new Error('A page and a collection can’t have the same id')
  for (const [id, collection] of Object.entries(site.collections ?? {})) collection.id = id
  site.parts = { [SITE]: partFrom('The website', '/', aboutSite(site)), ...Object.fromEntries(Object.entries(site.collections ?? {}).map(([id, one]) => [partId(id), partFrom(one.title, one.path, aboutCollection(one))])) }
  for (const [id, { path, fields }] of parts) {
    const what = site.collections?.[id] ? 'collection' : 'page'
    if (id.includes('/')) throw new Error(`The id of ${what} "${id}" can’t have a / in it`)
    if (isPart(id)) throw new Error(`The id of ${what} "${id}" can’t start with _`)
    if (!path.startsWith('/')) throw new Error(`The path of ${what} "${id}" has to start with /`)
    if (/^\/_(wiblet|plugins)/.test(path)) throw new Error(`The path of ${what} "${id}" can’t be under /_wiblet or /_plugins, which Wiblet needs`)
    if (what === 'collection' && path.endsWith('/')) throw new Error(`The path of collection "${id}" can’t end with /`)
    const own = `${what} ${path}`
    if (paths.has(own)) throw new Error(`Two ${what}s use the path ${path}`)
    paths.add(own)
    for (const [name, field] of everyField(fields)) {
      if (field.kind === 'sections' && !Object.keys(field.of).length) throw new Error(`The field "${name}" of ${what} "${id}" needs at least one kind of section`)
      if (field.kind === 'choice' && (!Object.keys(field.options).length || Object.hasOwn(field.options, ''))) throw new Error(`The field "${name}" of ${what} "${id}" needs options to choose from, and each needs a name`)
      if (field.kind === 'entry' && !Object.hasOwn(site.collections ?? {}, field.collection)) throw new Error(`The field "${name}" of ${what} "${id}" picks from a collection that isn’t in the site’s collections`)
    }
  }
  for (const [name, field] of everyField(site.parts[SITE]!.fields)) {
    if (field.kind === 'choice' && (!Object.keys(field.options).length || Object.hasOwn(field.options, ''))) throw new Error(`“${name}” in shared needs options to choose from, and each needs a name`)
    if (field.kind === 'entry' && !Object.hasOwn(site.collections ?? {}, field.collection)) throw new Error(`“${name}” in shared picks from a collection that isn’t in the site’s collections`)
  }
  const collections = Object.values(site.collections ?? {})
  for (const outer of collections) for (const inner of collections) if (outer.nested === true && inner.path.startsWith(`${outer.path}/`)) throw new Error(`The path of collection "${inner.id}" can’t be inside ${outer.path}, because collection "${outer.id}" is nested and may have an entry there`)
  checkPlugins(site)
  for (const { name, words = {} } of site.plugins ?? []) for (const [one, { what, title, called, fields, start, page }] of Object.entries(words)) {
    const own = Object.fromEntries(Object.entries<Field>(fields).map(([field, about]) => [field, { ...about, start: fit(about, start[field]) }]))
    site.parts[wordsId(name, one)] = { ...partFrom(title, '/', own), plugin: { name, words: one, what, ...(called && { called }), ...(page && { page }) } }
  }
  checkApi(site)
  // It's only for what needs a key. What anyone may ask for needs none.
  if (Object.values(site.api ?? {}).includes('key')) site.settings = { ...site.settings, [API_KEY]: { title: 'Website API key', label: 'a long key that you make up, for programs that use this website’s API', find: 'Make one up, of 24 letters or more, and give the same one to the program.', optional: true } }
  for (const path of Object.keys(site.pluginAddresses ?? {})) {
    const page = Object.keys(site.pages).find((id) => site.pages[id]!.path === path)
    if (page) throw new Error(`The address ${path} in pluginAddresses is where page "${page}" is. Change one of them`)
    // People add entries later, and one of them would never be seen.
    const collection = collections.find((one) => (one.nested === true ? path.startsWith(`${one.path}/`) : path.slice(0, path.lastIndexOf('/')) === one.path))
    if (collection) throw new Error(`The address ${path} in pluginAddresses is where collection "${collection.id}" puts its entries. Choose one outside ${collection.path}/`)
  }
  return site
}

/** The part of a site that the admin needs: everything but the React. */
export interface PageDescription { id: string; title: string; path: string; fields: Fields; start: Content; source?: string }
export interface CollectionDescription extends PageDescription { item: string; titledBy: string; nested?: Nesting }
/**
 * The version of what the admin and a website say to each other. It only goes up when an older website couldn't understand a newer admin.
 * A live website keeps the version it was built with, so the admin checks this first and leaves the website alone if they don't match.
 */
export const BRIDGE_VERSION = 1
export interface SiteDescription { name: string; pages: PageDescription[]; collections: CollectionDescription[]; /** The pictures from the library that its code uses. */ media?: string[]; plugins?: PluginDescription[]; /** What its own code needs set. */ settings?: SettingDescription[]; /** What's set about the whole website, as _site, and about each collection, as _ and its id. */ parts?: PageDescription[] }
export interface Release { version: string; publishedAt: string; by: string; content: Content; /** The last part of an entry's address, once it isn't the one in its id. */ slug?: string }

/** Someone in the admin, and where they are: which page, and in which field's words. What they've highlighted goes from one letter to the other. */
export interface Person { page: string; name: string; /** An agent's is "Agent". */ colour?: number | string; path?: string; index?: number; from?: number }
/** What the admin tells a website that runs from its code on someone's own computer, so its pages show the work as it happens. A live website doesn't take this. */
export interface Work {
  /** What the drafts say, by page. One that's gone is null. */
  drafts?: Record<string, Content | null>
  people?: Person[]
  /** The component that someone says they're working on. */
  code?: { by: string; file: string; component?: string }
}

/** A page that failed for a visitor, as a live website remembers it. */
export interface Fault { path: string; message: string; /** The last time. */ at: string; count: number }

/** What an agent hears after saying what it's working on. */
export interface Shown {
  /** Whether a page that's open in a browser drew the outline. */
  shown: boolean
  message: string
}
/** What a website adds to its description when it runs from its code on someone's own computer. */
export interface Local {
  started: number
  /** The website's folder, so an agent can tell whether it's looking at the same copy of the code. */
  folder: string
  /** The file of each page and collection, and what its component is called there. */
  code: Record<string, { file: string; component?: string }>
}

/** The fields without the React in them. */
const described = (fields: Fields): Fields => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.kind === 'sections' ? { ...field, of: Object.fromEntries(Object.entries(field.of).map(([kind, { title, help, fields, start }]) => [kind, { title, ...(help && { help }), fields, start }])) } : field]))

export const describeSite = (site: Site): SiteDescription => ({
  name: site.name,
  pages: Object.entries(site.pages).map(([id, { title, path, fields, start, source }]) => ({ id, title, path, fields: described(fields), start, ...(source && { source }) })),
  collections: Object.values(site.collections ?? {}).map(({ id, title, item, path, titledBy, nested, fields, start }) => ({ id, title, item, path, titledBy, ...(nested && { nested }), fields: described(fields), start })),
  parts: Object.entries(site.parts ?? {}).map(([id, { title, path, fields, start, plugin }]) => ({ id, title, path, fields: described(fields), start, ...(plugin && { plugin }) })),
  ...(inCode.size && { media: mediaInCode() }),
})
