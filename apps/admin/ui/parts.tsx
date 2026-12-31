import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { ApiError } from './api.ts'
import type { PageState, WebsiteStatus } from '../src/operations.ts'
import { whenChanged } from './live.ts'

// The Wiblet Works' icons: a line, then the one part that is solid.
const ICONS = {
  pages: ['M8 3h7l4 4v11H8zM5 7v14h11', 'M11 10h5v3h-5z'],
  publish: ['M4 20h16M12 16V9', 'M6.5 10L12 3.5 17.5 10z'],
  media: ['M3 5h18v14H3z', 'M5.5 16.5l4.5-6 3.5 4 2-2 3 4z'],
  dashboard: ['M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z'],
  agent: ['M3 5h18v14H3zM7 9.5l2.5 2.5L7 14.5', 'M12 13h5v2.5h-5z'],
  history: ['M4 12a8 8 0 1 1 2.5 5.8M12 8v4.5l3 1.8', 'M1.5 10.5H7L4.2 14.5z'],
  external: ['M10 5H5v14h14v-5M19 5l-8 8', 'M13 3.5h7.5V11z'],
  add: ['M12 3a9 9 0 1 0 .01 0z', 'M10.8 7.5h2.4v3.3h3.3v2.4h-3.3v3.3h-2.4v-3.3H7.5v-2.4h3.3z'],
  remove: ['M5 7h14M9 7V4h6v3', 'M6.5 9h11l-1 12h-9z'],
  warning: ['M12 4l9 16H3z', 'M10.8 10h2.4l-.4 4.5h-1.6zM12 15.8a1.2 1.2 0 1 0 .01 0z'],
  entries: ['M11 7h9M11 17h9', 'M4 4.5h5v5H4zM4 14.5h5v5H4z'],
  back: ['M15 5l-7 7 7 7'],
  filter: ['M4 6h16M7 12h10M10 18h4'],
  columns: ['M4 5h16v14H4zM10 5v14M15 5v14'],
  menu: ['M4 7h16M4 12h16M4 17h16'],
  close: ['M6 6l12 12M18 6L6 18'],
  desktop: ['M3 5h18v11H3zM9 20h6'],
  phone: ['M7 3h10v18H7zM11 18h2'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  circle: ['M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0'],
  settings: ['M4 7h9M19 7h1M4 17h1M11 17h9', 'M16 4.5a2.5 2.5 0 1 0 .01 0zM8 14.5a2.5 2.5 0 1 0 .01 0z'],
  next: ['M5 12h13M13 6.5l5.500 5.500-5.500 5.500'],
  up: ['M5 15l7-7 7 7'],
  down: ['M5 9l7 7 7-7'],
  tab: ['M3 5h18v14H3z', 'M3 5h9v5H3z'],
  deploy: ['M7 6v12M7 14c0-3 10-1 10-6', 'M7 1.8a2.7 2.7 0 1 0 .01 0zM7 16.8a2.7 2.7 0 1 0 .01 0zM17 3.8a2.7 2.7 0 1 0 .01 0z'],
  search: ['M15.5 15.5L21 21M10.5 4a6.5 6.5 0 1 0 .01 0z', 'M10.5 7.5a3 3 0 1 0 .01 0z'],
  plugin: ['M9 3v5M15 3v5M12 17v4', 'M6 8h12v3a6 6 0 0 1-12 0z'],
  link: ['M9.5 14.5l5-5M11 6.5l2-2a4.6 4.6 0 0 1 6.5 6.5l-2 2M13 17.5l-2 2A4.6 4.6 0 0 1 4.5 13l2-2'],
  bullets: ['M10 6h10M10 12h10M10 18h10', 'M4 4.5h3v3H4zM4 10.5h3v3H4zM4 16.5h3v3H4z'],
  numbers: ['M11 6h9M11 12h9M11 18h9M4.5 5L6 4v5M4 14.5h3.5L4 19.5h3.5'],
  quote: ['M20 7h-6M20 12h-6M20 17H4', 'M4 6h3v3l-1.5 3.5H4L5 9H4zM8.500 6h3v3L10 12.500H8.500l1-3.500h-1z'],
  code: ['M8 7l-5 5 5 5M16 7l5 5-5 5'],
  code_block: ['M3 4h18v16H3zM7 9l3 3-3 3', 'M12 14h5v2h-5z'],
  table: ['M3 5h18v14H3zM3 14.5h18M12 10v9', 'M3 5h18v5H3z'],
  add_row: ['M3 4h18v7H3zM12 4v7', 'M10.8 13.5h2.4v2.8H16v2.4h-2.8v2.8h-2.4v-2.8H8v-2.4h2.8z'],
  add_column: ['M4 3h7v18H4zM4 12h7', 'M16.3 8h2.4v2.8h2.8v2.4h-2.8v2.8h-2.4v-2.8h-2.8v-2.4h2.8z'],
  no_row: ['M3 4h18v7H3zM12 4v7', 'M8 16.3h8v2.4H8z'],
  no_column: ['M4 3h7v18H4zM4 12h7', 'M13.5 10.8h8v2.4h-8z'],
  rule: ['M4 12h16', 'M4 5h16v2H4zM4 17h16v2H4z'],
  secret: ['M8 13a4.5 4.5 0 1 1 .01 0zM11.5 9.5H21v4M17 9.5V13', 'M7.9 6.5a2 2 0 1 0 .01 0z'],
  people: ['M4.5 20c0-4 3-6.5 7.5-6.5s7.5 2.5 7.5 6.5z', 'M12 3.5a4 4 0 1 0 .01 0z'],
} as const

export function Icon({ name }: { name: keyof typeof ICONS }) {
  const [line, solid] = ICONS[name] as readonly [string, string?]
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={line} />
      {solid && <path className="solid" d={solid} />}
    </svg>
  )
}

