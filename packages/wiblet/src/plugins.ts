// What a plugin is. It's code that the website's owner chose, and it runs with the website. The admin never runs any of it: it asks the website, and draws what comes back.
import { createContext, useContext, type ComponentType, type ReactNode } from 'react'
import type { Content, ContentOf, Field, Fields, Site, StartOf } from './index.ts'
import { isSecretName } from './secrets.ts'
import { wordsId } from './settings.ts'
import { checkTables, schemaOf, type Database, type TableChange } from './tables.ts'

/** Something that one plugin offers and others can ask for by what it does, whichever plugin that is. */
export interface Service<Offer> { id: string; /** What to call it, such as "something that sends email". */ label: string; /** Only there for TypeScript. */ offer?: Offer }
export const defineService = <Offer>(id: string, label: string): Service<Offer> => ({ id, label })

export interface Email { to: string | string[]; subject: string; text: string; replyTo?: string; /** The same one never goes twice. */ key?: string }
export const sendsEmail = defineService<{ /** Why it can't send anything yet, if it can't. */ trouble: () => string | undefined; send: (email: Email) => Promise<void> }>('email', 'something that sends email')

/** What happens on the website that plugins may want to know. A plugin can add its own by declaring them here. */
export interface PluginEvents {
  /** A visitor sent a form. It doesn't say what they wrote. */
  form_sent: { form: string; page: string }
}

/** What the admin sends along when someone opens a part of a plugin's screen. */
export type Params = Record<string, string>
/** Where a link leads. With only open, it's another part of the same page. */
export interface Target { /** What that page gets along, which is in its address too. */ open?: Params; /** One of the plugin's own pages by its name, or 'menu' for its first. */ to?: string }
export type Cell = string | Target & { text: string; /** Opens a page of the website in the editor, by its id. */ page?: string; /** Smaller, for what matters less. */ quiet?: true }
/** Leads out of the admin: to one of the website's own pages with an address like /contact, to another website, or to someone's email. */
export interface Out { label: string; /** Starts with /, https:// or mailto: */ href: string }
export interface Act { label: string; tool: string; input?: Record<string, unknown>; /** Asks first. */ sure?: string }
/** A piece of a plugin's screen. It's only data, and the admin decides how it looks. */
export type Block =
  | { kind: 'heading' | 'text'; text: string }
  /** Always first. It's the top of the page in place of the plugin's name: where it's under, its title, what can be done, and tabs. */
  | { kind: 'head'; title: string; back?: Target & { label: string }; tabs?: (Target & { label: string; current?: boolean; /** Small, after it, such as how many there are. */ note?: string })[]; acts?: Act[]; out?: Out[]; /** A button to the editor, for a page or for something in words, by its id. */ edit?: { label: string; page: string } }
  | { kind: 'notice'; title: string; text?: string; tone?: 'warning' | 'stop'; link?: Target & { label: string }; /** A button to where the website's keys are set. */ secrets?: true }
  /** For a page with nothing on it yet: what goes here, and what to do first. */
  | { kind: 'empty'; title: string; text: string; art?: 'tray' | 'magnifier'; link?: Target & { label: string }; out?: Out[]; /** What to do first, with what's done already. The first one that isn't leads. */ steps?: { title: string; text: string; done?: boolean; link?: Target & { label: string }; out?: Out }[]; /** Beside it, one of the website's pages. */ page?: ShownPage }
  | { kind: 'numbers'; items: { label: string; value: string; note?: string }[] }
  | { kind: 'links'; label: string; items: (Target & { label: string; current?: boolean })[] }
  | { kind: 'table'; columns: string[]; rows: { cells: Cell[]; acts?: Act[]; /** From 0 to 1. It's drawn behind the first cell, to compare the rows by eye. */ share?: number }[]; empty?: string }
  /** A few things that each open a page of their own, or have something to press. */
  | { kind: 'rows'; items: (Target & { title: string; note?: string; /** Small columns, oldest first. */ days?: number[]; value?: string; valueNote?: string; /** A few words from inside it. */ said?: string; at?: string; acts?: Act[] })[]; empty?: string }
  /** Things that each have a page of their own, however many there are, as the admin lists pages. It takes the rest of the screen, so put it last. With few rows it leaves out what only helps with many. */
  | { kind: 'list'; /** What one is, such as form. */ one: string; many: string; /** The first is for the title. */ columns: { label: string; /** Where there's no room for it: on anything narrow, or only on a phone. */ leaves?: 'early' | 'phone' }[]; rows: (Target & { title: string; /** Under the title on a phone, where the columns are gone. */ note?: string; /** One for each column after the first. */ cells: ListCell[]; /** The views it's in, by name. */ views?: string[] })[]; /** Shorter lists that someone can pick, such as the ones that need a look. */ views?: string[]; empty: string }
  /** What people sent: the list on the left, and the one that's open on the right. */
  | { kind: 'mailbox'; label: string; filters?: (Target & { label: string; current?: boolean; note?: string })[]; items: (Target & { title: string; text: string; at: string; /** What went wrong with it. */ warning?: string; current?: boolean })[]; empty: string; more?: Target & { label: string }; /** Where this list is, if it isn't where the current filter leads. */ list?: Target; open?: MailboxOpen }
  /** Two parts next to each other, or under each other where there's no room. */
  | { kind: 'beside'; left: Block[]; right: Block[]; /** The right one only has facts, so it's narrower. */ facts?: true }
  /** One of the website's pages as visitors see it, drawn small. It's the page's id. */
  | { kind: 'page' } & ShownPage
  | { kind: 'details'; items: { label: string; value: string; /** A button copies it, for something that goes into another website. */ copy?: true }[] }
  | { kind: 'acts'; items: Act[] }
  | { kind: 'form'; tool: string; /** Goes along with what's typed. */ input?: Record<string, unknown>; label: string; fields: { name: string; label: string; help?: string; value?: string }[] }
  /** A number for each day. A month or less is drawn as columns, and more as a line. */
  | { kind: 'chart'; label: string; points: { at: string; value: number }[] }
  /** How much there is of each, side by side. */
  | { kind: 'bars'; label: string; items: { label: string; value: number; note?: string }[]; empty?: string }

