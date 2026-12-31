// Rich text in a shared draft. It's a tree in the form that ProseMirror's Yjs binding reads and writes, so what someone types goes straight in, and an agent's Markdown changes only what's different.
import { diff } from 'lib0/diff/patience'
import { readRich, writeRich, type Align, type Block, type Words } from 'wiblet/rich'
import * as Y from 'yjs'
import { wordChanges } from './shared.ts'

type Look = Record<string, object | null>
type Run = { insert: string; attributes?: Look }
export interface Part { name: string; attributes: Record<string, unknown>; inside: (Part | Run[])[] }
const isPart = (one: Part | Run[] | undefined): one is Part => !!one && !Array.isArray(one)

/** What each kind of part has when nothing else is said. */
const USUAL: Record<string, Record<string, unknown>> = { heading: { level: 2 }, ordered_list: { start: 1 }, code_block: { language: '' }, picture: { id: '', alt: '', caption: '' }, table: { align: '' } }

function wordsTo(words: Words[]): Part['inside'] {
  const inside: Part['inside'] = []
  let runs: Run[] = []
  const flush = () => { if (runs.length) inside.push(runs); runs = [] }
  for (const { text, bold, italic, code, href } of words) for (const [index, line] of text.split('\n').entries()) {
    if (index) { flush(); inside.push({ name: 'hard_break', attributes: {}, inside: [] }) }
    const attributes: Look = { ...(href !== undefined && { link: { href } }), ...(bold && { strong: {} }), ...(italic && { em: {} }), ...(code && { code: {} }) }
    if (line) runs.push({ insert: line, ...(Object.keys(attributes).length && { attributes }) })
  }
  flush()
  return inside
}
const EMPTY: Part = { name: 'paragraph', attributes: {}, inside: [] }
export const partsTo = (blocks: Block[]): Part[] => blocks.map((one): Part => {
  if (one.kind === 'paragraph') return { name: 'paragraph', attributes: {}, inside: wordsTo(one.words) }
  if (one.kind === 'heading') return { name: 'heading', attributes: { level: one.level }, inside: wordsTo(one.words) }
  // The editor's items start with a paragraph, even if there's nothing in it.
  if (one.kind === 'list') return { name: one.ordered ? 'ordered_list' : 'bullet_list', attributes: one.ordered ? { start: one.start } : {}, inside: one.items.map((item) => ({ name: 'list_item', attributes: {}, inside: [...(item[0]?.kind === 'paragraph' ? [] : [EMPTY]), ...partsTo(item)] })) }
  if (one.kind === 'quote') return { name: 'quote', attributes: {}, inside: partsTo(one.blocks) }
  if (one.kind === 'code') return { name: 'code_block', attributes: { language: one.language }, inside: one.text ? [[{ insert: one.text }]] : [] }
  if (one.kind === 'picture') return { name: 'picture', attributes: { ...one.picture, caption: one.caption }, inside: [] }
  if (one.kind === 'table') return { name: 'table', attributes: { align: one.align.some(Boolean) ? one.align.map((side) => side ?? '').join() : '' }, inside: [one.head, ...one.rows].map((row) => ({ name: 'table_row', attributes: {}, inside: row.map((cell) => ({ name: 'table_cell', attributes: {}, inside: wordsTo(cell) })) })) }
  return { name: 'rule', attributes: {}, inside: [] }
})

