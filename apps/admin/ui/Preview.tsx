import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { Notice } from './parts.tsx'

const WIDE = 1200

/** A field, as it shows on the page. */
export interface Spot { path: string; label: string }
interface Box extends Spot { left: number; top: number; width: number; height: number }
interface Editing {
  /** The field being edited in the form. */
  current: Spot | undefined
  label: (path: string) => string
  /** Gets the field that was clicked, or nothing if that part of the page isn't a field. */
  pick: (path: string | undefined) => void
}

const paths = (element: Element) => (element.getAttribute('data-wiblet-field') ?? '').split(' ').filter(Boolean).map(decodeURIComponent)

/** The website draws the draft and the admin shows it, so this is the real page. With editing, each part of it leads to its field. */
export function Preview({ id, stamp, website, editing }: { id: string; stamp: string; website: Answer<'get_page'>['website']; editing?: Editing }) {
  const [html, setHtml] = useState('')
  const [failure, setFailure] = useState<ApiError>()
  const [size, setSize] = useState({ width: WIDE, height: 800 })
  const [over, setOver] = useState<Box>()
  const [at, setAt] = useState<Box>()
  const [drawn, setDrawn] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const scrolled = useRef(0)
  const latest = useRef(editing)
  latest.current = editing
  const scale = Math.min(1, size.width / WIDE)

  useEffect(() => {
    if (!website.on) return
    let current = true
    call('preview_page', { page: id }).then((answer) => {
      if (!current) return
      scrolled.current = frame.current?.contentWindow?.scrollY ?? 0
      setFailure(undefined)
      // A draft's pictures aren't on the website yet, so they come from here. Links would open a new tab, which the frame isn't allowed to do, so they stay put.
      setHtml(answer.html.replaceAll(/(["'(;]|, )\/media\//g, `$1${location.origin}/media/`).replace('<head>', `<head><base href="${website.url}/" target="_blank"><style>[data-wiblet-field]{cursor:pointer}</style>`))
    }, (error) => { if (current) setFailure(error) })
    return () => { current = false }
  }, [id, stamp, website.on, website.url])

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

  // The page can't run anything of its own in there, so all of this happens from out here.
  useEffect(() => {
    const page = frame.current?.contentDocument
    if (!page || !latest.current) return
    const find = (event: Event) => (event.target as Element).closest?.('[data-wiblet-field]') ?? undefined
    const move = (event: Event) => {
      const element = find(event)
      const path = element && paths(element)[0]
      setOver(path ? show.current(element!, { path, label: latest.current!.label(path) }) : undefined)
    }
    const leave = () => setOver(undefined)
    const click = (event: Event) => { event.preventDefault(); const element = find(event); latest.current!.pick(element && paths(element)[0]) }
    page.addEventListener('mouseover', move)
    page.documentElement.addEventListener('mouseleave', leave)
    page.addEventListener('scroll', leave)
    page.addEventListener('click', click)
    return () => { page.removeEventListener('mouseover', move); page.documentElement?.removeEventListener('mouseleave', leave); page.removeEventListener('scroll', leave); page.removeEventListener('click', click) }
  }, [drawn])

  // Shows where the field being edited is, and brings it into view.
  const current = editing?.current
  useEffect(() => {
    const page = frame.current?.contentDocument
    const element = current && [...page?.querySelectorAll('[data-wiblet-field]') ?? []].find((one) => paths(one).some((path) => path === current.path || path.startsWith(`${current.path}.`)))
    const place = () => setAt(element && show.current(element, current!))
    if (element) {
      const { top, bottom } = element.getBoundingClientRect()
      if (top < 0 || bottom > (page!.defaultView?.innerHeight ?? Infinity)) element.scrollIntoView({ block: 'center' })
    }
    place()
    page?.addEventListener('scroll', place)
    return () => page?.removeEventListener('scroll', place)
  }, [drawn, current?.path, current?.label, scale])

  return (
    <div className="preview" ref={pane}>
      {failure ? <Notice tone="stop" title="The page didn’t load"><p>{failure.message}</p></Notice>
        : !html ? <p className="quiet">{website.on ? 'Drawing the page…' : 'The page shows here once the website is on.'}</p>
        : <iframe ref={frame} title="The page, with your draft" sandbox="allow-same-origin" srcDoc={html} onLoad={() => { frame.current?.contentWindow?.scrollTo(0, scrolled.current); setOver(undefined); setDrawn((count) => count + 1) }}
            style={{ width: Math.max(WIDE, size.width), height: size.height / scale, transform: `scale(${scale})` }} />}
      {at && html && <Mark box={at} />}
      {over && html && over.path !== at?.path && <Mark box={over} over />}
    </div>
  )
}

const Mark = ({ box: { label, ...place }, over }: { box: Box; over?: boolean }) => (
  <div className="mark" data-over={over} aria-hidden="true" style={{ left: place.left, top: place.top, width: place.width, height: place.height }}><span data-inside={place.top < 26 || undefined}>{label}</span></div>
)