/** What an admin from before there were more kinds can draw. */
const FIRST_KINDS = new Set<Block['kind']>(['heading', 'text', 'notice', 'numbers', 'links', 'table', 'details', 'acts', 'form', 'chart', 'bars'])
/** An older admin leaves out what it doesn't know without a word, so this says so. */
export const forOlderAdmin = (blocks: Block[]): Block[] => (blocks.every(({ kind }) => FIRST_KINDS.has(kind)) ? blocks : [{ kind: 'notice', title: 'This admin is too old to show all of this', text: 'The website has a newer Wiblet than the admin. Update the admin to see it. Everything is still kept.' }, ...blocks.filter(({ kind }) => FIRST_KINDS.has(kind))])

export type ListCell = string | { text: string; quiet?: true; /** What it sorts by, if that isn't the text. */ by?: string | number } | { /** Small columns, oldest first. */ days: number[] }
export interface ShownPage { page: string; label: string; /** The id of what to show of it, if it isn't at the top. */ at?: string }
/** The admin asks again while it's open. If nobody picked one, it sends the open one's own params with kept: 'yes', so what someone is reading doesn't change when something new comes in. */
export interface MailboxOpen { /** Someone picked it. Without this it's only the first one, and a phone shows the list. */ picked?: true; at: string; from?: Cell; /** What matters most in it, larger. */ said?: string; details: { label: string; value: string }[]; out?: Out[]; acts?: Act[] }

/** Who a screen is for. Email addresses, and whatever only owners can change, are for owners. */
export interface Viewer { owner: boolean }

/** Where a plugin can show something in the admin: its own place in the menu, on top of the screen that the admin opens with, a tab under SEO, under a page's content in the editor, with { page, path }, or on its own page in Settings, for what's only set up once. */
export type ScreenPlace = 'menu' | 'start' | 'seo' | 'page' | 'settings'
export type Screen = (context: PluginContext, params: Params, who: Viewer) => Block[] | Promise<Block[]>

