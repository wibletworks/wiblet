// Runs in the browser on someone's own computer, and never on a live website. It shows each change to the code or a draft without loading the page again, who's working on what, and what's wrong if something is.
import type { CodeChange } from './code.ts'
import type { Doing, Drawn, Fault, PageInfo } from './dev.ts'
import { patch } from './patch.ts'

type Info = PageInfo & { doing: Doing }
const hot = import.meta.hot!
const said = <T>(from: Document, id: string): T | undefined => { const text = from.getElementById(id)?.textContent; return text ? JSON.parse(text) : undefined }

// Everything of Wiblet's own goes outside the body, where the website's styles don't reach it and a new drawing of the page doesn't take it away.
const host = document.createElement('wiblet-preview')
const root = host.attachShadow({ mode: 'open' })
root.innerHTML = `<style>
  :host { all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none; font: 500 13px/20px system-ui, sans-serif; color: #fff; --who: #2a63c4; }
  [data-who] { --who: #7a3fb0; }
  [data-who="1"] { --who: #b0306a; }
  [data-who="2"] { --who: #0b6a85; }
  [data-who="3"] { --who: #85570b; }
  [data-who=Agent] { --who: #17694c; }
  /* Lighter than the names, so the lines show on a dark page too. */
  .shapes > * { position: absolute; --line: color-mix(in srgb, var(--who) 72%, #fff); }
  .shapes span { position: absolute; left: -5px; bottom: calc(100% + 5px); padding: 0 7px; border-radius: 4px; background: var(--who); font-size: 12px; font-weight: 600; white-space: nowrap; }
  .shapes span[data-inside] { left: 0; bottom: auto; top: 0; }
  .outline { border-radius: 4px; outline: 2px solid var(--line); outline-offset: 3px; transition: opacity 0.4s ease-out; }
  .outline[data-who] { border-radius: 6px; outline-offset: 7px; }
  .outline[data-who] span { left: auto; right: -9px; bottom: calc(100% + 9px); }
  .outline[data-who] span[data-inside] { right: 0; bottom: auto; }
  .leaving { opacity: 0; }
  .cursor { width: 2px; background: var(--line); }
  .cursor span { left: 0; bottom: 100%; border-bottom-left-radius: 0; }
  .cursor span[data-inside] { top: 100%; border-radius: 0 4px 4px; }
  .highlight { background: color-mix(in srgb, var(--who) 28%, transparent); }
  .corner { position: absolute; left: 16px; bottom: 16px; display: flex; gap: 8px; max-width: calc(100vw - 32px); }
  .badge, .see { all: unset; display: flex; align-items: center; gap: 8px; min-width: 0; box-sizing: border-box; padding: 6px 12px 6px 8px; border-radius: 20px; background: #1c1c1f; box-shadow: 0 0 0 1px #fff3, 0 4px 14px #0005; pointer-events: auto; cursor: default; }
  .see { flex: none; padding: 6px 12px; }
  .badge[data-can], .see { cursor: pointer; }
  .see:hover { background: #34343a; }
  .badge:focus-visible, .see:focus-visible { outline: 3px solid #7fa8ff; outline-offset: 2px; }
  .badge i { flex: none; width: 10px; height: 10px; margin: 0 1px; border-radius: 50%; background: #55c08a; }
  .badge[data-tone=wait] i { background: #e6b04a; }
  .badge[data-tone=stop] i { background: #f0715c; }
  .badge em { flex: none; padding-right: 8px; border-right: 1px solid #fff4; font-style: normal; font-weight: 600; }
  .badge b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .people { display: flex; margin-right: -4px; }
  .people:empty { display: none; }
  .people u { all: unset; display: grid; place-items: center; width: 20px; height: 20px; margin-left: -4px; border-radius: 50%; box-shadow: 0 0 0 2px #1c1c1f; background: var(--who); font-size: 11px; font-weight: 600; }
  @media (prefers-reduced-motion: reduce) { .outline { transition: none; } }
  @media print { :host { display: none; } }
</style><div class="shapes" aria-hidden="true"></div><div class="corner"><button type="button" class="badge" role="status"><i></i><em>Dev</em><b></b><span class="people"></span></button><button type="button" class="see"></button></div>`
document.documentElement.append(host)
const shapes = root.querySelector<HTMLElement>('.shapes')!
const badge = root.querySelector<HTMLElement>('.badge')!
const see = root.querySelector<HTMLElement>('.see')!

