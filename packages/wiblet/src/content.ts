// The rules for content. The admin and the website both use these, so they always agree.
import type { Content, Field, Fields, Link, ListField, Media, RichContent, Section, SectionsField, StartPicture } from './index.ts'
import { isNest, UNDER } from './nest.ts'
export { slugFrom } from './given.ts'
import { ADDRESS, addressTrouble, asSaved, changedIn, GIVEN, isAbout, isSetting, markOf, marksIn, STARTS, startsOf, TITLE } from './settings.ts'
import { everyBlock, linksOf, picturesOf, richOf, wordsOf, type Block } from './rich.ts'

export interface ContentProblem {
  /** Where it is, such as "heading" or "guides.0.title". */
  field: string
  message: string
  /** It's only that nobody has filled this in yet. */
  blank?: true
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isLink = (value: unknown): value is Link => isObject(value) && typeof value.label === 'string' && typeof value.href === 'string'

/** What's saved for a picture: which one, and what it shows. Both are empty when there's none. */
export interface MediaChoice { id: string; alt: string }
const isMediaChoice = (value: unknown): value is MediaChoice => isObject(value) && typeof value.id === 'string' && typeof value.alt === 'string'

/** Only the code can start a slot with a file. What people save always comes from the library. */
export const isStartPicture = (value: unknown): value is StartPicture => isObject(value) && typeof value.src === 'string' && typeof value.alt === 'string'
export const hasPicture = (value: unknown): boolean => isStartPicture(value) || typeof value === 'object' && value !== null && Object.values(value).some(hasPicture)

const MEDIA_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{12}-([1-9]\d{0,4})x([1-9]\d{0,4})\.(jpg|png|webp|gif|avif|svg)$/
/** A picture's id is also its file name. It holds a name, a check on what's in the file, and its size, so nothing has to look those up. */
export const isMediaId = (id: string) => id.length <= 120 && MEDIA_ID.test(id)
export function mediaSize(id: string) {
  const [, width, height] = MEDIA_ID.exec(id) ?? []
  return { width: Number(width), height: Number(height) }
}
// Narrower copies, so a phone doesn't download what a desktop needs. Which ones exist follows from the id alone.
const WIDTHS = [480, 960, 1600]
/** A drawing, which is sharp at any size. Whoever makes a preview of a shared page can't show one. */
export const isDrawing = (id: string) => id.endsWith('.svg')
const narrower = (id: string) => (id.endsWith('.gif') || isDrawing(id) ? [] : WIDTHS.filter((width) => width < mediaSize(id).width))
const copyName = (id: string, width: number) => id.replace(/\.([a-z]+)$/, `.${width}.$1`)
/** The files that hold a picture: itself first, then its narrower copies. */
export const mediaFiles = (id: string) => [id, ...narrower(id).map((width) => copyName(id, width))]
/** The id of the picture that a file belongs to. */
export function mediaOf(file: string) {
  const id = file.replace(/\.\d+(\.[a-z]+)$/, '$1')
  return isMediaId(id) && mediaFiles(id).includes(file) ? id : undefined
}
/** Every picture some content uses. */
export function mediaIn(content: unknown): string[] {
  // Rich text names its pictures by their address.
  if (typeof content === 'string') return [...content.matchAll(/\/media\/([a-z0-9-]+\.[a-z]+)/g)].flatMap(([, id]) => (isMediaId(id!) ? [id!] : []))
  if (Array.isArray(content)) return content.flatMap(mediaIn)
  if (!isObject(content)) return []
  return isMediaChoice(content) && isMediaId(content.id) ? [content.id] : Object.values(content).flatMap(mediaIn)
}

/** True when a browser can follow the address safely. It keeps out javascript: and the like. */
/** An address's path as people write it, such as /café. One that isn't written right stays as it is. */
export const readablePath = (path: string) => { try { return decodeURI(path) } catch { return path } }
export const isSafeHref = (href: string) => /^(https?:\/\/\S+|mailto:\S+|tel:\S+|#\S*|\/(?!\/)\S*)$/i.test(href)

/** Whether a field is one of Wiblet's own, for search engines, and not from the page's code. */
export const isSeo = (name: string) => name.startsWith('seo_')
/** Whether a field is from the page's code. The others are Wiblet's: what search engines get, what the page is called and where it is, and where an entry is in its collection. */
export const isOwn = (name: string) => !isSeo(name) && !isNest(name) && !isAbout(name)
/** Whether a field has words or pictures that the page shows. The others are settings. */
export const isContent = (name: string, field: Field) => isOwn(name) && !isSetting(field)

/** A day such as 2026-12-30, if there is one like that. */
export const isDay = (text: string) => /^[1-9]\d{3}-\d\d-\d\d$/.test(text) && new Date(`${text}T00:00Z`).toJSON()?.slice(0, 10) === text

/** Whether a field's value is changed as a whole, and not letter by letter. */
export const isPicked = ({ kind }: Field) => kind === 'entry' || kind === 'toggle' || kind === 'date' || kind === 'number' || kind === 'choice'

/** The fields that one item of a list has. Each kind of section has its own, and one that the code no longer has has none. */
export const itemFields = (field: ListField | SectionsField, item: Content): Fields | undefined => (field.kind === 'list' ? field.fields : typeof item.section === 'string' && Object.hasOwn(field.of, item.section) ? field.of[item.section]!.fields : undefined)
export const isMany = (field: Field | undefined): field is ListField | SectionsField => field?.kind === 'list' || field?.kind === 'sections'
/** What one item of a list is called. */
export const itemName = (field: ListField | SectionsField) => (field.kind === 'list' ? field.item : 'section')
/** Every field there is, also inside lists and sections. */
export const everyField = (fields: Fields): [string, Field][] => Object.entries(fields).flatMap(([name, field]): [string, Field][] => [[name, field], ...(field.kind === 'list' ? everyField(field.fields) : field.kind === 'sections' ? Object.values(field.of).flatMap((one) => everyField(one.fields)) : [])])
/** Changes each item of a list, and leaves out what the code has no fields for. */
export const eachItem = (field: ListField | SectionsField, items: Content[], change: (fields: Fields, item: Content, index: number) => Content): Content[] => items.flatMap((item, index) => {
  const fields = itemFields(field, item)
  return fields ? [{ ...(field.kind === 'sections' && { section: item.section }), ...change(fields, item, index) }] : []
})

const isNothing = (value: unknown) => value === '' || value === null

const empty = (field: Field): unknown => (field.kind === 'toggle' ? false : field.kind === 'choice' && !field.optional ? Object.keys(field.options)[0] : isMany(field) ? [] : field.kind === 'link' ? { label: '', href: '' } : field.kind === 'media' ? { id: '', alt: '' } : '')

function tidyValue(field: Field, value: unknown, asIs: boolean): unknown {
  if (field.kind === 'link') return isLink(value) ? { label: value.label, href: value.href } : undefined
  if (field.kind === 'media') return isMediaChoice(value) ? { id: value.id, alt: value.alt } : isStartPicture(value) ? value : undefined
  if (isMany(field)) return Array.isArray(value) ? eachItem(field, value.filter(isObject), (fields, item) => tidy(fields, item, field.kind === 'sections' ? field.of[item.section as string]!.start : {}, asIs)) : undefined
  if (field.kind === 'toggle') return typeof value === 'boolean' ? value : undefined
  if (field.kind === 'choice') return typeof value === 'string' && Object.hasOwn(field.options, value) ? value : field.optional && isNothing(value) ? '' : undefined
  // Words that are a day or a number stay, so a text field can change to one of these.
  if (field.kind === 'date') return isNothing(value) ? '' : typeof value === 'string' && isDay(value.trim()) ? value.trim() : undefined
  if (field.kind === 'number') return isNothing(value) ? '' : typeof value === 'string' ? numberIn(value) : Number.isFinite(value) ? value : undefined
  if (typeof value === 'number' && field.kind !== 'richText') return String(value)
  if (typeof value !== 'string') return
  // Words from a longer text become rich text as they are, so a field can change from one to the other.
  return field.kind === 'richText' && !asIs ? richOf(value).tidy : value
}

/** The number that someone typed, such as -4.5 or 1,200. */
export function numberIn(text: string) {
  const plain = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text.trim()) ? text.replaceAll(',', '') : text
  return /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(plain) && Number.isFinite(Number(plain)) ? Number(plain) : undefined
}

/** One value, fitted to the field that the code has now. */
export const fit = (field: Field, value: unknown) => tidyValue(field, value, true) ?? empty(field)

/** Whether a value says the same in this field, all the way down in a list. A new field that it doesn't have is fine. */
export const fitsIn = (field: Field, value: unknown): boolean => (isMany(field) ? Array.isArray(value) && value.filter(isObject).every((item) => Object.entries(itemFields(field, item) ?? {}).every(([name, one]) => !Object.hasOwn(item, name) || fitsIn(one, item[name]))) : tidyValue(field, value, true) !== undefined)

/** What a page is called and where it is, with this saved content. Without any, or where it says nothing, that's what the code says. */
export function aboutPage({ title, path, fields }: { title: string; path: string; fields: Fields }, content: Content = {}): { title: string; path: string } {
  const [name, address] = [TITLE, ADDRESS].map((one) => { const field = Object.hasOwn(fields, one) ? fields[one]! : undefined; return field && isSetting(field) && (String(tidy({ [one]: field }, asSaved(content))[one]).trim() || String(field.start)) })
  return { title: name || title, path: address || path }
}

/** A collection with what's set about it: what it's called, where its entries are, and what each of them starts with. Without any, that's what the code says. */
export function aboutCollection<One extends { title: string; path: string; fields: Fields; start: Content }>(one: One, part: Fields | undefined, content: Content | undefined): One {
  if (!part || !content) return one
  const says = tidy(part, asSaved(content))
  const its = Object.entries(one.fields).filter(([name, field]) => isSetting(field) && Object.hasOwn(part, name)).map(([name, field]) => [name, field, says[name]] as const)
  return {
    ...one, ...aboutPage({ title: one.title, path: one.path, fields: part }, content),
    fields: { ...one.fields, ...Object.fromEntries(its.map(([name, field, start]) => [name, { ...field, start }])) },
    start: { ...one.start, ...Object.fromEntries(its.map(([name, , start]) => [name, start])) },
  }
}

/** Fits saved content to the fields the code has now: new fields get their starting value, removed ones go. What nobody changed says what the code says now. */
export function tidy(fields: Fields, content: Content, start: Content = {}, /** Leaves rich text as it's written. A page reads it the same either way, and there may be hundreds of posts. */ asIs = false): Content {
  const isChanged = changedIn(content)
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    const says = isSetting(field) ? field.start : start[name]
    const [saved, code] = [() => tidyValue(field, content[name], asIs), () => tidyValue(field, says, asIs)]
    // The library has the code's picture, with smaller copies for phones. It's shown for as long as the code has the same one.
    const given = hasPicture(says) && content[name] !== undefined ? marksIn(content)[GIVEN + name] ?? '' : undefined
    return [name, (isChanged(name) || given !== undefined && (!given || given === markOf(asKept(field, says))) ? saved() ?? code() : code() ?? (isSetting(field) ? undefined : saved())) ?? empty(field)]
  }))
}
/** A value as it's saved in a field. */
export const asKept = (field: Field, value: unknown) => tidyValue(field, value, false) ?? empty(field)
/** Content as it's kept and sent, with what says which fields someone changed. For a page that has what its code starts with, and for an entry only its settings count. */
export const withStarts = (fields: Fields, content: Content, saved: Content, start?: Content): Content => { const starts = startsOf(fields, content, saved, start, asKept); return starts === undefined ? content : { ...content, [STARTS]: starts } }