export interface ToolInput { type: 'text' | 'number' | 'toggle'; description: string; optional?: true; /** What it can be, if there are only a few. The admin then lets people pick one. */ options?: { value: string; title: string }[]; /** How many days it is when it's left out, for days. A dashboard needs it to know which ones came before. */ otherwise?: number }
export interface Tool {
  title: string
  description: string
  input?: Record<string, ToolInput>
  /** How far an agent has to be let in: only to look, to change drafts, or to change what's live. */
  level: 'read' | 'edit' | 'publish'
  /** Only for the website's owners, on the plugin's screen. An agent never gets it, whatever it was let in for. */
  onlyOwners?: true
  /** Anyone may see what it gives, so a website can offer it to everyone in its own API. Only for the level 'read'. */
  public?: true
  /** What it gives goes to whoever asked. A file is saved, if a person did. */
  run: (context: PluginContext, input: any, by: string) => unknown
}
/** What a dashboard can show from a plugin. An agent or a person picks it by name, and nothing that's in it is written down there. */
export interface Gives {
  /** One number, such as how many people came. */
  number: { value: number; note?: string }
  /** A number for each day, oldest first. */
  days: { points: { /** Like 2026-12-31. */ at: string; value: number }[] }
  /** A list. Bars go by the first column's words and the first number in each row. */
  rows: { columns: string[]; rows: (string | number)[][] }
}
interface About { title: string; description: string; input?: Record<string, ToolInput>; /** The most days back that it has anything from. A dashboard then says so in place of comparing with days that were never counted. */ goesBack?: number }
/** Anyone who can look at the admin sees it, and so does every agent, so it never says what a visitor wrote or who they are. */
export type Data = { [Kind in keyof Gives]: About & { gives: Kind; run: (context: PluginContext, input: any) => Gives[Kind] | Promise<Gives[Kind]> } }[keyof Gives]
export type DataDescription = About & { gives: keyof Gives }
/** What data takes to look at some days. With both of these in its input, a dashboard can change the days, and put the ones before beside them. Read them with periodOf. */
export const periodInput = (standard = 30) => ({
  days: { type: 'number', description: `How many days to count, from 1 to 365. Left out, it’s ${standard}`, optional: true, otherwise: standard },
  before: { type: 'number', description: 'Leaves out this many of the newest days, so days 30 with before 30 is the 30 days before the last 30. Left out, it’s 0', optional: true },
}) satisfies Record<string, ToolInput>
export interface Period { days: number; before: number; /** Its days in UTC, oldest first, like 2026-12-31. */ each: string[]; /** What to call it, such as “last 30 days”. */ note: string }
/** The days that someone asked for. until is the newest day there is, if that isn't today. */
export function periodOf({ days, before }: { days?: unknown; before?: unknown } = {}, { standard = 30, goesBack, until = Date.now() }: { standard?: number; goesBack?: number; until?: number } = {}): Period {
  if (days !== undefined && !(Number.isInteger(days) && Number(days) >= 1 && Number(days) <= 365)) throw new Error('days has to be a whole number from 1 to 365.')
  if (before !== undefined && !(Number.isInteger(before) && Number(before) >= 0)) throw new Error('before has to be a whole number, 0 or more.')
  const [many, skip] = [Number(days ?? standard), Number(before ?? 0)]
  if (goesBack !== undefined && (days !== undefined || skip) && many + skip > goesBack) throw new Error(`This only goes back ${goesBack} days, and ${skip ? `${many} days with before ${skip}` : 'that'} needs ${many + skip}.`)
  const last = many === 1 ? 'last day' : `last ${many} days`
  return { days: many, before: skip, each: Array.from({ length: many }, (_, index) => new Date(until - (skip + many - 1 - index) * 24 * 60 * 60_000).toISOString().slice(0, 10)), note: !skip ? last : skip === many ? (many === 1 ? 'the day before that' : `the ${many} days before that`) : `${many === 1 ? '1 day' : `${many} days`}, up to ${skip} ${skip === 1 ? 'day' : 'days'} ago` }
}
export interface FileAnswer { file: { name: string; text: string } }

/** A page or an entry that visitors can see. */
export interface PublishedContent { id: string; path: string; title: string; content: Content; publishedAt?: string }

