import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { canType, FIELD, PageTyping, pathsOf, type Hooks } from './page-typing.ts'
import { Notice } from './parts.tsx'

const WIDE = 1200

/** A field, as it shows on the page. */
export interface Spot { path: string; label: string }
interface Box extends Spot { left: number; top: number; width: number; height: number }
export interface Editing extends Pick<Hooks, 'read' | 'replace' | 'long' | 'say'> {
  /** The field being edited, on the page or in the form. */
  current: (Spot & { over?: boolean | undefined }) | undefined
  /** Whether everything typed is saved. The page is only drawn again when it is, so it never goes back to older words. */
  idle: boolean
  idleNow: () => boolean
  label: (path: string) => string
  /** The cursor went to a field on the page, or left it. */
  went: (path: string | undefined) => void
  /** The parts of the form for some fields, to use at the page: only where it goes, for a link whose words are typed on the page. */
  parts: (paths: string[], onlyAddress: boolean) => ReactNode
}

// A draft's pictures aren't on the website yet, so they come from here. Links would open a new tab, which the frame isn't allowed to do, so they stay put.
const STYLE = `[${FIELD}]{cursor:pointer}[contenteditable]{cursor:text;outline:none!important}[contenteditable]:empty{min-height:1lh;min-width:2ch}[contenteditable]:not([data-wiblet-lines]){white-space-collapse:preserve}`
const ready = (html: string, website: string) => html.replaceAll(/(["'(;]|, )\/media\//g, `$1${location.origin}/media/`).replace('<head>', () => `<head><base href="${website}/" target="_blank"><style>${STYLE}</style>`)

/** The website draws the draft and the admin shows it, so this is the real page. With editing, people change it right there. */
export function Preview({ id, stamp, website, editing }: { id: string; stamp: string; website: Answer<'get_page'>['website']; editing?: Editing }) {
  const [html, setHtml] = useState('')
  const [failure, setFailure] = useState<ApiError>()
  const [size, setSize] = useState({ width: WIDE, height: 800 })
  const [over, setOver] = useState<Box>()
  const [at, setAt] = useState<Box>()
  const [open, setOpen] = useState<{ paths: string[]; onlyAddress: boolean }>()
  const [drawn, setDrawn] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const typing = useRef<PageTyping>(undefined)
  const scrolled = useRef(0)
  const resizing = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** What the page shows now, and a newer drawing that waits for the cursor to leave. */
  const shown = useRef<{ stamp?: string; code?: number | undefined; waiting?: string }>({})
  const latest = useRef(editing)
  latest.current = editing
  const scale = Math.min(1, size.width / WIDE)
  const idle = editing?.idle ?? true

  const redraw = (next: string) => {
    if (typing.current!.redraw(next)) { delete shown.current.waiting; setOver(undefined); setDrawn((count) => count + 1) } else { shown.current.waiting = next; delete shown.current.stamp }
  }
  useEffect(() => {
    if (!website.on || !idle || shown.current.stamp === stamp) return
    let current = true
    call('preview_page', { page: id }).then((answer) => {
      if (!current || latest.current?.idleNow() === false) return
      const next = ready(answer.html, website.url)
      setFailure(undefined)
      const samecode = shown.current.code === website.codeVersion
      Object.assign(shown.current, { stamp, code: website.codeVersion })
      if (typing.current && samecode) return redraw(next)
      scrolled.current = frame.current?.contentWindow?.scrollY ?? 0
      setHtml(next)
    }, (error) => { if (current) setFailure(error) })
    return () => { current = false }
  }, [id, stamp, website.on, website.url, website.codeVersion, idle])

  useLayoutEffect(() => {
    if (!pane.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => { if (entry?.contentRect.width) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }) })
    observer.observe(pane.current)
    return () => observer.disconnect()
  }, [])

  const boxFor = (element: Element, spot: Spot): Box => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return { ...spot, left: left * scale, top: top * scale, width: width * scale, height: height * scale }
  }
  const show = useRef(boxFor)
  show.current = boxFor

  const loaded = () => {
    const page = frame.current!.contentDocument!
    frame.current!.contentWindow?.scrollTo(0, scrolled.current)
    typing.current?.stop()
    typing.current = latest.current && new PageTyping(page, {
      read: (path) => latest.current!.read(path),
      replace: (...change) => latest.current!.replace(...change),
      long: (path) => latest.current!.long(path),
      say: (message) => latest.current!.say(message),
      resized: () => { resizing.current ??= setTimeout(() => { resizing.current = undefined; setDrawn((count) => count + 1) }) },
      moved: (element) => {
        const path = element && pathsOf(element)[0]
        latest.current!.went(path)
        if (path) setOpen(latest.current!.parts([path], true) ? { paths: [path], onlyAddress: true } : undefined)
        else if (shown.current.waiting && latest.current!.idleNow()) redraw(shown.current.waiting)
      },
    })
    setOver(undefined)
    setDrawn((count) => count + 1)
  }
  useEffect(() => () => typing.current?.stop(), [])

  useEffect(() => {
    const page = frame.current?.contentDocument
    if (!page || !latest.current) return
    const find = (event: Event) => (event.target as Element).closest?.(`[${FIELD}]`) ?? undefined
    const move = (event: Event) => {
      const element = find(event)
      const path = element && pathsOf(element)[0]
      setOver(path ? show.current(element!, { path, label: latest.current!.label(path) }) : undefined)
    }
    const leave = () => setOver(undefined)
    const click = (event: Event) => {
      event.preventDefault()
      const element = find(event)
      if (element && canType(element)) return
      typing.current?.leave()
      setOpen(element && { paths: pathsOf(element), onlyAddress: false })
      if (element) latest.current!.went(pathsOf(element)[0])
      else latest.current!.say('That part isn’t one of this page’s fields. It comes from the code, or from another page.')
    }
    page.addEventListener('mouseover', move)
    page.documentElement.addEventListener('mouseleave', leave)
    page.addEventListener('scroll', leave)
    page.addEventListener('click', click)
    return () => { page.removeEventListener('mouseover', move); page.documentElement?.removeEventListener('mouseleave', leave); page.removeEventListener('scroll', leave); page.removeEventListener('click', click) }
  }, [drawn])

  // Shows where the field being edited is. When it's being edited in the form, this also brings it into view.
  const current = editing?.current
  useEffect(() => {
    const page = frame.current?.contentDocument
    const element = current && (typing.current?.active ?? [...page?.querySelectorAll(`[${FIELD}]`) ?? []].find((one) => pathsOf(one).some((path) => path === current.path || path.startsWith(`${current.path}.`))))
    const place = () => setAt(element && show.current(element, current!))
    if (element && !typing.current?.active && !open) {
      const { top, bottom } = element.getBoundingClientRect()
      if (top < 0 || bottom > (page!.defaultView?.innerHeight ?? Infinity)) element.scrollIntoView({ block: 'center' })
    }
    place()
    page?.addEventListener('scroll', place)
    return () => page?.removeEventListener('scroll', place)
  }, [drawn, current?.path, current?.label, scale])
  // Moving on to another field, on the page or in the form, closes the small box at the last one.
  useEffect(() => { if (open && current && !open.paths.includes(current.path)) setOpen(undefined) }, [current?.path])

  const parts = open && editing?.parts(open.paths, open.onlyAddress)
  return (
    <div className="preview" ref={pane}>
      {failure ? <Notice tone="stop" title="The page didn’t load"><p>{failure.message}</p></Notice>
        : !html ? <p className="quiet">{website.on ? 'Drawing the page…' : 'The page shows here once the website is on.'}</p>
        : <iframe ref={frame} title="The page, with your draft" sandbox="allow-same-origin" srcDoc={html} onLoad={loaded}
            style={{ width: Math.max(WIDE, size.width), height: size.height / scale, transform: `scale(${scale})` }} />}
      {at && html && <Mark box={at} long={current?.over} />}
      {over && html && over.path !== at?.path && <Mark box={over} over />}
      {parts && at && html && <Pop key={open.paths.join()} at={at} pane={size} focus={!open.onlyAddress} close={() => setOpen(undefined)}>{parts}</Pop>}
    </div>
  )
}

