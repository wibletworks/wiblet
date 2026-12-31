// Dashboards: numbers, charts and lists about the website, on pages that agents and people put together. Everything on one is looked up when someone opens it.
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { Block } from 'wiblet'
import { call, type Answer, type ApiError } from './api.ts'
import { Piece } from './Plugin.tsx'
import { ago, Art, Copy, exactly, Icon, Notice, OutOfDate, useLook, useRepeating } from './parts.tsx'

type Dashboard = Answer<'get_dashboard'>
type Shown = Dashboard['blocks'][number]
type Saved = Omit<Shown, 'gives' | 'was' | 'alone' | 'trouble' | 'id'> & { id?: string }
type Filter = Dashboard['filters'][number]
interface Point { at: string; value: number }
type DataRow = Answer<'list_data'>['data'][number]
type Summary = Answer<'list_dashboards'>['dashboards'][number]
/** The website's plugins, for where a part leads. */
export type Known = Answer<'list_pages'>['plugins']
const ASK = 'Build a dashboard in Wiblet that shows how our website is doing.'

/** Where a part's numbers come from, so a number is also the way to do something about it. */
function leadOf(data: string | undefined, plugins: Known, onServer: boolean): string | undefined {
  const own: Record<string, string> = { 'wiblet/live': '/', 'wiblet/waiting': '/publish', 'wiblet/not_found': '/seo/redirects', ...(onServer && { 'wiblet/published': '/publish/before' }) }
  if (!data) return
  const from = data.split('/')[0]!
  return own[data] ?? (plugins.some((one) => one.name === from && one.screens.includes('menu')) ? `/plugins/${from}` : undefined)
}

