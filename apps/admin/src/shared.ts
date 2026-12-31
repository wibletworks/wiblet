// A draft that several people and agents can change at once. It's a Yjs document, which joins everyone's typing by itself. The admin's server and its screens both use this.
// Words are shared letter by letter. A list keeps each item by an id of its own with a number for its place, so moving one doesn't lose what someone is typing in it.
import { diff } from 'lib0/diff/patience'
import type { Content, Field, Fields, ListField, SectionsField } from 'wiblet'
import { asKept, fit, fitsIn, isMany, isPicked, itemFields, sameContent, tidy, type MediaChoice } from 'wiblet/content'
import { asksAbout, asSaved, settle, STARTS, startsOf } from 'wiblet/settings'
import * as Y from 'yjs'
import { lettersBefore, markdownIn, rewriteRich, richAround } from './rich.ts'

type Shared = Y.Map<unknown>
const PLACE = '~place'
type Many = ListField | SectionsField
/** Which kind of section an item is. It never changes, so another kind is another item. */
const kindOf = (item: Shared): Content => { const section = item.get('section'); return section === undefined ? {} : { section } }
const readItem = (field: Many, item: Shared, at?: string, view?: View): Content => ({ ...(field.kind === 'sections' && kindOf(item)), ...read(item, itemFields(field, kindOf(item))!, at, view).content })
const itemsOf = (map: Shared, field: Many) => inOrder(map).filter(([, item]) => itemFields(field, kindOf(item)))

export const contentOf = (doc: Y.Doc): Shared => doc.getMap('content')

/** What a draft says now, and where each part of it is kept. */
export interface View {
  content: Content
  /** By path, such as "heading", "guides.0.link" for a link's words, "guides.0.link.href" and "photo.alt". */
  texts: Map<string, Y.Text>
  /** Rich text, by path too. */
  rich: Map<string, Y.XmlFragment>
  slots: Map<string, { map: Shared; name: string; field: Field }>
  lists: Map<string, { map: Shared; ids: string[]; field: Many }>
  /** Fields that the draft has no place for yet, such as one that was just added to the code. */
  missing: string[]
}
export const emptyView = (): View => ({ content: {}, texts: new Map(), rich: new Map(), slots: new Map(), lists: new Map(), missing: [] })

const inOrder = (map: Shared) => [...map.entries()].filter((one): one is [string, Shared] => one[1] instanceof Y.Map).sort(([a, x], [b, y]) => placeOf(x) - placeOf(y) || (a < b ? -1 : 1))
const placeOf = (item: Shared) => Number(item.get(PLACE) ?? 0)

export function read(map: Shared, fields: Fields, at = '', view = emptyView()): View {
  const text = (value: unknown, path: string) => { if (!(value instanceof Y.Text)) { view.missing.push(path); return '' } view.texts.set(path, value); return value.toString() }
  view.content = Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    const path = at + name
    const value = map.get(name)
    if (!value && (isMany(field) || field.kind === 'link' || field.kind === 'media')) view.missing.push(path)
    view.slots.set(path, { map, name, field })
    if (isMany(field)) {
      const items = value instanceof Y.Map ? itemsOf(value, field) : []
      if (value instanceof Y.Map) view.lists.set(path, { map: value, ids: items.map(([id]) => id), field })
      return [name, items.map(([, item], index) => readItem(field, item, `${path}.${index}.`, { ...view }))]
    }
    if (isPicked(field)) return [name, fit(field, value)]
    if (field.kind === 'richText') {
      if (!(value instanceof Y.XmlFragment)) { view.missing.push(path); return [name, ''] }
      view.rich.set(path, value)
      return [name, markdownIn(value)]
    }
    if (field.kind === 'link') return [name, value instanceof Y.Map ? { label: text(value.get('label'), path), href: text(value.get('href'), `${path}.href`) } : { label: '', href: '' }]
    if (field.kind === 'media') return [name, value instanceof Y.Map ? { id: String(value.get('id') ?? ''), alt: text(value.get('alt'), `${path}.alt`) } : { id: '', alt: '' }]
    return [name, text(value, path)]
  }))
  return view
}

