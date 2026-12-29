// Finds one field's value by where it is, such as "heading" or "guides.0.link", and puts a new one there.
import type { Content, Field, Fields, Link } from 'wiblet'

export function fieldAt(fields: Fields, content: Content, path: string): { field: Field; value: unknown } | undefined {
  const [name = '', index, part] = path.split('.')
  const field = Object.hasOwn(fields, name) ? fields[name] : undefined
  if (field?.kind !== 'list' || part === undefined) return field && { field, value: content[name] }
  const item = (content[name] as Content[])[Number(index)]
  const inner = field.fields[part]
  return item && inner && { field: inner, value: item[part] }
}

/** The name of the whole field that has to be saved, and its new value. */
export function withValue(content: Content, path: string, value: unknown): [name: string, value: unknown] {
  const [name = '', index, part] = path.split('.')
  if (part === undefined) return [name, value]
  return [name, (content[name] as Content[]).map((item, place) => (place === Number(index) ? { ...item, [part]: value } : item))]
}

/** The words that a field shows, if it has any. For a link, that's its label. */
export function wordsAt(fields: Fields, content: Content, path: string): string | undefined {
  const found = fieldAt(fields, content, path)
  if (found?.field.kind === 'link') return (found.value as Link).label
  return found?.field.kind === 'text' || found?.field.kind === 'longText' ? found.value as string : undefined
}