/** How a number changed. More isn't always better, so it never says that it is. */
function changeOf(now: number, was: number) {
  if (now === was) return 'the same'
  if (!was) return 'from 0'
  const by = Math.abs(now - was) / Math.abs(was) * 100
  return `${now > was ? '+' : '−'}${by < 1 ? by.toFixed(1) : Math.round(by).toLocaleString()}%`
}
/** The first column with numbers in it, which is the one that a list is about. */
const numbersIn = ({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) => columns.findIndex((_, index) => index > 0 && rows.every((row) => typeof row[index] === 'number'))
const dayOf = (at: string, more: Intl.DateTimeFormatOptions = {}) => new Date(at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC', ...more })

/** What a part of a dashboard says now, as a piece that the admin can draw. */
function asPiece({ show, title = '', text = '', gives, was }: Shown, flat = false): Block | undefined {
  if (show === 'text') return { kind: 'text', text }
  if (!gives || 'value' in gives) return
  const words = (cell: string | number) => (typeof cell === 'number' ? cell.toLocaleString() : cell)
  const earlier = was && 'points' in was ? was.points : undefined
  if ('points' in gives) return flat || show === 'table' ? { kind: 'table', columns: ['Day', 'How many', ...(earlier ? [`${gives.points.length} days earlier`] : [])], rows: gives.points.map(({ at, value }, index) => ({ cells: [dayOf(at, { weekday: 'short' }), words(value), ...(earlier ? [words(earlier[index]?.value ?? 0)] : [])] })).toReversed() } : { kind: 'chart', label: title, points: gives.points }
  const { columns, rows } = gives
  const at = numbersIn(gives)
  const before = was && 'rows' in was && at > 0 ? new Map(was.rows.map((row) => [row[0], Number(row[at])])) : undefined
  // A list only has the top of it, so one that wasn't there may still have had some.
  const change = (row: (string | number)[]) => { const then = before!.get(row[0]!); return then === undefined ? 'new on the list' : changeOf(Number(row[at]), then) }
  if (flat || show === 'table') return { kind: 'table', columns: before ? columns.toSpliced(at + 1, 0, 'Change') : columns, rows: rows.map((row) => ({ cells: before ? row.map(words).toSpliced(at + 1, 0, change(row)) : row.map(words) })), empty: 'Nothing right now.' }
  if (at < 0) return { kind: 'text', text: 'This has no numbers, so it can’t be bars. Show it as a table.' }
  return { kind: 'bars', label: title, empty: 'Nothing right now.', items: rows.map((row) => ({ label: String(row[0]), value: Number(row[at]), ...(before && { note: change(row) }) })) }
}
/** A number, and how it changed. A percentage only says what it was, because 10% more of 10% is easy to misread. */
function Figure({ now, was, percent }: { now: { value: number; note?: string }; was: { value: number } | undefined; percent: boolean }) {
  const say = (value: number) => `${value.toLocaleString()}${percent ? '%' : ''}`
  const from = was && (was.value === now.value ? 'the same as before' : `from ${say(was.value)}`)
  return <><strong>{say(now.value)}</strong>{was && !percent && was.value !== 0 && was.value !== now.value && <b>{changeOf(now.value, was.value)}</b>}{(from || now.note) && <span className="when">{[from, now.note].filter(Boolean).join(', ')}</span>}</>
}
/** Each day beside the same one of the days before. Pointing at a day, or moving to it with the arrow keys, reads both. */
function Beside({ label, now, was }: { label: string; now: Point[]; was: Point[] }) {
  const [on, setOn] = useState<number>()
  const [width, height] = [600, 140]
  const last = now.length - 1
  const at = Math.min(on ?? last, last)
  const top = Math.max(...now.map(({ value }) => value), ...was.map(({ value }) => value), 4)
  const line = (points: Point[]) => `M${points.map(({ value }, index) => `${Math.round(index / last * width * 10) / 10} ${Math.round((height - Math.max(0, value) / top * (height - 12)) * 10) / 10}`).join('L')}`
  const said = ({ at, value }: Point, look: string) => <span><i data-look={look} />{dayOf(at)}: <b>{value.toLocaleString()}</b></span>
  const total = (points: Point[]) => points.reduce((sum, { value }) => sum + value, 0).toLocaleString()
  const move = (event: KeyboardEvent) => { const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[event.key]; if (to === undefined) return; event.preventDefault(); setOn(Math.max(0, Math.min(last, to))) }
  return (
    <figure className="chart beside">
      <div className="when" role="status">{said(now[at]!, 'now')}{was[at] && said(was[at], 'was')}</div>
      <svg viewBox={`0 0 ${width} ${height + 2}`} preserveAspectRatio="none" role="img" tabIndex={0} aria-label={`${label}, ${dayOf(now[0]!.at)} to ${dayOf(now[last]!.at)}: ${total(now)} in all, and ${total(was)} in the ${now.length} days before. The arrow keys read each day.`}
        onKeyDown={move} onPointerLeave={() => setOn(undefined)} onPointerMove={(event) => { const { left, width: wide } = event.currentTarget.getBoundingClientRect(); setOn(Math.max(0, Math.min(last, Math.round((event.clientX - left) / wide * last)))) }}>
        <path className="was" d={line(was)} vectorEffect="non-scaling-stroke" />
        <path className="line" d={line(now)} vectorEffect="non-scaling-stroke" />
        {on !== undefined && <path className="hair" d={`M${at / last * width} 0V${height}`} vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="when"><span>{dayOf(now[0]!.at)}</span><span>{dayOf(now[last]!.at)}</span></div>
    </figure>
  )
}
const nowhere = () => ({ onClick: () => {} })
const nothing = async () => false

/** Everything on a dashboard. Numbers that follow each other share a line. */
function Board({ blocks, still, lead, said, pick, picked }: { blocks: Shown[]; /** Only a picture of it. */ still?: true; lead?: (data: string | undefined) => string | undefined; /** Trouble that's said above it already. */ said?: string | undefined; pick?: ((index: number) => void) | undefined; picked?: number | undefined }) {
  const [flat, setFlat] = useState<ReadonlySet<string>>(new Set())
  const drawn = blocks.map((block, index) => {
    const { show, title, gives, was, alone, trouble, data, wide } = block
    const name = `${block.id} ${show}`
    const to = still || pick ? undefined : lead?.(data)
    const heading = title && <h2>{to ? <a href={to}>{title}</a> : title}</h2>
    const isDrawn = !still && !pick && !trouble && (show === 'chart' || show === 'bars')
    const piece = asPiece(block, flat.has(name))
    const inside = trouble ? <p className="quiet">{trouble === said ? 'No numbers right now' : trouble}</p>
      : show === 'number' ? gives && 'value' in gives && <Figure now={gives} was={was && 'value' in was ? was : undefined} percent={!!block.of} />
      : show === 'chart' && !flat.has(name) && gives && 'points' in gives && gives.points.length > 1 && was && 'points' in was ? <Beside label={title ?? ''} now={gives.points} was={was.points} />
      : piece && <Piece block={piece} lead={nowhere} use={nothing} busy={false} />
    return { isNumber: show === 'number', index, part: (
      <section key={index} data-show={show} data-wide={wide || show === 'text' || undefined} aria-label={title}>
        {(heading || isDrawn) && <div className="heading">{heading}{isDrawn && <button type="button" className="plain" onClick={() => setFlat((was) => { const next = new Set(was); if (!next.delete(name)) next.add(name); return next })}>{flat.has(name) ? 'As a chart' : 'As a table'}</button>}</div>}
        <div className="says">{inside}</div>
        {alone && alone !== said && <p className="quiet none-before">{alone}</p>}
        {pick && <button type="button" className="pick" aria-label={`Change ${title ?? 'the text'}`} aria-pressed={picked === index} onClick={() => pick(index)} />}
      </section>
    ) }
  })
  const groups: { isNumber: boolean; parts: ReactNode[]; key: number }[] = []
  for (const { isNumber, part, index } of drawn) if (isNumber && groups.at(-1)?.isNumber) groups.at(-1)!.parts.push(part); else groups.push({ isNumber, parts: [part], key: index })
  return <div className="dashboard">{groups.map(({ isNumber, parts, key }) => (isNumber ? <div key={`n${key}`} className="figures">{parts}</div> : parts))}</div>
}

/** A small, still picture of a dashboard, with its real numbers. */
const Small = ({ blocks, off }: { blocks: Shown[] | undefined; off?: boolean }) => <span className="small-board" aria-hidden="true" inert>{off ? <span className="none">No numbers right now</span> : blocks && (blocks.length ? <span className="inside"><Board blocks={blocks} still /></span> : <span className="none">Nothing on it yet</span>)}</span>

/** It's looked up once it's in sight, because someone may have dozens. */
function Tile({ one }: { one: Summary }) {
  const [blocks, setBlocks] = useState<Shown[]>()
  const [off, setOff] = useState(false)
  const box = useRef<HTMLLIElement>(null)
  useEffect(() => {
    let here = true
    const look = () => void call('get_dashboard', { dashboard: one.id }).then((answer) => { if (here) { setBlocks(answer.blocks); setOff(false) } }, () => { if (here) setOff(true) })
    if (!('IntersectionObserver' in window)) { look(); return () => { here = false } }
    const seen = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { seen.disconnect(); look() } }, { rootMargin: '300px' })
    seen.observe(box.current!)
    return () => { here = false; seen.disconnect() }
  }, [one.id, one.at])
  return <li ref={box}><a href={`/dashboards/${one.id}`}><Small blocks={blocks} off={off} /><strong>{one.title}</strong></a><span className="when">{one.private ? 'Only you see it' : <>By {one.by}, <span title={exactly(one.at)}>{ago(one.at)}</span></>}</span></li>
}

/** What a new dashboard can start as. Each shows the website's own numbers, so nothing in them is an example. */
const STARTS: { title: string; about: string; parts: Saved[] }[] = [
  { title: 'How it’s going', about: 'Who visits, what they open and what they send', parts: [{ show: 'number', data: 'posthog/visitors' }, { show: 'number', data: 'forms/answers' }, { show: 'number', data: 'wiblet/live' }, { show: 'chart', data: 'posthog/opened_each_day', wide: true }, { show: 'chart', data: 'forms/each_day', wide: true }, { show: 'bars', data: 'posthog/top_pages' }, { show: 'bars', data: 'posthog/came_from' }] },
  { title: 'Before I publish', about: 'What waits, and what visitors couldn’t find', parts: [{ show: 'table', data: 'wiblet/waiting', wide: true }, { show: 'table', data: 'wiblet/not_found', wide: true }] },
  { title: 'What changed', about: 'What went live lately', parts: [{ show: 'number', data: 'wiblet/live' }, { show: 'table', data: 'wiblet/published', wide: true }] },
]
function Starts({ start, busy }: { start: (title: string, blocks: Saved[]) => void; busy: boolean }) {
  const [all, setAll] = useState<DataRow[]>()
  const [says, setSays] = useState<Record<string, Pick<Shown, 'gives' | 'trouble'>>>({})
  const [failure, setFailure] = useState<ApiError>()
  useEffect(() => {
    let here = true
    call('list_data', {}).then(({ data }) => {
      if (!here) return
      setAll(data)
      for (const name of new Set(STARTS.flatMap(({ parts }) => parts.map((one) => one.data!)))) if (data.some((one) => one.data === name)) call('get_data', { data: name }).then((gives) => { if (here) setSays((was) => ({ ...was, [name]: { gives } as Pick<Shown, 'gives'> })) }, (error: ApiError) => { if (here) setSays((was) => ({ ...was, [name]: { trouble: error.message } })) })
    }, (error) => { if (here) setFailure(error) })
    return () => { here = false }
  }, [])
  if (failure) return <Notice tone="stop" title="The website isn’t answering"><p>{failure.message} You can still start with an empty one.</p></Notice>
  // A start leaves out the parts whose plugin isn't there. Without visits there's little to the first one, so it says what it takes.
  const visits = !all || all.some(({ data }) => data.startsWith('posthog/'))
  return <ul className="tiles">{STARTS.slice(visits ? 0 : 1).map(({ title, about, parts }) => {
    const there = parts.filter((part) => all?.some(({ data, show }) => data === part.data && show.includes(part.show)))
    return <li key={title}><button type="button" disabled={busy || !all} onClick={() => start(title, there)}><Small blocks={all && there.map((part, index) => ({ ...part, id: String(index), title: all.find(({ data }) => data === part.data)!.title, ...says[part.data!] }))} /><strong>{title}</strong></button><span className="when">{about}</span></li>
  })}{!visits && <li><a href="/settings/plugins/add/posthog"><span className="small-board" data-takes><span className="none"><Icon name="plugin" /> See who visits, what they open and where they come from</span></span><strong>{STARTS[0]!.title}</strong></a><span className="when">It takes the PostHog plugin. See how to add it.</span></li>}</ul>
}

export function Dashboards({ go }: { go: (path: string) => void }) {
  const [list, setList] = useState<Answer<'list_dashboards'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const { off, look } = useLook(() => call('list_dashboards', {}), setList, 30)
  const make = (title: string, blocks: Saved[] = []) => { setBusy(true); void call('save_dashboard', { title, blocks }).then(({ id }) => go(`/dashboards/${id}${blocks.length ? '' : '?change'}`), (error) => { setFailure(error); setBusy(false) }) }
  const all = list?.dashboards.toSorted((a, b) => b.at.localeCompare(a.at)) ?? []
  const found = all.filter(({ title }) => title.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <div className="list-screen">
      <header><h1>Dashboards</h1>{all.length > 0 && <div className="actions"><button type="button" className="button main" disabled={busy} onClick={() => make('New dashboard')}><Icon name="add" /> New dashboard</button></div>}</header>
      {all.length >= 8 && <div className="table-tools"><label className="find"><Icon name="search" /><input type="search" value={search} placeholder="Find a dashboard" aria-label="Find a dashboard" spellCheck={false} onChange={(event) => setSearch(event.target.value)} /></label><span className="when" role="status">{found.length} {found.length === 1 ? 'dashboard' : 'dashboards'}, newest first</span></div>}
      <div className="inside-tab">
        {list ? <OutOfDate off={off} /> : off && <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice>}
        {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
        {!list ? !off && <ul className="tiles" aria-busy="true">{[1, 2, 3].map((one) => <li key={one}><span className="small-board" /></li>)}</ul>
          : all.length ? found.length ? <ul className="tiles">{found.map((one) => <Tile key={one.id} one={one} />)}</ul> : <p className="quiet">No dashboard matches.</p>
          : <div className="to-start"><div><Art name="ink-pot" /><h2>What do you want to keep an eye on?</h2><p className="help">Pick one to start with. These are your website’s own numbers, as they are now, and you can change any of it.</p></div>
            <Starts start={make} busy={busy} />
            <div><p className="ask">Or ask <a href="/settings/agents">a connected agent</a>: <q>{ASK}</q> <Copy text={ASK} label="Copy" /></p><button type="button" className="button calm" disabled={busy} onClick={() => make('New dashboard')}><Icon name="add" /> Start with an empty one</button></div>
          </div>}
        {!!list?.deleted.length && (
          <details className="deleted">
            <summary>Deleted ({list.deleted.length})</summary>
            <ul>{list.deleted.map((one) => <li key={one.id}><span>{one.title}</span><button type="button" className="button" onClick={() => void call('restore_dashboard', { dashboard: one.id }).then(look, setFailure)}>Bring this back</button></li>)}</ul>
          </details>
        )}
      </div>
    </div>
  )
}

export function DashboardScreen({ id, go, plugins, onServer, search }: { id: string; go: (path: string, instead?: boolean) => void; plugins: Known; onServer: boolean; search: string }) {
  const [now, setNow] = useState<Dashboard>()
  const [others, setOthers] = useState<Summary[]>([])
  const [failure, setFailure] = useState<ApiError>()
  const [changing, setChanging] = useState(search === '?change')
  const [picked, pick] = useState<number>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const take = (answer: Dashboard) => { setNow((before) => (before && before.revision > answer.revision ? before : answer)); setFailure(undefined); missed.current = 0 }
  const missed = useRef(0)
  const asked = useRef({ at: 0, waiting: false })
  // What someone picked is in the address, so it's still so after a reload, and they can send it to someone.
  const query = new URLSearchParams(search)
  query.delete('change')
  const picks = query.toString()
  const wants = useRef(picks)
  wants.current = picks
  const get = async (): Promise<Dashboard> => {
    const asks = wants.current
    try {
      const answer = await call('get_dashboard', { dashboard: id, ...(asks && { pick: Object.fromEntries(new URLSearchParams(asks)) }) })
      return asks === wants.current ? answer : get()
    } catch (error) {
      if (!asks || (error as ApiError).code !== 'invalid') throw error
      // It's a link from before the filters changed.
      go(`/dashboards/${id}`, true)
      return call('get_dashboard', { dashboard: id })
    }
  }
  const [picking, setPicking] = useState(false)
  const pickIn = ({ name, start }: Filter, value: Filter['start']) => { if (value === start) query.delete(name); else query.set(name, String(value ?? '')); const next = query.toString(); wants.current = next; setPicking(true); go(`/dashboards/${id}${next && `?${next}`}`, true); void get().then(take, setFailure).finally(() => setPicking(false)) }
  /** Everything again once a minute. In between, only if the dashboard itself changed, because that asks nobody else for anything. */
  const look = async () => {
    if (asked.current.waiting) return
    asked.current.waiting = true
    try {
      const { dashboards } = await call('list_dashboards', {})
      setOthers(dashboards)
      if (Date.now() - asked.current.at < 55_000 && dashboards.find((one) => one.id === id)?.at === latest.current?.at) return
      asked.current.at = Date.now()
      take(await get())
    } catch (error) { if (++missed.current > 1 || !latest.current) setFailure(error as ApiError) } finally { asked.current.waiting = false }
  }
  const latest = useRef(now)
  latest.current = now
  useRepeating(() => { if (!busy) void look() }, 60)
  const act = async (work: Promise<Dashboard>) => { setBusy(true); try { const answer = await work; take(wants.current ? await get() : answer); return true } catch (error) { setFailure(error as ApiError); return false } finally { setBusy(false); void look() } }
  if (!now) return <div className="screen" aria-busy={!failure}>{failure ? <Notice tone="stop" title="This dashboard didn’t open"><p>{failure.message}</p><a className="button" href="/dashboards">See all dashboards</a></Notice> : <><div className="waiting" /><div className="waiting" /></>}</div>
  const { revision, title, blocks, filters } = now
  const save = (change: object) => act(call('save_dashboard', { dashboard: id, revision, ...change }))
  /** Only what it's made of. What it says now is never saved. */
  const plain = blocks.map(({ gives: _, was: __, alone: ___, trouble: ____, ...block }): Saved => block)
  /** When one service is off, it's said once and not in every part. */
  const troubles = blocks.flatMap(({ trouble }) => trouble ?? [])
  const said = troubles.find((one, index) => troubles.indexOf(one) !== index)
  const alones = blocks.flatMap(({ alone }) => alone ?? [])
  const saidAlone = said ? undefined : alones.find((one, index) => alones.indexOf(one) !== index)
  const add = async (block: Saved) => { if (await save({ blocks: [...plain, block] })) { pick(plain.length); return true } return false }
  return (
    <div className="list-screen">
      <p className="crumb"><a href="/dashboards">Dashboards</a> <span aria-hidden="true">/</span> <span>{title}</span></p>
      <header>
        <h1>{title}</h1>
        {others.length > 1 && <span className="pops" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
          <button type="button" className="button calm small" aria-expanded={open} aria-label="Open another dashboard" onClick={() => setOpen(!open)}><Icon name="down" /></button>
          {open && <span className="drop">{others.map((one) => <a key={one.id} href={`/dashboards/${one.id}`} aria-current={one.id === id ? 'page' : undefined} onClick={() => setOpen(false)}>{one.title}</a>)}</span>}
        </span>}
        <span className="when">{now.private ? 'Only you see it' : <>Changed by {now.by}, <span title={exactly(now.at)}>{ago(now.at)}</span></>}</span>
        <div className="actions"><button type="button" className={changing ? 'button main' : 'button'} onClick={() => { setChanging(!changing); pick(undefined) }}>{changing ? 'Done' : 'Change'}</button></div>
      </header>
      <div className="with-panel">
        <div className="inside-tab">
          {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
          {said && <Notice title="Some numbers are missing"><p>{said} Wiblet asks again in a minute, and the rest is up to date.</p></Notice>}
          {filters.length > 0 && <div className="filters" aria-busy={picking || undefined}>{filters.map((one) => <Pick key={one.name} filter={one} value={one.options.find(({ value }) => query.has(one.name) && String(value ?? '') === query.get(one.name))?.value ?? (query.has(one.name) ? null : one.start)} choose={(value) => pickIn(one, value)} />)}</div>}
          {saidAlone && <p className="quiet none-before">{saidAlone}</p>}
          {blocks.length ? <Board blocks={blocks} said={said ?? saidAlone} lead={(data) => leadOf(data, plugins, onServer)} {...(changing && { pick: (index: number) => pick(index === picked ? undefined : index), picked })} />
            : <div className="to-start"><div><h2>What do you want to keep an eye on?</h2><p className="help">Pick one to start with, or press Change to add parts one by one. An agent can fill it too.</p></div><Starts busy={busy} start={(name, parts) => void save({ blocks: parts, ...(title === 'New dashboard' && { title: name }) }).then((saved) => { if (saved) setChanging(false) })} /></div>}
        </div>
        {changing && <Side now={now} plain={plain} picked={picked !== undefined && plain[picked] ? picked : undefined} pick={pick} busy={busy} save={save} add={add} back={(number) => void act(call('restore_dashboard', { dashboard: id, number, revision }))} remove={() => void call('delete_dashboard', { dashboard: id }).then(() => go('/dashboards'), setFailure)} />}
      </div>
    </div>
  )
}

const CALLED = { number: 'Number', chart: 'Chart', table: 'Table', bars: 'Bars', text: 'Text' }
/** One of a few, side by side. */
const Choice = <Value,>({ label, value, options, busy, choose }: { label: string; value: Value; options: [Value, string][]; busy: boolean; choose: (value: Value) => void }) => <div className="field"><span className="label">{label}</span><div className="choice" role="group" aria-label={label}>{options.map(([one, said]) => <button key={said} type="button" aria-pressed={one === value} disabled={busy} onClick={() => { if (one !== value) choose(one) }}>{said}</button>)}</div></div>
/** Saves when someone leaves the box, so each change is one step to go back to. */
function Box({ id, label, help, value, long, type = 'text', required, save }: { id: string; label: string; help?: string; value: string; long?: true; type?: string; required?: boolean; save: (value: string) => void }) {
  const [typed, setTyped] = useState<string>()
  const done = () => { if (typed === undefined || typed.trim() === value) return setTyped(undefined); if (required && !typed.trim()) return setTyped(undefined); save(typed.trim()); setTyped(undefined) }
  const same = { id, value: typed ?? value, 'aria-describedby': help && `${id}-help`, onBlur: done, onChange: (event: { target: { value: string } }) => setTyped(event.target.value) }
  return <div className="field"><label htmlFor={id}>{label}</label>{help && <p className="help" id={`${id}-help`}>{help}</p>}{long ? <textarea {...same} rows={5} maxLength={2000} /> : <input {...same} type={type} maxLength={100} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); done() } }} />}</div>
}
/** What people pick at the top of a dashboard. A long list opens when someone presses it. */
function Pick({ filter: { title, options }, value, choose }: { filter: Filter; value: Filter['start']; choose: (value: Filter['start']) => void }) {
  if (options.length <= 5) return <Choice label={title} value={value} busy={false} options={options.map((one) => [one.value, one.title])} choose={choose} />
  return <label className="field"><span className="label">{title}</span><select value={options.findIndex((one) => one.value === value)} onChange={(event) => choose(options[Number(event.target.value)]!.value)}>{options.map((one, index) => <option key={index} value={index}>{one.title}</option>)}</select></label>
}
const words = (name: string) => name.replace(/^./, (first) => first.toUpperCase()).replaceAll('_', ' ')
type Input = NonNullable<Saved['input']>
/** What a part's input says, or the filter that it goes by. */
const goesBy = (one: Pick<Saved, 'input'>, name: string, filters: Filter[]) => { const value = one.input?.[name]; return typeof value === 'object' ? value.filter : name === 'days' && value === undefined && filters.some((each) => each.name === 'days') ? 'days' : undefined }
type Takes = NonNullable<DataRow['input']>[string]
const asGiven = (type: string, value: string) => (type === 'number' ? Number(value) : type === 'toggle' ? value === 'yes' : value)

