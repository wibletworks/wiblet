// Reads the live website the way a search engine does, and says what's worth fixing. It only ever asks the website for pages.
import type { Content } from 'wiblet'
import type { Redirect } from 'wiblet/addresses'
import { readablePath } from 'wiblet/content'
import { searchKey } from 'wiblet/http'
import { linksOf, linkWords, richOf } from 'wiblet/rich'
import { readHead, type Head } from 'wiblet/seo'
import { SITE } from 'wiblet/settings'
import type { PageState } from './operations.ts'
import { Problem } from './problem.ts'
import type { Store } from './store.ts'
import type { Website } from './website.ts'

/** Whether visitors’ website keeps all of itself out of search. */
export const isKeptOut = (store: Store) => store.live(SITE)?.content.site_hidden === true

/** A page or entry, as the admin has it. */
export interface SeoItem { /** The labels of the fields that aren't as they are live. */ changed?: string[] | undefined; publishedAt?: string | undefined; id: string; title: string; path: string; state: PageState; collection?: string | undefined; draft: Content; /** Its rich text, by field. */ rich?: Record<string, string>; /** Whether only what search engines get differs from what's live. */ onlySeo: boolean; /** What someone wrote for search engines, that's live. */ liveWords?: { title: boolean; description: boolean } }

/** What the live page says. */
export interface Reading extends Head { id: string; status: number; headings: number; /** Pictures with no description at all. An empty one is fine, for a picture that adds nothing. */ undescribed: string[]; /** Every address on this website that it links to. */ links: string[]; /** The ones in the page's own part, and not in what every page has around it. */ own: string[]; /** How many words its own part says. It's missing from a check by an older Wiblet. */ words?: number; text: string }

const KINDS = ['failing', 'broken_link', 'no_title', 'same_title', 'no_description', 'same_description', 'redirected_link', 'undescribed_picture', 'no_heading', 'almost_the_same', 'no_links_to'] as const
export interface SeoProblem {
  /** Stays the same for as long as the problem does. */
  key: string
  kind: (typeof KINDS)[number]
  page: string
  title: string
  path: string
  message: string
  /** The address that's the trouble, for a link. */
  link?: string
  /** The field that holds it, if it's one of the page's own and not the code's. */
  field?: string
  isNew: boolean
  ignored: boolean
}
export interface LinkIdea { page: string; /** The rich text field that says the words, where they can be made a link. */ field?: string; title: string; words: string; to: string; toTitle: string; toPath: string }
export interface SeoPage { id: string; title: string; path: string; state: PageState; collection?: string; /** What someone wrote for search engines, in the draft. */ written?: { title: string; description: string; hidden: boolean }; /** What search engines get now, if it's live. */ live?: Pick<Head, 'title' | 'description' | 'picture' | 'hidden'> & { /** Which of them someone wrote. The others come from the page's own words. */ wrote: ('title' | 'description')[] }; /** Only its search words differ from what's live, so publishing changes nothing else. */ onlySeo: boolean; linksIn: number; linksOut: number; /** How many words visitors read on it. Only of what's live. */ words?: number; /** When its words last went live. */ publishedAt?: string }
export interface SeoReport { checkedAt?: string; checking: boolean; trouble?: string; pages: SeoPage[]; problems: SeoProblem[]; ideas: LinkIdea[]; /** The whole live website is kept out of search engines. */ hidden?: true; /** Telling search engines about each change. It's missing where they couldn't open the website anyway. */ telling?: Telling }
export interface Telling { on: boolean; /** The last time it told them. */ last?: { at: string; pages: number; trouble?: string } }

