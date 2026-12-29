// What the local preview adds to a website: which part of the code made each element, what was just changed, and what's wrong. site.ts uses it, and a live website never has it.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { findComponent, whatChanged, type CodeChange } from './code.ts'
import { mediaIn } from './content.ts'
import type { Content, Person, Site, Work } from './index.ts'
import { placeById } from './render.ts'

/** Where a page stands, for the corner of the preview. */
export interface PageInfo { id: string; title: string; state: 'live' | 'draft' | 'not_published' | 'code' | 'missing' }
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

/** Remembers the website's code, so a change can be told apart from what was there. */
export function watchCode(root: string) {
  const known = new Map<string, string>()
  const source = join(root, 'src')
  if (existsSync(source)) for (const one of readdirSync(source, { recursive: true, withFileTypes: true })) if (one.isFile() && isCode(one.name)) { const file = join(one.parentPath, one.name); known.set(file, readFileSync(file, 'utf8')) }
  return (file: string): CodeChange => {
    const name = relative(root, file).replaceAll('\\', '/')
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

/** What people and agents are doing in the admin, as it says. All of it is forgotten when the website stops. */
export function openWork(root: string, tell: (news: Doing & { drafts: string[] }) => void) {
  const drafts = new Map<string, Content>()
  let media = new Set<string>()
  const doing: Doing = { at: 0, people: [] }
  let looking: { by: string; file: string; component?: string } | undefined
  let [gone, done]: (ReturnType<typeof setTimeout> | undefined)[] = []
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
    /** A file was changed. */
    saved(file: string) { if (looking && file === join(root, looking.file)) { find(); say() } },
    hear(work: Work, site: Site): { shown: boolean; message?: string } {
      for (const [id, content] of Object.entries(work.drafts ?? {})) if (content) drafts.set(id, content); else drafts.delete(id)
      if (work.drafts) media = new Set(mediaIn([...drafts.values()]))
      if (work.people) {
        const people = work.people.flatMap((one) => { const place = placeById(site, one.page); return place ? [{ ...one, title: place.title(drafts.get(one.page) ?? place.start), address: place.path }] : [] })
        clearTimeout(gone)
        if (people.length) gone = later(() => { doing.people = []; say() }, PEOPLE_STAY)
        const same = JSON.stringify(people) === JSON.stringify(doing.people)
        doing.people = people
        if (same && !work.drafts && !work.code) return { shown: true }
      }
      let answer: { shown: boolean; message?: string } = { shown: true }
      if (work.code) {
        const { by, file: given, component } = work.code
        // Someone may say it from the top of a bigger repository.
        const file = [given, given.slice(Math.max(0, given.indexOf('src/')))].map((one) => resolve(root, one)).find((one) => one.startsWith(join(root, 'src') + sep) && isCode(one) && existsSync(one))
        const before = looking
        looking = file ? { by, file: relative(root, file).replaceAll('\\', '/'), ...(component && { component }) } : undefined
        if (!looking) answer = { shown: false, message: `This website has no code file called “${given}” in its src folder.` }
        else if (!find()) answer = { shown: false, message: component ? `There’s no component called “${component}” in ${looking.file}.` : `There’s no component in ${looking.file}.` }
        if (!answer.shown) { looking = before; return answer }
      }
      say(Object.keys(work.drafts ?? {}))
      return answer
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