/** One of the few things that some data can be asked for. */
const Of = ({ id, label, takes, value, busy, choose }: { id: string; label: string; takes: Takes; value: string; busy?: boolean; choose: (value: string) => void }) => <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={value} disabled={busy} required={!takes.optional} onChange={(event) => choose(event.target.value)}>{(takes.optional || !value) && <option value="">{takes.optional ? 'All of them' : 'Choose one'}</option>}{takes.options!.map((one) => <option key={one.value} value={one.value}>{one.title}</option>)}</select></div>
/** The same input once a filter is gone. It stays on what the filter opened on. */
const without = ({ name: gone, start }: Filter, input: Input): Input => Object.fromEntries(Object.entries(input).flatMap(([name, value]) => (typeof value !== 'object' || value.filter !== gone ? [[name, value]] : start === null ? [] : [[name, start]])))
const days = (value: number) => (value === 1 ? '1 day' : `${value} days`)
/** What some data is asked for: only for this part, or what's picked in a filter. */
const Inputs = ({ id, takes: all, input = {}, filters, busy, save }: { id: string; takes: Record<string, Takes>; input: Input | undefined; filters: Filter[]; busy: boolean; save: (input: Input) => void }) => Object.entries(all).map(([name, takes]) => {
  const { [name]: value, ...rest } = input
  const set = (next: Input[string] | null) => save(next === null || next === '' ? rest : { ...rest, [name]: next })
  const by = goesBy({ input }, name, filters)
  // A period is a number, and only days can be one.
  const could = filters.filter((each) => (each.name === 'days') === (name === 'days') && each.options.every((option) => option.value === null ? takes.optional : typeof option.value === (takes.type === 'number' ? 'number' : takes.type === 'toggle' ? 'boolean' : 'string')))
  return <Fragment key={name}>
    {(could.length > 0 || by) && <div className="field"><label htmlFor={`${id}-${name}-by`}>{words(name)}</label><select id={`${id}-${name}-by`} value={by ?? ''} disabled={busy} onChange={(event) => { const next = event.target.value; set(next === 'days' ? null : next ? { filter: next } : filters.find((each) => each.name === by)?.start ?? null) }}><option value="">Only for this part</option>{could.map((each) => <option key={each.name} value={each.name}>What’s picked in {each.title}</option>)}</select></div>}
    {!by && (takes.options ? <Of id={`${id}-${name}`} label={words(name)} takes={takes} value={String(value ?? '')} busy={busy} choose={set} />
      : <Box id={`${id}-${name}`} label={words(name)} help={takes.description} type={takes.type === 'number' ? 'number' : 'text'} required={!takes.optional} value={String(value ?? '')} save={(typed) => set(typed && asGiven(takes.type, typed))} />)}
  </Fragment>
})
/** The filters of a dashboard that someone is changing, and the ones that its parts could go by. */
function Filters({ now, plain, all, busy, save }: { now: Dashboard; plain: Saved[]; all: DataRow[]; busy: boolean; save: (change: object) => Promise<boolean> }) {
  const { filters } = now
  const taking = (name: string) => plain.flatMap((one, index) => { const takes = all.find(({ data }) => data === one.data)?.input?.[name]; return takes ? [{ one, index, takes }] : [] })
  // Leaving out the newest days is for looking at an earlier period, and nobody picks that by itself.
  const could = [...new Set(plain.flatMap((one) => Object.entries(all.find(({ data }) => data === one.data)?.input ?? {}).flatMap(([name, { type }]) => (type === 'toggle' || name === 'before' ? [] : [name]))))].filter((name) => !filters.some((one) => one.name === name))
  const put = (next: Filter) => void save({ filters: filters.map((one) => (one.name === next.name ? next : one)) })
  const pickable = (one: Filter, options: Filter['options']) => put({ ...one, options, start: options.some(({ value }) => value === one.start) ? one.start : options[0]!.value })
  /** Everything it could be, if its data says so. */
  const known = ({ name, options }: Filter) => { const all = taking(name)[0]?.takes.options; return all && options.every(({ value }) => value === null || all.some((one) => one.value === value)) ? all : undefined }
  const [asking, ask] = useState<string>()
  const [typed, setTyped] = useState('')
  /** Each choice that someone typed. One that was there keeps its title. */
  const read = (name: string, text: string, was: Filter['options'] = []): Filter['options'] => [...new Set(text.split(',').map((each) => each.trim()).filter(Boolean))].map((each) => { const value = taking(name)[0]?.takes.type === 'number' && !Number.isNaN(Number(each)) ? Number(each) : each; return was.find((one) => one.value === value) ?? { value, title: name === 'days' ? days(Number(each)) : each.slice(0, 60) } })
  const make = (name: string, options: Filter['options']) => {
    const parts = taking(name)
    // A part that's about one thing on purpose stays so, unless they all are.
    const open = parts.filter(({ one }) => one.input?.[name] === undefined)
    const follow = new Set((open.length ? open : parts).map(({ index }) => index))
    const every = name !== 'days' && [...follow].every((index) => parts.find((one) => one.index === index)!.takes.optional)
    const given = [...(every ? [{ value: null, title: 'All' }] : []), ...options]
    const start = name === 'days' ? given.find(({ value }) => value === 30) ?? given[0]! : given[0]!
    return save({ filters: [...filters, { name, title: name === 'days' ? 'Period' : words(name), options: given, start: start.value }], blocks: plain.map((one, index) => { if (!follow.has(index)) return one; const { [name]: _, ...rest } = one.input ?? {} as Input; return { ...one, input: name === 'days' ? rest : { ...rest, [name]: { filter: name } } } }) })
  }
  const add = (name: string) => { const { options } = taking(name)[0]!.takes; if (name === 'days') void make(name, [7, 30, 90].map((value) => ({ value, title: days(value) }))); else if (options) void make(name, options); else { setTyped(''); ask(name) } }
  return <>
    {!filters.length && <p className="help">A filter lets whoever looks pick something at the top, such as another period. The parts go by what they pick, and it changes nothing for anyone else.</p>}
    {filters.map((one) => <fieldset key={one.name} className="filter-set">
      <legend>{one.title}</legend>
      <Box id={`filter-${one.name}-title`} label="Title" required value={one.title} save={(title) => put({ ...one, title: title.slice(0, 40) })} />
      {known(one) ? <div className="field" role="group" aria-label="What people can pick"><span className="label">What people can pick</span>{known(one)!.map((each) => { const on = one.options.some(({ value }) => value === each.value); return <label key={each.value} className="tick"><input type="checkbox" checked={on} disabled={busy || on && one.options.length <= 2} onChange={() => pickable(one, on ? one.options.filter(({ value }) => value !== each.value) : [...one.options, each])} /> {each.title}</label> })}</div> : <Box id={`filter-${one.name}-options`} label="What people can pick" help={one.name === 'days' ? 'Numbers of days, with commas between them' : 'With commas between them'} required value={one.options.flatMap(({ value }) => value ?? []).join(', ')} save={(text) => pickable(one, [...one.options.filter(({ value }) => value === null), ...read(one.name, text, one.options)])} />}
      <div className="field"><label htmlFor={`filter-${one.name}-start`}>Opens on</label><select id={`filter-${one.name}-start`} disabled={busy} value={one.options.findIndex(({ value }) => value === one.start)} onChange={(event) => put({ ...one, start: one.options[Number(event.target.value)]!.value })}>{one.options.map(({ title }, index) => <option key={index} value={index}>{title}</option>)}</select></div>
      <button type="button" className="button calm" disabled={busy} onClick={() => void save({ filters: filters.filter((each) => each !== one), blocks: plain.map((each) => ({ ...each, ...(each.input && { input: without(one, each.input) }), ...(each.of?.input && { of: { ...each.of, input: without(one, each.of.input) } }) })) })}>Remove {one.title}</button>
    </fieldset>)}
    {asking ? <form onSubmit={(event) => { event.preventDefault(); void make(asking, read(asking, typed)).then((saved) => { if (saved) ask(undefined) }) }}><div className="field"><label htmlFor="filter-new">{words(asking)}: what people can pick</label><p className="help" id="filter-new-help">With commas between them. {taking(asking)[0]?.takes.description}</p><input id="filter-new" aria-describedby="filter-new-help" value={typed} required autoFocus onChange={(event) => setTyped(event.target.value)} /></div><div className="actions"><button type="submit" className="button main" disabled={busy || !typed.trim()}>Add it</button><button type="button" className="button" onClick={() => ask(undefined)}>Cancel</button></div></form>
      : filters.length < 4 && (could.length > 0 ? <div className="to-add"><p className="when">Let people pick</p>{could.map((name) => <button key={name} type="button" disabled={busy} onClick={() => add(name)}>{name === 'days' ? 'Period' : words(name)}<span className="when">{taking(name).length === 1 ? 'For 1 part' : `For ${taking(name).length} parts`}</span><Icon name="add" /></button>)}</div> : !filters.length && <p className="help">Nothing on this dashboard can go by one yet. Add a part first, such as answers to a form.</p>)}
  </>
}

