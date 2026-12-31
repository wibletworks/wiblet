// What people set about a page in the admin, beside its words: its name, its address, whether search engines may have it, and the options that its code offers.
// It also has the one rule for where the code's words and Wiblet's meet, which is the same for a page's words as for its settings: a field says what the code says until someone changes it here, and after that a new version of the code leaves it alone. No files and no network.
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

/** Beside a page's content: for each field, what the code said when someone wrote what's in it, as a few letters. One that still says just that was never changed, so it goes along with the code.
 * If the code says something else since, that comes after a dot, so it's known who came to say the same as the other: someone who puts the code's words back hands the field back to the code. With a = it's theirs although the code says the same. */
export const STARTS = '~starts'

/** Beside what a page starts with in the admin: for each field with a picture, what the code itself says, before that picture came into the library. The website can only tell by that whether it's still the same one. */
export const GIVEN = '~given '

/** The same for the same value, however a database put its parts in order. */
const inOrder = (value: unknown): unknown => (Array.isArray(value) ? value.map(inOrder) : typeof value === 'object' && value ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, one]) => [name, inOrder(one)])) : value)
/** A few letters that stand for a value. It's only ever compared with others of the same setting. */
export function markOf(value: unknown) {
  let [a, b] = [0x811c9dc5, 0x1b873593]
  for (const letter of JSON.stringify(inOrder(value)) ?? '') { const code = letter.codePointAt(0)!; a = Math.imul(a ^ code, 16777619); b = Math.imul(b ^ code, 2654435761) ^ b >>> 13 }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}
export const marksIn = (content: Content): Record<string, unknown> => { try { return JSON.parse(String(content[STARTS] ?? '{}')) as Record<string, unknown> } catch { return {} } }

/** Content as someone saved it once, before settings were kept like this. A box that nobody had ticked said the same as one that someone left empty on purpose, so it says nothing. */
export const asSaved = (content: Content): Content => { if (Object.hasOwn(content, STARTS) || content.seo_hidden !== false) return content; const { seo_hidden: _, ...rest } = content; return rest }

/** Whose a field's words are: the code's, or those of whoever changed them here. And then what the code said when they did, if that's known. */
export interface Whose { theirs: boolean; against?: string }
function whoseIn(content: Content, marks: Record<string, unknown>, name: string): Whose {
  const value = content[name]
  const mark = marks[name]
  if (value === undefined) return { theirs: false }
  if (typeof mark !== 'string') return { theirs: true }
  // This is how it was written once for one that's theirs although the code says the same.
  if (!mark) return { theirs: true, against: markOf(value) }
  if (mark[0] === '=') return { theirs: true, against: mark.slice(1) }
  const [against, now = against] = mark.split('.') as [string, string?]
  return { theirs: now !== markOf(value), against }
}
export function whose(content: Content) { const marks = marksIn(content); return (name: string) => whoseIn(content, marks, name) }
/** Which fields of some content someone changed. One that was saved before Wiblet kept this counts as changed. */
export function changedIn(content: Content) { const its = whose(content); return (name: string) => its(name).theirs }

/** What the code says in a field now. Settings have it with them, and a page's words are in what the page starts with. Nothing for the words of an entry, because the code has none for it. */
const codeSays = (name: string, field: Field, start: Content | undefined, fit: Fit): { says: unknown } | undefined => (isSetting(field) ? { says: field.start } : start && !/^nest_/.test(name) ? { says: fit(field, start[name]) } : undefined)
/** Fits a value to a field, as it's saved. content.ts has it, and needs this file itself. */
type Fit = (field: Field, value: unknown) => unknown

/** What to keep beside some content, so that it can be told later which fields someone changed, and what the code said then. Nothing if it has none. */
export function startsOf(fields: Fields, content: Content, saved: Content, start: Content | undefined, fit: Fit) {
  const its = whose(asSaved(saved))
  const marks = Object.entries(fields).flatMap(([name, field]): [string, string][] => {
    const code = codeSays(name, field, start, fit)
    if (!code) return []
    const now = markOf(code.says)
    const { theirs, against = now } = its(name)
    const given = marksIn({ [STARTS]: start?.[GIVEN] ?? '{}' })[name]
    if (!theirs) return [[name, now], ...(typeof given === 'string' ? [[GIVEN + name, given] as [string, string]] : [])]
    // Here the code came to say what they do. One that was saved before Wiblet kept this is taken to be the code's.
    if (markOf(content[name]) === now) return [[name, its(name).against === undefined ? now : `=${now}`]]
    return [[name, against === now ? now : `${against}.${now}`]]
  })
  return marks.length ? JSON.stringify(Object.fromEntries(marks)) : undefined
}
/** Notes that whoever's words those are has seen what the code says now. A field that says it too goes along with the code from then on. */
export const settle = (marks: string, name: string, says: unknown) => JSON.stringify({ ...marksIn({ [STARTS]: marks }), [name]: markOf(says) })
/** Content with something else kept beside some of its fields, or nothing. */
export const withMarks = (content: Content, marks: Record<string, unknown>): Content => ({ ...content, [STARTS]: JSON.stringify({ ...marksIn(content), ...marks }) })
/** Whether the code has other words for a field than when someone changed it here, and than what it says here. */
export function asksAbout(content: Content, name: string, says: unknown) {
  const { theirs, against } = whose(content)(name)
  const now = markOf(says)
  return theirs && against !== undefined && against !== now && markOf(content[name]) !== now
}

/** Everything that the code has words for, or that has something set about it: each page, the website itself and every collection. An entry has nothing in the code. */
export const withWords = <One>(site: { pages: One[]; parts?: One[] | undefined } | undefined): One[] => [...site?.pages ?? [], ...site?.parts ?? []]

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
