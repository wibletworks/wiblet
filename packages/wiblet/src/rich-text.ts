// Draws rich text with the website's own components.
import { createElement as h, Fragment, type ComponentType, type HTMLAttributes, type ReactNode } from 'react'
import { isSafeHref } from './content.ts'
import type { Media, RichContent } from './index.ts'
import type { Align, Block, Words } from './rich.ts'

/** What each part of rich text is drawn with. Leave one out and it's the plain element. */
export interface RichParts {
  p: ComponentType<{ children: ReactNode }>
  h2: ComponentType<{ id: string; children: ReactNode }>
  h3: ComponentType<{ id: string; children: ReactNode }>
  h4: ComponentType<{ id: string; children: ReactNode }>
  ul: ComponentType<{ children: ReactNode }>
  ol: ComponentType<{ start?: number; children: ReactNode }>
  li: ComponentType<{ children: ReactNode }>
  blockquote: ComponentType<{ children: ReactNode }>
  /** A block of code. The children are its words. */
  pre: ComponentType<{ language: string; children: string }>
  img: ComponentType<Media & { caption: string }>
  hr: ComponentType<object>
  /** The children are its head and its rows. Put it in an element that scrolls if a wide one shouldn’t make the page scroll. */
  table: ComponentType<{ children: ReactNode }>
  th: ComponentType<{ align?: 'left' | 'center' | 'right'; children: ReactNode }>
  td: ComponentType<{ align?: 'left' | 'center' | 'right'; children: ReactNode }>
  a: ComponentType<{ href: string; children: ReactNode }>
  strong: ComponentType<{ children: ReactNode }>
  em: ComponentType<{ children: ReactNode }>
  code: ComponentType<{ children: ReactNode }>
}

export const PLAIN: RichParts = {
  p: ({ children }) => h('p', null, children),
  h2: (props) => h('h2', props), h3: (props) => h('h3', props), h4: (props) => h('h4', props),
  ul: ({ children }) => h('ul', null, children),
  ol: (props) => h('ol', props),
  li: ({ children }) => h('li', null, children),
  blockquote: ({ children }) => h('blockquote', null, children),
  pre: ({ language, children }) => h('pre', null, h('code', language ? { className: `language-${language}` } : null, children)),
  img: ({ caption, ...picture }) => (caption ? h('figure', null, h('img', picture), h('figcaption', null, caption)) : h('img', picture)),
  hr: () => h('hr'),
  table: ({ children }) => h('table', null, children),
  th: ({ align, children }) => h('th', align && { style: { textAlign: align } }, children),
  td: ({ align, children }) => h('td', align && { style: { textAlign: align } }, children),
  a: (props) => h('a', props),
  strong: ({ children }) => h('strong', null, children),
  em: ({ children }) => h('em', null, children),
  code: ({ children }) => h('code', null, children),
}

/** Set on rich text while a page is drawn for the admin, so what's drawn says which field it is and what each part looks like. */
export const WHERE = Symbol('wiblet.where')
export interface Where { blocks: Block<Media>[]; /** Without parts, only which field it is. */ says: (parts?: RichParts) => string }

/** Draws rich text in a <div>. Each part is a plain element, or a component of your own from components. */
export function RichText({ content, components, ...rest }: { content: RichContent; components?: Partial<RichParts> | undefined } & Omit<HTMLAttributes<HTMLDivElement>, 'content' | 'children'>) {
  const parts = { ...PLAIN, ...Object.fromEntries(Object.entries(components ?? {}).filter(([, one]) => one)) }
  const where = (content as { [WHERE]?: Where })[WHERE]
  const look = <Name extends keyof RichParts>(name: Name, props: object, key: number, children?: ReactNode) => h(parts[name] as ComponentType<any>, { key, ...props }, children)
  const words = (all: Words[]) => all.map(({ text, bold, italic, code, href }, key): ReactNode => {
    let drawn: ReactNode = text.split('\n').flatMap((line, index) => [...(index ? [h('br', { key: `${index} br` })] : []), ...(line ? [h(Fragment, { key: index }, line)] : [])])
    // The plain words, not a list with one thing in it, so a component can use them.
    if (!text.includes('\n')) drawn = text
    if (code) drawn = look('code', {}, key, drawn)
    if (italic) drawn = look('em', {}, key, drawn)
    if (bold) drawn = look('strong', {}, key, drawn)
    return href !== undefined && isSafeHref(href) ? look('a', { href }, key, drawn) : h(Fragment, { key }, drawn)
  })
  const blocks = (all: Block<Media>[], inItem = false): ReactNode[] => all.map((one, key) => {
    // An item's first words are the item itself.
    if (one.kind === 'paragraph') return inItem && !key ? h(Fragment, { key }, ...words(one.words)) : look('p', {}, key, words(one.words))
    if (one.kind === 'heading') return look(`h${one.level}`, { id: one.id }, key, words(one.words))
    if (one.kind === 'list') return look(one.ordered ? 'ol' : 'ul', one.ordered && one.start !== 1 ? { start: one.start } : {}, key, one.items.map((item, index) => look('li', {}, index, blocks(item, true))))
    if (one.kind === 'quote') return look('blockquote', {}, key, blocks(one.blocks))
    if (one.kind === 'code') return look('pre', { language: one.language }, key, one.text)
    if (one.kind === 'picture') return look('img', { ...one.picture, caption: one.caption }, key)
    if (one.kind === 'table') {
      const row = (name: 'th' | 'td', cells: Words[][], key?: number) => h('tr', { key }, cells.map((cell, at) => look(name, one.align[at] ? { align: one.align[at] satisfies Align } : {}, at, words(cell))))
      return look('table', {}, key, [h('thead', { key: 'head' }, row('th', one.head)), ...(one.rows.length ? [h('tbody', { key: 'rows' }, one.rows.map((cells, index) => row('td', cells, index)))] : [])])
    }
    return look('hr', {}, key)
  })
  // Only all of it can be typed in. A part of it, such as its first paragraph, only says which field it's from.
  return h('div', { ...rest, ...(where && { 'data-wiblet-rich': where.says(where.blocks === content.blocks ? parts : undefined) }) }, blocks(content.blocks))
}