const STATES: Record<PageState, string> = { live: 'Live', changed: 'Live, with changes waiting', not_published: 'Not live yet' }
export const State = ({ state, down }: { state: PageState; /** Visitors saw it once, and someone took it down. */ down?: boolean | undefined }) => <span className="state" data-state={down ? 'off' : state}>{down ? 'Taken down' : STATES[state]}</span>

export function Notice({ tone = 'warning', title, children }: { tone?: 'warning' | 'stop'; title: string; children?: ReactNode }) {
  return (
    <div className="notice" data-tone={tone} role={tone === 'stop' ? 'alert' : 'status'}>
      <Icon name="warning" />
      <div><strong>{title}</strong>{children}</div>
    </div>
  )
}

/** The first letters of someone's first and last names. */
export const initials = (name: string) => { const words = name.trim().split(/\s+/); return [...new Set([words[0], words.at(-1)])].map((one) => [...one ?? ''][0] ?? '').join('').toUpperCase() }
export const Initials = ({ name }: { name: string }) => <span className="badge" data-who="more" aria-hidden="true">{initials(name)}</span>

/** Who did something, and when. */
export const Who = ({ name, at }: { name: string; at: string }) => <span className="by-who" title={`${name}, ${exactly(at)}`}><Initials name={name} /><span className="fact">{ago(at)}</span></span>

/** Who did something. When nobody pressed anything, it's Wiblet, and whose commit it was. */
export const byWhom = ({ by, from }: { by: string; from?: string }) => (from === undefined ? by : `Wiblet, by itself${from && `, from ${from}’s commit`}`)

export const websiteTrouble = (website: WebsiteStatus) => (website.refused ? 'The website can’t work with this admin' : 'The website is off')

