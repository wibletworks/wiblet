// Typing on the page itself. The website marks each element that shows some of a field's words and nothing else, and here those can be typed in.
// Every change is a part of a field's words replaced by others, so the page, the form and the draft stay the same thing.
// The page can't run anything of its own in the preview, so all of this listens from outside it.

export const FIELD = 'data-wiblet-field'
const WORDS = 'data-wiblet-words'
const BREAK = '\n\n'

export interface Hooks {
  /** All the words of a field now. */
  read: (path: string) => string | undefined
  /** Puts other words in place of some of them. With now, the page is waiting to be drawn again. */
  replace: (path: string, from: number, to: number, words: string, now?: boolean) => void
  /** Whether the field can have more than one paragraph. */
  long: (path: string) => boolean
  /** The cursor went into some words, or out of them. */
  moved: (element: HTMLElement | undefined) => void
  /** Something about the words changed how much room they take. */
  resized: () => void
  say: (message: string) => void
}

export const pathsOf = (element: Element) => (element.getAttribute(FIELD) ?? '').split(' ').filter(Boolean).map(decodeURIComponent)
export const canType = (element: Element) => element.hasAttribute(WORDS)
const pathOf = (element: Element) => pathsOf(element)[0]!
const rangeOf = (element: Element) => element.getAttribute(WORDS)!.split('-').map(Number) as [number, number]
const setRange = (element: Element, from: number, length: number) => element.setAttribute(WORDS, `${from}-${from + length}`)
// A browser types some spaces as ones that never break, to keep them from collapsing.
const textOf = (element: Element) => element.textContent!.replaceAll('\u00a0', ' ')
const plain = (words: string) => words.replaceAll('\u00a0', ' ')

/** Lets people type in every element that shows a field's words as they are. */
function prepare(page: Document) {
  for (const element of page.querySelectorAll(`[${WORDS}]`)) {
    element.setAttribute('contenteditable', 'plaintext-only')
    // An older browser doesn't know that word. It gets the ordinary kind, and formatting is stopped below.
    if ((element as HTMLElement).contentEditable === 'inherit') element.setAttribute('contenteditable', 'true')
    element.toggleAttribute('data-wiblet-lines', element.textContent!.includes('\n'))
  }
}

