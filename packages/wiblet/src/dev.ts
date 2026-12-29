// What the local preview adds to a website: which part of the code made each element, what was just changed, and what's wrong. site.ts uses it, and a live website never has it.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, isAbsolute, join, relative } from 'node:path'
import type { Plugin } from 'vite'
import { whatChanged, type CodeChange } from './code.ts'

/** Where a page stands, for the corner of the preview. */
export interface PageInfo { title: string; state: 'live' | 'not_published' | 'code' | 'missing' }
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

const data = (id: string, value: unknown) => `<script type="application/json" id="${id}">${JSON.stringify(value).replaceAll('<', '\\u003c')}</script>`
export const withInfo = (html: string, info: PageInfo) => html.replace(/(<\/body>|$)/, (end) => data('wiblet-page', info) + end)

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
