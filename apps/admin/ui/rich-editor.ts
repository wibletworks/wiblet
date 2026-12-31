// Where rich text is typed, on the page itself or in the form. ProseMirror does the typing, Yjs shares it, and each part is drawn from a sample that the website's own code made.
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands'
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import type { MarkType, Node } from 'prosemirror-model'
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import { EditorState, NodeSelection, Plugin, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, EditorView, type NodeView } from 'prosemirror-view'
import { isSafeHref, mediaSource } from 'wiblet/content'
import { absolutePositionToRelativePosition, initProseMirrorDoc, relativePositionToAbsolutePosition, ySyncPlugin, ySyncPluginKey } from 'y-prosemirror'
import * as Y from 'yjs'
import { sidesOf } from '../src/rich.ts'
import { cleanPaste, schema, sliceOf } from './rich-schema.ts'

const { nodes, marks } = schema
/** Stands for the words in a sample. The website's marks.ts writes it. */
const HOLE = '\u2061'
export type Samples = Partial<Record<string, string>>
const PLAIN: Samples = {
  ...Object.fromEntries(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'strong', 'em', 'code', 'a', 'th', 'td'].map((tag) => [tag, `<${tag}>${HOLE}</${tag}>`])),
  // Words by themselves can't be in a table, so its rows go where this one is.
  table: `<table><tbody><tr><td>${HOLE}</td></tr></tbody></table>`,
  pre: `<pre><code>${HOLE}</code></pre>`, hr: '<hr>', img: '<img>', figure: `<figure><img><figcaption>${HOLE}</figcaption></figure>`,
}

export interface Person { id: number; name: string; who: string | number; at: unknown; from: unknown }
export interface RichHooks {
  /** The cursor came in, or left. */
  went: (inside: boolean) => void
  /** Where the cursor is, and where what's selected starts, in the way that the others can find them. */
  at: (at: unknown, from: unknown) => void
  back: (again: boolean) => void
  /** Anything in it changed, or what's selected did. */
  changed: () => void
  /** Someone wants to make the selected words a link. */
  askLink: () => void
  /** Adds a picture to the library, and gives its id. */
  addPicture: (file: File) => Promise<string | undefined>
  say: (message: string) => void
}

/** An element made from a sample, and the place in it for the words. */
function make(page: Document, name: string, samples: Samples, inline = false): { dom: HTMLElement; contentDOM?: HTMLElement } {
  const holder = page.createElement('template')
  holder.innerHTML = samples[name] ?? PLAIN[name]!
  const { content } = holder
  const walk = page.createTreeWalker(content, 4)
  let hole = walk.nextNode()
  while (hole && !hole.nodeValue!.includes(HOLE)) hole = walk.nextNode()
  const needs = PLAIN[name]!.includes(HOLE)
  // A component that does nothing with its words can't be typed in.
  if (samples[name] !== undefined && (needs && !hole || /^(img|figure)$/.test(name) && !content.querySelector('img'))) return make(page, name, {}, inline)
  let inside: HTMLElement | undefined
  if (hole) {
    const parent = hole.parentElement
    if (parent && parent.childNodes.length === 1 && hole.nodeValue === HOLE) { inside = parent; parent.textContent = '' } else {
      inside = page.createElement('span')
      inside.style.display = 'contents'
      const [before = '', after = ''] = hole.nodeValue!.split(HOLE)
      const still = (words: string) => { const span = page.createElement('span'); span.textContent = words; return span };
      (hole as ChildNode).replaceWith(...(before ? [still(before)] : []), inside, ...(after ? [still(after)] : []))
    }
  }
  const only = content.childNodes.length === 1 && content.firstElementChild as HTMLElement | null
  const dom = page.importNode(only || Object.assign(page.createElement(inline ? 'span' : 'div'), { style: 'display:contents' }), false)
  dom.append(...(only ? [...only.childNodes] : [...content.childNodes]))
  // The words may go in the outermost element itself.
  if (inside === only) inside = dom
  if (inside && inside !== dom) for (const one of dom.querySelectorAll<HTMLElement>('*')) if (!one.contains(inside) && !inside.contains(one)) one.contentEditable = 'false'
  return { dom, ...(inside && { contentDOM: inside }) }
}

