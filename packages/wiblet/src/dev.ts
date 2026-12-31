// What the local preview adds to a website: which part of the code made each element, what was just changed, and what's wrong. site.ts uses it, and a live website never has it.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { findComponent, findPlaces, whatChanged, type CodeChange } from './code.ts'
import { mediaIn } from './content.ts'
import type { Content, Local, Person, Shown, Site, Work } from './index.ts'
import { placeById, type Published } from './render.ts'

/** Where a page stands, for the corner of the preview. */
export interface PageInfo { id: string; title: string; state: 'live' | 'draft' | 'not_published' | 'code' | 'missing'; /** Whether it's shown as visitors see it, with no drafts. */ asVisitors: boolean }
/** Who's working on the website now, and on what. */
export interface Doing { /** A higher number is newer. */ at: number; people: (Person & { title: string; address: string })[]; code?: CodeChange & { by: string } }
/** Something wrong in the website's code, in the form that Vite's error screen takes. */
export interface Fault { message: string; stack: string; id?: string; frame?: string; plugin?: string; loc?: { file: string; line: number; column: number } }

const CLIENT = '/@wiblet/preview'
const isCode = (file: string) => /\.[jt]sx?$/.test(file)

export const previewPlugin = (): Plugin => ({
  name: 'wiblet-preview',
  resolveId: (id) => (id === CLIENT ? join(import.meta.dirname, `dev-client${extname(import.meta.filename)}`) : undefined),
  transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'module', src: CLIENT }, injectTo: 'head' }],
})

export const codeIn = (root: string) => (existsSync(join(root, 'src')) ? readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && isCode(one.name)).map((one) => join(one.parentPath, one.name)) : [])
export const nameIn = (root: string, file: string) => relative(root, file).replaceAll('\\', '/')

/** Remembers the website's code, so a change can be told apart from what was there. */
export function watchCode(root: string) {
  const known = new Map(codeIn(root).map((file) => [file, readFileSync(file, 'utf8')]))
  return (file: string): CodeChange => {
    const name = nameIn(root, file)
    if (!isCode(file) || !existsSync(file)) return { file: name, elements: [] }
    const code = readFileSync(file, 'utf8')
    const change = whatChanged(name, known.get(file), code)
    known.set(file, code)
    return change
  }
}

/** How long an outline stays after an agent last said what it's working on, or saved it. */
const CODE_STAYS = 60_000
/** How long people show after the admin was last heard from. It says so every few seconds. */
const PEOPLE_STAY = 10_000
/** How long open pages get to say that they drew an outline. */
const ANSWER = 800

/** What an open page says once it has heard what someone's working on. */
export interface Drawn { at: number; path: string; drawn: boolean; visible: boolean; broken: boolean }