/** What an <img> takes for a picture from the library. */
export function mediaSource(id: string, alt: string): Media {
  const { width, height } = mediaSize(id)
  const copies = narrower(id).map((width) => `/media/${copyName(id, width)} ${width}w`)
  return { src: `/media/${id}`, ...(copies.length && { srcSet: [...copies, `/media/${id} ${width}w`].join(', ') }), alt, width, height }
}
/** The picture from the library that a page's code starts with, if it's one of those and not a file. */
export const mediaAt = (src: string) => { const id = src.startsWith('/media/') ? src.slice(7) : ''; return isMediaId(id) ? id : undefined }

/** Rich text as the page's code gets it. Nothing is read until the code asks for it, because a list of posts seldom shows what's in them. */
function richForPage(markdown: string): RichContent {
  const ready = (blocks: Block[]): Block<Media>[] => blocks.map((one) => (one.kind === 'picture' ? { ...one, picture: mediaSource(one.picture.id, one.picture.alt) }
    : one.kind === 'list' ? { ...one, items: one.items.map(ready) } : one.kind === 'quote' ? { ...one, blocks: ready(one.blocks) } : one))
  let blocks: Block<Media>[] | undefined
  return { get blocks() { return (blocks ??= ready(richOf(markdown).blocks)) }, get text() { return wordsOf(richOf(markdown).blocks) } }
}
/** The first words and the first picture of some rich text, for search engines. */
export function richStart(markdown: string) {
  const all = everyBlock(richOf(markdown).blocks)
  const words = all.flatMap((one) => (one.kind === 'paragraph' ? [one.words.map(({ text }) => text).join('')] : [])).join(' ')
  const [picture] = picturesOf(all)
  return { words, picture: picture && mediaSource(picture.id, picture.alt) }
}

