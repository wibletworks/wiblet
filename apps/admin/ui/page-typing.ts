// Typing on the page itself. The website marks each element that shows some of a field's words and nothing else, and here those can be typed in.
// Each of those elements goes by the shared words that it shows, not by where they are in the draft, so it still works while someone else moves things around.
// The page can't run anything of its own in the preview, so all of this listens from outside it.
import { patch } from 'wiblet/patch'
import type * as Y from 'yjs'
import { moved, movedEnds, typed, type Splice } from '../src/shared.ts'
import type { RichEditor, Samples } from './rich-editor.ts'

export const FIELD = 'data-wiblet-field'
const WORDS = 'data-wiblet-words'
const NEW = 'data-wiblet-new'
const RICH = 'data-wiblet-rich'
const BREAK = '\n\n'

export interface Hooks {
  /** The shared words of a field, by its path when the page was drawn. */
  text: (path: string) => Y.Text | undefined
  /** Puts words in place of others. */
  replace: (text: Y.Text, from: number, to: number, words: string) => void
  back: (again: boolean) => void
  /** What comes next is undone by itself. */
  step: () => void
  /** Whether the field can have more than one paragraph. */
  long: (path: string) => boolean
  /** The cursor went into some words, or out of them. */
  went: (element: HTMLElement | undefined) => void
  /** Where the cursor is, and what's highlighted from another place up to it. */
  at: (text: Y.Text, index: number, from: number) => void
  /** Where some rich text is in the draft now. */
  richPath: (editor: RichEditor) => string | undefined
  /** Starts an editor in an element that shows rich text, if the draft has it. */
  rich: (place: HTMLElement, path: string, samples: Samples) => RichEditor | undefined
  /** Something about the words changed how much room they take. */
  resized: () => void
  say: (message: string) => void
}

export const pathsOf = (element: Element) => (element.getAttribute(FIELD) ?? '').split(' ').filter(Boolean).map(decodeURIComponent)
export const canType = (element: Element) => element.hasAttribute(WORDS) || !!inRich(element)
/** The editor's element, if this is somewhere in rich text. */
const inRich = (target: EventTarget | null) => (target as Element | null)?.closest?.('[data-wiblet-typing]')
// A browser types some spaces as ones that never break, to keep them from collapsing.
const plain = (words: string) => words.replaceAll('\u00a0', ' ')
const textOf = (element: Element) => plain(element.textContent!)

/** Lets people type in every element that shows a field's words as they are. */
function prepare(page: Document) {
  for (const element of page.querySelectorAll(`[${WORDS}]`)) {
    element.setAttribute('contenteditable', 'plaintext-only')
    // An older browser doesn't know that word. It gets the ordinary kind, and formatting is stopped below.
    if ((element as HTMLElement).contentEditable === 'inherit') element.setAttribute('contenteditable', 'true')
    element.toggleAttribute('data-wiblet-lines', element.textContent!.includes('\n'))
  }
}

/** The part of some shared words that an element shows, starting at from. */
interface Shown { text: Y.Text; path: string; from: number; words: string; /** What others changed in it while a word was being put together, such as in Japanese. */ late: Splice[] }

export class PageTyping {
  /** Where the cursor is. */
  active: HTMLElement | undefined
  readonly #page: Document
  readonly #hooks: Hooks
  readonly #off = new AbortController()
  #shown = new Map<HTMLElement, Shown>()
  /** The words of each field, as the page has them. */
  #words = new Map<Y.Text, string>()
  /** The element whose words the browser has already changed. */
  #typedIn: HTMLElement | undefined
  #composing = false
  /** The editors for rich text, by the element that each one has taken over. */
  readonly #rich = new Map<HTMLElement, { editor: RichEditor; path: string; samples: string }>()
  /** While this moves things around itself, the cursor coming and going means nothing. */
  #moving = false