/** What a field that the code doesn't have says. What it's made of tells what it was. */
function plain(value: unknown): unknown {
  if (value instanceof Y.XmlFragment) return markdownIn(value)
  if (value instanceof Y.Text) return value.toString()
  if (!(value instanceof Y.Map)) return value
  // Only what's in a list has a place, so a list is what has those in it and has none itself.
  const items = value.has(PLACE) ? [] : inOrder(value).filter(([, item]) => item.has(PLACE))
  if (items.length || !value.size) return items.map(([, item]) => plain(item))
  return Object.fromEntries([...value.entries()].filter(([name]) => name !== PLACE).map(([name, one]) => [name, plain(one)]))
}
/** Everything in a draft, also what the code has no field or section for now. Another version of the code may have it, and then it has to be there. */
export const everythingIn = (map: Shared, fields: Fields): Content => withHidden(map, fields, read(map, fields).content)
function withHidden(map: Shared, fields: Fields, content: Content): Content {
  const all = { ...content }
  for (const [name, value] of map.entries()) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (!field) { if (name !== PLACE) all[name] = plain(value) } else if (isMany(field) && value instanceof Y.Map) {
      const shown = (content[name] as Content[]).values()
      all[name] = inOrder(value).map(([, item]) => { const its = itemFields(field, kindOf(item)); return its ? withHidden(item, its, shown.next().value!) : plain(item) })
    }
  }
  return all
}
/** Puts what the code has no place for in a new draft, from what was saved before. */
function hide(map: Shared, fields: Fields, saved: Content) {
  for (const [name, value] of Object.entries(saved)) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (!field) { if (!map.has(name)) map.set(name, shared(value)); continue }
    const list = map.get(name)
    if (!isMany(field) || !(list instanceof Y.Map) || !Array.isArray(value)) continue
    const shown = itemsOf(list, field).values()
    arrange((value.filter(isObject)).flatMap((one) => {
      const its = itemFields(field, one)
      if (!its) { const item = shared(one) as Shared; list.set(newId(list), item); return [item] }
      const item = shown.next().value?.[1]
      if (item) hide(item, its, one)
      return item ? [item] : []
    }))
  }
}
const isObject = (value: unknown): value is Content => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Some JSON as a part of a draft. If the code has a field for it again, that field writes it its own way. */
function shared(value: unknown): unknown {
  if (typeof value === 'string') return new Y.Text(value)
  if (Array.isArray(value)) return new Y.Map(value.filter(isObject).map((one, index) => { const item = shared(one) as Shared; item.set(PLACE, index + 1); return [`saved-${index}`, item] }))
  return isObject(value) ? new Y.Map(Object.entries(value).map(([name, one]) => [name, name === 'section' || name === 'id' ? one : shared(one)])) : value
}

/** What fields said while the code had them as another kind, such as a link that's now only text. It's kept in the draft beside the fields, as JSON. */
const WAS = '~was'
type Was = Record<string, { value: unknown; /** What the field got in its place. */ instead: unknown }>
const wasIn = (saved: Content): Was => { try { return JSON.parse(String(saved[WAS] ?? '{}')) as Was } catch { return {} } }
const isBlank = (value: unknown): boolean => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) ? !value.length : typeof value === 'object' && Object.values(value).every(isBlank))