/** Makes one part of the page the same as a newer one, and leaves alone whatever already is. The element with the cursor in it is always kept. */
function patch(old: Element, next: Element, active?: Element, twin?: Element) {
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of [...next.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  const olds = [...old.childNodes]
  const nexts = [...next.childNodes]
  const line = (from: ChildNode[], to: ChildNode[], end: ChildNode | null) => {
    to.forEach((two, index) => {
      const one = from[index]
      if (!one) old.insertBefore(old.ownerDocument.importNode(two, true), end)
      else if (one.nodeName !== two.nodeName) one.replaceWith(old.ownerDocument.importNode(two, true))
      else if (one.nodeType === 1) patch(one as Element, two as Element, active, twin)
      else if (one.nodeValue !== two.nodeValue) one.nodeValue = two.nodeValue
    })
    from.slice(to.length).forEach((one) => one.remove())
  }
  const place = active && active !== old ? olds.findIndex((one) => one.contains(active)) : -1
  const same = place < 0 ? -1 : nexts.findIndex((one) => one.contains(twin!))
  if (same < 0) return line(olds, nexts, null)
  line(olds.slice(0, place), nexts.slice(0, same), olds[place]!)
  patch(olds[place] as Element, nexts[same] as Element, active, twin)
  line(olds.slice(place + 1), nexts.slice(same + 1), null)
}

interface Step { path: string; from: number; before: string; after: string; at: number }

export class PageTyping {
  /** Where the cursor is. */
  active: HTMLElement | undefined
  readonly #page: Document
  readonly #hooks: Hooks
  readonly #off = new AbortController()
  #done: Step[] = []
  #undone: Step[] = []
  /** Where to put the cursor after the next drawing. */
  #wanted: { path: string; at: number } | undefined

  constructor(page: Document, hooks: Hooks) {
    this.#page = page
    this.#hooks = hooks
    prepare(page)
    const now = page.activeElement?.closest<HTMLElement>(`[${WORDS}]`)
    if (now) this.active = now
    const on = <Name extends keyof DocumentEventMap>(name: Name, heard: (event: DocumentEventMap[Name]) => void) => page.addEventListener(name, heard, { signal: this.#off.signal, capture: true })
    on('focusin', (event) => { const element = this.#typed(event); this.#wanted = undefined; if (element) { this.active = element; hooks.moved(element) } })
    on('focusout', () => this.#left())
    on('beforeinput', (event) => this.#before(event as InputEvent))
    on('input', (event) => this.#input(event))
    on('keydown', (event) => this.#key(event))
    on('paste', (event) => { const element = this.#typed(event); if (!element) return; event.preventDefault(); if (this.#sound(element)) this.#insert(element, plain(event.clipboardData?.getData('text/plain') ?? '')) })
    on('drop', (event) => event.preventDefault())
  }

  stop() { this.#off.abort() }

  leave() { this.active?.blur() }

  /** Changes the page to a newer drawing of it, without moving the cursor or the scroll. Gives false if that has to wait until the cursor is somewhere else. */
  redraw(html: string) {
    const next = new DOMParser().parseFromString(html, 'text/html')
    prepare(next)
    const active = this.#wanted ? undefined : this.active
    const twin = active && this.#twin(active, next)
    if (active && !twin) return false
    if (active && twin) {
      const [from, to] = rangeOf(active)
      // What's typed stays as it is, such as a space at the end that the page's code trims. Only someone else's change comes in.
      if (this.#sound(active)) { twin.textContent = active.textContent; twin.setAttribute(WORDS, `${from}-${to}`); twin.toggleAttribute('data-wiblet-lines', active.hasAttribute('data-wiblet-lines')) }
    }
    const caret = active && this.#caret(active)
    const changed = active && active.textContent !== twin!.textContent
    patch(this.#page.head, next.head)
    patch(this.#page.body, next.body, active, twin)
    if (active && changed) this.#put(active, caret!)
    if (this.#wanted) {
      const { path, at } = this.#wanted
      this.#wanted = undefined
      const element = this.#all(path).findLast((one) => rangeOf(one)[0] <= at)
      if (element) { element.focus({ preventScroll: true }); this.#put(element, at - rangeOf(element)[0]) }
    }
    return true
  }

  #typed(event: Event) { return (event.target as Element).closest?.<HTMLElement>(`[${WORDS}]`) ?? undefined }
  #all(path: string, page = this.#page) { return [...page.querySelectorAll<HTMLElement>(`[${WORDS}]`)].filter((one) => pathOf(one) === path) }

  /** The same words in a newer drawing, if they're in the same place in it. */
  #twin(active: HTMLElement, next: Document) {
    const [from, to] = rangeOf(active)
    const path = pathOf(active)
    const twin = this.#all(path, next).find((one) => rangeOf(one)[0] === from)
    if (!twin) {
      // A new paragraph was started, but the page's code puts them all in one.
      const joined = active.hasAttribute('data-wiblet-new') && from !== to && this.#all(path, next).some((one) => { const [start, end] = rangeOf(one); return start < from && end >= to })
      if (joined) { this.#join(active, ' '); this.#hooks.say('This part of the page is one paragraph.') }
      return undefined
    }
    let [a, b]: (Element | null)[] = [active, twin]
    while (a && b && a.nodeName === b.nodeName && a.nodeName !== 'BODY') { a = a.parentElement; b = b.parentElement }
    return a?.nodeName === 'BODY' && b?.nodeName === 'BODY' ? twin : undefined
  }

  /** True while the element shows what the field holds. When it doesn't, a newer drawing is on its way. */
  #sound(element: HTMLElement) {
    const [from, to] = rangeOf(element)
    const words = this.#hooks.read(pathOf(element))
    return words !== undefined && plain(words.slice(from, to)) === textOf(element)
  }

  #caret(element: HTMLElement) {
    const selection = this.#page.getSelection()
    if (!selection?.focusNode || !element.contains(selection.focusNode)) return 0
    const range = this.#page.createRange()
    range.selectNodeContents(element)
    range.setEnd(selection.focusNode, selection.focusOffset)
    return range.toString().length
  }
  /** The selected part of an element's words. */
  #selected(element: HTMLElement): [number, number] {
    const at = this.#caret(element)
    const length = this.#page.getSelection()?.toString().length ?? 0
    if (!length) return [at, at]
    const range = this.#page.getSelection()!.getRangeAt(0).cloneRange()
    const before = this.#page.createRange()
    before.selectNodeContents(element)
    before.setEnd(range.startContainer, range.startOffset)
    return [before.toString().length, before.toString().length + range.toString().length]
  }
  #put(element: HTMLElement, at: number) {
    const node = element.firstChild
    this.#page.getSelection()?.collapse(node ?? element, node ? Math.max(0, Math.min(at, node.nodeValue?.length ?? 0)) : 0)
  }

  /** Changes the field, and every other place on the page that this moves along or that shows the same words. */
  #change(element: HTMLElement, from: number, to: number, words: string, keep = true) {
    const path = pathOf(element)
    const before = this.#hooks.read(path)!.slice(from, to)
    if (before === words) return
    const moved = words.length - (to - from)
    for (const one of this.#all(path)) {
      if (one === element) continue
      const [start, end] = rangeOf(one)
      if (start === from && end === to) { one.textContent = words; setRange(one, from, words.length) }
      else if (start >= to) setRange(one, start + moved, end - start)
    }
    this.#hooks.replace(path, from, to, words)
    if (!keep) return
    const last = this.#done.at(-1)
    const now = Date.now()
    this.#undone = []
    if (last && last.path === path && last.from === from && last.after === before && now - last.at < 900) Object.assign(last, { after: words, at: now })
    else this.#done.push({ path, from, before, after: words, at: now })
    if (this.#done.length > 200) this.#done.shift()
  }

  #input(event: Event) {
    const element = this.#typed(event)
    if (!element) return
    const words = textOf(element)
    // A browser leaves a line break behind in an element that has just been emptied.
    if (!words && element.firstChild) element.replaceChildren()
    const [from, to] = rangeOf(element)
    setRange(element, from, words.length)
    this.#change(element, from, to, words)
    this.#hooks.resized()
  }

  #before(event: InputEvent) {
    const element = this.#typed(event)
    if (!element) return
    const kind = event.inputType
    if (kind === 'historyUndo' || kind === 'historyRedo') { event.preventDefault(); return this.#back(kind === 'historyRedo') }
    if (kind.startsWith('format') || kind.endsWith('Drop') || kind === 'deleteByDrag' || !this.#sound(element)) return event.preventDefault()
    if (kind !== 'insertParagraph' && kind !== 'insertLineBreak') return
    event.preventDefault()
    if (!this.#hooks.long(pathOf(element))) return this.leave()
    if (textOf(element).trim()) this.#split(element)
  }

  /** Puts words in at the cursor. */
  #insert(element: HTMLElement, given: string) {
    const long = this.#hooks.long(pathOf(element))
    const text = given.replaceAll('\r', '').replaceAll(/^\n+|\n+$/g, '')
    const parts = long ? text.split(/\n\s*\n/) : [text.replaceAll(/\s*\n\s*/g, ' ')]
    let into = element
    parts.forEach((words, index) => {
      if (index) into = this.#split(into)
      const [start, end] = this.#selected(into)
      const [from] = rangeOf(into)
      const now = textOf(into)
      this.#change(into, from + start, from + end, words)
      into.textContent = now.slice(0, start) + words + now.slice(end)
      setRange(into, from, into.textContent.length)
      into.toggleAttribute('data-wiblet-lines', into.textContent.includes('\n'))
      this.#put(into, start + words.length)
    })
    this.#hooks.resized()
  }

  /** Starts a new paragraph at the cursor, and gives it. */
  #split(element: HTMLElement) {
    const [start, end] = this.#selected(element)
    const [from, to] = rangeOf(element)
    const now = textOf(element)
    const first = now.slice(0, start).trimEnd()
    const second = now.slice(end).trimStart()
    this.#change(element, from + first.length, to - second.length, BREAK)
    const next = element.cloneNode(false) as HTMLElement
    next.removeAttribute('id')
    next.setAttribute('data-wiblet-new', '')
    element.textContent = first
    next.textContent = second
    setRange(element, from, first.length)
    setRange(next, from + first.length + BREAK.length, second.length)
    element.after(next)
    next.focus({ preventScroll: true })
    this.#put(next, 0)
    next.scrollIntoView({ block: 'nearest' })
    return next
  }

  /** Makes a paragraph part of the one before it. */
  #join(element: HTMLElement, between = '') {
    const all = this.#all(pathOf(element))
    const before = all[all.indexOf(element) - 1]
    if (!before) return
    const [from, to] = rangeOf(before)
    const [start] = rangeOf(element)
    // Anything but space between them means that they aren't neighbours in the field.
    if (this.#hooks.read(pathOf(element))!.slice(to, start).trim() || to > start) return
    const first = textOf(before)
    const second = textOf(element)
    const at = this.#caret(element)
    this.#change(element, to, start, between)
    before.textContent = first + between + second
    setRange(before, from, before.textContent.length)
    if (this.active === element) { before.focus({ preventScroll: true }); this.#put(before, first.length + between.length + at) }
    element.remove()
    this.#hooks.resized()
  }

  #key(event: KeyboardEvent) {
    const element = this.#typed(event)
    if (!element || event.isComposing) return
    const command = event.metaKey || event.ctrlKey
    if (event.key === 'Escape') { event.preventDefault(); return this.leave() }
    if (command && (event.key.toLowerCase() === 'z' || event.key === 'y')) { event.preventDefault(); return this.#back(event.shiftKey || event.key === 'y') }
    if (command || event.altKey || event.shiftKey) return
    const [start, end] = this.#selected(element)
    const last = textOf(element).length
    const all = this.#all(pathOf(element))
    const place = all.indexOf(element)
    const [before, after] = [all[place - 1], all[place + 1]]
    const go = (to: HTMLElement | undefined, at: number) => { if (to) { event.preventDefault(); to.focus(); this.#put(to, at) } }
    if (start !== end) return
    if (event.key === 'Backspace' && !start && before && this.#sound(element)) { event.preventDefault(); this.#join(element) }
    else if (event.key === 'Delete' && start === last && after && this.#sound(element)) { event.preventDefault(); after.focus({ preventScroll: true }); this.#put(after, 0); this.#join(after) }
    else if (event.key === 'ArrowLeft' && !start) go(before, Infinity)
    else if (event.key === 'ArrowRight' && start === last) go(after, 0)
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (this.#atEdge(element, event.key === 'ArrowUp')) go(event.key === 'ArrowUp' ? before : after, event.key === 'ArrowUp' ? Infinity : 0)
    }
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

  #back(again: boolean) {
    const [from, to] = again ? [this.#undone, this.#done] : [this.#done, this.#undone]
    const step = from.pop()
    if (!step) return
    const [now, then] = again ? [step.before, step.after] : [step.after, step.before]
    // Someone else has changed these words since, so there's nothing safe to go back to.
    if (this.#hooks.read(step.path)?.slice(step.from, step.from + now.length) !== now) { this.#done = []; this.#undone = []; return }
    to.push({ ...step, at: 0 })
    let same = 0
    while (same < Math.min(now.length, then.length) && now.at(-1 - same) === then.at(-1 - same)) same++
    const at = then.length - same
    const end = step.from + now.length
    const element = this.#all(step.path).find((one) => { const [start, stop] = rangeOf(one); return start <= step.from && stop >= end })
    if (!element || !this.#sound(element) || [now, then].includes(BREAK)) {
      // Paragraphs came or went, so the page has to be drawn again.
      this.#wanted = { path: step.path, at: step.from + at }
      return this.#hooks.replace(step.path, step.from, end, then, true)
    }
    this.#change(element, step.from, end, then, false)
    const [start] = rangeOf(element)
    const words = textOf(element)
    element.textContent = words.slice(0, step.from - start) + then + words.slice(end - start)
    setRange(element, start, element.textContent.length)
    element.focus()
    this.#put(element, step.from - start + at)
    this.#hooks.resized()
  }

  #left() {
    const element = this.active
    this.active = undefined
    if (!element?.isConnected) return
    // A paragraph with nothing in it isn't one.
    const [from, to] = rangeOf(element)
    if (from === to && this.#all(pathOf(element)).length > 1) {
      const words = this.#hooks.read(pathOf(element))!
      const start = words.slice(0, from).trimEnd().length
      const end = from + (words.slice(from).length - words.slice(from).trimStart().length)
      if (start) this.#change(element, start, from, '')
      else this.#change(element, from, end, '')
      element.remove()
    }
    this.#hooks.moved(undefined)
  }
}