const runsIn = (text: Y.XmlText) => (text.toDelta() as Run[]).filter((one) => typeof one.insert === 'string')
function wordsFrom(element: Y.XmlElement): Words[] {
  return element.toArray().flatMap((one): Words[] => {
    if (one instanceof Y.XmlText) return runsIn(one).map(({ insert, attributes = {} }) => {
      const { href } = (attributes.link ?? {}) as { href?: string }
      return { text: insert, ...(attributes.strong && { bold: true as const }), ...(attributes.em && { italic: true as const }), ...(attributes.code && { code: true as const }), ...(href !== undefined && { href }) }
    })
    return one instanceof Y.XmlElement && one.nodeName === 'hard_break' ? [{ text: '\n' }] : []
  })
}
const elementsIn = (parent: Y.XmlFragment) => parent.toArray().filter((one): one is Y.XmlElement => one instanceof Y.XmlElement)
/** Which side each column of a table is on, as the draft keeps it: "left,,right". */
export const sidesOf = (align: string): Align[] => align.split(',').map((side) => (side === 'left' || side === 'center' || side === 'right' ? side : null))
const said = (element: Y.XmlElement, name: string) => String((element.getAttribute(name) as unknown) ?? '')
export const blocksFrom = (parent: Y.XmlFragment, deep = 0): Block[] => parent.toArray().flatMap((one): Block[] => {
  // Nobody goes this deep by typing.
  if (!(one instanceof Y.XmlElement) || deep > 200) return []
  const kind = one.nodeName
  if (kind === 'paragraph') return [{ kind, words: wordsFrom(one) }]
  if (kind === 'heading') return [{ kind, level: Math.max(2, Math.min(Number(said(one, 'level')) || 2, 4)) as 2 | 3 | 4, id: '', words: wordsFrom(one) }]
  if (kind === 'bullet_list' || kind === 'ordered_list') return [{ kind: 'list', ordered: kind === 'ordered_list', start: Number(said(one, 'start') || 1), items: one.toArray().flatMap((item) => (item instanceof Y.XmlElement ? [blocksFrom(item, deep + 1)] : [])) }]
  if (kind === 'quote') return [{ kind, blocks: blocksFrom(one, deep + 1) }]
  if (kind === 'code_block') return [{ kind: 'code', language: said(one, 'language'), text: wordsFrom(one).map(({ text }) => text).join('') }]
  if (kind === 'picture') return [{ kind, picture: { id: said(one, 'id'), alt: said(one, 'alt') }, caption: said(one, 'caption') }]
  if (kind === 'table') { const [head = [], ...rows] = elementsIn(one).map((row) => elementsIn(row).map(wordsFrom)); return [{ kind, align: sidesOf(said(one, 'align')), head, rows }] }
  return kind === 'rule' ? [{ kind: 'line' }] : []
})

/** The Markdown that each shared text says, until it changes. */
const known = new WeakMap<Y.XmlFragment, { says?: string }>()
export function markdownIn(shared: Y.XmlFragment) {
  let one = known.get(shared)
  if (!one) { const mine = one = {} as { says?: string }; known.set(shared, mine); shared.observeDeep(() => { delete mine.says }) }
  return (one.says ??= writeRich(blocksFrom(shared)))
}

const partFrom = (element: Y.XmlElement): Part => ({ name: element.nodeName, attributes: { ...USUAL[element.nodeName], ...element.getAttributes() }, inside: element.toArray().flatMap((one): Part['inside'] => (one instanceof Y.XmlElement ? [partFrom(one)] : one instanceof Y.XmlText && one.length ? [runsIn(one)] : [])) })
/** The same for two parts that are the same, whatever order things are said in. */
const keyOf = (one: Part | Run[]): string => (isPart(one)
  ? JSON.stringify([one.name, Object.entries({ ...USUAL[one.name], ...one.attributes }).sort(([a], [b]) => (a < b ? -1 : 1)), one.inside.map(keyOf)])
  : JSON.stringify(one.map(({ insert, attributes = {} }) => [insert, Object.entries(attributes).filter(([, value]) => value).sort(([a], [b]) => (a < b ? -1 : 1))])))

function made(one: Part | Run[]): Y.XmlElement | Y.XmlText {
  if (!isPart(one)) { const text = new Y.XmlText(); text.applyDelta(one); return text }
  const element = new Y.XmlElement(one.name)
  for (const [name, value] of Object.entries(one.attributes)) element.setAttribute(name, value as string)
  if (one.inside.length) element.insert(0, one.inside.map(made))
  return element
}