const readable = (html: string) => html.replaceAll(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ').replaceAll(/<[^>]+>/g, ' ').replaceAll('&amp;', '&').replaceAll(/&#x27;|&#39;/g, "'").replaceAll('&quot;', '"').replaceAll(/\s+/g, ' ').trim()

export function readPage(id: string, status: number, html: string, path: string, origins: string[]): Reading {
  const body = html.slice(Math.max(html.indexOf('<body'), 0))
  const main = /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(body)?.[1] ?? body.replaceAll(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
  const linksIn = (part: string) => [...new Set([...part.matchAll(/<a\b[^>]*?\shref="([^"]*)"/gi)].flatMap(([, href]) => {
    if (!URL.canParse(href!.replaceAll('&amp;', '&'), `${origins[0]}${path}`)) return []
    const to = new URL(href!.replaceAll('&amp;', '&'), `${origins[0]}${path}`)
    return origins.includes(to.origin) ? [readablePath(to.pathname).replace(/(.)\/+$/, '$1')] : []
  }))]
  return {
    id, status, ...readHead(html),
    headings: (body.match(/<h1\b/gi) ?? []).length,
    undescribed: [...body.matchAll(/<img\b[^>]*>/gi)].filter(([tag]) => !/\salt="/i.test(tag)).map(([tag]) => /\ssrc="([^"]*)"/i.exec(tag)?.[1] ?? ''),
    links: linksIn(body),
    own: linksIn(main),
    words: readable(main).split(' ').filter((one) => /[\p{L}\p{N}]/u.test(one)).length,
    // Words that are already a link can't become another one.
    text: readable(main.replaceAll(/<(a|h1|button)\b[\s\S]*?<\/\1>/gi, ' · ')).slice(0, 50_000),
  }
}

/** Which field of some content has an address in it. */
function fieldWith(value: unknown, address: string, at = ''): string | undefined {
  if (typeof value === 'string') return value.replace(/[?#].*$/s, '').replace(/(.)\/+$/, '$1') === address ? at.replace(/\.href$/, '') : undefined
  if (typeof value !== 'object' || !value) return
  for (const [name, one] of Object.entries(value)) { const found = fieldWith(one, address, at ? `${at}.${name}` : name); if (found) return found }
}

type Found = Omit<SeoProblem, 'isNew' | 'ignored' | 'title' | 'path'>
export function findProblems(items: SeoItem[], readings: Reading[], redirects: Pick<Redirect, 'from' | 'to'>[], missing: Set<string>): Found[] {
  const found: Found[] = []
  const add = (kind: Found['kind'], page: string, message: string, more: { link?: string; about?: string } = {}) => {
    const item = items.find((one) => one.id === page)
    const field = more.link && (fieldWith(item?.draft, more.link) ?? Object.entries(item?.rich ?? {}).find(([, words]) => linksOf(richOf(words).blocks).some((href) => href.replace(/[?#].*$/, '').replace(/(.)\/+$/, '$1') === more.link))?.[0])
    found.push({ key: [kind, page, more.link ?? more.about].filter(Boolean).join(' '), kind, page, message, ...(more.link && { link: more.link }), ...(field && { field }) })
  }
  const lead = new Map(redirects.map((one) => [one.from, one.to]))
  const titleOf = (id: string) => items.find((one) => one.id === id)?.title ?? id
  const open = readings.filter((one) => one.status === 200)
  for (const one of readings) if (one.status !== 200) add('failing', one.id, one.status ? `Visitors get an error (${one.status}) here.` : 'It didn’t answer in time.')
  const shown = open.filter((one) => !one.hidden)
  const others = (what: 'title' | 'description', one: Reading) => shown.filter((other) => other !== one && other[what].toLowerCase() === one[what].toLowerCase()).map((other) => titleOf(other.id))
  const say = (names: string[]) => (names.length > 2 ? `${names[0]} and ${names.length - 1} others have` : `${names.join(' and ')} ${names.length > 1 ? 'have' : 'has'}`)
  const linked = new Set(open.flatMap((one) => { const at = items.find(({ id }) => id === one.id)?.path; return one.links.filter((path) => path !== at) }))
  for (const one of open) {
    for (const link of one.links) {
      if (lead.get(link)) add('redirected_link', one.id, `It links to ${link}, which sends people on to ${lead.get(link)}. Link straight there.`, { link })
      else if (missing.has(link) || lead.has(link)) add('broken_link', one.id, `It links to ${link}, and there’s no page there.`, { link })
    }
    for (const src of one.undescribed) add('undescribed_picture', one.id, `A picture has no description: ${src.split('/').at(-1)}. That’s in the website’s code.`, { about: src })
    if (one.hidden) continue
    if (!one.title) add('no_title', one.id, 'It has no title.')
    else if (others('title', one).length) add('same_title', one.id, `${say(others('title', one))} the same title in search results.`)
    if (!one.description) add('no_description', one.id, 'It has no description.')
    else if (others('description', one).length) add('same_description', one.id, `${say(others('description', one))} the same description.`)
    if (!one.headings) add('no_heading', one.id, 'It has no main heading (h1). That’s in the website’s code.')
    const item = items.find(({ id }) => id === one.id)
    if (item && item.path !== '/' && !linked.has(item.path)) add('no_links_to', one.id, 'No other page links to it, so people and search engines are unlikely to find it.')
  }
  // Search engines show one of two pages that say the same, and choose which themselves.
  const words = shown.map((one) => ({ id: one.id, parts: phrases(one.text) })).filter(({ parts }) => parts.size > 40)
  words.forEach((one, index) => {
    const twin = words.find((other, at) => at < index && alike(one.parts, other.parts) > 0.9)
    if (twin) add('almost_the_same', one.id, `It says almost the same as ${titleOf(twin.id)}. Search engines usually show only one of them.`, { about: twin.id })
  })
  return found.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))
}

const phrases = (text: string) => { const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []; return new Set(words.slice(0, 5000).map((_, at) => words.slice(at, at + 4).join(' '))) }
/** How much two pages share, from 0 to 1. */
const alike = (a: Set<string>, b: Set<string>) => { if (Math.min(a.size, b.size) < Math.max(a.size, b.size) * 0.9) return 0; let both = 0; for (const one of a) if (b.has(one)) both++; return both / (a.size + b.size - both) }

/** Pages that name another page and don't link to it. */
export function linkIdeas(items: SeoItem[], readings: Reading[]): LinkIdea[] {
  const open = readings.filter((one) => one.status === 200 && !one.hidden)
  const ideas: LinkIdea[] = []
  for (const target of items) {
    const words = target.title.trim()
    // One short word, such as Home, turns up everywhere and means nothing.
    if (!open.some((one) => one.id === target.id) || words.length < 8 && !/\s/.test(words)) continue
    const said = new RegExp(`(?<![\\p{L}\\p{N}])${words.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu')
    for (const from of open) {
      const page = items.find((one) => one.id === from.id)
      const match = page && page.id !== target.id && !from.own.includes(target.path) && said.exec(from.text)
      if (match) ideas.push({ page: page.id, title: page.title, words: match[0], to: target.id, toTitle: target.title, toPath: target.path })
    }
  }
  return ideas.slice(0, 50)
}

interface Checked { at: string; readings: Omit<Reading, 'text'>[]; problems: Found[]; ideas: LinkIdea[]; fresh: string[] }

/** Where the search engines that take part hear of changes. They pass it on to each other. */
const INDEX_NOW = 'https://api.indexnow.org/indexnow'

export function openSeo({ store, website, siteKey, everything, changed, indexNow = INDEX_NOW }: { store: Store; website: Website; siteKey: string; everything: () => Promise<SeoItem[]>; changed: () => void; indexNow?: string | undefined }) {
  const last = () => store.kept<Checked>('seo_check')
  interface Saved { on: boolean; last?: Telling['last'] }
  const ignoredNow = () => store.kept<Record<string, { by: string; at: string }>>('seo_ignored') ?? {}
  let working: Promise<void> | undefined
  let trouble: string | undefined
  let soon: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function check() {
    const items = (await everything()).filter((one) => one.state !== 'not_published')
    const { redirects } = await website.addresses()
    const origins = [...new Set([website.at, website.url].map((one) => new URL(one).origin))]
    const readings: Reading[] = []
    const waiting = [...items]
    // A few at a time, so visitors don't notice.
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let item = waiting.shift(); item && !stopped; item = waiting.shift()) {
        const { status, html } = await website.visit(item.path)
        // Its own address goes by whatever the website thinks it is, and that's this website too.
        const { address } = readHead(html)
        readings.push(readPage(item.id, status, html, item.path, [...origins, ...(URL.canParse(address) ? [new URL(address).origin] : [])]))
      }
    }))
    const known = new Set([...items.map(({ path }) => path), ...redirects.map(({ from }) => from)])
    const missing = new Set<string>()
    for (const link of new Set(readings.flatMap(({ links }) => links))) if (!known.has(link) && !stopped && (await website.visit(link, 'HEAD')).status >= 400) missing.add(link)
    if (stopped) return
    const before = last()
    const problems = findProblems(items, readings, redirects, missing)
    const old = new Set(before?.problems.map(({ key }) => key))
    // What's new stays new until the next change to the website has been checked, not only the next look.
    const same = before && JSON.stringify(before.problems) === JSON.stringify(problems)
    const result: Checked = { at: new Date().toISOString(), readings: readings.map(({ text: _, ...one }) => one), problems, ideas: linkIdeas(items, readings), fresh: same ? before.fresh : before ? problems.filter(({ key }) => !old.has(key)).map(({ key }) => key) : [] }
    store.keep('seo_check', result)
  }
  const run = () => (working ??= check().then(() => { trouble = undefined }, (error) => { trouble = (error as Error).message }).finally(() => { working = undefined; if (!stopped) changed() }))

  // Search engines can only open a website that's on the internet.
  const canTell = new URL(website.url).protocol === 'https:' && !new URL(website.url).hostname.endsWith('localhost')
  function telling(): Telling | undefined {
    if (!canTell) return
    const { on = false, last } = store.kept<Saved>('seo_telling') ?? {}
    return { on, ...(last && { last }) }
  }
  const moved = new Set<string>()
  async function tell() {
    const paths = [...moved]
    moved.clear()
    if (!paths.length || !telling()?.on) return
    const { origin, host } = new URL(website.url)
    const key = searchKey(siteKey)
    let trouble: string | undefined
    try {
      const { status } = await fetch(indexNow, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host, key, keyLocation: `${origin}/${key}.txt`, urlList: paths.map((path) => origin + encodeURI(path)) }), signal: AbortSignal.timeout(20_000) })
      if (status === 403) trouble = `They couldn’t read the file that shows the website is yours: ${origin}/${key}.txt`
      else if (status >= 400) trouble = `They answered with an error (${status}).`
    } catch { trouble = 'They didn’t answer.' }
    store.keep('seo_telling', { on: !!telling()?.on, last: { at: new Date().toISOString(), pages: paths.length, ...(trouble && { trouble }) } } satisfies Saved)
  }

  return {
    /** Checks once everything that's being published has been. The paths are the ones where visitors see something else now. */
    soon(paths: string[] = []) {
      for (const path of paths) moved.add(path)
      clearTimeout(soon)
      soon = setTimeout(() => void tell().catch(console.error).then(run), 4000).unref()
    },
    tellSearchEngines(on: boolean) {
      if (!canTell) throw new Problem('invalid', 'Search engines can’t open this website yet. It needs a public address that starts with https://.')
      store.keep('seo_telling', { ...store.kept<Saved>('seo_telling'), on } satisfies Saved)
    },
    /** The pages whose own part links to this one, and the addresses that it links to. */
    links(path: string, id: string) {
      const readings = last()?.readings ?? []
      const own = readings.find((one) => one.id === id)?.own
      return own && { from: readings.filter((one) => one.id !== id && one.own.includes(path)).map((one) => one.id), to: own }
    },
    async now() { clearTimeout(soon); await working; await run() },
    ignore(key: string, ignored: boolean, by: string) { const { [key]: before, ...others } = ignoredNow(); store.keep('seo_ignored', ignored ? { ...others, [key]: before ?? { by, at: new Date().toISOString() } } : others) },
    async report(items?: SeoItem[]): Promise<SeoReport> {
      items ??= await everything()
      const checked = last()
      const ignored = new Set(Object.keys(ignoredNow()))
      const known = new Map(items.map((one) => [one.id, one]))
      const linksIn = (path: string, id: string) => checked?.readings.filter((one) => one.id !== id && one.own.includes(path)).length ?? 0
      return {
        ...(checked && { checkedAt: checked.at }), checking: !!working, ...(trouble && { trouble }),
        pages: items.map((one) => {
          const live = one.state === 'not_published' ? undefined : checked?.readings.find(({ id }) => id === one.id)
          const { seo_title: title, seo_description: description, seo_hidden: hidden } = one.draft
          return {
            id: one.id, title: one.title, path: one.path, state: one.state, onlySeo: one.onlySeo, ...(one.collection && { collection: one.collection }),
            ...(title !== undefined && { written: { title: String(title), description: String(description), hidden: hidden === true } }),
            ...(live && { live: { title: live.title, description: live.description, picture: live.picture, hidden: live.hidden, wrote: (['title', 'description'] as const).filter((name) => one.liveWords?.[name]) } }),
            linksIn: linksIn(one.path, one.id), linksOut: live?.own.length ?? 0, ...(live?.words !== undefined && { words: live.words }), ...(one.publishedAt && { publishedAt: one.publishedAt }),
          }
        }),
        problems: (checked?.problems ?? []).flatMap((one) => { const page = known.get(one.page); return page ? [{ ...one, title: page.title, path: page.path, isNew: checked!.fresh.includes(one.key), ignored: ignored.has(one.key) }] : [] }).sort((a, b) => Number(b.isNew) - Number(a.isNew)),
        ...(isKeptOut(store) && { hidden: true as const }),
        ...(telling() && { telling: telling()! }),
        // An idea is done with once the draft has the link, though the live page doesn't yet.
        ideas: (checked?.ideas ?? []).filter((one) => known.has(one.page) && known.has(one.to)).flatMap((one) => {
          const rich = Object.entries(known.get(one.page)!.rich ?? {})
          if (rich.some(([, words]) => linksOf(richOf(words).blocks).includes(one.toPath))) return []
          const field = rich.find(([, words]) => linkWords(words, one.words, one.toPath) !== undefined)?.[0]
          return [{ ...one, ...(field && { field }) }]
        }),
      }
    },
    /** Settles when a check that's running is done. */
    async stop() { stopped = true; clearTimeout(soon); await working },
  }
}
export type SeoCheck = ReturnType<typeof openSeo>
