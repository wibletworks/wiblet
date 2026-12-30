import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { canType, FIELD, PageTyping, pathsOf } from './page-typing.ts'
import { Notice } from './parts.tsx'
import type { SharedDraft } from './shared-draft.ts'

const WIDE = 1200
/** How long to wait before asking a website that didn't answer again, in milliseconds. */
const AGAIN = 3000

/** A field, as it shows on the page. */
export interface Spot { path: string; label: string }
interface Place { left: number; top: number; width: number; height: number }
/** Someone else's cursor on the page, and what they've highlighted. */
interface Cursor { id: number; name: string; who: string | number; cursor: Place | undefined; marks: Place[] }
interface Box extends Spot { left: number; top: number; width: number; height: number }
export interface OnPage {
  draft: SharedDraft
  /** The field being edited, on the page or in the form. */
  current: (Spot & { over?: boolean | undefined }) | undefined
  label: (path: string) => string
  /** Whether a field can have more than one paragraph. */
  long: (path: string) => boolean
  say: (message: string) => void
  /** The cursor went to a field on the page, or left it. */
  went: (path: string | undefined) => void
  /** What search engines would get, each time the website has drawn the page. */
  seo: (seo: Answer<'preview_page'>['seo']) => void
  /** The parts of the form for some fields, to use at the page: only where it goes, for a link whose words are typed on the page. */
  parts: (paths: string[], onlyAddress: boolean) => ReactNode
}