/** What a part looks like because of where it is. An item's first words are the item itself, not a paragraph in it, and a table's first row is its head. The website draws them that way too. */
interface Spot { bare?: true; head?: boolean; side?: string }
const spotOf = (all: readonly Decoration[]): Spot => Object.assign({}, ...all.map(({ spec }) => spec as Spot))
const spots = new Plugin<DecorationSet>({
  state: { init: (_, { doc }) => spotsIn(doc), apply: (change, now) => (change.docChanged ? spotsIn(change.doc) : now) },
  props: { decorations(state) { return this.getState(state) } },
})
function spotsIn(doc: Node) {
  const all: Decoration[] = []
  doc.descendants((node, at) => {
    if (node.type === nodes.list_item) all.push(Decoration.node(at + 1, at + 1 + node.firstChild!.nodeSize, {}, { bare: true } satisfies Spot))
    if (node.type !== nodes.table) return
    const sides = sidesOf(node.attrs.align as string)
    node.forEach((row, before, index) => row.forEach((cell, inside, column) => { const from = at + before + inside + 2; all.push(Decoration.node(from, from + cell.nodeSize, {}, { head: !index, side: sides[column] ?? '' } satisfies Spot)) }))
  })
  return DecorationSet.create(doc, all)
}

/** Where the cursor is in a table: which one, and which row and column. */
interface Cell { table: Node; at: number; row: number; column: number }
export function cellAround({ selection: { $from } }: EditorState): Cell | undefined {
  const depth = $from.depth
  return $from.parent.type === nodes.table_cell ? { table: $from.node(depth - 2), at: $from.before(depth - 2), row: $from.index(depth - 2), column: $from.index(depth - 1) } : undefined
}
/** The start of a cell, as a place in the whole text. One past the last is the end of its row. */
function placeOf(table: Node, at: number, row: number, column: number) {
  let place = at + 1
  for (let index = 0; index < row; index++) place += table.child(index).nodeSize
  if (row >= table.childCount) return place
  place++
  for (let index = 0; index < Math.min(column, table.child(row).childCount); index++) place += table.child(row).child(index).nodeSize
  return place
}
/** Puts the cursor at the end of what a cell says. */
function toCell(change: Transaction, at: number, row: number, column: number) {
  const table = change.doc.nodeAt(at)!
  const cells = table.child(row)
  const to = Math.min(column, cells.childCount - 1)
  return change.setSelection(TextSelection.create(change.doc, placeOf(table, at, row, to) + 1 + cells.child(to).content.size)).scrollIntoView()
}
const emptyRow = (wide: number) => nodes.table_row.create(null, Array.from({ length: wide }, () => nodes.table_cell.create()))
const isEmpty = (node: Node) => !node.textContent.trim()
export type TableChange = 'row' | 'column' | 'no_row' | 'no_column' | 'no_table'
/** Adds a row under the cursor or a column after it, or takes one away. */
const inTable = (what: TableChange): Command => (state, send) => {
  const cell = cellAround(state)
  if (!cell) return false
  const { table, at, row, column } = cell
  const change = state.tr
  const wide = Math.max(...Array.from({ length: table.childCount }, (_, index) => table.child(index).childCount))
  if (what === 'no_table' || what === 'no_row' && table.childCount === 1 || what === 'no_column' && wide === 1) {
    change.replaceWith(at, at + table.nodeSize, nodes.paragraph.create())
    change.setSelection(TextSelection.create(change.doc, at + 1))
  } else if (what === 'row') toCell(change.insert(placeOf(table, at, row + 1, 0), emptyRow(wide)), at, row + 1, 0)
  else if (what === 'no_row') { const from = placeOf(table, at, row, 0) - 1; toCell(change.delete(from, from + table.child(row).nodeSize), at, Math.min(row, table.childCount - 2), column) } else {
    for (let index = table.childCount - 1; index >= 0; index--) {
      const its = table.child(index)
      if (what === 'column') change.insert(placeOf(table, at, index, column + 1), nodes.table_cell.create())
      else if (column < its.childCount) { const from = placeOf(table, at, index, column); change.delete(from, from + its.child(column).nodeSize) }
    }
    if (table.attrs.align) { const sides = sidesOf(table.attrs.align as string).map((side) => side ?? ''); if (what === 'column') sides.splice(column + 1, 0, ''); else sides.splice(column, 1); change.setNodeMarkup(at, undefined, { align: sides.join() }) }
    toCell(change, at, row, what === 'column' ? column + 1 : Math.max(0, column - 1))
  }
  send?.(change.scrollIntoView())
  return true
}
/** Tab goes to the next cell, and from the last one to a new row. */
const nextCell = (by: 1 | -1): Command => (state, send, view) => {
  const cell = cellAround(state)
  if (!cell) return false
  const { table, at, row, column } = cell
  const wide = table.child(row).childCount
  if (by > 0 && column === wide - 1 && row === table.childCount - 1) return inTable('row')(state, send, view)
  const next = column + by < 0 ? [row - 1, Infinity] as const : column + by >= wide ? [row + 1, 0] as const : [row, column + by] as const
  if (next[0] >= 0) send?.(toCell(state.tr, at, ...next))
  return true
}
/** Enter goes down a row, and out of the table from an empty last one. */
const downCell: Command = (state, send, view) => {
  const cell = cellAround(state)
  if (!cell) return false
  const { table, at, row, column } = cell
  if (row < table.childCount - 1) { send?.(toCell(state.tr, at, row + 1, column)); return true }
  if (!row || !isEmpty(table.child(row))) return inTable('row')(state, (change) => send?.(toCell(change, at, row + 1, column)), view)
  const change = state.tr
  const from = placeOf(table, at, row, 0) - 1
  change.delete(from, from + table.child(row).nodeSize)
  const after = at + change.doc.nodeAt(at)!.nodeSize
  change.insert(after, nodes.paragraph.create())
  send?.(change.setSelection(TextSelection.create(change.doc, after + 1)).scrollIntoView())
  return true
}
/** Backspace in a table that says nothing takes it away. */
const dropEmpty: Command = (state, send, view) => { const cell = cellAround(state); return !!cell && state.selection.empty && isEmpty(cell.table) && inTable('no_table')(state, send, view) }

