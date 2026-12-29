// Rich text in a shared draft. It's a tree in the form that ProseMirror's Yjs binding reads and writes, so what someone types goes straight in, and an agent's Markdown changes only what's different.
import { diff } from 'lib0/diff/patience'
import { readRich, writeRich, type Block, type Words } from 'wiblet/rich'
import * as Y from 'yjs'
import { wordChanges } from './shared.ts'

type Look = Record<string, object | null>
type Run = { insert: string; attributes?: Look }
export interface Part { name: string; attributes: Record<string, unknown>; inside: (Part | Run[])[] }
const isPart = (one: Part | Run[] | undefined): one is Part => !!one && !Array.isArray(one)

/** What each kind of part has when nothing else is said. */
const USUAL: Record<string, Record<string, unknown>> = { heading: { level: 2 }, ordered_list: { start: 1 }, code_block: { language: '' }, picture: { id: '', alt: '', caption: '' } }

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
const said = (element: Y.XmlElement, name: string) => String((element.getAttribute(name) as unknown) ?? '')
export const blocksFrom = (parent: Y.XmlFragment): Block[] => parent.toArray().flatMap((one): Block[] => {
  if (!(one instanceof Y.XmlElement)) return []
  const kind = one.nodeName
  if (kind === 'paragraph') return [{ kind, words: wordsFrom(one) }]
  if (kind === 'heading') return [{ kind, level: Math.max(2, Math.min(Number(said(one, 'level')) || 2, 4)) as 2 | 3 | 4, id: '', words: wordsFrom(one) }]
  if (kind === 'bullet_list' || kind === 'ordered_list') return [{ kind: 'list', ordered: kind === 'ordered_list', start: Number(said(one, 'start') || 1), items: one.toArray().flatMap((item) => (item instanceof Y.XmlElement ? [blocksFrom(item)] : [])) }]
  if (kind === 'quote') return [{ kind, blocks: blocksFrom(one) }]
  if (kind === 'code_block') return [{ kind: 'code', language: said(one, 'language'), text: wordsFrom(one).map(({ text }) => text).join('') }]
  if (kind === 'picture') return [{ kind, picture: { id: said(one, 'id'), alt: said(one, 'alt') }, caption: said(one, 'caption') }]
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

/** Makes some shared parts say this. What's the same stays, and what's nearly the same is changed inside, so anyone typing there keeps their place. */
function rewriteParts(parent: Y.XmlFragment, wanted: (Part | Run[])[]) {
  // An empty text has nothing in it to keep.
  parent.toArray().forEach((one, index, all) => { const at = index - all.slice(0, index).filter((each) => each instanceof Y.XmlText && !each.length).length; if (one instanceof Y.XmlText && !one.length) parent.delete(at, 1) })
  const old = parent.toArray().map((shared) => ({ shared, says: shared instanceof Y.XmlElement ? partFrom(shared) : runsIn(shared as Y.XmlText) }))
  const changes = diff(old.map(({ says }) => keyOf(says)), wanted.map(keyOf))
  let grown = 0
  const plan = changes.map(({ index, remove, insert }) => { const from = index + grown; grown += insert.length - remove.length; return { index, remove: remove.length, next: wanted.slice(from, from + insert.length) } })
  for (const { index, remove, next } of plan.reverse()) {
    const before = old.slice(index, index + remove)
    /** Which old part each new one comes from. They stay in order, because a part can't be moved. */
    const from: (number | undefined)[] = next.map(() => undefined)
    if (before.length === next.length) before.forEach(({ says }, at) => { if (alike(says, next[at]!)) from[at] = at })
    else {
      let first = 0
      next.forEach((one, at) => {
        const best = before.map(({ says }, place) => ({ place, how: place < first ? 0 : alike(says, one) })).sort((a, b) => b.how - a.how || a.place - b.place)[0]
        if (best && best.how > 0.4) { from[at] = best.place; first = best.place + 1 }
      })
    }
    const kept = new Set(from)
    let at = index
    let old_ = 0
    const drop = (until: number) => { for (; old_ < until; old_++) if (!kept.has(old_)) parent.delete(at, 1) }
    next.forEach((one, place) => {
      const source = from[place]
      if (source === undefined) return parent.insert(at++, [made(one)])
      drop(source)
      const { shared } = before[source]!
      if (isPart(one)) {
        const element = shared as Y.XmlElement
        for (const [name, value] of Object.entries(one.attributes)) if ((element.getAttribute(name) as unknown) !== value) element.setAttribute(name, value as string)
        rewriteParts(element, one.inside)
      } else rewriteRuns(shared as Y.XmlText, one)
      old_ = source + 1
      at++
    })
    drop(before.length)
  }
}

/** Makes a shared text say this Markdown, with as little change as it takes. */
export function rewriteRich(shared: Y.XmlFragment, markdown: string) {
  // While it isn't in a draft yet, there's nothing in it to read.
  if (!shared.doc) return void shared.insert(0, partsTo(readRich(markdown)).map(made))
  if (writeRich(blocksFrom(shared)) !== markdown) rewriteParts(shared, partsTo(readRich(markdown)))
  // Yjs doesn't say when something changes in the same step that made it.
  delete known.get(shared)?.says
}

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