/** What a saved draft says in the fields that the code has now. A field that's back to the kind it was says again what it said then. */
export function recall(fields: Fields, given: Content, start: Content): Content {
  const saved = asSaved(given)
  const was = wasIn(saved)
  const back = Object.entries(was).flatMap(([name, { value, instead }]) => { const field = Object.hasOwn(fields, name) ? fields[name] : undefined; return field && fitsIn(field, value) && (!fitsIn(field, saved[name]) || sameContent(fit(field, saved[name]), instead)) ? [[name, value]] : [] })
  return tidy(fields, { ...saved, ...Object.fromEntries(back) }, start)
}
/** Notes in the draft what its fields can't say in the kinds that the code has now. */
export function remember(map: Shared, fields: Fields, saved: Content, content: Content) {
  const was = wasIn(saved)
  for (const [name, field] of Object.entries(fields)) {
    if (!Object.hasOwn(saved, name)) continue
    if (!fitsIn(field, saved[name])) { if (isBlank(saved[name])) delete was[name]; else was[name] = { value: saved[name], instead: content[name] } }
    else if (was[name] && fitsIn(field, was[name].value)) delete was[name]
  }
  const words = Object.keys(was).length ? JSON.stringify(was) : ''
  const now = map.get(WAS)
  if (words ? !(now instanceof Y.Text) || now.toString() !== words : now !== undefined) { if (words) map.set(WAS, new Y.Text(words)); else map.delete(WAS) }
}

/** Notes in the draft what the code says in each field now, so it's known later which ones someone changed. */
export function rememberStarts(map: Shared, fields: Fields, content: Content, saved: Content, /** What a page starts with. An entry has nothing in the code. */ start?: Content) {
  noteStarts(map, startsOf(fields, content, saved, start, asKept))
}
export function noteStarts(map: Shared, starts: string | undefined) {
  const now = map.get(STARTS)
  if (starts === undefined || now instanceof Y.Text && now.toString() === starts) return
  map.set(STARTS, new Y.Text(starts))
}
/** Has a field say what the code says, and go along with it from then on. Or, without that, leaves it as it is and says that whoever's words those are has seen the code's. */
export function choose(map: Shared, fields: Fields, name: string, says: unknown, take: boolean) {
  const words = asKept(fields[name]!, says)
  if (take) writeField(map, name, fields[name]!, words, true)
  noteStarts(map, settle(String(map.get(STARTS) ?? '{}'), name, words, take))
}
/** Whether a draft still has to be told whose words a field keeps. */
export const isAsked = (map: Shared, content: Content, name: string, says: unknown) => asksAbout({ [name]: content[name], [STARTS]: String(map.get(STARTS) ?? '{}') }, name, says)

function part<Kind extends Y.Text | Y.XmlFragment | Shared>(map: Shared, name: string, kind: new () => Kind): Kind {
  const now = map.get(name)
  if (now instanceof kind) return now
  const made = new kind()
  map.set(name, made)
  return made
}