export function ago(time: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(time)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} hr ago`
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
export const exactly = (time: string) => new Date(time).toLocaleString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\s(?=[ap]m$)/i, '\u00a0')

/** Wiblet's own, day and ink. The drawings are only for a screen with nothing on it yet, and never beside trouble, a permission or a secret. */
const Pair = ({ name, alt }: { name: (look: 'day' | 'night') => string; alt: string }) => <><img className="for-day" src={name('day')} alt={alt} /><img className="for-ink" src={name('night')} alt={alt} /></>
export const Lockup = () => <Pair name={(look) => `/brand/lockup-product${look === 'night' ? '-night' : ''}.svg`} alt="Wiblet" />
export const Art = ({ name }: { name: 'compositor' | 'runner' | 'pages' | 'tray' | 'chest' | 'spanner' | 'ink-pot' | 'magnifier' }) => <span className="art" data-wide={['compositor', 'runner'].includes(name) || undefined}><Pair name={(look) => `/brand/${name}-${look}.svg`} alt="" /></span>
export const LOOKS = [['', 'Auto'], ['day', 'Day'], ['ink', 'Ink']] as const
/** The look that someone picked in this browser. Without one, it's the device's. */
export const lookNow = () => { try { return localStorage.getItem('look') ?? '' } catch { return '' } }
export function setLook(look: string) { if (look) document.documentElement.dataset.look = look; else delete document.documentElement.dataset.look; try { localStorage.setItem('look', look) } catch { /* It isn't kept. */ } }

/** One thing to know, in a list of them. */
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children}</dd></div>

/** Rows that open in place, under a heading for each part. The whole row is the button. On a phone the parts go under each other, with their names. */
export function Opens<Row extends { id: string }>({ head, rows, cells, inside, wide, start }: { head: string[]; rows: Row[]; cells: (row: Row) => ReactNode[]; inside: (row: Row) => ReactNode; /** How wide each part is, as CSS says it. */ wide: string; /** The one that starts open. */ start?: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(start ? [start] : []))
  const flip = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  return (
    <div className="open-rows" style={{ '--wide': wide } as CSSProperties}>
      <div className="heads" aria-hidden="true">{head.map((one) => <span key={one}>{one}</span>)}<span /></div>
      <ul>{rows.map((row) => {
        const on = open.has(row.id)
        return <li key={row.id}><button type="button" aria-expanded={on} onClick={() => flip(row.id)}>{cells(row).map((cell, index) => <span key={head[index]} data-name={index ? head[index] : undefined}>{cell}</span>)}<Icon name={on ? 'up' : 'down'} /></button>{on && <div className="in">{inside(row)}</div>}</li>
      })}</ul>
    </div>
  )
}

/** Runs now, when anything changes, and when someone comes back to the tab. It also runs every few seconds, for what nobody announces, such as the website going off. */
export function useRepeating(work: () => void, seconds: number) {
  const latest = useRef(work)
  latest.current = work
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') latest.current() }
    latest.current()
    const timer = setInterval(go, seconds * 1000)
    const stop = whenChanged(go)
    document.addEventListener('visibilitychange', go)
    return () => { clearInterval(timer); stop(); document.removeEventListener('visibilitychange', go) }
  }, [seconds])
}

/** Adding something slides in over the list that it goes in. Escape shuts it, and so does a press beside it. */
/** Opens what a part of a page is folded shut in, or there'd be nothing to see. */
export const unfold = (part: Element) => { for (let around: Element | null = part; around; around = around.parentElement) if (around.matches('details, dialog')) around.setAttribute('open', '') }

export function Panel({ title, shut, children }: { title: string; shut: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)
  const latest = useRef(shut)
  latest.current = shut
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const first = box.current!.querySelector<HTMLElement>('input, select, textarea') ?? box.current!.querySelector('button')
    first?.focus()
    const typed = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return latest.current()
      if (event.key !== 'Tab') return
      // The keyboard stays in here until it's shut.
      const all = [...box.current!.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea')].filter((one) => !(one as HTMLButtonElement).disabled)
      const to = event.shiftKey ? all.at(-1) : all[0]
      if (document.activeElement === (event.shiftKey ? all[0] : all.at(-1))) { event.preventDefault(); to?.focus() }
    }
    document.addEventListener('keydown', typed)
    return () => { document.removeEventListener('keydown', typed); before?.isConnected && before.focus() }
  }, [])
  return <div className="over" onMouseDown={(event) => { if (event.target === event.currentTarget) shut() }}><section ref={box} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button type="button" className="button calm small" aria-label="Close" onClick={shut}><Icon name="close" /></button></header>{children}</section></div>
}

/** Asks for something again and again. One miss in the background says nothing, because the next one mostly works, and whatever it said goes away when it does. */
export function useLook<Answer>(ask: () => Promise<Answer>, take: (answer: Answer) => void, seconds: number, busy = false) {
  const [off, setOff] = useState<ApiError>()
  const went = useRef({ ever: false, missed: 0 })
  const look = () => ask().then((answer) => { went.current = { ever: true, missed: 0 }; setOff(undefined); take(answer) }, (error: ApiError) => { if (++went.current.missed > 1 || !went.current.ever) setOff(error) })
  useRepeating(() => { if (!busy) void look() }, seconds)
  return { off, look }
}
export const OutOfDate = ({ off }: { off: ApiError | undefined }) => off && <Notice tone="stop" title="This may be out of date"><p>{off.message}</p></Notice>

export function Copy({ text, label }: { text: string; label: string }) {
  const [said, say] = useState('')
  const copy = () => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Select it and copy it by hand'))
  useEffect(() => { if (!said) return; const timer = setTimeout(() => say(''), 2500); return () => clearTimeout(timer) }, [said])
  return <button type="button" className="button" onClick={copy}><span role="status">{said || label}</span></button>
}

export const count = (many: number, what: string) => `${many} ${what}${many === 1 ? '' : 's'}`

/** The addresses that go away. */
export function Addresses({ all }: { all: { path: string; now?: string }[] }) {
  const [most, setMost] = useState(6)
  return <>
    <ul className="gone">{all.slice(0, most).map(({ path, now }) => <li key={path}><span className="path">{path}</span>{now && <span className="when">now at {now}</span>}</li>)}</ul>
    {all.length > most && <button type="button" className="plain" onClick={() => setMost(all.length)}>Show all {all.length}</button>}
  </>
}
