// Works out which field each part of a page came from, so someone can click the page and edit it. The page's code does nothing for this.
// It draws the page twice: as it is, and with invisible marks around each field's words. Where a mark comes out says which element shows that field.
// If the marks changed anything else about the page, the fields that did it are left out, so what people see is always the real page.
import { isPicked, MAX_FIELD } from './content.ts'
import type { Content, Fields, Link, Media } from './index.ts'

const OPEN = '\u2063', CLOSE = '\u2062', END = '\u2064', ZERO = '\u200b', ONE = '\u200c'
const MARK = /([\u2062\u2063])([\u200b\u200c]+)\u2064/g
const strip = (html: string) => html.replaceAll(MARK, '')
const numbered = (index: number) => index.toString(2).replaceAll('0', ZERO).replaceAll('1', ONE)
const read = (digits: string) => parseInt(digits.replaceAll(ZERO, '0').replaceAll(ONE, '1'), 2)

/** Puts marks around the words of some content. The spaces at each end stay outside, so trimming still works. */
function mark(fields: Fields, content: Content, paths: string[], at = ''): Content {
  const around = (words: string, path: string) => {
    // Too much to mark: the page still shows it, it just can't be clicked to edit. This keeps one field from holding up the whole draw.
    if (words.length > MAX_FIELD) return words
    // A plain trim, so this stays quick however the spaces fall. A backtracking pattern here could take seconds on a field that's one letter, a long run of spaces, then one letter.
    const lead = words.length - words.trimStart().length
    const body = words.slice(lead)
    const trail = body.length - body.trimEnd().length
    const before = words.slice(0, lead)
    const middle = body.slice(0, body.length - trail)
    const after = body.slice(body.length - trail)
    const number = numbered(paths.push(path) - 1)
    return `${before}${OPEN}${number}${END}${middle}${CLOSE}${number}${END}${after}`
  }
  return Object.fromEntries(Object.entries(content).map(([name, value]) => {
    const field = fields[name]!
    const path = at + name
    if (field.kind === 'list') return [name, (value as Content[]).map((item, index) => mark(field.fields, item, paths, `${path}.${index}.`))]
    if (field.kind === 'link') { const link = value as Link; return [name, link.label.trim() ? { ...link, label: around(link.label, path) } : link] }
    if (field.kind === 'media') { const media = value as Media | undefined; return [name, media && { ...media, alt: around(media.alt, path) }] }
    // A date is words too. The others couldn't carry a mark, or only say something to the code.
    if (isPicked(field) && field.kind !== 'date' || value === undefined) return [name, value]
    return [name, (value as string).trim() ? around(value as string, path) : value]
  }))
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const PIECE = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1>|<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi

const CODES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" }
const readable = (html: string) => html.replaceAll(/&(amp|lt|gt|quot|#x27|#39);/g, (_, code: string) => CODES[code]!)

interface Tag { fields: Set<string>; /** How many things are in it. */ holds: number; /** The part of a field's words that it shows and nothing else, as from-to. */ words?: string }

/** Turns the marks into attributes on the elements they came out in. */
function name(html: string, paths: string[], wordsOf: (path: string) => string) {
  const pieces: { text: string; tag?: Tag }[] = []
  const inside: Tag[] = []
  let open: { path: string; shown: { tag: Tag; words: string; alone: boolean }[] } | undefined
  const finish = (whole: boolean) => {
    const { path, shown } = open!
    open = undefined
    // Words that were cut short have no end. Only where they start is certain.
    if (!whole) return void shown[0]?.tag.fields.add(path)
    const all = wordsOf(path)
    let from: number | undefined = 0
    for (const { tag, words, alone } of shown) {
      tag.fields.add(path)
      const start: number = from === undefined ? -1 : all.indexOf(readable(words), from)
      // Once the code has changed the words, there's no telling which of them the rest are.
      from = start < 0 ? undefined : start + readable(words).length
      if (alone && from !== undefined) tag.words = `${start}-${from}`
    }
  }
  for (const [text, , closing, tagName] of html.matchAll(PIECE)) {
    if (tagName) {
      if (closing) { inside.pop(); pieces.push({ text }); continue }
      const parent = inside.at(-1)
      if (parent) parent.holds++
      const tag: Tag = { fields: new Set([...text.matchAll(MARK)].map(([, , digits]) => paths[read(digits!)]!)), holds: 0 }
      pieces.push({ text: strip(text), tag })
      if (!VOID.has(tagName.toLowerCase()) && !text.endsWith('/>')) inside.push(tag)
      continue
    }
    const plain = strip(text)
    pieces.push({ text: plain })
    const parent = inside.at(-1)
    if (parent) parent.holds++
    if (text.startsWith('<') && text.length > 1) continue
    let from = 0
    const words = (to: number) => { const said = text.slice(from, to); if (open && parent && said.trim()) open.shown.push({ tag: parent, words: said, alone: said === plain }) }
    for (const found of text.matchAll(MARK)) {
      words(found.index)
      from = found.index + found[0].length
      const path = paths[read(found[2]!)]!
      if (found[1] === OPEN) { if (open) finish(false); open = { path, shown: [] } } else if (open?.path === path) finish(true)
    }
    words(text.length)
  }
  if (open) finish(false)
  return pieces.map(({ text, tag }) => {
    if (!tag?.fields.size) return text
    const typed = tag.words && tag.holds === 1 && tag.fields.size === 1 ? ` data-wiblet-words="${tag.words}"` : ''
    return text.replace(/\/?>$/, (end) => ` data-wiblet-field="${[...tag.fields].map(encodeURIComponent).join(' ')}"${typed}${end}`)
  }).join('')
}

/**
 * Draws a page with data-wiblet-field on each element that shows a field. Take those off and it's exactly what draw gives.
 * Where an element shows a field's words exactly as they're saved, and nothing else, data-wiblet-words says which of them, from one character to another. Those can be typed in place.
 */
export function drawWithFields(fields: Fields, draw: (change: (content: Content) => Content) => string) {
  let saved: Content = {}
  const plain = draw((content) => (saved = content))
  const wordsOf = (path: string) => {
    const found = path.split('.').reduce<any>((value, part) => value?.[part], saved)
    return typeof found === 'string' ? found : typeof found?.label === 'string' ? found.label as string : ''
  }
  const attempt = (names: string[]) => {
    const paths: string[] = []
    try {
      const marked = draw((content) => ({ ...content, ...mark(fields, Object.fromEntries(names.map((one) => [one, content[one]])), paths) }))
      if (strip(marked) === plain) return name(marked, paths, wordsOf)
    } catch { /* The page's code couldn't take the marks. */ }
  }
  const all = Object.keys(fields)
  return attempt(all) ?? attempt(all.filter((one) => attempt([one]))) ?? plain
}