let info = said<Info>(document, 'wiblet-page')
let doing: Doing = info?.doing ?? { at: 0, people: [] }
/** Takes in who's doing what, unless something newer came first. */
const heard = (news: Doing | undefined) => { if (news && news.at >= doing.at) doing = news }

const STATES: Record<PageInfo['state'], string> = { live: 'Published', draft: 'Draft, with changes that aren’t published', code: 'In code', not_published: 'Not published, so visitors can’t see it', missing: 'No page here' }
type Tone = 'go' | 'wait' | 'stop'
interface Words { words: string; tone: Tone; act?: (() => void) | undefined }
/** Something that's said in place of the usual, until it's cleared or its time is up. */
let instead: Words | undefined
let back: ReturnType<typeof setTimeout> | undefined
let press: (() => void) | undefined
function say(next: Words | undefined, seconds = 0) {
  clearTimeout(back)
  instead = next
  if (seconds) back = setTimeout(() => say(undefined), seconds * 1000)
  corner()
}
const goTo = (element: Element | undefined) => element && (() => element.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
/** What the corner says when nothing has just happened: what someone's doing, or where the page stands. */
function usual(): Words | undefined {
  if (info?.asVisitors && !doing.code) return { words: info.state === 'live' || info.state === 'code' ? `${info.title}, as visitors see it` : info.state === 'missing' ? 'Visitors find no page here' : `${info.title} isn’t published, so visitors get this`, tone: info.state === 'live' || info.state === 'code' ? 'go' : 'wait' }
  const { code, people } = doing
  if (code) return { words: `${code.by} is working on ${code.name}, in ${code.file.split('/').at(-1)}`, tone: 'go', act: goTo(madeBy(code)[0]?.[0]) }
  const one = people.find(({ colour }) => colour === 'Agent') ?? people.find(({ path }) => path)
  if (one && one.page !== info?.id) return { words: `${one.name} is on ${one.title}`, tone: 'go', act: () => { location.href = one.address } }
  if (one) return { words: `${one.name} is editing this page`, tone: 'go', act: goTo(showing(one.path)[0]) }
  return info && { words: `${info.title}: ${STATES[info.state]}`, tone: info.state === 'live' || info.state === 'code' ? 'go' : 'wait' }
}
function corner() {
  const now = instead ?? usual()
  if (!now) return
  badge.querySelector('b')!.textContent = now.words
  badge.dataset.tone = now.tone
  badge.toggleAttribute('data-can', !!now.act)
  press = now.act
  badge.querySelector('.people')!.replaceChildren(...doing.people.slice(0, 4).map(({ name, colour, title }) => {
    const one = Object.assign(document.createElement('u'), { textContent: name[0], title: `${name} is on ${title}` })
    one.dataset.who = String(colour ?? name)
    return one
  }))
}
badge.addEventListener('click', () => press?.())
// It's kept in the browser, so it stays that way from page to page.
const asVisitors = /(?:^|; )wiblet_see=published(?:;|$)/.test(document.cookie)
see.textContent = asVisitors ? 'Show drafts' : 'See what’s published'
see.addEventListener('click', () => { document.cookie = `wiblet_see=${asVisitors ? 'drafts' : 'published'}; path=/; samesite=lax`; location.reload() })

/** The elements that were written at some places in the code. The ones that are side by side in one component go together, and each time it's used is by itself. */
function madeBy({ elements }: CodeChange): Element[][] {
  const wanted = new Set(elements)
  const all = [...document.querySelectorAll('[data-wiblet-code]')].filter((one) => wanted.has(one.getAttribute('data-wiblet-code')!))
  return wanted.size > 1 ? [...Map.groupBy(all, ({ parentElement }) => parentElement).values()] : all.map((one) => [one])
}
/** The space that some elements take up together. */
function around(elements: Element[]) {
  const all = elements.map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width || height)
  if (!all.length) return new DOMRect()
  const [left, top] = [Math.min(...all.map((one) => one.left)), Math.min(...all.map((one) => one.top))]
  return new DOMRect(left, top, Math.max(...all.map(({ right }) => right)) - left, Math.max(...all.map(({ bottom }) => bottom)) - top)
}
/** The elements that show a field. */
const showing = (path: string | undefined) => (path === undefined ? [] : [...document.querySelectorAll('[data-wiblet-field]')].filter((one) => one.getAttribute('data-wiblet-field')!.split(' ').map(decodeURIComponent).some((its) => its === path || path.startsWith(`${its}.`))))