/** Every row has as many cells as the longest one, whatever was pasted or taken away. */
const evenRows = new Plugin({
  appendTransaction: (changes, _, state) => {
    if (!changes.some((one) => one.docChanged && !one.getMeta(ySyncPluginKey))) return null
    const short: [number, number][] = []
    state.doc.descendants((node, at) => {
      if (node.type !== nodes.table) return
      const wide = Math.max(...node.children.map((row) => row.childCount))
      node.forEach((row, before) => { if (row.childCount < wide) short.push([at + before + row.nodeSize, wide - row.childCount]) })
    })
    if (!short.length) return null
    const change = state.tr
    for (const [at, count] of short.reverse()) change.insert(at, Array.from({ length: count }, () => nodes.table_cell.create()))
    return change
  },
})

/** A heading is one line, so lines that become one get a space between them. */
const headingLines = new Plugin({
  appendTransaction: (changes, _, state) => {
    if (!changes.some((one) => one.docChanged && !one.getMeta(ySyncPluginKey))) return null
    const breaks: number[] = []
    state.doc.descendants((node, at, parent) => { if (node.type === nodes.hard_break && parent?.type === nodes.heading) breaks.push(at) })
    if (!breaks.length) return null
    const change = state.tr
    for (const at of breaks) change.replaceWith(at, at + 1, schema.text(' '))
    return change
  },
})

