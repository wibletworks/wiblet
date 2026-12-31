// What people set about a page in the admin, beside its words: its name, its address, whether search engines may have it, and the options that its code offers.
// The code says what each one starts with, and follows from then on, until someone changes it here. After that a new version of the code leaves it alone. No files and no network.
import type { Content, Field, Fields } from './index.ts'

/** What a page is called, and where it is. */
export const TITLE = 'page_title', ADDRESS = 'page_address'
export const isAbout = (name: string) => name === TITLE || name === ADDRESS

/** The id of what's set about the whole website, and of what's set about a collection. They're kept, published and undone like a page, and nobody visits them. */
export const SITE = '_site'
export const partId = (collection: string) => `_${collection}`
/** The same for a part of a plugin that people can write, such as a form. */
export const wordsId = (plugin: string, name: string) => `_${plugin}.${name}`
export const isPart = (id: string) => id.startsWith('_')

/** Whether a field is a setting. Those say what they start with, and work with nothing published. */
export const isSetting = (field: Field | undefined): field is Field & { start: unknown } => !!field && Object.hasOwn(field, 'start')
/** Whether a page's code has nothing in it for people to write. Its settings are still theirs. */
export const isOnlyCode = (fields: Fields) => Object.entries(fields).every(([name, field]) => isSetting(field) || /^(seo|nest)_/.test(name))

/** What each setting started with when the content was saved, beside the content. One that still says that was never changed, so it goes along with the code. */
export const STARTS = '~starts'

/** The same for the same value, however a database put its parts in order. */
const inOrder = (value: unknown): unknown => (Array.isArray(value) ? value.map(inOrder) : typeof value === 'object' && value ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, one]) => [name, inOrder(one)])) : value)
/** A few letters that stand for a value. It's only ever compared with others of the same setting. */
export function markOf(value: unknown) {
  let [a, b] = [0x811c9dc5, 0x1b873593]
  for (const letter of JSON.stringify(inOrder(value)) ?? '') { const code = letter.codePointAt(0)!; a = Math.imul(a ^ code, 16777619); b = Math.imul(b ^ code, 2654435761) ^ b >>> 13 }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}
const marksIn = (content: Content): Record<string, unknown> => { try { return JSON.parse(String(content[STARTS] ?? '{}')) as Record<string, unknown> } catch { return {} } }

/** Content as someone saved it once, before settings were kept like this. A box that nobody had ticked said the same as one that someone left empty on purpose, so it says nothing. */
export const asSaved = (content: Content): Content => { if (Object.hasOwn(content, STARTS) || content.seo_hidden !== false) return content; const { seo_hidden: _, ...rest } = content; return rest }

/** Which settings of some content someone changed. */
export function changedIn(content: Content) {
  const marks = marksIn(content)
  return (name: string) => content[name] !== undefined && marks[name] !== markOf(content[name])
}

/** What to keep beside some content, so that it can be told later which settings someone changed. Nothing if it has none. */
export function startsOf(fields: Fields, content: Content, saved: Content = {}) {
  const settings = Object.entries(fields).filter(([, field]) => isSetting(field))
  if (!settings.length) return
  const isChanged = changedIn(asSaved(saved))
  return JSON.stringify(Object.fromEntries(settings.map(([name, field]) => {
    const start = markOf((field as { start: unknown }).start)
    // Someone chose what the code says now too, before the code did. It stays theirs, whatever the code says next.
    return [name, isChanged(name) && markOf(content[name]) === start ? '' : start]
  })))
}
/** Content as it's kept and sent, with that beside it. */
export const withStarts = (fields: Fields, content: Content, saved?: Content): Content => { const starts = startsOf(fields, content, saved); return starts === undefined ? content : { ...content, [STARTS]: starts } }

/** Addresses that the website itself needs. */
const TAKEN = /^\/(_wiblet|_plugins|media|api)(\/|$)|^\/(robots\.txt|sitemap\.xml)$/
/** What's wrong with an address for a page, in words for whoever typed it. */
export function addressTrouble(address: string): string | undefined {
  if (address === '/') return 'That’s the home page’s address. Choose another.'
  if (!address.startsWith('/')) return 'Start the address with /, such as /about.'
  if (/[?#\s]/.test(address)) return 'An address can’t have a space, a ? or a # in it. Use - between words, such as /about-us.'
  if (address.length > 200 || address.endsWith('/') || address.includes('//') || address.includes('/.') || /[\\%<>"]/.test(address)) return 'Write the address like /about or /shop/about, with nothing after the last word.'
  if (TAKEN.test(address)) return 'Wiblet needs that address itself. Choose another.'
}