interface Shape { kind: 'outline' | 'cursor' | 'highlight'; at: DOMRect; label?: string | undefined; who?: string; leaving?: boolean }
/** Where someone's cursor is on the page, and what they've highlighted. A field whose words can't be told apart gets an outline. */
function* placesOf({ path, index = 0, from = index, name, colour }: Doing['people'][number]): Generator<Shape> {
  const who = String(colour ?? name)
  const [first, last] = [Math.min(index, from), Math.max(index, from)]
  let found = false
  const range = document.createRange()
  for (const element of showing(path)) {
    if (element.getAttribute('data-wiblet-rich')) {
      // Rich text counts its letters over all of its words, and here they're in many elements.
      const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      let before = 0
      let ends = false
      for (let node = walk.nextNode(); node && !ends; node = walk.nextNode()) {
        const long = node.nodeValue!.length
        const at = (one: number) => Math.max(0, Math.min(one - before, long))
        if (first !== last && last > before && first < before + long) { range.setStart(node, at(first)); range.setEnd(node, at(last)); for (const at of range.getClientRects()) yield { kind: 'highlight', at, who } }
        if (!found && index <= before + long) { found = true; range.setStart(node, at(index)); range.collapse(true); yield { kind: 'cursor', at: range.getClientRects()[0] ?? node.parentElement!.getBoundingClientRect(), label: name, who } }
        before += long
        ends = found && before >= last
      }
      continue
    }
    const [start, end] = element.getAttribute('data-wiblet-words')?.split('-').map(Number) ?? []
    if (start === undefined || last < start || first > end!) continue
    const node = element.firstChild
    const long = node?.nodeType === 3 ? node.nodeValue!.length : 0
    const put = (one: number, two: number) => { range.setStart(node!, Math.min(one - start, long)); range.setEnd(node!, Math.min(two - start, long)) }
    if (long && first !== last) { put(Math.max(first, start), Math.min(last, end!)); for (const at of range.getClientRects()) yield { kind: 'highlight', at, who } }
    if (found || index < start || index > end!) continue
    found = true
    if (long) put(index, index)
    yield { kind: 'cursor', at: long && range.getClientRects()[0] || element.getBoundingClientRect(), label: name, who }
  }
  const [element] = found ? [] : showing(path)
  if (element) yield { kind: 'outline', at: element.getBoundingClientRect(), label: name, who }
}

let changed: { groups: Element[][]; name: string; leaving?: boolean } | undefined
let fading: ReturnType<typeof setTimeout> | undefined
/** Outlines what was changed for a few seconds, and gives the first of it. */
function outline(change: CodeChange | undefined) {
  clearTimeout(fading)
  const groups = change?.name ? madeBy(change) : []
  changed = groups.length ? { groups, name: change!.name! } : undefined
  if (changed) fading = setTimeout(() => { changed!.leaving = true; fading = setTimeout(() => { changed = undefined }, 500) }, 3500)
  watch()
  return groups[0]?.[0]
}
function* everything(): Generator<Shape> {
  if (overlay) return
  const { code, people } = doing
  if (code) for (const [index, elements] of madeBy(code).entries()) yield { kind: 'outline', at: around(elements), label: index ? undefined : `${code.by}: ${code.name}`, who: code.by }
  if (changed) for (const [index, elements] of changed.groups.entries()) yield { kind: 'outline', at: around(elements), label: index ? undefined : changed.name, leaving: !!changed.leaving }
  for (const one of people) if (one.page === info?.id) yield* placesOf(one)
}
let watching = false
// They follow the page for as long as there's something to show, because anything may move it.
function watch() {
  if (watching) return
  watching = true
  const next = () => {
    const all = [...everything()]
    all.forEach(({ kind, at, label, who, leaving }, index) => {
      const box = shapes.children[index] as HTMLElement ?? shapes.appendChild(document.createElement('div'))
      const look = `${kind}${leaving ? ' leaving' : ''}`
      if (box.className !== look) box.className = look
      if (who) box.dataset.who = who; else delete box.dataset.who
      Object.assign(box.style, { left: `${at.left}px`, top: `${at.top}px`, width: kind === 'cursor' ? '' : `${at.width}px`, height: `${at.height}px`, display: at.width || at.height ? '' : 'none' })
      const words = box.querySelector('span') ?? box.appendChild(document.createElement('span'))
      if (words.textContent !== (label ?? '')) words.textContent = label ?? ''
      words.hidden = !label
      words.toggleAttribute('data-inside', at.top < 30)
    })
    while (shapes.children.length > all.length) shapes.lastElementChild!.remove()
    watching = !!(changed || doing.code || doing.people.some(({ page }) => page === info?.id))
    if (watching) requestAnimationFrame(next); else shapes.replaceChildren()
  }
  requestAnimationFrame(next)
}