/** Beside a dashboard that someone is changing: what to add, its settings, what it was before, and the part they picked. */
function Side({ now, plain, picked, pick, busy, save, add, back, remove }: { now: Dashboard; plain: Saved[]; picked: number | undefined; pick: (index: number | undefined) => void; busy: boolean; save: (change: object) => Promise<boolean>; add: (block: Saved) => Promise<boolean>; back: (number: number) => void; remove: () => void }) {
  const [tab, setTab] = useState<'add' | 'filters' | 'settings' | 'before'>('add')
  const [all, setAll] = useState<DataRow[]>()
  const [failure, setFailure] = useState<ApiError>()
  /** What takes something before it can say anything. */
  const [asking, ask] = useState<DataRow | 'words'>()
  useRepeating(() => { if (!all) void call('list_data', {}).then(({ data }) => { setAll(data); setFailure(undefined) }, setFailure) }, 60)
  const one = picked === undefined ? undefined : plain[picked]
  if (one && picked !== undefined) {
    const from = all?.find(({ data }) => data === one.data)
    const other = one.of && all?.find(({ data }) => data === one.of!.data)
    const change = (more: Partial<Saved>) => void save({ blocks: plain.map((each, index) => (index === picked ? { ...each, ...more } : each)) })
    const move = (by: number) => { const next = plain.filter((_, index) => index !== picked); next.splice(picked + by, 0, one); void save({ blocks: next }).then((saved) => { if (saved) pick(picked + by) }) }
    return (
      <aside className="beside-it" aria-label="The part you picked" key={`${picked} ${one.data}`}>
        <header><h2>{one.title ?? from?.title ?? 'Text'}</h2><button type="button" className="button calm small" aria-label="Back to what you can add" onClick={() => pick(undefined)}><Icon name="close" /></button></header>
        <div className="in">
          {one.show === 'text' && <Box id="part-text" label="Words" long required value={one.text ?? ''} save={(text) => change({ text })} />}
          <Box id="part-title" label="Title" value={one.title ?? from?.title ?? ''} save={(title) => { const { title: _, ...rest } = one; void save({ blocks: plain.map((each, index) => (index === picked ? { ...rest, ...(title && { title }) } : each)) }) }} />
          {from && from.show.length > 1 && <Choice label="How it looks" value={one.show} busy={busy} options={from.show.map((each) => [each, CALLED[each]] as [Shown['show'], string])} choose={(show) => change({ show })} />}
          {from?.input && <Inputs id="part" takes={from.input} input={one.input} filters={now.filters} busy={busy} save={(input) => change({ input })} />}
          {one.show === 'number' && all && <div className="field"><label htmlFor="part-of">As a percentage of</label><select id="part-of" value={one.of?.data ?? ''} disabled={busy} onChange={(event) => { const { of: _, ...rest } = one; void save({ blocks: plain.map((each, index) => (index === picked ? { ...rest, ...(event.target.value && { of: { data: event.target.value } }) } : each)) }) }}><option value="">Nothing, it’s only a number</option>{all.filter(({ gives }) => gives === 'number').map((row) => <option key={row.data} value={row.data}>{row.title}</option>)}</select></div>}
          {one.of && other?.input && <Inputs id="of" takes={Object.fromEntries(Object.entries(other.input).filter(([name]) => !from?.input?.days || name !== 'days' && name !== 'before'))} input={one.of.input} filters={now.filters} busy={busy} save={(input) => change({ of: { ...one.of!, input } })} />}
          {from?.input?.days && from.input.before && <Choice label="Compare" value={!!one.compare} busy={busy} options={[[false, 'Don’t'], [true, 'With the days before']]} choose={(compare) => change({ compare })} />}
          {!['number', 'text'].includes(one.show) && <Choice label="Width" value={!!one.wide} busy={busy} options={[[false, 'Half'], [true, 'Full']]} choose={(wide) => change({ wide })} />}
          <div className="actions">
            <button type="button" className="button" disabled={busy || !picked} onClick={() => move(-1)}><Icon name="up" /> Earlier</button>
            <button type="button" className="button" disabled={busy || picked === plain.length - 1} onClick={() => move(1)}><Icon name="down" /> Later</button>
            <button type="button" className="button calm" disabled={busy} onClick={() => void save({ blocks: plain.filter((_, index) => index !== picked) }).then((saved) => { if (saved) pick(undefined) })}>Remove</button>
          </div>
          {from && <p className="help">From {from.from}. It’s looked up each time someone opens this, and every minute after.</p>}
        </div>
      </aside>
    )
  }
  return (
    <aside className="beside-it" aria-label="Change this dashboard">
      <div className="views" role="group" aria-label="Panel">{([['add', 'Add'], ['filters', 'Filters'], ['settings', 'Settings'], ['before', 'Before']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); ask(undefined) }}>{label}</button>)}</div>
      <div className="in">
        {tab === 'add' && (asking ? <Asking what={asking} busy={busy} stop={() => ask(undefined)} add={(block) => void add(block).then((saved) => { if (saved) ask(undefined) })} />
          : <>{failure && <Notice tone="stop" title="The website isn’t answering"><p>{failure.message}</p></Notice>}
            {!all && !failure && <div className="waiting" />}
            {[...Map.groupBy(all ?? [], (each) => each.from)].map(([from, rows]) => <div key={from} className="to-add"><p className="when">{from}</p>{rows.map((row) => <button key={row.data} type="button" title={row.description} disabled={busy} onClick={() => { if (Object.values(row.input ?? {}).some(({ optional }) => !optional)) ask(row); else void add({ show: row.show[0]!, data: row.data }) }}>{row.title}<span className="when">{CALLED[row.show[0]!]}</span><Icon name="add" /></button>)}</div>)}
            <div className="to-add"><p className="when">Your own words</p><button type="button" disabled={busy} onClick={() => ask('words')}>Text<span className="when">A note for whoever looks</span><Icon name="add" /></button></div></>)}
        {tab === 'filters' && (all ? <Filters now={now} plain={plain} all={all} busy={busy} save={save} /> : <div className="waiting" />)}
        {tab === 'settings' && <>
          <Box id="dashboard-title" label="Title" required value={now.title} save={(title) => void save({ title })} />
          {now.canHide && <label className="tick"><input type="checkbox" checked={now.private} disabled={busy} onChange={() => void save({ private: !now.private })} /> Only I see it, and my agents</label>}
          <div className="actions"><button type="button" className="button" disabled={busy} onClick={remove}>Delete this dashboard</button></div>
        </>}
        {tab === 'before' && (now.past.length ? <ul className="settings">{now.past.map((each) => <li key={each.number}><div><strong>{each.title}, with {each.blocks} {each.blocks === 1 ? 'part' : 'parts'}</strong><span>By {each.by}, <span title={exactly(each.at)}>{ago(each.at)}</span></span></div><button type="button" className="button" disabled={busy} onClick={() => back(each.number)}>Go back to this</button></li>)}</ul> : <p className="help">Nobody has changed it since it was made.</p>)}
      </div>
    </aside>
  )
}