/** What a plugin gets to work with. It never gets the website's keys, and only what it asked for of other plugins' tables and what's published. */
export interface PluginContext {
  /** Its own tables in the website's Postgres database, and the ones that it reads. */
  database: Database
  /** Everything that visitors can see, if "content" is in its reads. */
  content: () => PublishedContent[]
  /** The settings that it declared, from the website's environment. */
  settings: Record<string, string | undefined>
  /** What another plugin offers. It's undefined if none does, and one that's in needs is always there. */
  use: <Offer>(service: Service<Offer>) => Offer | undefined
  emit: <Name extends keyof PluginEvents>(name: Name, detail: PluginEvents[Name]) => void
  /** The website's name, and where visitors open it if anyone has said. */
  site: { name: string; address: string | undefined; /** The pages that visitors can open and search engines may show, or with hidden, the ones kept out of search too. */ pages: (which?: { hidden?: boolean }) => { id: string; path: string; title: string }[] }
  /** What people wrote for one of the parts that it has in words. */
  words: <F extends Fields = any>(name: string, from?: PluginWords<F>) => ContentOf<F>
  /** Whether it's the draft website, or on someone's own computer. */
  mode: 'live' | 'test' | 'local'
  /** Draws a page of the website again, with something for the plugin's components to show. */
  page: (request: Request, path: string, state: unknown, status?: number) => Promise<Response>
  /** Where visitors open one of its routes: the address that the website's code gave it, or the one under /_plugins/. */
  addressOf: (route: string) => string
  /** Does something after the visitor has their answer. */
  later: (work: () => Promise<void> | void) => void
}

/** Answers a visitor at one of a plugin's addresses. */
export type RouteAnswer = (request: Request, context: PluginContext) => Promise<Response> | Response

export interface Plugin {
  /** Small letters and dashes. It ties the plugin to its data, so keep it. */
  name: string
  /** What people call it, in the admin's menu. */
  title: string
  /** What it does, in a line. */
  about?: string
  /** What it needs set for the website, such as a key. Nothing else that's set reaches it. */
  settings?: Settings
  /** The changes that made its tables, oldest first. Each one runs once on every website, so only add new ones at the end. */
  tables?: TableChange[]
  /** What else it reads: other plugins' tables, such as "forms.answers", and "content" for what's published. */
  reads?: string[]
  /** What it can't work without. */
  needs?: Service<any>[]
  /** What it uses if it's there. */
  uses?: Service<any>[]
  offers?: { service: Service<any>; make: (context: PluginContext) => unknown }[]
  /** Its own addresses for visitors, under /_plugins/ and its name. Another website can link to one, but can't send anything to it. */
  routes?: Record<string, RouteAnswer | { /** Lets other websites send to it, such as a payment service. Then run has to check who sent it. */ fromElsewhere: true; run: RouteAnswer }>
  /** What it adds to every page: at the end of the head, and at the end of the page. */
  everyPage?: (context: PluginContext, page: { path: string; title: string }) => { head?: ReactNode; end?: ReactNode }
  on?: { [Name in keyof PluginEvents]?: (detail: PluginEvents[Name], context: PluginContext) => void | Promise<void> }
  screens?: Partial<Record<ScreenPlace, Screen>>
  /** More pages in the admin, under its place in the menu. The name is the last part of the page's address there, so keep it. */
  pages?: Record<string, { title: string; show: Screen; /** It's opened from the plugin's own screens, so the menu leaves it out. */ inside?: true }>
  tools?: Record<string, Tool>
  /** Parts whose words people change in the admin, such as a form's. The name ties each one to what people wrote, so keep it. A component reads it with useWords, and everything else with context.words. */
  words?: Record<string, PluginWords>
  /** What people and agents can put on a dashboard. */
  data?: Record<string, Data>
}
/** What visitors read of one part of a plugin. It's a draft, published, undone and kept in history like a page, and an agent reaches it the same way. */
export interface PluginWords<F extends Fields = any> {
  /** What it is, in a word or two, such as "form". */
  what: string
  title: string
  /** The field that says what people call it now, if it has one. */
  called?: string
  /** Any kind but sections and entries. */
  fields: F
  /** What each one says until someone changes it. */
  start: [F] extends [never] ? Content : string extends keyof F ? Content : StartOf<F>
  /** The addresses of the pages that it's on now, to show it there. */
  on?: () => string[]
  /** Draws it by itself, for as long as no page has it. Without both, the admin shows it with the home page. */
  alone?: ComponentType
  /** The plugin's own page about it. */
  page?: Target
}
export { wordsId }
/** Types a part's fields and what they start as together. Give the same thing to useWords or context.words, and TypeScript knows what comes back. */
export const defineWords = <const F extends Fields>(words: PluginWords<F>): PluginWords<F> => words
/** Types a service and what a plugin offers for it together. */
export const offer = <Offer>(service: Service<Offer>, make: (context: PluginContext) => Offer) => ({ service, make })
export const definePlugin = (plugin: Plugin): Plugin => plugin