let overlay: HTMLElement | undefined
function show(fault: Fault | undefined) {
  const before = overlay
  overlay?.remove()
  overlay = undefined
  if (!fault) { if (before) say(undefined); return }
  outline(undefined)
  // Vite's own error screen, which can open the file in an editor.
  const ErrorOverlay = customElements.get('vite-error-overlay') as unknown as new (fault: Fault) => HTMLElement & { root: ShadowRoot }
  const next = new ErrorOverlay(fault)
  next.root.querySelector('.tip')?.remove()
  overlay = next
  document.documentElement.append(next)
  say({ words: `Error in ${fault.loc?.file.split('/').at(-1) ?? 'the code'}`, tone: 'stop', act: () => show(fault) })
}

const scripts = (from: Document) => [...from.querySelectorAll('script[src]')].map((one) => one.getAttribute('src')).join()
async function redraw(change?: CodeChange) {
  const response = await fetch(location.href, { headers: { accept: 'text/html' }, redirect: 'manual' })
  // It leads somewhere else now.
  if (response.type === 'opaqueredirect') return location.reload()
  const html = await response.text()
  const next = new DOMParser().parseFromString(html, 'text/html')
  const fault = said<Fault>(next, 'wiblet-fault')
  if (fault) return show(fault)
  // A page with scripts of its own has to run them again.
  if (scripts(next) !== scripts(document)) return location.reload()
  show(undefined)
  // Vite puts a newer stylesheet beside the one that the page asks for, and takes the old one away once the new one has loaded. That's its business.
  const styles = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')]
  for (const link of next.querySelectorAll('link[rel=stylesheet]')) {
    const same = styles.filter((one) => one.getAttribute('href')?.split('?')[0] === link.getAttribute('href')?.split('?')[0])
    if (same.length) link.replaceWith(...same.map((one) => one.cloneNode()))
  }
  patch(document.head, next.head)
  patch(document.body, next.body)
  info = said<Info>(document, 'wiblet-page')
  heard(info?.doing)
  watch()
  if (!change) return corner()
  const first = outline(change)
  const file = change.file.split('/').at(-1)
  say({ words: first ? `${change.name} changed, in ${file}` : `${file} changed`, tone: 'go', act: goTo(first) }, 4)
}

// One at a time. Someone typing changes the page faster than it can be drawn, and the last drawing has everything.
let drawing = false
let again: { change?: CodeChange | undefined } | undefined
async function update(change?: CodeChange) {
  if (drawing) { again = { change: change ?? again?.change }; return }
  drawing = true
  await redraw(change).catch(() => {})
  drawing = false
  const next = again
  again = undefined
  if (next) void update(next.change)
}

hot.on('wiblet:changed', (change?: CodeChange) => { void update(change?.file ? change : undefined) })
hot.on('wiblet:work', (news: Doing & { drafts: string[] }) => {
  heard(news)
  // The agent hears whether there was anywhere to draw it.
  if (news.code) hot.send('wiblet:drawn', { at: news.at, path: location.pathname, drawn: !overlay && madeBy(news.code).length > 0, visible: document.visibilityState === 'visible', broken: !!overlay } satisfies Drawn)
  // Cursors go where the new words are, so a drawing comes first.
  if (info && news.drafts.includes(info.id)) return void update()
  corner()
  watch()
})
hot.on('vite:ws:disconnect', () => say({ words: 'The website stopped. Start it with npm run dev', tone: 'stop' }))

const broken = said<Fault>(document, 'wiblet-fault')
if (broken) show(broken); else { corner(); watch() }
