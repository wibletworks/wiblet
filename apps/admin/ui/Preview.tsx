import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { canType, FIELD, PageTyping, pathsOf } from './page-typing.ts'
import { Notice, unfold } from './parts.tsx'
import { AddPicture, FormatBar, PictureParts, pictureFor } from './Rich.tsx'
import { RichEditor } from './rich-editor.ts'
import type { SharedDraft } from './shared-draft.ts'

/** How wide the page is drawn, as on a computer and as on a phone. */
const WIDE = 1200
const PHONE = 390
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
  // What ProseMirror needs, and a ring around a picture that's selected. What an editor doesn't let anyone type in keeps its own cursor.
  + `[data-wiblet-typing]{position:relative;min-height:1lh;white-space:pre-wrap;overflow-wrap:break-word}[data-wiblet-typing] li{position:relative}[data-wiblet-typing] pre{white-space:pre-wrap}[data-wiblet-typing] .ProseMirror-selectednode{outline:3px solid #2a63c4!important;outline-offset:3px}[data-wiblet-typing] img.ProseMirror-separator{display:inline!important;border:0!important;margin:0!important}.ProseMirror-hideselection *::selection{background:transparent}.ProseMirror-hideselection{caret-color:transparent!important}`
// Everything else, such as its stylesheets, comes from the website, so the page has to say where that is before anything in it does. A head of its own may have attributes, or not be there at all, and a browser puts these in the head from here either way.
export const ready = (html: string, website: string) => html.replaceAll(/(["'(;]|, )\/(media|draft-files)\//g, `$1${location.origin}/$2/`).replace(/^(<!doctype html>)?/i, (start) => `${start}<base href="${website}/" target="_blank"><style>${STYLE}</style>`)

/** The website draws the draft and the admin shows it, so this is the real page. With editing, people change it right there. */
export function Preview({ id, stamp, website, phone, editing }: { id: string; stamp: string; website: Answer<'get_page'>['website']; phone?: boolean; editing?: OnPage }) {
  const wide = phone ? PHONE : WIDE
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
  const scale = Math.min(1, size.width / wide)
  const idle = !editing?.draft.busy
  const [cursors, setCursors] = useState<Cursor[]>([])
  /** The rich text that someone is in. It stays while they use the bar or the box for it. */
  const [rich, setRich] = useState<RichEditor>()
  const [asking, ask] = useState<'link' | 'picture'>()
  const left = () => setTimeout(() => {
    const { activeElement } = document
    if (activeElement !== frame.current && pane.current?.contains(activeElement)) return
    const editors = typing.current?.editors ?? []
    for (const one of editors) if (!one.focused) one.rest()
    setRich((now) => (now && editors.includes(now) && now.focused ? now : undefined))
    if (!editors.some((one) => one.focused)) ask(undefined)
  })

  /** Whether someone's cursor is on the page. */
  const inside = () => !!typing.current?.active || !!typing.current?.editors.some((one) => one.focused)
  const draw = (html: string, revision: number, code: number | undefined) => {
    const mine = code === shown.current.code ? typing.current : undefined
    if (mine ? !mine.redraw(html) : inside()) {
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
    setRich(undefined)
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
    // What belongs to a plugin, such as a form, may be anywhere on the page that it's shown on, and folded shut there.
    const its = id.startsWith('_') && id.includes('.') ? page.querySelector(`[${FIELD}]`) : undefined
    if (its) unfold(its)
    if (its && !scrolled.current) its.scrollIntoView?.({ block: 'center' })
    else frame.current!.contentWindow?.scrollTo(0, scrolled.current)
    stop()
    typing.current = undefined
    const { draft } = latest.current ?? {}
    // Someone typed while it loaded, so its words are older than the draft's, and typing in them would land in the wrong place. The next drawing is on its way.
    if (draft && (draft.busy || draft.revision !== shown.current.revision)) delete shown.current.stamp
    else if (draft) {
      /** Shows the newer drawing that waited for the cursor to leave. */
      const later = () => setTimeout(() => { const { waiting } = shown.current; if (waiting && !draft.busy && waiting.revision === draft.revision && !inside()) draw(waiting.html, waiting.revision, waiting.code) })
      const mine = typing.current = new PageTyping(page, {
        text: (path) => draft.view.texts.get(path),
        replace: (...change) => draft.replace(...change),
        back: (again) => draft.back(again),
        step: () => draft.step(),
        at: (...where) => draft.at(...where),
        long: (path) => latest.current!.long(path),
        say: (message) => latest.current!.say(message),
        richPath: ({ shared }) => [...draft.view.rich].find(([, one]) => one === shared)?.[0],
        rich: (place, path, samples) => {
          const shared = draft.view.rich.get(path)
          if (!shared) return
          const say = (message: string) => latest.current!.say(message)
          const mine: RichEditor = new RichEditor(place, shared, {
            went: (inside) => { if (inside) { latest.current!.went([...draft.view.rich].find(([, one]) => one === shared)?.[0] ?? path); setOpen(undefined); setRich(mine) } else { latest.current!.went(undefined); left(); later() } },
            at: (at, from) => draft.atRich(at, from), back: (again) => draft.back(again), say, addPicture: pictureFor(say),
            askLink: () => { if (mine.canLink) ask('link') },
            changed: () => { resizing.current ??= setTimeout(() => { resizing.current = undefined; setDrawn((count) => count + 1) }) },
          }, { samples, label: latest.current!.label(path) })
          return mine
        },
        resized: () => { resizing.current ??= setTimeout(() => { resizing.current = undefined; setDrawn((count) => count + 1) }) },
        went: (element) => {
          const path = element && pathsOf(element)[0]
          latest.current!.went(path)
          if (path) setOpen(latest.current!.parts([path], true) ? { paths: [path], onlyAddress: true } : undefined)
          else later()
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
    const next = (latest.current?.draft.others ?? []).flatMap(({ id, name, colour, cursor, at, from }) => {
      const found = cursor?.text ? typing.current?.find(cursor.text, cursor.index, cursor.from) : cursor && typing.current?.editors.find((one) => one.shared === cursor.rich)?.find(at, from)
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
    const leave = () => { setOver(undefined); place(); if (typing.current?.editors.some((one) => one.focused)) setDrawn((count) => count + 1) }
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
  const broughtTo = useRef<string>(undefined)
  useEffect(() => {
    const page = frame.current?.contentDocument
    const element = current && (typing.current?.active ?? [...page?.querySelectorAll(`[${FIELD}]`) ?? []].find((one) => pathsOf(one).some((path) => path === current.path || path.startsWith(`${current.path}.`))))
    const mark = () => setAt(element && show.current(element, current!))
    // Once for each field. After that, how far they scroll is up to them.
    const moved = broughtTo.current !== current?.path
    if (element || !current) broughtTo.current = current?.path
    if (element && moved) unfold(element)
    if (element && moved && !typing.current?.active && !typing.current?.editors.some((one) => one.focused) && !open) {
      const { top, bottom } = element.getBoundingClientRect()
      if (top < 0 || bottom > (page!.defaultView?.innerHeight ?? Infinity)) element.scrollIntoView({ block: 'center' })
    }
    mark()
    page?.addEventListener('scroll', mark)
    return () => page?.removeEventListener('scroll', mark)
  }, [drawn, current?.path, current?.label, scale])
  // Moving on to another field, on the page or in the form, closes the small box at the last one.
  useEffect(() => { if (open && current && !open.paths.includes(current.path)) setOpen(undefined) }, [current?.path])

  const chosen = rich && !rich.view.isDestroyed ? rich.chosen : undefined
  const where = chosen && { left: chosen.at.left * scale, top: chosen.at.top * scale, width: chosen.at.width * scale, height: chosen.at.height * scale }
  const box = where && rich && (asking === 'picture' ? <AddPicture editor={rich} done={() => { ask(undefined); rich.view.focus() }} /> : chosen!.kind === 'picture' && <PictureParts editor={rich} />)
  const parts = open && editing?.parts(open.paths, open.onlyAddress)
  return (
    <div className="preview" ref={pane} data-phone={phone || undefined}>
      {page ? <iframe key={page.count} ref={frame} title="The page, with your draft" sandbox="allow-same-origin" srcDoc={page.html} onLoad={loaded}
          style={{ width: Math.max(wide, size.width), height: size.height / scale, transform: `scale(${scale})` }} />
        : !(failure && website.on) && <p className="quiet">{website.on ? 'Drawing the page…' : 'The page shows here once the website is on.'}</p>}
      {at && page && <Mark box={at} long={current?.over} />}
      {over && page && over.path !== at?.path && <Mark box={over} over />}
      {page && cursors.map(({ id, name, who, cursor, marks }) => (
        <div key={id} data-who={who}>
          {marks.map((where, index) => <div key={index} className="highlight" style={where} />)}
          {cursor && <div className="cursor" style={{ ...cursor, width: 2 }}><span>{name}</span></div>}
        </div>
      ))}
      {page && where && (box
        ? <Pop key={asking ?? 'picture'} at={{ ...where, path: '', label: 'Picture' }} pane={size} focus={false} close={() => { ask(undefined); rich!.view.focus() }} left={left}><div className="field">{box}</div></Pop>
        : <Bar at={where} pane={size} beside={chosen!.kind === 'line'} left={left}><FormatBar editor={rich!} on={chosen!.kind === 'picture' ? 'words' : chosen!.kind} asking={asking === 'link'} ask={(on) => ask(on ? 'link' : undefined)} addPicture={() => ask('picture')} /></Bar>)}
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

/** The bar for formatting, over what's selected. On an empty line it goes beside the cursor, so it covers no words. */
function Bar({ at, pane, beside, left, children }: { at: Place; pane: { width: number; height: number }; beside: boolean; left: () => void; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => { const { offsetWidth: wide = 0, offsetHeight: high = 0 } = bar.current ?? {}; if (wide !== width || high !== height) setSize({ width: wide, height: high }) })
  // Over it if there's room, or under it.
  const top = beside ? at.top + (at.height - height) / 2 : at.top - height - 10 >= 4 ? at.top - height - 10 : at.top + at.height + 10
  return <div className="words-bar" ref={bar} onBlur={left} style={{ top: Math.max(4, Math.min(top, pane.height - height - 4)), left: Math.max(4, Math.min(beside ? at.left + 14 : at.left + at.width / 2 - width / 2, pane.width - width - 4)) }}>{children}</div>
}

const POP = 340
/** A small box at the field, for what can't be typed on the page itself. */
function Pop({ at, pane, focus, close, left, children }: { at: Box; pane: { width: number; height: number }; focus: boolean; close: () => void; left?: () => void; children: ReactNode }) {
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
    <div className="pop" ref={box} tabIndex={-1} role="group" aria-label={at.label} onBlur={left} style={{ top: Math.max(8, Math.min(top, pane.height - height - 8)), width: Math.min(POP, pane.width - 16), left: Math.max(8, Math.min(at.left, pane.width - POP - 8)) }} onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
      {children}
      {focus && <button type="button" className="button" onClick={close}>Done</button>}
    </div>
  )
}
