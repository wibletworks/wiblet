// Rich text. It's saved as Markdown, which people, agents and code all read, and a page gets it as blocks. No files and no network.
import type { Nodes, PhrasingContent, RootContent } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmTableFromMarkdown, gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { toMarkdown } from 'mdast-util-to-markdown'
import { gfmTable } from 'micromark-extension-gfm-table'
import { isMediaId } from './content.ts'

/** Some words that all look the same. A line break is \n. */
export interface Words { text: string; bold?: true; italic?: true; code?: true; href?: string }
export interface Picture { id: string; alt: string }
/** Which side of its column a cell's words are on. Null leaves it to the website. */
export type Align = 'left' | 'center' | 'right' | null
export type Block<P = Picture> =
  | { kind: 'paragraph'; words: Words[] }
  /** The page's own title is level 1, so these start at 2. The id is for links to it, such as /page#prices. */
  | { kind: 'heading'; level: 2 | 3 | 4; id: string; words: Words[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Block<P>[][] }
  | { kind: 'quote'; blocks: Block<P>[] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'picture'; picture: P; caption: string }
  /** Each cell is one line of words. Every row has as many as the head does, and some may be empty. */
  | { kind: 'table'; align: Align[]; head: Words[][]; rows: Words[][][] }
  | { kind: 'line' }

// HTML in someone's words is only words. So is what an editor for code reads as Markdown and nobody types on purpose, such as four spaces for code.
const PLAIN = { disable: { null: ['htmlFlow', 'htmlText', 'definition', 'codeIndented', 'setextUnderline'] } }
const TABLES = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] }