/** The content as the page's code gets it, with each picture ready for an <img>. */
export function forPage(fields: Fields, content: Content): Content {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    if (field.kind === 'list') return [name, (content[name] as Content[]).map((item) => forPage(field.fields, item))]
    if (field.kind === 'sections') return [name, (content[name] as Content[]).map((item) => { const { fields, component } = field.of[item.section as string] as Section; return { section: item.section, content: forPage(fields, item), component } })]
    if (field.kind === 'richText') return [name, richForPage(content[name] as string)]
    if (field.kind === 'date' || field.kind === 'number' || field.kind === 'choice') return [name, content[name] === '' ? undefined : content[name]]
    if (field.kind !== 'media') return [name, content[name]]
    const picture = content[name] as MediaChoice | StartPicture
    const alt = field.decorative ? '' : picture.alt
    // A slot added to a page that's already live shows the code's own file until the page is published again.
    if (isStartPicture(picture)) return [name, { ...picture, alt } satisfies Media]
    const { id } = picture
    return [name, isMediaId(id) ? mediaSource(id, alt) : undefined]
  }))
}

/** What's wrong with the shape of some content. A draft with one of these can't be saved. */
/** The most characters any one text value can hold. A draft is kept in one process and drawn there, so an unbounded field could hold up everyone. The page's own `max` is a smaller, friendlier limit on top of this. */
export const MAX_FIELD = 100_000
const tooLong = (value: string) => value.length > MAX_FIELD
const TOO_LONG = `This is too long. The most is ${MAX_FIELD.toLocaleString('en')} characters.`