/** Turns what's typed between two marks, such as **these**, into what they mean. */
const between = (mark: string, type: MarkType, pattern: RegExp) => new InputRule(pattern, (state, match, start, end) => {
  const at = start + match[0].indexOf(mark)
  const [from, to] = [at + mark.length, end - (mark.length - 1)]
  // The last letter hasn't been typed yet.
  const change = state.tr
  if (to < end) change.delete(to, end)
  return change.delete(at, from).addMark(at, at + to - from, type.create()).removeStoredMark(type)
})
const shortcuts = inputRules({ rules: [
  textblockTypeInputRule(/^(#{1,4})\s$/, nodes.heading, ([, hashes]) => ({ level: Math.max(2, hashes!.length) })),
  wrappingInputRule(/^\s*[-+*]\s$/, nodes.bullet_list),
  wrappingInputRule(/^(\d{1,3})[.)]\s$/, nodes.ordered_list, ([, start]) => ({ start: Number(start) }), ([, start], list) => list.childCount + list.attrs.start === Number(start)),
  wrappingInputRule(/^>\s$/, nodes.quote),
  new InputRule(/^---$/, (state, _, start) => { const at = state.doc.resolve(start); return at.parent.type === nodes.paragraph && at.node(-1).type !== nodes.list_item ? withRule(state.tr, at.before(), at.after()) : null }),
  between('**', marks.strong, /(?:^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/),
  between('__', marks.strong, /(?:^|[^\w])__([^_\s](?:[^_]*[^_\s])?)__$/),
  between('*', marks.em, /(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/),
  between('_', marks.em, /(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/),
  between('`', marks.code, /(?:^|[^`])`([^`]+)`$/),
  new InputRule(/\[([^\]\ufffc]+)\]\(([^()\s]+)\)$/, (state, [, words, href], start, end) => (isSafeHref(href!) ? state.tr.replaceWith(start, end, schema.text(words!, [marks.link.create({ href })])) : null)),
] })
/** A line in place of what was there, with the cursor in a paragraph after it. */
function withRule(change: Transaction, from: number, to: number) {
  change.replaceWith(from, to, [nodes.rule.create(), nodes.paragraph.create()])
  return change.setSelection(TextSelection.create(change.doc, from + 2))
}

const inside = (state: EditorState, type: Node['type']) => { const { $from } = state.selection; for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === type) return depth; return 0 }
/** The list that the cursor is in, not one further out. */
const listAround = ({ selection: { $from } }: EditorState) => { for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === nodes.bullet_list || $from.node(depth).type === nodes.ordered_list) return { node: $from.node(depth), at: $from.before(depth) } }

const fence: Command = (state, send) => {
  const { $from, empty } = state.selection
  const [, language] = (empty && $from.parent.type === nodes.paragraph && $from.parentOffset === $from.parent.content.size && /^```([\w+#-]*)$/.exec($from.parent.textContent)) || []
  if (language === undefined || inside(state, nodes.list_item) && $from.index(-1) === 0) return false
  send?.(state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), nodes.code_block, { language }))
  return true
}
/** Enter on an empty last line of code goes on after it. */
const leaveCode: Command = (state, send, view) => {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type !== nodes.code_block || $from.parentOffset < $from.parent.content.size || !$from.parent.textContent.endsWith('\n')) return false
  if (send) { send(state.tr.delete($from.pos - 1, $from.pos)); exitCode(view!.state, view!.dispatch) }
  return true
}
const downFromLast: Command = (state, send) => {
  const { $from, empty } = state.selection
  const table = cellAround(state)
  const last = (table && table.row === table.table.childCount - 1 ? table.at + table.table.nodeSize : state.selection instanceof NodeSelection ? state.selection.to : empty && $from.depth === 1 && $from.parent.type === nodes.code_block && $from.parentOffset === $from.parent.content.size ? $from.after() : -1) === state.doc.content.size
  if (!last) return false
  if (send) { const end = state.doc.content.size; const change = state.tr.insert(end, nodes.paragraph.create()); send(change.setSelection(TextSelection.create(change.doc, end + 1)).scrollIntoView()) }
  return true
}
/** Backspace at the start of a heading or some code makes it a paragraph first. */
const plainFirst: Command = (state, send) => {
  const { $from, empty } = state.selection
  return empty && !$from.parentOffset && ($from.parent.type === nodes.heading || $from.parent.type === nodes.code_block) ? setBlockType(nodes.paragraph)(state, send) : false
}
const newLine: Command = (state, send) => {
  const { $from } = state.selection
  // A cell is one line.
  if ($from.parent.type === nodes.table_cell) return true
  if ($from.parent.type !== nodes.paragraph) return false
  send?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView())
  return true
}
const inList = (command: Command): Command => (state, send, view) => { if (!inside(state, nodes.list_item)) return false; command(state, send, view); return true }

export type Turn = 'h2' | 'h3' | 'bullets' | 'numbers' | 'quote' | 'code_block' | 'table' | 'rule'
export type Look = 'strong' | 'em' | 'code'

export class RichEditor {
  readonly view: EditorView
  readonly shared: Y.XmlFragment
  readonly #people: () => Person[]
  readonly #off: () => void

  /** Takes over an element. With people, their cursors are drawn in it. Without, find says where they are. */
  constructor(place: HTMLElement, shared: Y.XmlFragment, hooks: RichHooks, { samples = {}, people, label }: { samples?: Samples; people?: () => Person[]; label: string }) {
    const page = place.ownerDocument
    this.shared = shared
    this.#people = people ?? (() => [])
    const { doc, mapping } = initProseMirrorDoc(shared, schema)
    const back = (again: boolean): Command => () => { hooks.back(again); return true }
    const node = (name: string, plain = name) => () => make(page, name in PLAIN ? name : plain, samples)
    const mark = (name: string) => () => make(page, name, samples, true)
    let told = ''
    let files = 0
    /** The picture that's selected, while the shared text changes. */
    let picked: unknown
    const addFiles = (given: FileList | undefined | null, at?: number) => {
      const pictures = [...given ?? []].filter(({ type }) => type.startsWith('image/'))
      if (!pictures.length) return false
      files += pictures.length
      hooks.say(files > 1 ? `Adding ${files} pictures…` : 'Adding the picture…')
      void pictures.reduce((before, file) => before.then(async () => { const id = await hooks.addPicture(file); if (id && !this.view.isDestroyed) this.addPicture(id, at); if (!--files && id) hooks.say('') }), Promise.resolve())
      return true
    }
    this.view = new EditorView({ mount: place }, {
      state: EditorState.create({ doc: doc.childCount ? doc : schema.topNodeType.createAndFill()!, plugins: [
        ySyncPlugin(shared, { mapping }),
        shortcuts,
        keymap({
          'Enter': chainCommands(downCell, fence, leaveCode, splitListItem(nodes.list_item)), 'Shift-Enter': newLine, 'Tab': chainCommands(nextCell(1), inList(sinkListItem(nodes.list_item))), 'Shift-Tab': chainCommands(nextCell(-1), inList(liftListItem(nodes.list_item))),
          'Backspace': chainCommands(undoInputRule, dropEmpty, plainFirst), 'ArrowDown': downFromLast, 'Escape': (_, __, view) => { (view!.dom as HTMLElement).blur(); return true },
          'Mod-b': toggleMark(marks.strong), 'Mod-i': toggleMark(marks.em), 'Mod-e': toggleMark(marks.code), 'Mod-k': () => { hooks.askLink(); return true },
          'Mod-z': back(false), 'Shift-Mod-z': back(true), 'Mod-y': back(true),
        }),
        keymap(baseKeymap),
        spots, headingLines, evenRows,
        new Plugin({
          // A picture stays selected while others change something else.
          appendTransaction: (changes, _, state) => {
            const was = picked
            if (!was || !changes.some((one) => (one.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)) return null
            const at = this.#place(was, state)
            return at !== undefined && state.doc.nodeAt(at)?.type === nodes.picture ? state.tr.setSelection(NodeSelection.create(state.doc, at)) : null
          },
          props: { decorations: (state) => this.#cursors(state) },
          view: () => ({ update: (view, before) => {
            const { head, anchor } = view.state.selection
            const here = `${head} ${anchor}`
            if (view.hasFocus() && (here !== told || !before.doc.eq(view.state.doc))) { told = here; this.#share(hooks) }
            hooks.changed()
          } }),
        }),
      ] }),
      attributes: { 'role': 'textbox', 'aria-multiline': 'true', 'aria-label': label, 'data-wiblet-typing': '' },
      nodeViews: {
        paragraph: (_, __, ___, around): NodeView => {
          const { bare } = spotOf(around)
          const made = bare ? (() => { const dom = page.createElement('span'); dom.style.display = 'block'; return { dom, contentDOM: dom } })() : make(page, 'p', samples)
          return { ...made, update: (next, around) => next.type === nodes.paragraph && spotOf(around).bare === bare }
        },
        heading: ({ attrs }) => make(page, `h${attrs.level}`, samples),
        bullet_list: node('ul'), list_item: node('li'), quote: node('blockquote'),
        ordered_list: ({ attrs }) => { const made = make(page, 'ol', samples); if (attrs.start !== 1) (made.dom.closest('ol') ?? made.dom.querySelector('ol'))?.setAttribute('start', String(attrs.start)); return made },
        code_block: node('pre'), rule: node('hr'),
        table: () => {
          const whole = make(page, 'table', samples)
          const { dom, contentDOM } = whole.contentDOM?.closest('tbody') ? whole : make(page, 'table', {})
          const rows = contentDOM!.closest('tbody')!
          rows.textContent = ''
          return { dom, contentDOM: rows }
        },
        table_row: () => { const dom = page.createElement('tr'); return { dom, contentDOM: dom } },
        table_cell: (_, __, ___, around): NodeView => {
          const { head, side } = spotOf(around)
          const made = make(page, head ? 'th' : 'td', samples)
          if (side) (made.dom.closest('th, td') as HTMLElement | null ?? made.dom).style.textAlign = side
          return { ...made, update: (next, around) => { const now = spotOf(around); return next.type === nodes.table_cell && now.head === head && now.side === side } }
        },
        picture: ({ attrs }) => {
          const { dom, contentDOM } = make(page, attrs.caption ? 'figure' : 'img', samples)
          const picture = dom.tagName === 'IMG' ? dom : dom.querySelector('img')!
          const { src, width, height } = mediaSource(attrs.id, attrs.alt)
          for (const [name, value] of Object.entries({ src: `${location.origin}${src}`, alt: attrs.alt, width, height })) picture.setAttribute(name, String(value))
          picture.removeAttribute('srcset')
          if (contentDOM) contentDOM.textContent = attrs.caption
          return { dom, ignoreMutation: () => true }
        },
      },
      markViews: { strong: mark('strong'), em: mark('em'), code: mark('code'), link: ({ attrs }) => { const made = mark('a')(); (made.dom.closest('a') ?? made.dom.querySelector('a'))?.setAttribute('href', isSafeHref(attrs.href) ? attrs.href : '#'); return made } },
      transformPastedHTML: (html) => { if (/<img\b/i.test(html) && !/data-pm-slice/.test(html)) hooks.say('Pictures don’t come along with pasted words. Add each one here.'); return cleanPaste(html) },
      clipboardTextParser: (text) => sliceOf(text),
      handlePaste: (view, event) => {
        const data = event.clipboardData
        const text = data?.getData('text/plain').trim() ?? ''
        if (!data?.getData('text/html') && addFiles(data?.files)) return true
        // An address over some words makes them a link.
        const { $from, $to, empty } = view.state.selection
        if (!/^(https?:\/\/|mailto:)\S+$/.test(text) || !isSafeHref(text) || $from.parent.type.spec.code || !$from.sameParent($to) || !$from.parent.isTextblock) return false
        view.dispatch(empty ? view.state.tr.replaceSelectionWith(schema.text(text, [marks.link.create({ href: text })]), false) : view.state.tr.addMark($from.pos, $to.pos, marks.link.create({ href: text })))
        return true
      },
      handleDrop: (view, event) => { const files = event.dataTransfer?.files; if (!files?.length) return false; event.preventDefault(); return addFiles(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos) || true },
      handleDOMEvents: {
        focus: () => { told = ''; hooks.went(true); this.#share(hooks); return false },
        blur: (view) => { if (view.dom.ownerDocument.activeElement !== view.dom) hooks.went(false); else setTimeout(() => { if (!this.view.isDestroyed && document.hasFocus() && !this.focused) hooks.went(false) }); return false },
      },
    })
    // The binding puts back what was selected after each change, and breaks if that was a picture that's gone. So it hears of a place, and a picture that's still there is selected again above.
    const { doc: whole, binding } = this.#sync
    const before = () => { const was = binding.beforeTransactionSelection; picked = was?.type === 'node' ? was.anchor && Y.relativePositionToJSON(was.anchor) : undefined; if (was?.type === 'node') was.type = 'text' }
    whole.on('beforeAllTransactions', before)
    this.#off = () => whole.off('beforeAllTransactions', before)
  }

  /** Whether the cursor is in it. */
  get focused() { const page = this.view.dom.ownerDocument; return page.activeElement === this.view.dom && (page === document || document.activeElement === page.defaultView?.frameElement) }
  /** Everything about it that y-prosemirror knows, to find a place in the shared text. */
  get #sync() { return ySyncPluginKey.getState(this.view.state) as { doc: Y.Doc; binding: { mapping: Map<Y.AbstractType<any>, Node | Node[]>; beforeTransactionSelection: { type: string; anchor: Y.RelativePosition | null } | null } } }
  #share(hooks: RichHooks) {
    const { head, anchor } = this.view.state.selection
    const place = (at: number) => Y.relativePositionToJSON(absolutePositionToRelativePosition(at, this.shared, this.#sync.binding.mapping as never) as Y.RelativePosition)
    hooks.at(place(head), place(anchor))
  }
  #place(at: unknown, state = this.view.state) {
    const sync = ySyncPluginKey.getState(state) as { doc: Y.Doc; binding: { mapping: never } } | undefined
    const found = at && sync ? relativePositionToAbsolutePosition(sync.doc, this.shared, Y.createRelativePositionFromJSON(at), sync.binding.mapping) as number | null : null
    return found === null ? undefined : Math.max(0, Math.min(found, state.doc.content.size))
  }
  #cursors(state: EditorState) {
    const all = this.#people().flatMap(({ id, name, who, at, from }) => {
      const head = this.#place(at, state)
      if (head === undefined) return []
      const start = this.#place(from, state) ?? head
      const cursor = () => { const one = document.createElement('i'); one.className = 'theirs-cursor'; one.dataset.who = String(who); one.title = name; return one }
      return [Decoration.widget(head, cursor, { key: `${id} ${who}`, side: 10 }), ...(start === head ? [] : [Decoration.inline(Math.min(start, head), Math.max(start, head), { class: 'theirs-marked', 'data-who': String(who) })])]
    })
    return DecorationSet.create(state.doc, all)
  }
  /** Draws everyone's cursors again. */
  drawCursors() { this.view.dispatch(this.view.state.tr) }
  /** Where someone's cursor is on the page, and what they've selected. */
  find(at: unknown, from: unknown): { cursor?: DOMRect; marks: DOMRect[] } {
    const head = this.#place(at)
    if (head === undefined) return { marks: [] }
    const start = this.#place(from) ?? head
    return { cursor: this.#at(head), marks: start === head ? [] : this.#rects(Math.min(start, head), Math.max(start, head)) }
  }
  #at(place: number) { const { left, top, bottom } = this.view.coordsAtPos(place); return new DOMRect(left, top, 2, bottom - top) }
  #rects(from: number, to: number) {
    const range = this.view.dom.ownerDocument.createRange()
    const [a, b] = [this.view.domAtPos(from), this.view.domAtPos(to)]
    range.setStart(a.node, a.offset)
    range.setEnd(b.node, b.offset)
    // Whole blocks count as well as their lines, and only the lines are wanted.
    return [...range.getClientRects()].filter((one, _, all) => one.width && !all.some((other) => other !== one && other.height < one.height && other.top >= one.top && other.bottom <= one.bottom && other.left >= one.left && other.right <= one.right))
  }

  /** What's selected: some words, one picture, an empty line that something can go on, or the table that the cursor is in. */
  get chosen(): { kind: 'words' | 'line' | 'picture' | 'table'; at: DOMRect } | undefined {
    const { selection } = this.view.state
    const { $from, from, to, empty } = selection
    if (selection instanceof NodeSelection) { const dom = this.view.nodeDOM(from) as HTMLElement | null; return selection.node.type === nodes.picture && dom ? { kind: 'picture', at: (dom.querySelector?.('img') ?? dom).getBoundingClientRect() } : undefined }
    const cell = empty && cellAround(this.view.state)
    if (cell) { const dom = this.view.nodeDOM(cell.at) as HTMLElement | null; return dom ? { kind: 'table', at: dom.getBoundingClientRect() } : undefined }
    if (empty) return $from.parent.type === nodes.paragraph && !$from.parent.content.size ? { kind: 'line', at: this.#at(from) } : undefined
    const [a, b] = [this.view.coordsAtPos(from), this.view.coordsAtPos(to, -1)]
    const oneLine = Math.abs(a.top - b.top) < 4
    const whole = this.view.dom.getBoundingClientRect()
    return { kind: 'words', at: new DOMRect(oneLine ? a.left : whole.left, a.top, oneLine ? b.left - a.left : whole.width, b.bottom - a.top) }
  }
  get picture(): { id: string; alt: string; caption: string } | undefined { const { selection } = this.view.state; return selection instanceof NodeSelection && selection.node.type === nodes.picture ? selection.node.attrs as { id: string; alt: string; caption: string } : undefined }

  has(look: Look) { const { from, to, empty, $from } = this.view.state.selection; const type = marks[look]!; return empty ? !!type.isInSet(this.view.state.storedMarks ?? $from.marks()) : this.view.state.doc.rangeHasMark(from, to, type) }
  is(turn: Turn): boolean {
    const { state } = this.view
    const { parent } = state.selection.$from
    if (turn === 'h2' || turn === 'h3') return parent.type === nodes.heading && parent.attrs.level === Number(turn[1])
    if (turn === 'bullets' || turn === 'numbers') return listAround(state)?.node.type === nodes[turn === 'bullets' ? 'bullet_list' : 'ordered_list']
    if (turn === 'table') return !!cellAround(state)
    return turn === 'quote' ? !!inside(state, nodes.quote) : turn === 'code_block' && parent.type === nodes.code_block
  }
  #turning(turn: Turn): Command {
    const { state } = this.view
    if (turn === 'h2' || turn === 'h3') return this.is(turn) ? setBlockType(nodes.paragraph) : setBlockType(nodes.heading, { level: Number(turn[1]) })
    if (turn === 'code_block') return this.is(turn) ? setBlockType(nodes.paragraph) : setBlockType(nodes.code_block)
    if (turn === 'quote') return this.is(turn) ? (now, send) => { const { $from, $to } = now.selection; const range = $from.blockRange($to, (node) => node.type === nodes.quote); if (!range) return lift(now, send); send?.(now.tr.lift(range, range.depth - 1)); return true } : wrapIn(nodes.quote)
    if (turn === 'rule') return (now, send) => { const { $from } = now.selection; if ($from.depth !== 1) return false; send?.(withRule(now.tr, $from.parent.content.size ? $from.after() : $from.before(), $from.after())); return true }
    // In place of an empty line, or after the words.
    if (turn === 'table') return (now, send) => {
      const { $from } = now.selection
      if ($from.parent.type !== nodes.paragraph || $from.node(-1).type === nodes.list_item && $from.index(-1) === 0) return false
      const [from, to] = [$from.parent.content.size ? $from.after() : $from.before(), $from.after()]
      const change = now.tr.replaceWith(from, to, [nodes.table.create(null, [emptyRow(2), emptyRow(2)]), ...(to === $from.end(-1) ? [nodes.paragraph.create()] : [])])
      send?.(toCell(change, from, 0, 0))
      return true
    }
    const type = turn === 'bullets' ? nodes.bullet_list : nodes.ordered_list
    if (this.is(turn)) return liftListItem(nodes.list_item)
    const list = listAround(state)
    return list ? (now, send) => { send?.(now.tr.setNodeMarkup(list.at, type)); return true } : wrapInList(type)
  }
  can(turn: Turn) { return this.#turning(turn)(this.view.state) }
  turn(turn: Turn) { this.#do(this.#turning(turn)) }
  /** Changes the table that the cursor is in. */
  table(what: TableChange) { this.#do(inTable(what)) }
  look(look: Look) { this.#do(toggleMark(marks[look]!)) }
  #do(command: Command) { command(this.view.state, this.view.dispatch, this.view); this.view.focus() }

  /** The words that a link would be put on: the ones selected, or all of the link that the cursor is in. */
  get #linked() {
    const { from, to, empty, $from } = this.view.state.selection
    if (!empty) return { from, to }
    const mark = marks.link.isInSet($from.marks())
    if (!mark) return
    const around = { from: $from.start(), to: $from.start() }
    let at = $from.start()
    $from.parent.forEach((node) => { if (!mark.isInSet(node.marks)) { if (at + node.nodeSize <= from) around.from = at + node.nodeSize } else if (at <= from) around.to = at + node.nodeSize; at += node.nodeSize })
    return around
  }
  get link(): string | undefined {
    const place = this.#linked
    let href: string | undefined
    if (place) this.view.state.doc.nodesBetween(place.from, place.to, (node) => { href ??= marks.link.isInSet(node.marks)?.attrs.href as string | undefined })
    return href
  }
  get canLink() { return !!this.#linked && this.view.state.selection.$from.parent.type !== nodes.code_block }
  setLink(href: string | undefined) {
    const place = this.#linked
    const change = this.view.state.tr
    if (place) { change.removeMark(place.from, place.to, marks.link); if (href) change.addMark(place.from, place.to, marks.link.create({ href })) }
    this.view.dispatch(change)
    this.view.focus()
  }

  addPicture(id: string, at?: number) {
    const change = this.view.state.tr
    const node = nodes.picture.create({ id })
    const place = change.doc.resolve(Math.min(at ?? change.selection.to, change.doc.content.size))
    // After the paragraph that the cursor is in, or in place of it if it's empty.
    const empty = place.depth > 0 && place.parent.type === nodes.paragraph && !place.parent.content.size && place.node(-1).type !== nodes.list_item
    const start = empty ? place.before() : place.depth ? place.after() : place.pos
    if (empty) change.replaceWith(start, place.after(), node); else change.insert(start, node)
    this.view.dispatch(change.setSelection(NodeSelection.create(change.doc, start)).scrollIntoView())
  }
  setPicture(next: { id: string; alt: string; caption: string }) {
    const { state } = this.view
    if (!this.picture) return
    const { from } = state.selection
    if (!next.id) return this.view.dispatch(state.tr.deleteSelection())
    const change = state.tr.setNodeMarkup(from, undefined, next)
    this.view.dispatch(change.setSelection(NodeSelection.create(change.doc, from)))
  }
  /** Lets go of a picture that was selected, once nobody is in here. */
  rest() { const { state } = this.view; if (state.selection instanceof NodeSelection) this.view.dispatch(state.tr.setSelection(TextSelection.near(state.selection.$to))) }
  stop() { this.#off(); this.view.destroy() }
}