/** What has to be set for the website to work, by name, such as SHOP_KEY. An owner does that in the admin, or whoever runs the server does it there. */
export type Settings = Record<string, {
  /** What it is, for whoever has to find it, such as "an API key from Resend that can send". */
  label: string
  /** What people call it, such as "Resend API key". Without this, the admin shows its name. */
  title?: string
  /** Where someone gets it, such as "In Resend, under API keys". */
  find?: string
  /** The page to get it from, which starts with https://. */
  link?: string
  /** It isn't a secret, such as an account's number. The admin shows what it says, and agents can read and change it. What's public counts as this too. */
  plain?: true
  /** The draft website never uses it, so the admin only asks for the live one's. */
  onlyLive?: true
  /** The website works without it. */
  optional?: true
  /** Visitors may see it. Anything else that turns up on a page stops that page from going live. */
  public?: true
}>
/** Whether one is there. What it says is only here if it isn't a secret. */
export interface SettingDescription { name: string; label: string; title?: string; find?: string; link?: string; optional?: true; plain?: true; onlyLive?: true; value?: string; set: boolean }

/** What the admin knows about a plugin. */
export interface PluginDescription {
  name: string
  title: string
  about?: string
  screens: ScreenPlace[]
  pages?: { name: string; title: string; inside?: true }[]
  tools: Record<string, Omit<Tool, 'run'>>
  data?: Record<string, DataDescription>
  /** Whether each setting is there. What it says is only here if it isn't a secret. */
  settings: SettingDescription[]
  /** What it reads that isn't its own. */
  reads?: string[]
}

/** Finds what's wrong with a website's plugins, in words that say what to do. */
function checkSettings(whose: string, settings: Settings = {}) {
  for (const [name, { link }] of Object.entries(settings)) if (link !== undefined && !/^https:\/\/[^\s/]+\S*$/.test(link)) throw new Error(`${whose} says to get ${name} from "${link}". A link starts with https://`)
  for (const name of Object.keys(settings)) if (!isSecretName(name)) throw new Error(`${whose} has a setting called "${name}". A name has capital letters, numbers and underscores, such as SHOP_KEY, and can’t be one that Wiblet, Node or Postgres uses itself`)
}
/** Each one leads to a route that's there, and no route has two, so a plugin always knows which one to link to. */
function checkAddresses(plugins: Plugin[], addresses: Record<string, string> = {}) {
  const taken = new Map<string, string>()
  for (const [path, to] of Object.entries(addresses)) {
    if (path.length > 200 || !/^(\/[a-z0-9][a-z0-9._-]*)+$/.test(path)) throw new Error(`The address "${path}" in pluginAddresses has to be like /basket or /hire/basket, in small letters, numbers, dashes and dots, with no / at the end`)
    if (/^\/(media|assets)(\/|$)|^\/(robots|sitemap|[0-9a-f]{32})\.(txt|xml)$/.test(path)) throw new Error(`The address "${path}" in pluginAddresses is one that Wiblet needs itself`)
    const [name = '', ...rest] = to.split('/')
    const plugin = plugins.find((one) => one.name === name)
    if (!plugin) throw new Error(`The address "${path}" leads to "${to}", and there’s no plugin called "${name}" in the site’s plugins. Write it as the plugin’s name, a slash and its route, such as shop/basket`)
    if (!Object.hasOwn(plugin.routes ?? {}, rest.join('/'))) throw new Error(`The address "${path}" leads to "${to}", and ${plugin.title} has no route called "${rest.join('/')}". ${Object.keys(plugin.routes ?? {}).length ? `Its routes are: ${Object.keys(plugin.routes!).join(', ')}` : 'It has none'}`)
    if (taken.has(to)) throw new Error(`Both "${taken.get(to)}" and "${path}" lead to "${to}". Keep one of them`)
    taken.set(to, path)
  }
}
/** Where visitors open a plugin's route. */
export const routeAddress = (addresses: Record<string, string> = {}, plugin: string, route: string) => Object.keys(addresses).find((path) => addresses[path] === `${plugin}/${route}`) ?? `/_plugins/${plugin}/${route}`