/** What people and agents are doing in the admin, as it says. All of it is forgotten when the website stops. */
export function openWork(root: string, tell: (news: Doing & { drafts: string[] }) => void, pagesOpen: () => number) {
  const drafts = new Map<string, Content>()
  let media = new Set<string>()
  const doing: Doing = { at: 0, people: [] }
  let looking: { by: string; file: string; component?: string } | undefined
  let [gone, done]: (ReturnType<typeof setTimeout> | undefined)[] = []
  let places: Map<string, { file: string; component?: string }> | undefined
  let answered: ((page: Drawn) => void) | undefined

  /** Asks the open pages whether they drew the outline. They're in someone's browser, so this only waits a moment. */
  async function whoDrew(name: string): Promise<Shown> {
    const open = pagesOpen()
    const pages: Drawn[] = []
    const { at } = doing
    if (open) await new Promise<void>((done) => {
      const timer = setTimeout(done, ANSWER)
      answered = (page) => { if (page.at !== at) return; pages.push(page); if (pages.length >= open) { clearTimeout(timer); done() } }
    })
    answered = undefined
    const drew = pages.filter((one) => one.drawn)
    const list = (some: Drawn[]) => [...new Set(some.map(({ path }) => path))].join(' and ')
    if (drew.length) return { shown: true, message: `${name} is outlined at ${list(drew)}, in a page that’s open in a browser.${drew.some(({ visible }) => visible) ? '' : ' That tab is in the background, so nobody may be looking at it.'}` }
    const why = !open ? 'No page of the website is open in a browser, so nobody sees the outline yet.' : pages.some(({ broken }) => broken) ? 'The open page shows an error in the code, so it has no outline.' : pages.length ? `The website is open at ${list(pages)}, and ${name} isn’t on that page. Its corner says that you’re working on ${name}.` : 'The website is open in a browser, but it didn’t say whether it drew the outline.'
    return { shown: false, message: `${why} Carry on.` }
  }
  const say = (changed: string[] = []) => { doing.at++; tell({ ...doing, drafts: changed }) }
  const later = (what: () => void, time: number) => setTimeout(what, time).unref()

  /** Finds the component again, because its lines move as its file is changed. */
  function find() {
    if (!looking) return
    const { by, file, component } = looking
    const found = existsSync(join(root, file)) ? findComponent(file, readFileSync(join(root, file), 'utf8'), component) : undefined
    // Half-written code has no components in it, so what was there before stays.
    if (found?.name) doing.code = { ...found, by }
    clearTimeout(done)
    done = later(() => { looking = undefined; delete doing.code; say() }, CODE_STAYS)
    return found?.name
  }

  return {
    doing: () => doing,
    draft: (id: string) => drafts.get(id),
    uses: (id: string) => media.has(id),
    /** The file and component of each page. The addresses in the code say which is which. */
    where(site: Site): Omit<Local, 'started'> {
      places ??= new Map(codeIn(root).flatMap((file) => findPlaces(nameIn(root, file), readFileSync(file, 'utf8')).map(({ path, ...one }) => [path, { file: nameIn(root, file), ...one }])))
      const code = Object.fromEntries(Object.entries<{ path: string }>({ ...site.pages, ...site.collections }).flatMap(([id, { path }]) => { const place = places!.get(path); return place ? [[id, place]] : [] }))
      return { folder: root, code }
    },
    /** An open page heard what someone's working on. */
    drew(page: Drawn) { answered?.(page) },
    /** A file was changed. */
    saved(file: string) { places = undefined; if (looking && file === join(root, looking.file)) { find(); say() } },
    async hear(work: Work, site: Site, published: Published): Promise<Shown | object> {
      for (const [id, content] of Object.entries(work.drafts ?? {})) if (content) drafts.set(id, content); else drafts.delete(id)
      if (work.drafts) media = new Set(mediaIn([...drafts.values()]))
      if (work.people) {
        const people = work.people.flatMap((one) => { const place = placeById(site, one.page, published); return place ? [{ ...one, title: place.title(drafts.get(one.page) ?? place.start), address: place.path }] : [] })
        clearTimeout(gone)
        if (people.length) gone = later(() => { doing.people = []; say() }, PEOPLE_STAY)
        const same = JSON.stringify(people) === JSON.stringify(doing.people)
        doing.people = people
        if (same && !work.drafts && !work.code) return {}
      }
      if (work.code) {
        const { by, file: given, component } = work.code
        // Someone may say it from the top of a bigger repository.
        const file = [given, given.slice(Math.max(0, given.indexOf('src/')))].map((one) => resolve(root, one)).find((one) => one.startsWith(join(root, 'src') + sep) && isCode(one) && existsSync(one))
        const before = looking
        looking = file ? { by, file: nameIn(root, file), ...(component && { component }) } : undefined
        const wrong = !looking ? `This website has no code file called “${given}” in its src folder, ${join(root, 'src')}.`
          : find() ? undefined : component ? `There’s no component called “${component}” in ${looking.file}.` : `There’s no component in ${looking.file}.`
        if (wrong) { looking = before; return { shown: false, message: wrong } }
      }
      say(Object.keys(work.drafts ?? {}))
      return work.code ? whoDrew(doing.code!.name!) : {}
    },
    stop() { clearTimeout(gone); clearTimeout(done) },
  }
}

const data = (id: string, value: unknown) => `<script type="application/json" id="${id}">${JSON.stringify(value).replaceAll('<', '\\u003c')}</script>`
export const withInfo = (html: string, info: PageInfo & { doing: Doing }) => html.replace(/(<\/body>|$)/, (end) => data('wiblet-page', info) + end)

/** Says what's wrong with the website's code, and where. */
export function faultOf(root: string, error: any): Fault {
  const plain = (text: unknown) => String(text ?? '').replaceAll(/\u001b\[[\d;]*m/g, '')
  const stack = plain(error?.stack)
  // The first line of the stack that's in the website's own code.
  const [, file, line, column] = [...stack.matchAll(/\(?((?:file:\/\/)?\/[^\s():]+):(\d+):(\d+)\)?/g)].find(([, at]) => at!.replace('file://', '').startsWith(join(root, 'src'))) ?? []
  const given = error?.loc?.file ?? error?.id
  // A mistake in how the code is written has its place in the message.
  const [, written, row, letter] = /\[ ([^\s:]+):(\d+):(\d+) \]/.exec(plain(error?.message)) ?? []
  const place = given && isAbsolute(given) && error.loc ? { file: given as string, line: Number(error.loc.line), column: Number(error.loc.column) }
    : written ? { file: join(root, written), line: Number(row), column: Number(letter) }
    : file ? { file: file.replace('file://', ''), line: Number(line), column: Number(column) } : undefined
  let frame = plain(error?.frame)
  if (!frame && !written && place && existsSync(place.file)) {
    const lines = readFileSync(place.file, 'utf8').split('\n')
    const first = Math.max(0, place.line - 3)
    frame = lines.slice(first, place.line + 2).flatMap((text, index) => { const number = first + index + 1; return [`${String(number).padStart(4)} | ${text}`, ...(number === place.line ? [`     | ${' '.repeat(Math.max(0, place.column - 1))}^`] : [])] }).join('\n')
  }
  return { message: plain(error?.message ?? error), stack: stack.split('\n').filter((one) => /^\s+at /.test(one) && !/node_modules|node:/.test(one)).join('\n'), ...(place && { id: place.file, loc: place }), ...(frame && { frame }) }
}
export const faultPage = (fault: Fault) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The website’s code has an error</title></head><body>${data('wiblet-fault', fault)}</body></html>`