export interface Splice { index: number; remove: number; insert: string }
const PARAGRAPHS = /[^\n]*\n|[^\n]+/g
const WORDS = /[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu
function changesBy(parts: RegExp, from: string, to: string): Splice[] {
  const before = from.match(parts) ?? []
  let token = 0
  let index = 0
  return diff(before, to.match(parts) ?? []).map((change) => {
    for (; token < change.index; token++) index += before[token]!.length
    return { index, remove: change.remove.join('').length, insert: change.insert.join('') }
  })
}
/** What changed between two texts, by whole words: first which paragraphs, then which words in those. */
export const wordChanges = (from: string, to: string): Splice[] => changesBy(PARAGRAPHS, from, to).flatMap(({ index, remove, insert }) =>
  changesBy(WORDS, from.slice(index, index + remove), insert).map((change) => ({ ...change, index: index + change.index })))

/** Makes a text say something else and leaves alone what's the same, so that anyone typing in it keeps their place. */
export function rewrite(text: Y.Text, words: string) {
  const now = text.toString()
  if (now === words) return
  for (const { index, remove, insert } of wordChanges(now, words).reverse()) { text.delete(index, remove); text.insert(index, insert) }
}

/** The one place where someone typed, from what they saw before and after. */
export function typed(before: string, after: string, cursor = after.length): Splice {
  // The same letter twice in a row could be either one, so this goes by where the cursor ended up.
  const most = Math.min(before.length, after.length)
  let end = 0
  while (end < Math.min(most, after.length - cursor) && before.at(-1 - end) === after.at(-1 - end)) end++
  let start = 0
  while (start < most - end && before[start] === after[start]) start++
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++
  // An emoji is two characters long, and half of one means nothing.
  if (/[\ud800-\udbff]/.test(before[start - 1] ?? '')) start--
  if (end && /[\udc00-\udfff]/.test(before.at(-end) ?? '')) end--
  return { index: start, remove: before.length - end - start, insert: after.slice(start, after.length - end) }
}
/** Where a place in some words is after a change to them. */
export const moved = (at: number, { index, remove, insert }: Splice) => (at <= index ? at : at >= index + remove ? at + insert.length - remove : index + insert.length)
/** Where both ends of a highlight are after a change. What's put right beside it stays out of it. */
export const movedEnds = (at: number, from: number, change: Splice) => {
  const move = (one: number, other: number) => (one < other && one === change.index && !change.remove ? one + change.insert.length : moved(one, change))
  return [move(at, from), move(from, at)] as const
}

/** Puts what someone typed into a text that others may have changed since they saw it. */
export function type(text: Y.Text, saw: string, wrote: string, cursor?: number) {
  const change = typed(saw, wrote, cursor)
  const now = text.toString()
  const since = now === saw ? undefined : typed(saw, now)
  const from = since ? moved(change.index, since) : change.index
  const to = since ? Math.max(from, moved(change.index + change.remove, since)) : from + change.remove
  text.delete(from, to - from)
  text.insert(from, change.insert)
}

/** Makes a draft say this, with as little change as it takes. It only touches the fields that are given. */
export function write(map: Shared, fields: Fields, content: Content, /** Leaves nothing blank behind in rich text. */ clean = false) {
  for (const [name, value] of Object.entries(content)) if (Object.hasOwn(fields, name)) writeField(map, name, fields[name]!, value, clean)
}
export function writeField(map: Shared, name: string, field: Field, value: unknown, clean = false) {
  if (isMany(field)) return writeList(part(map, name, Y.Map), field, value as Content[], clean)
  if (isPicked(field)) { if (map.get(name) !== value) map.set(name, value); return }
  if (field.kind === 'link') {
    const { label, href } = value as { label: string; href: string }
    const link: Shared = part(map, name, Y.Map)
    rewrite(part(link, 'label', Y.Text), label)
    return rewrite(part(link, 'href', Y.Text), href)
  }
  if (field.kind === 'media') {
    const { id, alt } = value as MediaChoice
    const media: Shared = part(map, name, Y.Map)
    if (media.get('id') !== id) media.set('id', id)
    return rewrite(part(media, 'alt', Y.Text), alt)
  }
  if (field.kind === 'richText') return rewriteRich(part(map, name, Y.XmlFragment), value as string, clean)
  rewrite(part(map, name, Y.Text), value as string)
}

/** Nobody else makes the same one, because each copy of a draft has a number of its own and counts what it adds. */
const newId = ({ doc }: Shared) => `${doc!.clientID.toString(36)}-${Y.getState(doc!.store, doc!.clientID).toString(36)}`

/** Fills a new draft. Doing it again from the same content gives the very same draft, so whoever was typing in the first one can go on in the second. */
export function begin(doc: Y.Doc, fields: Fields, content: Content, /** What was saved, which may have more in it than the code has fields for. */ saved: Content = {}) {
  const own = doc.clientID
  doc.clientID = [...JSON.stringify([content, saved])].reduce((sum, one) => Math.imul(sum ^ one.codePointAt(0)!, 16777619) >>> 0, 2166136261)
  doc.transact(() => { write(contentOf(doc), fields, content); hide(contentOf(doc), fields, saved) })
  doc.clientID = own
}

function writeList(map: Shared, field: Many, values: Content[], clean: boolean) {
  const old = itemsOf(map, field).map(([id, item]) => ({ id, item, content: readItem(field, item), used: false }))
  const alike = (one: typeof old[number] | undefined, value: Content) => one && !one.used && (field.kind === 'list' || one.content.section === value.section)
  const take = (one: typeof old[number] | undefined) => { if (one) one.used = true; return one?.item }
  // The same item first, wherever it is now. Then whatever was in the same place, and then anything left.
  const found = values.map((value) => take(old.find((one) => !one.used && sameContent(one.content, value))))
  values.forEach((_, index) => { found[index] ??= alike(old[index], values[index]!) ? take(old[index]) : undefined })
  const items = values.map((value, index) => {
    const item = found[index] ?? take(old.find((one) => alike(one, value))) ?? newItem(map, field, value)
    write(item, itemFields(field, value) ?? {}, value, clean)
    return item
  })
  for (const one of old) if (!one.used) map.delete(one.id)
  arrange(items)
}

function newItem(map: Shared, field: Many, { section }: Content) {
  const item: Shared = new Y.Map()
  map.set(newId(map), item)
  if (field.kind === 'sections') item.set('section', section)
  return item
}

/** Gives items places that put them in this order, and changes as few as it can. */
function arrange(items: Shared[]) {
  let last = 0
  items.forEach((item, index) => {
    const now = item.get(PLACE) as number | undefined
    if (now === undefined || now <= last) {
      const next = items.slice(index + 1).map((one) => one.get(PLACE) as number | undefined).find((place) => place !== undefined && place > last)
      item.set(PLACE, next === undefined ? last + 1 : (last + next) / 2)
    }
    const place = placeOf(item)
    // After very many moves between the same two there's no number left between them.
    if (place <= last) return items.forEach((one, at) => one.set(PLACE, at + 1))
    last = place
  })
}

export function addItem({ map, field }: { map: Shared; field: Many }, content: Content) {
  const all = inOrder(map).map(([, one]) => one)
  const item = newItem(map, field, content)
  write(item, itemFields(field, content) ?? {}, content)
  arrange([...all, item])
}
export function moveItem({ map, ids }: { map: Shared; ids: string[] }, from: number, to: number) {
  const item = map.get(ids[from]!)
  if (!(item instanceof Y.Map)) return
  const all = inOrder(map).map(([, one]) => one).filter((one) => one !== item)
  // Sections of a kind that the code no longer has are in there too, and nobody sees them.
  const next = map.get(ids.filter((_, index) => index !== from)[to] ?? '')
  const at = next ? all.indexOf(next as Shared) : all.length
  all.splice(at, 0, item)
  const [before, after] = [all[at - 1], all[at + 1]]
  const place = before && after ? (placeOf(before) + placeOf(after)) / 2 : before ? placeOf(before) + 1 : placeOf(after!) - 1
  item.set(PLACE, place)
  if (before && place <= placeOf(before) || after && place >= placeOf(after)) all.forEach((one, at) => one.set(PLACE, at + 1))
}

/** Where someone's cursor is, said so that it stays with the words around it. The end of a highlight stays with the words before it. */
export const cursorAt = (text: Y.Text, index: number, isEnd = false): unknown => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index, isEnd ? -1 : 0))
export function cursorIn(doc: Y.Doc, cursor: unknown): { type: Y.AbstractType<unknown>; index: number } | undefined {
  const found = cursor ? Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(cursor), doc) : null
  return found ? { type: found.type as Y.AbstractType<unknown>, index: found.index } : undefined
}
/** Which field a cursor is in, and how many letters into it. In rich text that counts all of its words. */
export function placeOfCursor(doc: Y.Doc, { texts, rich }: View, cursor: unknown): { path: string; index: number; text?: Y.Text; rich?: Y.XmlFragment } | undefined {
  const found = cursorIn(doc, cursor)
  if (!found) return
  for (const [path, text] of texts) if (text === found.type) return { path, index: found.index, text }
  const around = richAround(found.type)
  for (const [path, one] of rich) if (one === around) return { path, index: lettersBefore(one, found.type, found.index) ?? 0, rich: one }
}

/** What someone else on a page tells the others. What they've highlighted goes from one place to the other. */
export interface Here { name: string; /** Their id, to know the same person in another tab. */ person?: string; /** An agent's is "Agent". */ colour?: number | string; at?: unknown; from?: unknown }

/** The messages between a screen and the server, each about one page. */
export const SAY = { open: 0, state: 1, update: 2, saved: 3, here: 4, leave: 5 } as const