const LOOKS = ['link', 'strong', 'em', 'code'] as const
function rewriteRuns(text: Y.XmlText, runs: Run[]) {
  const words = runs.map(({ insert }) => insert).join('')
  for (const { index, remove, insert } of wordChanges(runsIn(text).map(({ insert }) => insert).join(''), words).reverse()) { text.delete(index, remove); if (insert) text.insert(index, insert, {}) }
  // Now it says the right thing, and only how it looks can be wrong.
  const lookAt = (all: Run[]) => { let at = 0; return all.map(({ insert, attributes = {} }) => { const from = at; at += insert.length; return { from, to: at, attributes } }) }
  const now = lookAt(runsIn(text))
  for (const { from, to, attributes } of lookAt(runs)) for (const one of now) {
    const [start, end] = [Math.max(from, one.from), Math.min(to, one.to)]
    const wrong = Object.fromEntries(LOOKS.filter((look) => JSON.stringify(one.attributes[look] ?? null) !== JSON.stringify(attributes[look] ?? null)).map((look) => [look, attributes[look] ?? null]))
    if (start < end && Object.keys(wrong).length) text.format(start, end - start, wrong)
  }
}

const saidBy = (one: Part | Run[]): string => (isPart(one) ? one.inside.map(saidBy).join(' ') : one.map(({ insert }) => insert).join(''))
const wordSet = (one: Part | Run[]) => new Set(saidBy(one).match(/[\p{L}\p{N}]+/gu) ?? [])
const alike = (a: Part | Run[], b: Part | Run[]) => {
  if (isPart(a) !== isPart(b) || isPart(a) && isPart(b) && a.name !== b.name) return 0
  const [x, y] = [wordSet(a), wordSet(b)]
  let both = 0
  for (const one of x) if (y.has(one)) both++
  return (both + 0.01) / (Math.max(x.size, y.size) + 0.01)
}

/** Whether there's nothing in it that Markdown can say, such as a paragraph that someone has only just started. */
const isBlank = (one: Part | Run[]): boolean => (!isPart(one) ? !one.length : /^(paragraph|heading|code_block|table)$/.test(one.name) ? !saidBy(one).trim() : one.name === 'picture' ? !one.attributes.id : /^(bullet_list|ordered_list|list_item|quote)$/.test(one.name) && one.inside.every(isBlank))