export function shapeProblems(fields: Fields, content: Content, whole = false, at = ''): ContentProblem[] {
  const problems: ContentProblem[] = []
  const names = Object.keys(fields).join(', ')
  for (const [name, value] of Object.entries(content)) {
    if (name === STARTS && !at) continue
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    const path = at + name
    if (!field) problems.push({ field: path, message: `There is no field called "${name}". The fields are: ${names}.` })
    else if (field.kind === 'link') {
      if (!isLink(value)) problems.push({ field: path, message: 'A link needs a "label" and an "href", both text.' })
      else if (tooLong(value.label) || tooLong(value.href)) problems.push({ field: path, message: TOO_LONG })
    } else if (field.kind === 'media') {
      if (!isMediaChoice(value) || (value.id && !isMediaId(value.id))) problems.push({ field: path, message: 'A picture needs an "id" from list_media and an "alt" that says what it shows, both text. An empty id means none.' })
      else if (tooLong(value.alt)) problems.push({ field: path, message: TOO_LONG })
    } else if (field.kind === 'list') {
      if (!Array.isArray(value) || !value.every(isObject)) problems.push({ field: path, message: `This has to be a list of ${field.item}s, each with: ${Object.keys(field.fields).join(', ')}.` })
      else value.forEach((item, index) => problems.push(...shapeProblems(field.fields, item, true, `${path}.${index}.`)))
    } else if (field.kind === 'sections') {
      if (!Array.isArray(value) || !value.every(isObject)) problems.push({ field: path, message: `This has to be a list of sections, each with "section", which is one of: ${Object.keys(field.of).join(', ')}, and that one’s fields.` })
      else value.forEach(({ section, ...item }, index) => {
        const its = itemFields(field, { section })
        if (its) problems.push(...shapeProblems(its, item, true, `${path}.${index}.`))
        else problems.push({ field: `${path}.${index}`, message: `"section" has to be one of: ${Object.keys(field.of).join(', ')}.` })
      })
    } else if (field.kind === 'toggle') {
      if (typeof value !== 'boolean') problems.push({ field: path, message: 'This has to be true or false.' })
    } else if (field.kind === 'choice') {
      if (!(typeof value === 'string' && Object.hasOwn(field.options, value)) && !(field.optional && isNothing(value))) problems.push({ field: path, message: `This has to be one of: ${Object.keys(field.options).join(', ')}${field.optional ? ', or an empty value for none' : ''}.` })
    } else if (field.kind === 'date') {
      if (!isNothing(value) && !(typeof value === 'string' && isDay(value))) problems.push({ field: path, message: 'This has to be a day such as 2026-12-30, or an empty value for none.' })
    } else if (field.kind === 'number') {
      if (!isNothing(value) && !Number.isFinite(value)) problems.push({ field: path, message: 'This has to be a number such as 12 or 4.5, not text, or an empty value for none.' })
    } else if (typeof value !== 'string') problems.push({ field: path, message: field.kind === 'richText' ? 'This has to be text, written as Markdown.' : 'This has to be text.' })
    else if (tooLong(value)) problems.push({ field: path, message: TOO_LONG })
  }
  if (whole) for (const [name, field] of Object.entries(fields)) if (!Object.hasOwn(content, name) && (at || isOwn(name)) && !isSetting(field)) problems.push({ field: at + name, message: 'This is missing. Send an empty value to leave it blank.' })
  return problems
}