/** The picture at an address, if it's one from the library. */
export const pictureAt = (address: string) => { const id = address.replace(/^\/media\//, ''); return isMediaId(id) ? id : undefined }
const same = (a: Words, b: Words) => a.bold === b.bold && a.italic === b.italic && a.code === b.code && a.href === b.href
export const saidIn = (words: Words[]) => words.map(({ text }) => text).join('')

/** Joins words that look the same, and takes off the space around a line, which nobody sees. */
export function cleanWords(words: Words[], oneLine = false): Words[] {
  const all: Words[] = []
  const last = () => all.at(-1)
  const push = (one: Words) => { const before = last(); if (before && same(before, one)) before.text += one.text; else if (one.text) all.push({ ...one }) }
  for (const one of words) {
    for (const [index, line] of one.text.replaceAll(/\r\n?/g, '\n').split('\n').entries()) {
      if (index && oneLine) push({ ...one, text: ' ' })
      else if (index) {
        for (let before = last(); before && /[ \t]$/.test(before.text); before = last()) { before.text = before.text.replace(/[ \t]+$/, ''); if (!before.text) all.pop() }
        // A break has no look of its own, so a link over two lines is two links.
        push({ text: '\n' })
      }
      const before = last()
      push({ ...one, text: !before || before.text.endsWith('\n') ? line.replace(/^[ \t]+/, '') : line })
    }
  }
  // What's only space looks the same however it's set, so only what's on both sides of it counts.
  const plain = all.map((one, index) => (/\S/.test(one.text) || one.href !== undefined ? one : { text: one.text, ...goesOn(one, all[index - 1], all[index + 1]) }))
  while (plain.length) { const end = plain.at(-1)!; end.text = end.text.trimEnd(); if (end.text) break; plain.pop() }
  while (plain.length) { const [first] = plain; first!.text = first!.text.trimStart(); if (first!.text) break; plain.shift() }
  return plain.flatMap((one, index) => apart(one, plain[index - 1], plain[index + 1])).reduce<Words[]>((joined, one) => { const before = joined.at(-1); if (before && same(before, one)) before.text += one.text; else joined.push({ ...one }); return joined }, [])
}
/** The bold and italic that go on in what's beside it. A link starts them again. */
const goesOn = (one: Words, ...beside: (Words | undefined)[]) => { const has = (look: 'bold' | 'italic') => one[look] && beside.every((other) => other?.[look] && other.href === one.href); return { ...(has('bold') && { bold: true as const }), ...(has('italic') && { italic: true as const }) } }
/** Bold and italic stop at the words, and the space around them is plain, unless they go on in what's beside it. Code keeps its own. */
function apart(one: Words, left?: Words, right?: Words): Words[] {
  if (one.code || !(one.bold || one.italic) || !/\S/.test(one.text)) return [one]
  const middle = one.text.trim()
  const start = one.text.indexOf(middle)
  const [before, after] = [one.text.slice(0, start), one.text.slice(start + middle.length)]
  const beside = (other: Words | undefined) => ({ ...(one.href !== undefined && { href: one.href }), ...goesOn(one, other) })
  return [{ ...beside(left), text: before }, { ...one, text: middle }, { ...beside(right), text: after }].filter(({ text }) => text)
}

/** How far lists and quotes can go inside each other. What's further in comes out to here, so nothing gets too deep to draw. */
const DEEPEST = 20
/** Leaves out what's empty, such as a paragraph that nobody has typed in yet, and gives each heading its id. */
export function cleanBlocks(given: Block[]): Block[] {
  const ids = new Set<string>()
  const clean = (blocks: Block[], deep = 0): Block[] => blocks.flatMap((one): Block[] => {
    if (deep >= DEEPEST && (one.kind === 'list' || one.kind === 'quote')) return clean(one.kind === 'list' ? one.items.flat() : one.blocks, deep)
    if (one.kind === 'paragraph') { const words = cleanWords(one.words); return words.length ? [{ ...one, words }] : [] }
    if (one.kind === 'heading') {
      const words = cleanWords(one.words, true)
      if (!words.length) return []
      const base = saidIn(words).normalize('NFC').toLowerCase().replaceAll(/['’]/g, '').replaceAll(/[^\p{L}\p{N}]+/gu, '-').replaceAll(/^-+|-+$/g, '').slice(0, 80) || 'part'
      let id = base
      for (let count = 2; ids.has(id); count++) id = `${base}-${count}`
      ids.add(id)
      return [{ ...one, id, words }]
    }
    if (one.kind === 'list') { const items = one.items.map((item) => clean(item, deep + 1)).filter((item) => item.length); return items.length ? [{ ...one, items }] : [] }
    if (one.kind === 'quote') { const inside = clean(one.blocks, deep + 1); return inside.length ? [{ ...one, blocks: inside }] : [] }
    if (one.kind === 'code') { const text = one.text.replaceAll(/\r\n?/g, '\n'); return text.trim() ? [{ ...one, text }] : [] }
    if (one.kind === 'table') {
      const all = [one.head, ...one.rows].map((row) => row.map((cell) => cleanWords(cell, true)))
      if (!all.some((row) => row.some((cell) => cell.length))) return []
      const wide = Math.max(...all.map((row) => row.length))
      const [head, ...rows] = all.map((row) => Array.from({ length: wide }, (_, at) => row[at] ?? []))
      return [{ ...one, align: Array.from({ length: wide }, (_, at) => one.align[at] ?? null), head: head!, rows }]
    }
    return one.kind === 'picture' && !one.picture.id ? [] : [one]
  }).reduce<Block[]>((all, one) => {
    // Two lists of a kind in a row are one list to Markdown, and to anyone reading.
    const before = all.at(-1)
    if (one.kind === 'list' && before?.kind === 'list' && before.ordered === one.ordered) all[all.length - 1] = { ...before, items: [...before.items, ...one.items] }
    else all.push(one)
    return all
  }, [])
  return clean(given)
}

/** Reads Markdown. Whatever it doesn't know stays as words. */
export function readRich(markdown: string): Block[] {
  if (!markdown.trim()) return []
  // Thousands of quotes inside each other are more than it can go through, and then they're only words.
  try { return readBlocks(markdown) } catch { return cleanBlocks(markdown.split(/\n\s*\n/).map((text) => ({ kind: 'paragraph', words: [{ text }] }))) }
}
function readBlocks(markdown: string): Block[] {
  const root = fromMarkdown(markdown, { extensions: [PLAIN, ...TABLES.extensions], mdastExtensions: TABLES.mdastExtensions })
  let top = 6
  const highest = (node: Nodes) => { if (node.type === 'heading') top = Math.min(top, node.depth); if ('children' in node) node.children.forEach(highest) }
  highest(root)
  const down = top === 1 ? 1 : 0

  type Piece = Words | { picture: Picture; caption: string }
  const wordsIn = (nodes: PhrasingContent[], look: Omit<Words, 'text'> = {}): Piece[] => nodes.flatMap((node): Piece[] => {
    if (node.type === 'text') return [{ ...look, text: node.value }]
    if (node.type === 'break') return [{ ...look, text: '\n' }]
    if (node.type === 'inlineCode') return [{ ...look, code: true, text: node.value }]
    if (node.type === 'strong') return wordsIn(node.children, { ...look, bold: true })
    if (node.type === 'emphasis') return wordsIn(node.children, { ...look, italic: true })
    if (node.type === 'link') return wordsIn(node.children, { ...look, href: node.url })
    if (node.type === 'image') { const id = pictureAt(node.url); return [id ? { picture: { id, alt: node.alt ?? '' }, caption: node.title ?? '' } : { ...look, text: `![${node.alt ?? ''}](${node.url})` }] }
    return []
  })
  /** A picture is a block of its own, wherever it was written. */
  const split = (pieces: Piece[], make: (words: Words[]) => Block): Block[] => {
    const blocks: Block[] = []
    let words: Words[] = []
    const flush = () => { if (words.length) blocks.push(make(words)); words = [] }
    for (const one of pieces) if ('picture' in one) { flush(); blocks.push({ kind: 'picture', ...one }) } else words.push(one)
    flush()
    return blocks
  }
  /** A cell is one line, so a picture there is only its words. */
  const cellIn = (nodes: PhrasingContent[]) => wordsIn(nodes).map((one): Words => ('picture' in one ? { text: `![${one.picture.alt}](/media/${one.picture.id})` } : one))
  const blocksIn = (nodes: RootContent[]): Block[] => nodes.flatMap((node): Block[] => {
    if (node.type === 'paragraph') return split(wordsIn(node.children), (words) => ({ kind: 'paragraph', words }))
    if (node.type === 'heading') { const level = Math.max(2, Math.min(node.depth + down, 4)) as 2 | 3 | 4; return split(wordsIn(node.children), (words) => ({ kind: 'heading', level, id: '', words })) }
    if (node.type === 'list') return [{ kind: 'list', ordered: !!node.ordered, start: node.ordered ? node.start ?? 1 : 1, items: node.children.map((item) => blocksIn(item.children)) }]
    if (node.type === 'blockquote') return [{ kind: 'quote', blocks: blocksIn(node.children) }]
    if (node.type === 'code') return [{ kind: 'code', language: node.lang ?? '', text: node.value }]
    if (node.type === 'table') { const [head = [], ...rows] = node.children.map((row) => row.children.map((cell) => cellIn(cell.children))); return [{ kind: 'table', align: node.align ?? [], head, rows }] }
    if (node.type === 'thematicBreak') return [{ kind: 'line' }]
    return []
  })
  return cleanBlocks(blocksIn(root.children))
}

function phrasing(words: Words[]): PhrasingContent[] {
  const group = (all: Words[], test: (one: Words) => unknown, make: (some: Words[], value: any) => PhrasingContent[]): PhrasingContent[] => {
    const out: PhrasingContent[] = []
    for (let from = 0; from < all.length;) {
      const value = test(all[from]!)
      let to = from + 1
      while (to < all.length && test(all[to]!) === value) to++
      out.push(...make(all.slice(from, to), value))
      from = to
    }
    return out
  }
  const plain = (some: Words[]) => some.flatMap(({ text, code }) => text.split('\n').flatMap((line, index): PhrasingContent[] => [...(index ? [{ type: 'break' } as const] : []), ...(line ? [code ? { type: 'inlineCode', value: line } as const : { type: 'text', value: line } as const] : [])]))
  const italic = (some: Words[]) => group(some, (one) => one.italic, (part, on) => (on ? [{ type: 'emphasis', children: plain(part) }] : plain(part)))
  const bold = (some: Words[]) => group(some, (one) => one.bold, (part, on) => (on ? [{ type: 'strong', children: italic(part) }] : italic(part)))
  return group(words, (one) => one.href, (part, href: string | undefined) => (href === undefined ? bold(part) : [{ type: 'link', url: href, children: bold(part) as never }]))
}

const tables = gfmTableToMarkdown({ tablePipeAlign: false })
/** The line under a table's head has three dashes for each column, as most people and some readers of Markdown expect. */
const writeTable: typeof tables.handlers = { ...tables.handlers, table: (...given) => tables.handlers!.table!(...given).replace(/(?<=\n)[^\n]+/, (line) => line.replaceAll('-', '---')) }

/** Writes blocks as Markdown. Reading that gives the same blocks again. */
export function writeRich(blocks: Block[]): string {
  const nodes = (all: Block[]): RootContent[] => all.map((one): RootContent => {
    if (one.kind === 'paragraph') return { type: 'paragraph', children: phrasing(one.words) }
    if (one.kind === 'heading') return { type: 'heading', depth: one.level, children: phrasing(one.words) }
    if (one.kind === 'list') return { type: 'list', ordered: one.ordered, start: one.ordered ? one.start : null, spread: false, children: one.items.map((item) => ({ type: 'listItem', spread: false, children: nodes(item) as never })) }
    if (one.kind === 'quote') return { type: 'blockquote', children: nodes(one.blocks) as never }
    if (one.kind === 'code') return { type: 'code', lang: one.language || null, value: one.text }
    if (one.kind === 'picture') return { type: 'paragraph', children: [{ type: 'image', url: `/media/${one.picture.id}`, alt: one.picture.alt, title: one.caption || null }] }
    if (one.kind === 'table') return { type: 'table', align: one.align, children: [one.head, ...one.rows].map((row) => ({ type: 'tableRow', children: row.map((cell) => ({ type: 'tableCell', children: phrasing(cell) })) })) }
    return { type: 'thematicBreak' }
  })
  const clean = cleanBlocks(blocks)
  if (!clean.length) return ''
  return toMarkdown({ type: 'root', children: nodes(clean) }, {
    bullet: '-', emphasis: '*', fences: true, rule: '-', listItemIndent: 'one',
    // The columns aren't lined up, because then one longer word would change every row.
    extensions: [{ ...tables, handlers: writeTable }],
    // Words that only look like the line under a table's head stay words.
    unsafe: [{ atBreak: true, character: '|' }],
    // Right under some words, a table would go on from them.
    join: [(one, next) => (one.type === 'table' || next.type === 'table' ? 1 : undefined)],
    // It also looks ahead at the one that comes next, and then the place is one too early.
    // A new line in someone's words is a new line here too. Two in a row would start a paragraph, so those are written out.
    handlers: { break: (node, parent, state) => { const at = state.indexStack.at(-1)!; const before = parent?.children[parent.children[at] === node ? at - 1 : at]; return before && before.type !== 'break' ? '\n' : '\\\n' } },
  }).trimEnd()
}

const known = new Map<string, { blocks: Block[]; tidy: string }>()
let size = 0
/** What some Markdown holds, and how Wiblet writes it, so the same words are always saved the same way. It remembers, because every post in a list is read for each drawing of the list. */
export function richOf(markdown: string) {
  let one = known.get(markdown)
  if (!one) {
    const blocks = readRich(markdown)
    one = { blocks, tidy: writeRich(blocks) }
    if ((size += markdown.length) > 20_000_000) { known.clear(); size = markdown.length }
    known.set(markdown, one)
  }
  return one
}

/** Everything that some blocks hold, at any depth. */
export const everyBlock = <P>(blocks: Block<P>[]): Block<P>[] => blocks.flatMap((one) => [one, ...(one.kind === 'list' ? one.items.flatMap(everyBlock) : one.kind === 'quote' ? everyBlock(one.blocks) : [])])
/** The words alone, with an empty line between blocks. Each row of a table is a line. */
export const wordsOf = <P>(blocks: Block<P>[]): string => everyBlock(blocks).flatMap((one) => ('words' in one ? [saidIn(one.words)] : one.kind === 'code' ? [one.text] : one.kind === 'table' ? [[one.head, ...one.rows].map((row) => row.map(saidIn).filter(Boolean).join(' ')).filter(Boolean).join('\n')] : [])).join('\n\n')
const linkedIn = (words: Words[]) => words.flatMap(({ href }) => (href === undefined ? [] : [href]))
export const linksOf = <P>(blocks: Block<P>[]) => [...new Set(everyBlock(blocks).flatMap((one) => ('words' in one ? linkedIn(one.words) : one.kind === 'table' ? [one.head, ...one.rows].flat().flatMap(linkedIn) : [])))]
export const picturesOf = <P>(blocks: Block<P>[]) => everyBlock(blocks).flatMap((one) => (one.kind === 'picture' ? [one.picture] : []))

/** Makes the first place that says these words a link, unless it's a heading or already is one. Gives nothing if no place does. */
export function linkWords(markdown: string, words: string, href: string): string | undefined {
  const wanted = new RegExp(`(?<![\\p{L}\\p{N}])${words.trim().replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu')
  let done = false
  const inWords = (all: Words[]) => all.flatMap((one): Words[] => {
    const found = done || one.href !== undefined || one.code ? null : wanted.exec(one.text)
    if (!found) return [one]
    done = true
    return [{ ...one, text: one.text.slice(0, found.index) }, { ...one, text: found[0], href }, { ...one, text: one.text.slice(found.index + found[0].length) }]
  })
  const look = (blocks: Block[]): Block[] => blocks.map((one) => (one.kind === 'paragraph' ? { ...one, words: inWords(one.words) } : one.kind === 'list' ? { ...one, items: one.items.map(look) } : one.kind === 'quote' ? { ...one, blocks: look(one.blocks) } : one.kind === 'table' ? { ...one, rows: one.rows.map((row) => row.map(inWords)) } : one))
  const blocks = words.trim() ? look(richOf(markdown).blocks) : []
  return done ? writeRich(blocks) : undefined
}

/** Says what a picture shows, everywhere that it is in here. Gives nothing if it isn't. */
export function describeIn(markdown: string, id: string, alt: string): string | undefined {
  let done = false
  const look = (blocks: Block[]): Block[] => blocks.map((one) => {
    if (one.kind === 'picture' && one.picture.id === id) { done = true; return { ...one, picture: { id, alt } } }
    return one.kind === 'list' ? { ...one, items: one.items.map(look) } : one.kind === 'quote' ? { ...one, blocks: look(one.blocks) } : one
  })
  const blocks = look(richOf(markdown).blocks)
  return done ? writeRich(blocks) : undefined
}

/** What an agent wrote that rich text can't hold. It would only show as the letters it's written with. */
export function richTrouble(markdown: string): string[] {
  const found = new Set<string>()
  const look = (node: Nodes, inCell = false) => {
    if (node.type === 'html') found.add(`HTML isn’t used here, so ${node.value.split('\n')[0]!.slice(0, 40)} would show as it’s written. Use Markdown. How things look is up to the website’s code.`)
    if (node.type === 'image' && !pictureAt(node.url)) found.add(`The picture ${node.url.slice(0, 80)} isn’t in the media library. Add it with add_media, then write ![what it shows](/media/its-id).`)
    if (node.type === 'definition') found.add(`Links aren’t written apart from their words here, such as [${node.label}]: ${node.url.slice(0, 60)}. Write [the words](the address).`)
    if (node.type === 'heading' && !/^ *#/.test(markdown.slice(node.position!.start.offset))) found.add('Start a heading with ##, because a line of = or - under it isn’t one here.')
    if (node.type === 'image' && inCell) found.add('A cell of a table holds only words. Put the picture above or below the table.')
    if ('children' in node) node.children.forEach((one) => look(one, inCell || node.type === 'tableCell'))
  }
  try { look(fromMarkdown(markdown, TABLES)) } catch { found.add('There are too many lists or quotes inside each other.') }
  return [...found]
}
