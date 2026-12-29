// Works out which field each part of a page came from, so someone can click the page and edit it. The page's code does nothing for this.
// It draws the page twice: as it is, and with invisible marks around each field's words. Where a mark comes out says which element shows that field.
// If the marks changed anything else about the page, the fields that did it are left out, so what people see is always the real page.
import type { Content, Fields, Link, Media } from './index.ts'

const OPEN = '\u2063', CLOSE = '\u2062', END = '\u2064', ZERO = '\u200b', ONE = '\u200c'
const MARK = /([\u2062\u2063])([\u200b\u200c]+)\u2064/g
const strip = (html: string) => html.replaceAll(MARK, '')
const numbered = (index: number) => index.toString(2).replaceAll('0', ZERO).replaceAll('1', ONE)
const read = (digits: string) => parseInt(digits.replaceAll(ZERO, '0').replaceAll(ONE, '1'), 2)

/** Puts marks around the words of some content. The spaces at each end stay outside, so trimming still works. */
function mark(fields: Fields, content: Content, paths: string[], at = ''): Content {
  const around = (words: string, path: string) => {
    const number = numbered(paths.push(path) - 1)
    const [, before = '', middle = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(words)!
    return `${before}${OPEN}${number}${END}${middle}${CLOSE}${number}${END}${after}`
  }
  return Object.fromEntries(Object.entries(content).map(([name, value]) => {
    const field = fields[name]!
    const path = at + name
    if (field.kind === 'list') return [name, (value as Content[]).map((item, index) => mark(field.fields, item, paths, `${path}.${index}.`))]
    if (field.kind === 'link') { const link = value as Link; return [name, link.label.trim() ? { ...link, label: around(link.label, path) } : link] }
    if (field.kind === 'media') { const media = value as Media | undefined; return [name, media && { ...media, alt: around(media.alt, path) }] }
    if (field.kind === 'entry') return [name, value]
    return [name, (value as string).trim() ? around(value as string, path) : value]
  }))
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const PIECE = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1>|<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi

/** Turns the marks into attributes on the elements they came out in. */
function name(html: string, paths: string[]) {
  const pieces: { text: string; fields?: Set<string> }[] = []
  const inside: { fields?: Set<string> }[] = []
  let open: { path: string; shownIn: { fields?: Set<string> }[] } | undefined
  const finish = (whole: boolean) => {
    // Words that were cut short have no end. Only where they start is certain.
    for (const one of whole ? open!.shownIn : open!.shownIn.slice(0, 1)) one.fields!.add(open!.path)
    open = undefined
  }
  for (const [text, , closing, tag] of html.matchAll(PIECE)) {
    if (tag) {
      if (closing) { inside.pop(); pieces.push({ text }); continue }
      const piece = { text: strip(text), fields: new Set([...text.matchAll(MARK)].map(([, , digits]) => paths[read(digits!)]!)) }
      pieces.push(piece)
      if (!VOID.has(tag.toLowerCase()) && !text.endsWith('/>')) inside.push(piece)
      continue
    }
    pieces.push({ text: strip(text) })
    if (text.startsWith('<') && text.length > 1) continue
    let from = 0
    const words = (to: number) => { const parent = inside.at(-1); if (open && parent && text.slice(from, to).trim()) open.shownIn.push(parent) }
    for (const found of text.matchAll(MARK)) {
      words(found.index)
      from = found.index + found[0].length
      const path = paths[read(found[2]!)]!
      if (found[1] === OPEN) { if (open) finish(false); open = { path, shownIn: [] } } else if (open?.path === path) finish(true)
    }
    words(text.length)
  }
  if (open) finish(false)
  return pieces.map(({ text, fields }) => (fields?.size ? text.replace(/\/?>$/, (end) => ` data-wiblet-field="${[...fields].map(encodeURIComponent).join(' ')}"${end}`) : text)).join('')
}

/** Draws a page with data-wiblet-field on each element that shows a field. Take those off and it's exactly what draw gives. */
export function drawWithFields(fields: Fields, draw: (change: (content: Content) => Content) => string) {
  const plain = draw((content) => content)
  const attempt = (names: string[]) => {
    const paths: string[] = []
    try {
      const marked = draw((content) => ({ ...content, ...mark(fields, Object.fromEntries(names.map((one) => [one, content[one]])), paths) }))
      if (strip(marked) === plain) return name(marked, paths)
    } catch { /* The page's code couldn't take the marks. */ }
  }
  const all = Object.keys(fields)
  return attempt(all) ?? attempt(all.filter((one) => attempt([one]))) ?? plain
}
