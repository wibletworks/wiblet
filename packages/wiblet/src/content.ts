// The rules for content. The admin and the website both use these, so they always agree.
import type { Content, Field, Fields, Link } from './index.ts'

export interface ContentProblem {
  /** Where it is, such as "heading" or "guides.0.title". */
  field: string
  message: string
  /** It's only that nobody has filled this in yet. */
  blank?: true
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isLink = (value: unknown): value is Link => isObject(value) && typeof value.label === 'string' && typeof value.href === 'string'

/** True when a browser can follow the address safely. It keeps out javascript: and the like. */
export const isSafeHref = (href: string) => /^(https?:\/\/\S+|mailto:\S+|tel:\S+|#\S*|\/(?!\/)\S*)$/i.test(href)

const empty = (field: Field): unknown => (field.kind === 'list' ? [] : field.kind === 'link' ? { label: '', href: '' } : '')

function tidyValue(field: Field, value: unknown): unknown {
  if (field.kind === 'link') return isLink(value) ? { label: value.label, href: value.href } : undefined
  if (field.kind === 'list') return Array.isArray(value) ? value.filter(isObject).map((item) => tidy(field.fields, item)) : undefined
  return typeof value === 'string' ? value : undefined
}

/** Fits saved content to the fields the code has now: new fields get their starting value, removed ones go. */
export function tidy(fields: Fields, content: Content, start: Content = {}): Content {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [
    name, tidyValue(field, content[name]) ?? tidyValue(field, start[name]) ?? empty(field),
  ]))
}

/** What's wrong with the shape of some content. A draft with one of these can't be saved. */
export function shapeProblems(fields: Fields, content: Content, whole = false, at = ''): ContentProblem[] {
  const problems: ContentProblem[] = []
  const names = Object.keys(fields).join(', ')
  for (const [name, value] of Object.entries(content)) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    const path = at + name
    if (!field) problems.push({ field: path, message: `There is no field called "${name}". The fields are: ${names}.` })
    else if (field.kind === 'link') {
      if (!isLink(value)) problems.push({ field: path, message: 'A link needs a "label" and an "href", both text.' })
    } else if (field.kind === 'list') {
      if (!Array.isArray(value) || !value.every(isObject)) problems.push({ field: path, message: `This has to be a list of ${field.item}s, each with: ${Object.keys(field.fields).join(', ')}.` })
      else value.forEach((item, index) => problems.push(...shapeProblems(field.fields, item, true, `${path}.${index}.`)))
    } else if (typeof value !== 'string') problems.push({ field: path, message: 'This has to be text.' })
  }
  if (whole) for (const name of Object.keys(fields)) if (!Object.hasOwn(content, name)) problems.push({ field: at + name, message: 'This is missing. Send an empty value to leave it blank.' })
  return problems
}

/** What still has to be fixed before publishing. A draft with these can be saved. */
export function publishProblems(fields: Fields, content: Content, isPublished: (entry: string) => boolean, at = ''): ContentProblem[] {
  const problems: ContentProblem[] = []
  const add = (name: string, message: string) => problems.push({ field: at + name, message })
  const blank = (name: string, message: string) => problems.push({ field: at + name, message, blank: true })
  for (const [name, field] of Object.entries(fields)) {
    const value = content[name]
    if (field.kind === 'list') {
      const items = value as Content[]
      if (!items.length && !field.optional) blank(name, `Add at least one ${field.item}.`)
      if (field.max && items.length > field.max) add(name, `${items.length} is too many. The most is ${field.max}.`)
      items.forEach((item, index) => problems.push(...publishProblems(field.fields, item, isPublished, `${at}${name}.${index}.`)))
    } else if (field.kind === 'link') {
      const { label, href } = value as Link
      if (!label.trim() && !href.trim()) { if (!field.optional) blank(name, 'Add the link’s words and where it goes.') }
      else if (!label.trim()) blank(name, 'Add the words for this link.')
      else if (!href.trim()) blank(name, 'Add where this link goes.')
      else if (!isSafeHref(href)) add(name, 'Start the address with https://, or with / for a page on this website.')
    } else if (field.kind === 'entry') {
      if (!value) { if (!field.optional) blank(name, 'Choose one.') }
      else if (!isPublished(value as string)) add(name, 'This one isn’t published, so it can’t be shown here. Publish it first, or choose another.')
    } else {
      const text = value as string
      if (!text.trim() && !field.optional) blank(name, 'Fill this in.')
      if (field.max && text.length > field.max) add(name, `This is ${text.length - field.max} characters too long.`)
    }
  }
  return problems
}

export const sameContent = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The last part of an entry's address: small letters, numbers and single dashes. */
export const isSlug = (text: string) => text.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text)
export const slugFrom = (title: string) => title.normalize('NFKD').replaceAll(/[\u0300-\u036f'’]/g, '').toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').slice(0, 80).replaceAll(/^-+|-+$/g, '')
