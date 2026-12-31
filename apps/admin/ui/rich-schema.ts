// What rich text can hold while it's edited, and what's kept from other programs when it's pasted.
import { Fragment, Schema, Slice, type Attrs } from 'prosemirror-model'
import { isMediaId, isSafeHref } from 'wiblet/content'
import { readRich } from 'wiblet/rich'
import { partsTo, type Part } from '../src/rich.ts'

const PICTURE = /\/media\/([^/?]+)$/
const picture = (element: HTMLElement): Attrs | false => {
  const id = PICTURE.exec(element.getAttribute('src') ?? '')?.[1] ?? ''
  return isMediaId(id) && { id, alt: element.getAttribute('alt') ?? '', caption: element.getAttribute('title') ?? '' }
}

/** The names of the parts are saved in every draft, so they stay as they are. */
export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: {
      group: 'block', content: 'inline*', defining: true, attrs: { level: { default: 2 } },
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level: Math.max(2, Math.min(level, 4)) } })),
      toDOM: ({ attrs }) => [`h${attrs.level}`, 0],
    },
    bullet_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
    ordered_list: { group: 'block', content: 'list_item+', attrs: { start: { default: 1 } }, parseDOM: [{ tag: 'ol', getAttrs: (element) => ({ start: Number(element.getAttribute('start')) || 1 }) }], toDOM: ({ attrs }) => ['ol', attrs.start === 1 ? {} : { start: attrs.start }, 0] },
    list_item: { content: 'paragraph block*', defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
    quote: { group: 'block', content: 'block+', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    code_block: {
      group: 'block', content: 'text*', marks: '', code: true, defining: true, attrs: { language: { default: '' } },
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: (element) => ({ language: /\blanguage-([\w+#-]+)/.exec(`${element.className} ${element.firstElementChild?.className}`)?.[1] ?? '' }) }],
      toDOM: ({ attrs }) => ['pre', ['code', attrs.language ? { class: `language-${attrs.language}` } : {}, 0]],
    },
    picture: {
      group: 'block', atom: true, draggable: true, attrs: { id: { default: '' }, alt: { default: '' }, caption: { default: '' } },
      parseDOM: [{ tag: 'img[src]', getAttrs: picture }], toDOM: ({ attrs }) => ['img', { src: `/media/${attrs.id}`, alt: attrs.alt, title: attrs.caption }],
    },
    /** Its first row is the head. align says which side each column is on, such as "left,,right". */
    table: { group: 'block', content: 'table_row+', isolating: true, attrs: { align: { default: '' } }, parseDOM: [{ tag: 'table' }], toDOM: () => ['table', ['tbody', 0]] },
    table_row: { content: 'table_cell+', parseDOM: [{ tag: 'tr' }], toDOM: () => ['tr', 0] },
    table_cell: { content: 'text*', isolating: true, parseDOM: [{ tag: 'td' }, { tag: 'th' }], toDOM: () => ['td', 0] },
    rule: { group: 'block', atom: true, parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    text: { group: 'inline' },
    hard_break: { group: 'inline', inline: true, selectable: false, linebreakReplacement: true, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  },
  marks: {
    link: { inclusive: false, attrs: { href: {} }, parseDOM: [{ tag: 'a[href]', getAttrs: (element) => { const href = element.getAttribute('href')!; return isSafeHref(href) && { href } } }], toDOM: ({ attrs }) => ['a', { href: attrs.href }, 0] },
    // Google Docs puts everything it copies in a <b> that isn't bold.
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: (element) => element.style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: (value) => /^(bold(er)?|[6-9]\d\d)$/.test(value) && null }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
    code: { parseDOM: [{ tag: 'code' }, { tag: 'tt' }], toDOM: () => ['code', 0] },
  },
})

/** Copied text, read as Markdown, because that's what a lot of it is. */
export function sliceOf(markdown: string) {
  const json = ({ name, attributes, inside }: Part): object => ({ type: name, attrs: attributes, content: inside.flatMap((one) => (Array.isArray(one) ? one.map(({ insert, attributes: look = {} }) => ({ type: 'text', text: insert, marks: Object.entries(look).map(([type, attrs]) => ({ type, attrs })) })) : [json(one)])) })
  const parts = partsTo(readRich(markdown))
  // A dash or a space by itself means nothing to Markdown.
  if (!parts.length && markdown) return new Slice(Fragment.from(schema.nodes.paragraph.create(null, schema.text(markdown.split('\n').map((line) => line.trim()).join(' ') || ' '))), 1, 1)
  // Part of a line keeps the space around it.
  if (parts.length === 1 && parts[0]!.name === 'paragraph') {
    const [before] = /^[ \t]*/.exec(markdown)!
    const after = markdown.slice(markdown.trimEnd().length).replaceAll(/[^ \t]/g, '')
    parts[0] = { ...parts[0]!, inside: [...(before ? [[{ insert: before }]] : []), ...parts[0]!.inside, ...(after ? [[{ insert: after }]] : [])] }
  }
  return Slice.maxOpen(Fragment.fromJSON(schema, parts.map(json)))
}

/** Which level a paragraph from Word is at, if it's an item of a list. Word doesn't say so in HTML's own way. */
const wordLevel = (element: Element) => (element.tagName === 'P' ? Number(/mso-list:[^;"]*\blevel(\d)/.exec(element.getAttribute('style') ?? '')?.[1]) || 0 : 0)

/** Tidies what another program put on the clipboard, before it's read. */
export function cleanPaste(html: string) {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const all = <Kind extends Element>(what: string) => [...page.body.querySelectorAll<Kind & Element>(what)]
  if (page.body.querySelector('[data-pm-slice]')) return html
  for (const one of all('style, script, meta, title, o\\:p:empty')) one.remove()
  // The page has its own title, so the biggest heading here is one below it.
  if (page.body.querySelector('h1')) for (const level of [5, 4, 3, 2, 1]) for (const one of all(`h${level}`)) { const next = page.createElement(`h${level + 1}`); next.append(...one.childNodes); one.replaceWith(next) }
  // Headings look the way the website's code says, however bold they were.
  for (const one of all<HTMLElement>(':is(h1, h2, h3, h4, h5, h6) *')) { if (/^(B|STRONG)$/.test(one.tagName)) one.replaceWith(...one.childNodes); else one.style.fontWeight = '' }
  // A line break between two paragraphs is only the space between them.
  const beside = (one: Node, next: 'previousSibling' | 'nextSibling') => { let found = one[next]; while (found?.nodeType === 3 && !found.nodeValue!.trim()) found = found[next]; return !found || /^(P|H\d|UL|OL|TABLE|BLOCKQUOTE|PRE|HR|DIV)$/.test(found.nodeName) }
  for (const one of all('br')) if (!/^(P|H\d|LI|SPAN)$/.test(one.parentElement!.tagName) && beside(one, 'previousSibling') && beside(one, 'nextSibling')) one.remove()
  for (const table of all('table')) {
    // One that's inside another went with it.
    if (!table.isConnected) continue
    const rows = [...table.querySelectorAll('tr')]
    // Some programs lay a whole page out with a table. One column, or a table with others in it, is that.
    const isLayout = !!table.querySelector('table') || rows.every((row) => row.children.length < 2)
    const lines = rows.map((row) => {
      const cells = [...row.children].flatMap((cell) => {
        for (const one of cell.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, br')) one.replaceWith(...one.childNodes, ' ')
        const next = page.createElement('td')
        next.append(...cell.childNodes)
        // One that goes over several columns leaves the others empty.
        return [next, ...Array.from({ length: isLayout ? 0 : Math.min(Number(cell.getAttribute('colspan')) || 1, 50) - 1 }, () => page.createElement('td'))]
      })
      const line = page.createElement(isLayout ? 'p' : 'tr')
      line.append(...(isLayout ? cells.flatMap((cell, index) => [...(index ? [' '] : []), ...cell.childNodes]) : cells))
      return line
    })
    if (isLayout) table.replaceWith(...lines); else table.replaceChildren(...lines)
  }
  for (const first of all('p')) {
    if (!first.isConnected || !wordLevel(first)) continue
    const items: Element[] = []
    for (let one: Element | null = first; one && wordLevel(one); one = one.nextElementSibling) items.push(one)
    const holder = page.createElement('div')
    first.before(holder)
    const open: { level: number; list: Element }[] = []
    for (const one of items) {
      const level = wordLevel(one)
      const mark = [...one.querySelectorAll('span')].find((span) => /mso-list:\s*ignore/i.test(span.getAttribute('style') ?? ''))
      const kind = /^\s*(\d+|[a-z]{1,4})[.)]/i.test(mark?.textContent ?? '') ? 'ol' : 'ul'
      mark?.remove()
      while (open.length && open.at(-1)!.level > level) open.pop()
      if (open.at(-1)?.level !== level) { const list = page.createElement(kind); (open.at(-1)?.list.lastElementChild ?? holder).append(list); open.push({ level, list }) }
      const item = page.createElement('li')
      const words = page.createElement('p')
      words.append(...one.childNodes)
      item.append(words)
      open.at(-1)!.list.append(item)
      one.remove()
    }
    holder.replaceWith(...holder.childNodes)
  }
  return page.body.innerHTML
}