  constructor(page: Document, hooks: Hooks) {
    this.#page = page
    this.#hooks = hooks
    prepare(page)
    this.#look()
    const now = this.#own(page.activeElement)
    if (now) this.active = now
    const on = <Name extends keyof DocumentEventMap>(name: Name, heard: (event: DocumentEventMap[Name]) => void) => page.addEventListener(name, heard, { signal: this.#off.signal, capture: true })
    on('focusin', (event) => { const element = this.#own(event.target); if (!element || this.#moving) return; this.active = element; hooks.went(element) })
    on('focusout', () => {
      if (this.#moving) return
      const { active } = this
      if (!active || page.activeElement !== active) return this.#left()
      // The page still has the cursor there, so someone is looking at another tab or window, and it stays. Some browsers say the same when they've gone to the form, and a moment later that shows.
      setTimeout(() => { if (this.active === active && !this.#off.signal.aborted && document.hasFocus() && document.activeElement !== page.defaultView?.frameElement) this.#left() })
    })
    on('beforeinput', (event) => this.#before(event as InputEvent))
    on('input', (event) => { if (!this.#composing) this.#input(this.#own(event.target)) })
    on('compositionstart', () => { this.#composing = true })
    on('compositionend', (event) => { this.#composing = false; this.#input(this.#own(event.target)) })
    on('keydown', (event) => this.#key(event))
    on('selectionchange', () => { const one = this.active && this.#shown.get(this.active); if (one && !this.#composing) hooks.at(one.text, one.from + this.#caret(this.active!), one.from + this.#caret(this.active!, 'anchor')) })
    on('paste', (event) => { const element = this.#own(event.target); if (!element) return; event.preventDefault(); this.#paste(element, plain(event.clipboardData?.getData('text/plain') ?? '')) })
    on('drop', (event) => { if (!inRich(event.target)) event.preventDefault() })
  }

  stop() { this.#off.abort(); for (const { editor } of this.#rich.values()) editor.stop(); this.#rich.clear() }
  get editors() { return [...this.#rich.values()].map(({ editor }) => editor) }
  leave() { this.active?.blur() }

  /** Takes in a change to some shared words, whoever made it. */
  heard(text: Y.Text, change: Splice, undoing: boolean) {
    const before = this.#words.get(text)
    if (before === undefined) return
    const { index, remove, insert } = change
    const end = index + remove
    const words = before.slice(0, index) + insert + before.slice(end)
    this.#words.set(text, words)
    const active = this.active && this.#shown.get(this.active)?.text === text ? this.active : undefined
    // After an undo the cursor goes to what came back. Otherwise it stays with the words around it, and so does what's highlighted.
    const now = (side: 'focus' | 'anchor') => this.#shown.get(active!)!.from + this.#caret(active!, side)
    const back = index + insert.length
    const cursor = active && !this.#composing ? undoing ? [back, back] as const : movedEnds(now('focus'), now('anchor'), change) : undefined

    for (const group of this.#groups(text)) {
      const touched = group.filter(([, one]) => one.from <= end && one.from + one.words.length >= index)
      for (const [, one] of group) if (one.from > end || (one.from === end && !touched.some(([, each]) => each === one))) one.from += insert.length - remove
      const [first] = touched
      if (!first) continue
      const [element, one] = first
      if (element === this.#typedIn) { one.words = textOf(element); continue }
      if (element === active && this.#composing) { one.late.push({ ...change, index: index - one.from }); continue }
      const last = touched.at(-1)![1]
      const start = Math.min(one.from, index)
      const part = words.slice(start, Math.max(last.from + last.words.length, end) + insert.length - remove)
      // One element for each paragraph, as the page's own code does it. If it doesn't, the next drawing says so.
      const whole = touched.length === 1 && split(one.words, 0).length > 1
      this.#fill(touched.map(([each]) => each), whole ? [{ from: start, words: part }] : split(part, start))
    }
    if (active && cursor && !this.#typedIn) this.#go(text, cursor[0], active, cursor[1])
    this.#hooks.resized()
  }

  /** Changes the page to a newer drawing of it, without moving the cursor or the scroll. Gives false if that has to wait until the cursor is somewhere else. */
  redraw(html: string) {
    if (this.#composing) return false
    const next = new DOMParser().parseFromString(html, 'text/html')
    prepare(next)
    const [typing, busy] = [...this.#rich].find(([, { editor }]) => editor.focused) ?? []
    const active = this.active ?? typing
    const twin = active && (active === typing ? [...next.querySelectorAll(`[${RICH}]`)].find((one) => pathsOf(one)[0] === this.#hooks.richPath(busy!.editor)) : this.#twin(active as HTMLElement, next))
    if (active && !twin) return false
    this.#moving = true
    patch(this.#page.head, next.head)
    // An editor draws its own words. It only starts again if the website's code draws them another way now.
    patch(this.#page.body, next.body, active, twin, (old, next) => {
      const mine = this.#rich.get(old as HTMLElement)
      if (!mine) return false
      // A list's items may have moved, so this goes by the words themselves.
      const [path] = pathsOf(next)
      if (path && path === this.#hooks.richPath(mine.editor) && next.getAttribute(RICH) === mine.samples) {
        mine.path = path
        for (const { name, value } of next.attributes) old.setAttribute(name, name === 'class' ? [value, ...[...old.classList].filter((one) => one.startsWith('ProseMirror'))].join(' ') : value)
        return true
      }
      mine.editor.stop()
      this.#rich.delete(old as HTMLElement)
      return false
    })
    this.#moving = false
    this.#look()
    return true
  }

  /** The places on the page of a cursor in some shared words, and of what's highlighted from another letter up to it. */
  find(text: Y.Text, index: number, start = index) {
    let cursor: DOMRect | undefined
    const marks: DOMRect[] = []
    const [first, last] = [Math.min(index, start), Math.max(index, start)]
    for (const [element, { text: its, from, words }] of this.#shown) {
      const end = from + words.length
      if (its !== text || last < from || first > end) continue
      const node = element.firstChild
      const range = this.#page.createRange()
      const place = (at: number) => Math.min(at - from, node!.nodeValue!.length)
      if (!cursor && index >= from && index <= end) {
        if (node?.nodeType === 3) range.setStart(node, place(index)); else range.selectNodeContents(element)
        range.collapse(true)
        cursor = range.getClientRects?.()[0] ?? element.getBoundingClientRect()
      }
      if (node?.nodeType !== 3 || first === last) continue
      range.setStart(node, place(Math.max(first, from)))
      range.setEnd(node, place(Math.min(last, end)))
      marks.push(...range.getClientRects?.() ?? [])
    }
    return { cursor, marks }
  }

  #own(target: EventTarget | null) { return (target as Element | null)?.closest?.<HTMLElement>(`[${WORDS}]`) ?? undefined }
  /** Notes which words each element shows. */
  #look() {
    for (const [place, { editor }] of this.#rich) if (!place.isConnected) { editor.stop(); this.#rich.delete(place) }
    for (const place of this.#page.querySelectorAll<HTMLElement>(`[${RICH}]`)) {
      const [samples, path] = [place.getAttribute(RICH)!, pathsOf(place)[0]]
      if (!samples || !path || this.#rich.has(place)) continue
      const editor = this.#hooks.rich(place, path, JSON.parse(samples))
      if (editor) this.#rich.set(place, { editor, path, samples })
    }
    const before = this.#shown
    this.#shown = new Map()
    this.#words = new Map()
    for (const element of this.#page.querySelectorAll<HTMLElement>(`[${WORDS}]`)) {
      const path = pathsOf(element)[0]!
      const text = this.#hooks.text(path)
      if (!text) continue
      const [from = 0] = element.getAttribute(WORDS)!.split('-').map(Number)
      // What's typed stays as it is, such as a space at the end that the page's code trims.
      const kept = element === this.active ? before.get(element) : undefined
      this.#shown.set(element, kept ?? { text, path, from, words: textOf(element), late: [] })
      this.#words.set(text, text.toString())
    }
  }
  /** The elements that show some shared words, once for each place on the page. */
  #groups(text: Y.Text) {
    const groups = new Map<ParentNode | null, [HTMLElement, Shown][]>()
    for (const one of this.#shown) if (one[1].text === text) { const { parentNode } = one[0]; groups.set(parentNode, [...groups.get(parentNode) ?? [], one]) }
    return [...groups.values()].map((group) => group.sort(([, a], [, b]) => a.from - b.from))
  }
  /** The elements beside one that show the same field. */
  #beside(element: HTMLElement) {
    const { text } = this.#shown.get(element)!
    const all = this.#groups(text).find((group) => group.some(([one]) => one === element))!.map(([one]) => one)
    const at = all.indexOf(element)
    return { before: all[at - 1], after: all[at + 1], alone: all.length === 1 }
  }

  /** Shows these paragraphs in place of the ones that some elements show. */
  #fill(elements: HTMLElement[], paragraphs: { from: number; words: string }[]) {
    const one = this.#shown.get(elements[0]!)!
    this.#moving = true
    paragraphs.forEach(({ from, words }, index) => {
      let element = elements[index]
      if (!element) {
        element = elements.at(-1)!.cloneNode(false) as HTMLElement
        element.removeAttribute('id')
        element.setAttribute(NEW, '')
        elements.at(-1)!.after(element)
        elements.push(element)
      }
      this.#shown.set(element, { text: one.text, path: one.path, from, words, late: [] })
      element.toggleAttribute('data-wiblet-lines', words.includes('\n'))
      if (textOf(element) !== words) element.textContent = words
    })
    for (const extra of elements.slice(paragraphs.length)) { this.#shown.delete(extra); extra.remove() }
    this.#moving = false
  }

  /** The same words in a newer drawing, if they're in the same place in it. */
  #twin(active: HTMLElement, next: Document) {
    const { text, from, words } = this.#shown.get(active) ?? {}
    if (!text) return undefined
    const shows = [...next.querySelectorAll<HTMLElement>(`[${WORDS}]`)].filter((one) => this.#hooks.text(pathsOf(one)[0]!) === text).map((element) => ({ element, range: element.getAttribute(WORDS)!.split('-').map(Number) as [number, number] }))
    const twin = shows.find(({ element, range }) => range[0] === from && element.tagName === active.tagName)?.element
    if (!twin) {
      // A new paragraph was started, but the page's code puts them all in one.
      if (active.hasAttribute(NEW) && words && shows.some(({ range: [start, end] }) => start < from! && end >= from! + words.trimEnd().length)) {
        const before = this.#words.get(text)!.slice(0, from).trimEnd().length
        this.#hooks.replace(text, before, from!, ' ')
        this.#hooks.say('This part of the page is one paragraph.')
      }
      return undefined
    }
    let [a, b]: (Element | null)[] = [active, twin]
    while (a && b && a.nodeName === b.nodeName && a.nodeName !== 'BODY') { a = a.parentElement; b = b.parentElement }
    return a?.nodeName === 'BODY' && b?.nodeName === 'BODY' ? twin : undefined
  }

  /** Where the cursor is in an element's words, or the other end of what's highlighted. */
  #caret(element: HTMLElement, side: 'focus' | 'anchor' = 'focus'): number {
    const selection = this.#page.getSelection()
    const [node, offset] = [selection?.[`${side}Node`], selection?.[`${side}Offset`]]
    if (!node || !element.contains(node)) return side === 'anchor' ? this.#caret(element) : 0
    const range = this.#page.createRange()
    range.selectNodeContents(element)
    range.setEnd(node, offset!)
    return range.toString().length
  }
  /** The selected part of an element's words. */
  #selected(element: HTMLElement): [number, number] {
    const selection = this.#page.getSelection()
    const at = this.#caret(element)
    if (!selection || selection.isCollapsed || !selection.rangeCount) return [at, at]
    const range = selection.getRangeAt(0)
    const before = this.#page.createRange()
    before.selectNodeContents(element)
    before.setEnd(range.startContainer, range.startOffset)
    return [before.toString().length, before.toString().length + range.toString().length]
  }
  #put(element: HTMLElement, at: number, from = at) {
    const node = element.firstChild ?? element
    const place = (one: number) => Math.max(0, Math.min(one, node.nodeValue?.length ?? 0))
    this.#page.getSelection()?.setBaseAndExtent(node, place(from), node, place(at))
  }
  /** Puts the cursor at a letter of some shared words, in the same part of the page if they show more than once. */
  #go(text: Y.Text, at: number, near = this.active, start = at) {
    const group = this.#groups(text).find((one) => one.some(([element]) => element === near)) ?? this.#groups(text)[0]
    const found = group?.find(([, { from, words }]) => at >= from && at <= from + words.length) ?? group?.findLast(([, { from }]) => from <= at)
    if (!found) return
    const [element, { from, words }] = found
    const anchor = Math.max(0, Math.min(start - from, words.length))
    if (element !== this.active || this.#page.activeElement !== element) {
      this.#moving = true
      element.focus({ preventScroll: true })
      this.#moving = false
      this.active = element
      element.scrollIntoView({ block: 'nearest' })
    }
    if (this.#caret(element) !== at - from || this.#caret(element, 'anchor') !== anchor) this.#put(element, at - from, anchor)
  }

  /** Finds out what the browser did to an element's words, and shares it. */
  #input(element: HTMLElement | undefined) {
    const one = element && this.#shown.get(element)
    if (!one) return
    const now = textOf(element)
    // A browser leaves a line break behind in an element that has just been emptied.
    if (!now && element.firstChild) element.replaceChildren()
    const { index, remove, insert } = typed(one.words, now, this.#caret(element))
    const late = one.late.splice(0)
    const from = late.reduce(moved, index)
    const to = Math.max(from, late.reduce(moved, index + remove))
    one.words = late.length ? late.reduce((all, each) => all.slice(0, each.index) + each.insert + all.slice(each.index + each.remove), one.words) : now
    if (!late.length) this.#typedIn = element
    if (remove || insert) this.#hooks.replace(one.text, one.from + from, one.from + to, insert)
    this.#typedIn = undefined
    if (late.length) { element.textContent = one.words; this.#put(element, from + insert.length) }
    this.#hooks.resized()
  }

  #before(event: InputEvent) {
    if (inRich(event.target)) return
    const element = this.#own(event.target)
    const one = element && this.#shown.get(element)
    if (!element || !one) return event.preventDefault()
    const kind = event.inputType
    if (kind === 'historyUndo' || kind === 'historyRedo') { event.preventDefault(); return this.#hooks.back(kind === 'historyRedo') }
    if (kind.startsWith('format') || kind.endsWith('Drop') || kind === 'deleteByDrag') return event.preventDefault()
    if (kind !== 'insertParagraph' && kind !== 'insertLineBreak') return
    event.preventDefault()
    if (!this.#hooks.long(one.path)) return this.leave()
    if (!one.words.trim()) return
    const [start, end] = this.#selected(element)
    // The spaces around the cursor would only end up at the edges of the paragraphs.
    const from = one.words.slice(0, start).trimEnd().length
    const to = one.words.length - one.words.slice(end).trimStart().length
    this.#swap(element, from, to, BREAK)
  }
  /** Puts words in place of part of an element's, and the cursor after them. */
  #swap(element: HTMLElement, start: number, end: number, words: string) {
    const { text, from } = this.#shown.get(element)!
    this.#hooks.step()
    this.#hooks.replace(text, from + start, from + end, words)
    this.#hooks.step()
    this.#go(text, from + start + words.length, element)
  }
  #paste(element: HTMLElement, given: string) {
    const one = this.#shown.get(element)
    if (!one) return
    const text = given.replaceAll('\r', '').replaceAll(/^\n+|\n+$/g, '')
    this.#swap(element, ...this.#selected(element), this.#hooks.long(one.path) ? text.replaceAll(/\n\s*\n/g, BREAK) : text.replaceAll(/\s*\n\s*/g, ' '))
  }

  #key(event: KeyboardEvent) {
    const element = this.#own(event.target)
    const one = element && this.#shown.get(element)
    if (!one || !element || event.isComposing) return
    const command = event.metaKey || event.ctrlKey
    if (event.key === 'Escape') { event.preventDefault(); return this.leave() }
    if (command && (event.key.toLowerCase() === 'z' || event.key === 'y')) { event.preventDefault(); return this.#hooks.back(event.shiftKey || event.key === 'y') }
    if (command || event.altKey || event.shiftKey) return
    const [start, end] = this.#selected(element)
    if (start !== end) return
    const last = one.words.length
    const { before, after } = this.#beside(element)
    const go = (to: HTMLElement | undefined, at: number) => { if (to) { event.preventDefault(); to.focus(); this.#put(to, at) } }
    const join = (first: HTMLElement | undefined, second: HTMLElement | undefined) => {
      if (!first || !second) return
      const [a, b] = [this.#shown.get(first)!, this.#shown.get(second)!]
      const gap = a.from + a.words.length
      // Anything but space between them means that they aren't neighbours in the field.
      if (b.from < gap || this.#words.get(one.text)!.slice(gap, b.from).trim()) return
      event.preventDefault()
      this.#hooks.step()
      this.#hooks.replace(one.text, gap, b.from, '')
      this.#hooks.step()
      this.#go(one.text, gap, first)
    }
    if (event.key === 'Backspace' && !start) join(before, element)
    else if (event.key === 'Delete' && start === last) join(element, after)
    else if (event.key === 'ArrowLeft' && !start) go(before, Infinity)
    else if (event.key === 'ArrowRight' && start === last) go(after, 0)
    else if (event.key === 'ArrowUp' && this.#atEdge(element, true)) go(before, Infinity)
    else if (event.key === 'ArrowDown' && this.#atEdge(element, false)) go(after, 0)
  }
  /** Whether the cursor is on the first line of its element, or on the last one. */
  #atEdge(element: HTMLElement, first: boolean) {
    const range = this.#page.createRange()
    range.selectNodeContents(element)
    const lines = [...range.getClientRects?.() ?? []]
    const cursor = this.#page.getSelection()?.getRangeAt(0).getClientRects?.()[0]
    if (!cursor || !lines.length) return true
    const middle = (cursor.top + cursor.bottom) / 2
    return first ? middle < Math.min(...lines.map((one) => one.bottom)) : middle > Math.max(...lines.map((one) => one.top))
  }

  #left() {
    const element = this.active
    this.active = undefined
    const one = element?.isConnected ? this.#shown.get(element) : undefined
    // A paragraph with nothing in it isn't one.
    if (one && element && !one.words && !this.#beside(element).alone) {
      const words = this.#words.get(one.text)!
      const start = words.slice(0, one.from).trimEnd().length
      const end = one.from + words.slice(one.from).length - words.slice(one.from).trimStart().length
      this.#shown.delete(element)
      this.#moving = true
      element.remove()
      this.#moving = false
      this.#hooks.replace(one.text, start || one.from, start ? one.from : end, '')
    }
    this.#hooks.went(undefined)
  }
}

/** Cuts some words into paragraphs, each with where it starts. */
function split(words: string, from: number) {
  const all: { from: number; words: string }[] = []
  let at = 0
  for (const gap of words.matchAll(/\n\s*\n/g)) { all.push({ from: from + at, words: words.slice(at, gap.index) }); at = gap.index + gap[0].length }
  return [...all, { from: from + at, words: words.slice(at) }]
}
