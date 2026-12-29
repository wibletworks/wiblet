// Runs in the browser on someone's own computer, and never on a live website. It shows each change to the code without loading the page again, outlines what was changed, and says what's wrong if something is.
import type { CodeChange } from './code.ts'
import type { PageInfo, Fault } from './dev.ts'
import { patch } from './patch.ts'

const hot = import.meta.hot!
const said = <T>(from: Document, id: string): T | undefined => { const text = from.getElementById(id)?.textContent; return text ? JSON.parse(text) : undefined }

// Everything of Wiblet's own goes outside the body, where the website's styles don't reach it and a new drawing of the page doesn't take it away.
const host = document.createElement('wiblet-preview')
const root = host.attachShadow({ mode: 'open' })
root.innerHTML = `<style>
  :host { all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none; font: 500 13px/20px system-ui, sans-serif; color: #fff; }
  .box { position: absolute; border-radius: 4px; outline: 2px solid var(--who, #2a63c4); outline-offset: 3px; transition: opacity 0.4s ease-out; }
  .box span { position: absolute; left: -5px; bottom: calc(100% + 5px); padding: 0 7px; border-radius: 4px; background: var(--who, #2a63c4); font-size: 12px; font-weight: 600; white-space: nowrap; }
  .box span[data-inside] { left: 0; bottom: auto; top: 0; }
  .leaving { opacity: 0; }
  .badge { all: unset; position: absolute; left: 16px; bottom: 16px; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 6px 12px 6px 8px; border-radius: 20px; background: #1c1c1f; box-shadow: 0 0 0 1px #fff3, 0 4px 14px #0005; pointer-events: auto; cursor: default; }
  .badge[data-can] { cursor: pointer; }
  .badge:focus-visible { outline: 3px solid #7fa8ff; outline-offset: 2px; }
  .badge i { flex: none; width: 10px; height: 10px; margin: 0 1px; border-radius: 50%; background: #55c08a; }
  .badge[data-tone=wait] i { background: #e6b04a; }
  .badge[data-tone=stop] i { background: #f0715c; }
  .badge b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (prefers-reduced-motion: reduce) { .box { transition: none; } }
  @media print { :host { display: none; } }
</style><div class="boxes" aria-hidden="true"></div><button type="button" class="badge" role="status"><i></i><b></b></button>`
document.documentElement.append(host)
const boxes = root.querySelector<HTMLElement>('.boxes')!
const badge = root.querySelector<HTMLElement>('.badge')!

const STATES: Record<PageInfo['state'], string> = { live: 'Published', code: 'In code', not_published: 'Not published, so visitors can’t see it', missing: 'No page here' }
type Tone = 'go' | 'wait' | 'stop'
let back: ReturnType<typeof setTimeout> | undefined
let press: (() => void) | undefined
/** Says something in the corner. Without a time it stays. */
function say(words: string, tone: Tone, { act, seconds }: { act?: (() => void) | undefined; seconds?: number } = {}) {
  clearTimeout(back)
  badge.querySelector('b')!.textContent = words
  badge.dataset.tone = tone
  badge.toggleAttribute('data-can', !!act)
  press = act
  if (seconds) back = setTimeout(rest, seconds * 1000)
}
/** What the corner says when nothing is happening. */
function rest() {
  const page = said<PageInfo>(document, 'wiblet-page')
  if (page) say(`${page.title}: ${STATES[page.state]}`, page.state === 'live' || page.state === 'code' ? 'go' : 'wait')
}
badge.addEventListener('click', () => press?.())

// The outlines follow the page for as long as they're there.
let outlined: { elements: Element[]; name: string; boxes: HTMLElement[] } | undefined
let fading: ReturnType<typeof setTimeout> | undefined
function follow() {
  if (!outlined) return
  outlined.elements.forEach((element, index) => {
    const { left, top, width, height } = element.getBoundingClientRect()
    const box = outlined!.boxes[index]!
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, display: element.isConnected && (width || height) ? '' : 'none' })
    box.querySelector('span')?.toggleAttribute('data-inside', top < 26)
  })
  requestAnimationFrame(follow)
}
function clear() { clearTimeout(fading); outlined = undefined; boxes.replaceChildren() }
function outline({ name, elements: codes }: CodeChange) {
  const wanted = new Set(codes)
  const elements = [...document.querySelectorAll('[data-wiblet-code]')].filter((one) => wanted.has(one.getAttribute('data-wiblet-code')!))
  const running = !!outlined
  clear()
  if (!elements.length || !name) return undefined
  outlined = { elements, name, boxes: elements.map((_, index) => {
    const box = document.createElement('div')
    box.className = 'box'
    if (!index) box.append(Object.assign(document.createElement('span'), { textContent: name }))
    boxes.append(box)
    return box
  }) }
  if (!running) follow()
  fading = setTimeout(() => {
    for (const box of boxes.children) box.classList.add('leaving')
    fading = setTimeout(clear, 500)
  }, 3500)
  return elements[0]
}

let overlay: HTMLElement | undefined
function show(fault: Fault | undefined) {
  overlay?.remove()
  overlay = undefined
  if (!fault) return
  clear()
  // Vite's own error screen, which can open the file in an editor.
  const ErrorOverlay = customElements.get('vite-error-overlay') as unknown as new (fault: Fault) => HTMLElement & { root: ShadowRoot }
  const next = new ErrorOverlay(fault)
  next.root.querySelector('.tip')?.remove()
  overlay = next
  document.documentElement.append(next)
  say(`Error in ${fault.loc?.file.split('/').at(-1) ?? 'the code'}`, 'stop', { act: () => show(fault) })
}

const scripts = (from: Document) => [...from.querySelectorAll('script[src]')].map((one) => one.getAttribute('src')).join()
let latest = 0
async function update(change?: CodeChange) {
  const mine = ++latest
  const html = await fetch(location.href, { headers: { accept: 'text/html' } }).then((response) => response.text())
  if (mine !== latest) return
  const next = new DOMParser().parseFromString(html, 'text/html')
  const fault = said<Fault>(next, 'wiblet-fault')
  if (fault) return show(fault)
  // A page with scripts of its own has to run them again.
  if (scripts(next) !== scripts(document)) return location.reload()
  show(undefined)
  // Vite has already put a newer stylesheet in place of the one that the page asks for.
  const styles = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')]
  for (const link of next.querySelectorAll('link[rel=stylesheet]')) {
    const same = styles.find((one) => one.getAttribute('href')?.split('?')[0] === link.getAttribute('href')?.split('?')[0])
    if (same) link.setAttribute('href', same.getAttribute('href')!)
  }
  patch(document.head, next.head)
  patch(document.body, next.body)
  if (!change) return rest()
  const first = outline(change)
  const file = change.file.split('/').at(-1)
  say(first ? `${change.name} changed, in ${file}` : `${file} changed`, 'go', { seconds: 4, act: first && (() => first.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })) })
}

hot.on('wiblet:changed', (change?: CodeChange) => { void update(change?.file ? change : undefined).catch(() => {}) })
hot.on('vite:ws:disconnect', () => say('The website stopped. Start it with npm run dev', 'stop'))

const broken = said<Fault>(document, 'wiblet-fault')
if (broken) show(broken); else rest()