// A draft's pictures aren't on the website yet, so they come from here. Links would open a new tab, which the frame isn't allowed to do, so they stay put.
const STYLE = `[${FIELD}]{cursor:pointer}[contenteditable]{cursor:text;outline:none!important}[contenteditable]:empty{min-height:1lh;min-width:2ch}[contenteditable]:not([data-wiblet-lines]){white-space-collapse:preserve}`
const ready = (html: string, website: string) => html.replaceAll(/(["'(;]|, )\/media\//g, `$1${location.origin}/media/`).replace('<head>', () => `<head><base href="${website}/" target="_blank"><style>${STYLE}</style>`)

/** The website draws the draft and the admin shows it, so this is the real page. With editing, people change it right there. */
export function Preview({ id, stamp, website, editing }: { id: string; stamp: string; website: Answer<'get_page'>['website']; editing?: OnPage }) {
  /** The drawing that the page was loaded with. Another one loads a new page. */
  const [page, setPage] = useState<{ html: string; count: number }>()
  const [tries, setTries] = useState(0)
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
  /** What the page shows now, and a newer drawing that waits for the cursor to leave. New code needs a new page, for its styles. */
  const shown = useRef<{ stamp?: string; code?: number | undefined; revision?: number; waiting?: { html: string; revision: number; code: number | undefined } }>({})
  const latest = useRef(editing)
  latest.current = editing
  const scale = Math.min(1, size.width / WIDE)
  const idle = !editing?.draft.busy
  const [cursors, setCursors] = useState<Cursor[]>([])

  const draw = (html: string, revision: number, code: number | undefined) => {
    const mine = code === shown.current.code ? typing.current : undefined
    if (mine ? !mine.redraw(html) : typing.current?.active) {
      shown.current.waiting = { html, revision, code }
      delete shown.current.stamp
      return
    }
    delete shown.current.waiting
    if (mine) { setOver(undefined); return setDrawn((count) => count + 1) }
    scrolled.current = frame.current?.contentWindow?.scrollY ?? 0
    // The old page takes no more typing, because the new one wouldn't have it.
    stop()
    typing.current = undefined
    Object.assign(shown.current, { code, revision })
    setPage((last) => ({ html, count: (last?.count ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!website.on || !idle || shown.current.stamp === stamp) return
    let current = true
    let again: ReturnType<typeof setTimeout> | undefined
    // Everyone's typing shows by itself. This is for what only the website can draw, so it waits for a pause.
    const timer = setTimeout(() => call('preview_page', { page: id }).then((answer) => {
      // Only a drawing of just what the draft says now can be typed on.
      const { draft } = latest.current ?? {}
      if (!current || draft && (draft.busy || draft.revision !== answer.revision)) return
      const next = ready(answer.html, website.url)
      setFailure(undefined)
      latest.current?.seo(answer.seo)
      shown.current.stamp = stamp
      draw(next, answer.revision, website.codeVersion)
    }, (error: ApiError) => {
      if (!current) return
      // The page stays as it is, and so does the cursor. It still hears about everyone's typing.
      setFailure(error)
      if (error.code === 'website_off' || error.code === 'admin_off') again = setTimeout(() => setTries((count) => count + 1), AGAIN)
    }), page ? 250 : 0)
    return () => { current = false; clearTimeout(timer); clearTimeout(again) }
  }, [id, stamp, website.on, website.url, website.codeVersion, idle, tries])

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

  const deaf = useRef<() => void>(undefined)
  const stop = () => { typing.current?.stop(); deaf.current?.() }
  const loaded = () => {
    const page = frame.current!.contentDocument!
    frame.current!.contentWindow?.scrollTo(0, scrolled.current)
    stop()
    typing.current = undefined
    const { draft } = latest.current ?? {}
    // Someone typed while it loaded, so its words are older than the draft's, and typing in them would land in the wrong place. The next drawing is on its way.
    if (draft && (draft.busy || draft.revision !== shown.current.revision)) delete shown.current.stamp
    else if (draft) {
      const mine = typing.current = new PageTyping(page, {
        text: (path) => draft.view.texts.get(path),
        replace: (...change) => draft.replace(...change),
        back: (again) => draft.back(again),
        step: () => draft.step(),
        at: (...where) => draft.at(...where),
        long: (path) => latest.current!.long(path),
        say: (message) => latest.current!.say(message),
        resized: () => { resizing.current ??= setTimeout(() => { resizing.current = undefined; setDrawn((count) => count + 1) }) },
        went: (element) => {
          const path = element && pathsOf(element)[0]
          latest.current!.went(path)
          if (path) setOpen(latest.current!.parts([path], true) ? { paths: [path], onlyAddress: true } : undefined)
          else setTimeout(() => { const { waiting } = shown.current; if (waiting && !draft.busy && waiting.revision === draft.revision && !typing.current?.active) draw(waiting.html, waiting.revision, waiting.code) })
        },
      })
      const hear = mine.heard.bind(mine)
      draft.heard.add(hear)
      deaf.current = () => draft.heard.delete(hear)
    }
    setOver(undefined)
    setDrawn((count) => count + 1)
  }
  useEffect(() => stop, [])

  // Where the others are. This follows every change to the page, so it looks after each one.
  const place = () => {
    const onPane = ({ left, top, width, height }: Place) => ({ left: left * scale, top: top * scale, width: width * scale, height: height * scale })
    const next = (latest.current?.draft.others ?? []).flatMap(({ id, name, colour, cursor }) => {
      const found = cursor && typing.current?.find(cursor.text, cursor.index, cursor.from)
      return found ? [{ id, name, who: colour ?? name, cursor: found.cursor && onPane(found.cursor), marks: found.marks.map(onPane) }] : []
    })
    setCursors((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
  }
  useLayoutEffect(place)

  useEffect(() => {
    const page = frame.current?.contentDocument
    if (!page || !latest.current) return
    const find = (event: Event) => (event.target as Element).closest?.(`[${FIELD}]`) ?? undefined
    const move = (event: Event) => {
      const element = find(event)
      const path = element && pathsOf(element)[0]
      setOver(path ? show.current(element!, { path, label: latest.current!.label(path) }) : undefined)
    }
    const leave = () => { setOver(undefined); place() }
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
    const mark = () => setAt(element && show.current(element, current!))
    if (element && !typing.current?.active && !open) {
      const { top, bottom } = element.getBoundingClientRect()
      if (top < 0 || bottom > (page!.defaultView?.innerHeight ?? Infinity)) element.scrollIntoView({ block: 'center' })
    }
    mark()
    page?.addEventListener('scroll', mark)
    return () => page?.removeEventListener('scroll', mark)
  }, [drawn, current?.path, current?.label, scale])
  // Moving on to another field, on the page or in the form, closes the small box at the last one.
  useEffect(() => { if (open && current && !open.paths.includes(current.path)) setOpen(undefined) }, [current?.path])

  const parts = open && editing?.parts(open.paths, open.onlyAddress)
  return (
    <div className="preview" ref={pane}>
      {page ? <iframe key={page.count} ref={frame} title="The page, with your draft" sandbox="allow-same-origin" srcDoc={page.html} onLoad={loaded}
          style={{ width: Math.max(WIDE, size.width), height: size.height / scale, transform: `scale(${scale})` }} />
        : !(failure && website.on) && <p className="quiet">{website.on ? 'Drawing the page…' : 'The page shows here once the website is on.'}</p>}
      {at && page && <Mark box={at} long={current?.over} />}
      {over && page && over.path !== at?.path && <Mark box={over} over />}
      {page && cursors.map(({ id, name, who, cursor, marks }) => (
        <div key={id} data-who={who}>
          {marks.map((where, index) => <div key={index} className="highlight" style={where} />)}
          {cursor && <div className="cursor" style={{ ...cursor, width: 2 }}><span>{name}</span></div>}
        </div>
      ))}
      {parts && at && page && <Pop key={open.paths.join()} at={at} pane={size} focus={!open.onlyAddress} close={() => setOpen(undefined)}>{parts}</Pop>}
      {failure && website.on && (
        <Notice tone="stop" title={page ? 'The page couldn’t be drawn again' : 'The page didn’t load'}>
          <p>{failure.message}{page && ' What you see is from before that. You can keep typing.'}</p>
          <button type="button" className="button" onClick={() => setTries((count) => count + 1)}>Try again</button>
        </Notice>
      )}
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