/** Some parts need something first, such as which page they're about. */
function Asking({ what, busy, add, stop }: { what: DataRow | 'words'; busy: boolean; add: (block: Saved) => void; stop: () => void }) {
  const [given, setGiven] = useState<Record<string, string>>({})
  const takes = what === 'words' ? [] : Object.entries(what.input ?? {})
  const send = (event: FormEvent) => { event.preventDefault(); add(what === 'words' ? { show: 'text', text: given.text!.trim() } : { show: what.show[0]!, data: what.data, input: Object.fromEntries(takes.flatMap(([name, { type }]) => (given[name]?.trim() ? [[name, asGiven(type, given[name].trim())]] : []))) }) }
  const box = (name: string) => ({ id: `add-${name}`, value: given[name] ?? '', onChange: (event: { target: { value: string } }) => setGiven({ ...given, [name]: event.target.value }) })
  return (
    <form onSubmit={send}>
      <h2>{what === 'words' ? 'Your own words' : what.title}</h2>
      {what === 'words' ? <div className="field"><label htmlFor="add-text">Words</label><textarea {...box('text')} rows={5} maxLength={2000} required autoFocus /></div>
        : takes.map(([name, one]) => <div key={name} className="field"><label htmlFor={`add-${name}`}>{words(name)}{one.optional && ' (optional)'}</label><p className="help" id={`add-${name}-help`}>{one.description}</p>{one.options ? <select {...box(name)} aria-describedby={`add-${name}-help`} required={!one.optional}><option value="">{one.optional ? 'All of them' : 'Choose one'}</option>{one.options.map((each) => <option key={each.value} value={each.value}>{each.title}</option>)}</select> : one.type === 'toggle' ? <select {...box(name)} aria-describedby={`add-${name}-help`}><option value="">No answer</option><option value="yes">Yes</option><option value="no">No</option></select> : <input {...box(name)} aria-describedby={`add-${name}-help`} type={one.type === 'number' ? 'number' : 'text'} required={!one.optional} />}</div>)}
      <div className="actions"><button type="submit" className="button main" disabled={busy || what === 'words' && !given.text?.trim()}>Add it</button><button type="button" className="button" onClick={stop}>Cancel</button></div>
    </form>
  )
}