/** Makes some shared parts say this. What's the same stays, and what's nearly the same is changed inside, so anyone typing there keeps their place. What's blank stays too, because someone may be about to type there, unless it's to be clean. */
function rewriteParts(parent: Y.XmlFragment, given: (Part | Run[])[], clean: boolean) {
  const wanted = given.filter((one) => !isBlank(one))
  const says = (shared: unknown) => (shared instanceof Y.XmlElement ? partFrom(shared) : runsIn(shared as Y.XmlText))
  const all = parent.toArray() as (Y.XmlElement | Y.XmlText)[]
  const drop = (shared: Y.XmlElement | Y.XmlText) => parent.delete(parent.toArray().indexOf(shared), 1)
  if (clean) for (const one of all) if (isBlank(says(one))) drop(one)
  const old = all.map((shared) => ({ shared, says: says(shared) })).filter((one) => !isBlank(one.says))
  /** Which old part each new one is, or comes from. They stay in order, because a part can't be moved. */
  const from: (typeof old[number] | undefined)[] = []
  const same = new Set<number>()
  let [last, grown] = [0, 0]
  const upTo = (index: number) => { for (; last < index; last++) { same.add(from.length); from.push(old[last]) } }
  for (const { index, remove, insert } of diff(old.map(({ says }) => keyOf(says)), wanted.map(keyOf))) {
    upTo(index)
    const before = old.slice(index, index + remove.length)
    const next = wanted.slice(index + grown, index + grown + insert.length)
    if (before.length === next.length) next.forEach((one, at) => from.push(alike(before[at]!.says, one) ? before[at] : undefined))
    else {
      let first = 0
      for (const one of next) {
        const best = before.map(({ says }, place) => ({ place, how: place < first ? 0 : alike(says, one) })).sort((a, b) => b.how - a.how || a.place - b.place)[0]
        const found = !!best && best.how > 0.4
        from.push(found ? before[best.place] : undefined)
        if (found) first = best.place + 1
      }
    }
    last = index + remove.length
    grown += insert.length - remove.length
  }
  upTo(old.length)

  for (const one of old) if (!from.includes(one)) drop(one.shared)
  let before: Y.XmlElement | Y.XmlText | undefined
  wanted.forEach((one, at) => {
    const found = from[at]?.shared
    if (!found) {
      const next = made(one)
      parent.insert(before ? parent.toArray().indexOf(before) + 1 : 0, [next])
      before = next
      return
    }
    before = found
    if (same.has(at)) return
    if (isPart(one)) {
      const element = found as Y.XmlElement
      for (const [name, value] of Object.entries(one.attributes)) if ((element.getAttribute(name) as unknown) !== value) element.setAttribute(name, value as string)
      rewriteParts(element, one.inside, clean)
    } else rewriteRuns(found as Y.XmlText, one)
  })
  // The editor's items start with a paragraph, and it takes out one that doesn't.
  if (parent instanceof Y.XmlElement && parent.nodeName === 'list_item') { const first = parent.get(0); if (!(first instanceof Y.XmlElement && first.nodeName === 'paragraph')) parent.insert(0, [made(EMPTY)]) }
}

/** Makes a shared text say this Markdown, with as little change as it takes. */
export function rewriteRich(shared: Y.XmlFragment, markdown: string, clean = false) {
  // While it isn't in a draft yet, there's nothing in it to read.
  if (!shared.doc) return void shared.insert(0, partsTo(readRich(markdown)).map(made))
  if (clean || writeRich(blocksFrom(shared)) !== markdown) rewriteParts(shared, partsTo(readRich(markdown)), clean)
  // Yjs doesn't say when something changes in the same step that made it.
  delete known.get(shared)?.says
}

/** Forgets what the shared texts in some changes say. Yjs tells a whole draft of a change before it tells each part. */
export const richChanged = (events: { target: unknown }[]) => { for (const { target } of events) { const around = target instanceof Y.AbstractType ? richAround(target) : undefined; if (around) delete known.get(around)?.says } }

/** How many letters come before a place in some rich text, counted over all of its words. */
export function lettersBefore(shared: Y.XmlFragment, type: Y.AbstractType<unknown>, index: number): number | undefined {
  let before = 0
  const look = (one: Y.XmlFragment): boolean => {
    for (const [at, child] of one.toArray().entries()) {
      if (one === type && at === index) return true
      if (child instanceof Y.XmlText) { if (child === type) { before += index; return true } before += child.length } else if (child instanceof Y.XmlFragment && look(child)) return true
    }
    return one === type
  }
  return look(shared) ? before : undefined
}
/** The rich text that part of a draft is in. */
export function richAround(type: Y.AbstractType<unknown>): Y.XmlFragment | undefined {
  let one: Y.AbstractType<unknown> | null = type
  while (one && !(one instanceof Y.XmlFragment && !(one instanceof Y.XmlElement))) one = one.parent as Y.AbstractType<unknown> | null
  return one ?? undefined
}
/** The end of the last words in part of some rich text. */
export function lastWords(one: unknown): { text: Y.Text; index: number } | undefined {
  if (one instanceof Y.XmlText) return { text: one, index: one.length }
  if (one instanceof Y.XmlFragment) for (const child of one.toArray().reverse()) { const found = lastWords(child); if (found) return found }
}