export function checkPlugins({ plugins = [], settings, pluginAddresses }: Pick<Site, 'plugins' | 'settings' | 'pluginAddresses'>) {
  const names = new Set<string>()
  const from = new Map<string, Plugin>()
  checkSettings('The site', settings)
  for (const plugin of plugins) {
    checkSettings(`The plugin ${plugin.title}`, plugin.settings)
    if (!/^[a-z][a-z0-9-]*$/.test(plugin.name)) throw new Error(`The plugin name "${plugin.name}" can only have small letters, numbers and dashes`)
    if (names.has(plugin.name)) throw new Error(`The plugin "${plugin.name}" is in the site’s plugins twice`)
    names.add(plugin.name)
    for (const name of Object.keys(plugin.pages ?? {})) if (name === 'menu' || !/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`The plugin ${plugin.title} has a page called "${name}". A name has small letters, numbers and dashes, and can’t be "menu"`)
    for (const [name, { fields }] of Object.entries(plugin.words ?? {})) {
      if (!/^[\w-]{1,80}$/.test(name)) throw new Error(`The plugin ${plugin.title} has words called "${name}". A name has letters, numbers, dashes and _`)
      for (const [field, { kind }] of Object.entries<Field>(fields)) if (kind === 'sections' || kind === 'entry') throw new Error(`“${field}”, in what people can write for “${name}” in the plugin ${plugin.title}, can’t be ${kind === 'entry' ? 'an entry' : 'sections'}`)
    }
    for (const name of Object.keys(plugin.data ?? {})) if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`The plugin ${plugin.title} has data called "${name}". A name has small letters, numbers and _`)
    if (plugin.pages && !plugin.screens?.menu) throw new Error(`The plugin ${plugin.title} has pages for the admin and no screens.menu, which is the one that they’re under`)
    for (const { service } of plugin.offers ?? []) {
      if (from.has(service.id)) throw new Error(`Both ${from.get(service.id)!.title} and ${plugin.title} are ${service.label}. Keep one of them in the site’s plugins`)
      from.set(service.id, plugin)
    }
  }
  for (const plugin of plugins) for (const { id, label } of plugin.needs ?? []) if (!from.has(id)) throw new Error(`The plugin ${plugin.title} needs ${label}. Add a plugin that does that to the site’s plugins`)
  checkAddresses(plugins, pluginAddresses)
  for (const plugin of plugins) checkTables(plugin, plugins.filter((one) => one !== plugin).map((one) => schemaOf(one.name)))
  // Agents and the API use both names as one, so shop-gear with all and shop with gear_all would be the same.
  const tools = new Map<string, Plugin>()
  for (const plugin of plugins) for (const name of Object.keys(plugin.tools ?? {})) {
    const called = `${plugin.name.replaceAll('-', '_')}_${name}`
    if (tools.has(called)) throw new Error(`The plugins ${tools.get(called)!.title} and ${plugin.title} both have a tool that agents would know as ${called}. Give one of them another name`)
    tools.set(called, plugin)
  }
  const look = (plugin: Plugin, path: Plugin[]) => {
    if (path.includes(plugin)) throw new Error(`These plugins need each other in a circle: ${[...path.slice(path.indexOf(plugin)), plugin].map((one) => one.title).join(', ')}`)
    for (const { id } of [...plugin.needs ?? [], ...plugin.uses ?? []]) { const other = from.get(id); if (other) look(other, [...path, plugin]) }
  }
  for (const plugin of plugins) look(plugin, [])
}

/** The visit that a page is being drawn for. */
export const VisitContext = createContext<{ path: string; query: string; state: Record<string, unknown>; at?: number; addresses?: Record<string, string> | undefined }>({ path: '/', query: '', state: {} })
export const PartWords = createContext<((part: string) => Content) | undefined>(undefined)
/** For a plugin's own components: what people wrote for one of the parts that it has in words. */
export function useWords<F extends Fields = any>(plugin: string, name: string, _from?: PluginWords<F>): ContentOf<F> {
  const read = useContext(PartWords)
  if (!read) throw new Error('useWords only works while Wiblet draws a page')
  return read(wordsId(plugin, name)) as ContentOf<F>
}
/** For a plugin's own components: which page this is, and what its server code wants shown there. */
export function useVisit<State>(plugin: string) {
  const { path, query, state, at = Date.now(), addresses } = useContext(VisitContext)
  return { /** Where visitors open one of the plugin's routes, for a link or a form. */ addressOf: (route: string) => routeAddress(addresses, plugin, route), path, /** When it's being drawn, in milliseconds. It stays the same when the admin draws a page twice. */ at, query: new URLSearchParams(query), state: state[plugin] as State | undefined }
}