const Mark = ({ box: { label, ...place }, over, long }: { box: Box; over?: boolean; long?: boolean | undefined }) => (
  <div className="mark" data-over={over} data-long={long || undefined} aria-hidden="true" style={{ left: place.left, top: place.top, width: place.width, height: place.height }}><span data-inside={place.top < 26 || undefined}>{label}</span></div>
)

const POP = 340
/** A small box at the field, for what can't be typed on the page itself. */
function Pop({ at, pane, focus, close, children }: { at: Box; pane: { width: number; height: number }; focus: boolean; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useEffect(() => { if (focus) (box.current?.querySelector<HTMLElement>(':is(input, textarea, select):not(.picture *)') ?? box.current)?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => {
    const measure = () => setHeight(box.current?.offsetHeight ?? 0)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  // Under the field if there's room, or over it, or on it, such as for a tall picture.
  const [under, above] = [at.top + at.height + 12, at.top - height - 36]
  const top = under + height + 8 <= pane.height ? under : above >= 8 ? above : at.top + 12
  return (
    <div className="pop" ref={box} tabIndex={-1} role="group" aria-label={at.label} style={{ top: Math.max(8, Math.min(top, pane.height - height - 8)), width: Math.min(POP, pane.width - 16), left: Math.max(8, Math.min(at.left, pane.width - POP - 8)) }} onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
      {children}
      {focus && <button type="button" className="button" onClick={close}>Done</button>}
    </div>
  )
}