/** What still has to be fixed before publishing. A draft with these can be saved. */
export function publishProblems(fields: Fields, content: Content, has: { entry: (id: string) => boolean; media: (id: string) => boolean }, at = ''): ContentProblem[] {
  const problems: ContentProblem[] = []
  const add = (name: string, message: string) => problems.push({ field: at + name, message })
  const blank = (name: string, message: string) => problems.push({ field: at + name, message, blank: true })
  for (const [name, field] of Object.entries(fields)) {
    const value = content[name]
    // What the code says itself is never in the way.
    if (isSetting(field) && (value === undefined || sameContent(value, field.start))) continue
    if (isMany(field)) {
      const items = value as Content[]
      if (!items.length && !field.optional) blank(name, `Add at least one ${itemName(field)}.`)
      if (field.max && items.length > field.max) add(name, `${items.length} is too many. The most is ${field.max}.`)
      items.forEach((item, index) => problems.push(...publishProblems(itemFields(field, item) ?? {}, item, has, `${at}${name}.${index}.`)))
    } else if (field.kind === 'link') {
      const { label, href } = value as Link
      if (!label.trim() && !href.trim()) { if (!field.optional) blank(name, 'Add the link’s words and where it goes.') }
      else if (!label.trim()) blank(name, 'Add the words for this link.')
      else if (!href.trim()) blank(name, 'Add where this link goes.')
      else if (!isSafeHref(href)) add(name, 'Start the address with https://, or with / for a page on this website.')
    } else if (field.kind === 'media') {
      const { id, alt } = value as MediaChoice
      if (!id) { if (!field.optional) blank(name, 'Choose a picture.') }
      else if (!has.media(id)) add(name, 'This picture isn’t in the media library any more. Choose another.')
      else if (!alt.trim() && !field.decorative) blank(name, 'Say what the picture shows, for people who can’t see it.')
    } else if (field.kind === 'richText') {
      const { blocks } = richOf(value as string)
      if (!blocks.length && !field.optional) blank(name, 'Fill this in.')
      for (const href of linksOf(blocks)) if (!isSafeHref(href)) add(name, `A link goes to “${href}”. Start the address with https://, or with / for a page on this website.`)
      const pictures = picturesOf(blocks)
      if (pictures.some(({ id }) => !has.media(id))) add(name, 'One of its pictures isn’t in the media library any more. Choose another.')
      else if (pictures.some(({ alt }) => !alt.trim())) blank(name, 'Say what each picture shows, for people who can’t see it.')
    } else if (field.kind === 'toggle') {
      // Both ways are an answer.
    } else if (field.kind === 'date' || field.kind === 'choice') {
      if (value === '' && !field.optional) blank(name, field.kind === 'date' ? 'Choose a day.' : 'Choose one.')
    } else if (field.kind === 'number') {
      if (typeof value !== 'number') { if (!field.optional) blank(name, 'Fill in a number.') }
      else if (field.whole && !Number.isInteger(value)) add(name, 'This has to be a whole number.')
      else if (field.min !== undefined && value < field.min) add(name, `The lowest this can be is ${field.min}.`)
      else if (field.max !== undefined && value > field.max) add(name, `The highest this can be is ${field.max}.`)
    } else if (field.kind === 'entry') {
      if (!value) { if (!field.optional) blank(name, 'Choose one.') }
      else if (!has.entry(value as string)) add(name, name === UNDER ? 'What this is under isn’t live. Publish that first, or move this somewhere else.' : 'This one isn’t published, so it can’t be shown here. Publish it first, or choose another.')
    } else {
      const text = value as string
      if (!text.trim() && !field.optional) blank(name, 'Fill this in.')
      // Only words that show on the page can be too long for it. A search engine cuts them itself.
      const trouble = name === ADDRESS && !at && text.trim() && isSetting(field) && text !== field.start ? addressTrouble(text) : undefined
      if (trouble) add(name, trouble)
      if (field.max && text.length > field.max && !isSeo(name)) add(name, `This is ${text.length - field.max} characters too long.`)
    }
  }
  return problems
}

/** Every rich text in some content, by its path. */
export const richIn = (fields: Fields, content: Content, at = ''): Record<string, string> => Object.assign({}, ...Object.entries(fields).map(([name, field]) => (
  field.kind === 'richText' ? { [at + name]: content[name] } : isMany(field) ? Object.assign({}, ...((content[name] ?? []) as Content[]).map((item, index) => richIn(itemFields(field, item) ?? {}, item, `${at}${name}.${index}.`))) : {})))

export const sameContent = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The last part of an entry's address: small letters, numbers and single dashes. */
export const isSlug = (text: string) => text.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text)

/** The first words of a longer text, cut at the end of a word. */
export function shorten(text: string, most = 155) {
  const words = text.replaceAll(/\s+/g, ' ').trim()
  if (words.length <= most) return words
  const cut = words.slice(0, most)
  return `${cut.slice(0, cut.lastIndexOf(' ') > most / 2 ? cut.lastIndexOf(' ') : most).replace(/[\s,;:.–-]+$/, '')}…`
}
