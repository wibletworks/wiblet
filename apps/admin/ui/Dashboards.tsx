// Dashboards: numbers, charts and lists about the website, on pages that agents and people put together. It draws them the same way as a plugin's pages.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Block } from 'wiblet'
import { call, type Answer, type ApiError } from './api.ts'
import { Piece } from './Plugin.tsx'
import { ago, Art, Copy, exactly, Icon, Notice, OutOfDate, useLook, useRepeating } from './parts.tsx'

type Dashboard = Answer<'get_dashboard'>
type Shown = Dashboard['blocks'][number]
type DataRow = Answer<'list_data'>['data'][number]
const ASK = 'Build a dashboard in Wiblet that shows how our website is doing.'

export function Dashboards({ go }: { go: (path: string) => void }) {
  const [list, setList] = useState<Answer<'list_dashboards'>>()
  const [failure, setFailure] = useState<ApiError>()
  const { off, look } = useLook(() => call('list_dashboards', {}), setList, 30)
  const make = () => void call('save_dashboard', { title: 'New dashboard' }).then(({ id }) => go(`/dashboards/${id}`), setFailure)
  if (!list) return <div className="screen" aria-busy={!off}><h1>Dashboards</h1>{off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />}</div>
  return (
    <div className="screen">
      <div className="top"><h1>Dashboards</h1><button type="button" className="button main" onClick={make}><Icon name="add" /> New dashboard</button></div>
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {list.dashboards.length > 0 ? (
        <ul className="addresses">{list.dashboards.map((one) => (
          <li key={one.id}><div><strong><a href={`/dashboards/${one.id}`}>{one.title}</a></strong><span>{one.private && 'Only you see it. '}Changed by {one.by}, <span title={exactly(one.at)}>{ago(one.at)}</span></span></div></li>
        ))}</ul>
      ) : (
        <div className="empty">
          <Art name="ink-pot" />
          <strong>No dashboards yet</strong>
          <p>A dashboard shows numbers, charts and lists about the website, such as visitors and what people sent with forms. Ask <a href="/settings/agents">an agent that’s connected</a> to build one, and watch it appear here. You can also make one yourself.</p>
          <p className="ask"><q>{ASK}</q> <Copy text={ASK} label="Copy" /></p>
        </div>
      )}
      {list.deleted.length > 0 && (
        <details className="deleted">
          <summary>Deleted ({list.deleted.length})</summary>
          <ul>{list.deleted.map((one) => <li key={one.id}><span>{one.title}</span><button type="button" className="button" onClick={() => void call('restore_dashboard', { dashboard: one.id }).then(look, setFailure)}>Bring this back</button></li>)}</ul>
        </details>
      )}
    </div>
  )
}

/** What a part of a dashboard says now, as a piece that the admin can draw. */
function asPiece({ show, title = '', text = '', gives }: Shown): Block | undefined {
  if (show === 'text') return { kind: 'text', text }
  if (!gives) return
  if ('value' in gives) return { kind: 'numbers', items: [{ label: title, value: gives.value.toLocaleString(), ...(gives.note && { note: gives.note }) }] }
  if ('points' in gives) return { kind: 'chart', label: title, points: gives.points }
  const { columns, rows } = gives
  if (show === 'table') return { kind: 'table', columns, rows: rows.map((row) => ({ cells: row.map((cell) => (typeof cell === 'number' ? cell.toLocaleString() : cell)) })) }
  const at = columns.findIndex((_, index) => index > 0 && rows.every((row) => typeof row[index] === 'number'))
  if (at < 0) return { kind: 'text', text: 'This has no numbers, so it can’t be bars. Show it as a table.' }
  return { kind: 'bars', label: title, items: rows.map((row) => ({ label: String(row[0]), value: Number(row[at]) })) }
}
const nowhere = () => ({ onClick: () => {} })
const nothing = async () => false

function Part({ block }: { block: Shown }) {
  if (block.trouble) return <><h2>{block.title ?? block.data}</h2><p className="quiet">{block.trouble}</p></>
  const piece = asPiece(block)
  return piece ? <>{(block.show === 'table' || block.show === 'text' && block.title) && <h2>{block.title}</h2>}<Piece block={piece} lead={nowhere} use={nothing} busy={false} /></> : null
}

export function DashboardScreen({ id, go }: { id: string; go: (path: string) => void }) {
  const [now, setNow] = useState<Dashboard>()
  const [failure, setFailure] = useState<ApiError>()
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const take = (answer: Dashboard) => { setNow((before) => (before && before.revision > answer.revision ? before : answer)); setFailure(undefined); missed.current = 0 }
  const missed = useRef(0)
  const asked = useRef({ at: 0, waiting: false })
  /** Everything again once a minute. In between, only if the dashboard itself changed, because that asks nobody else for anything. */
  const look = async () => {
    if (asked.current.waiting) return
    asked.current.waiting = true
    try {
      if (Date.now() - asked.current.at < 55_000 && (await call('list_dashboards', {})).dashboards.find((one) => one.id === id)?.at === latest.current?.at) return
      asked.current.at = Date.now()
      take(await call('get_dashboard', { dashboard: id }))
    } catch (error) { if (++missed.current > 1 || !latest.current) setFailure(error as ApiError) } finally { asked.current.waiting = false }
  }
  const latest = useRef(now)
  latest.current = now
  useRepeating(() => { if (!busy) void look() }, 60)
  /** The keyboard stays with a part that was moved. */
  const list = useRef<HTMLDivElement>(null)
  const moved = useRef<{ to: number; way: string }>(undefined)
  useEffect(() => {
    if (busy || !moved.current) return
    const { to, way } = moved.current
    moved.current = undefined
    const buttons = [...list.current?.children[to]?.querySelectorAll<HTMLButtonElement>('[data-move]') ?? []].filter((one) => !one.disabled)
    ;(buttons.find((one) => one.dataset.move === way) ?? buttons[0])?.focus()
  }, [busy])
  const act = async (work: Promise<Dashboard>) => { setBusy(true); try { take(await work); return true } catch (error) { setFailure(error as ApiError); return false } finally { setBusy(false); void look() } }
  if (!now) return <div className="screen" aria-busy={!failure}>{failure ? <Notice tone="stop" title="This dashboard didn’t open"><p>{failure.message}</p><a className="button" href="/dashboards">See all dashboards</a></Notice> : <><div className="waiting" /><div className="waiting" /></>}</div>
  const { revision, title, blocks, past } = now
  const save = (change: object) => act(call('save_dashboard', { dashboard: id, revision, ...change }))
  /** Only what it's made of. What it says now is never saved. */
  const plain = blocks.map(({ gives: _, trouble: __, ...block }) => block)
  const move = (from: number, to: number) => { const next = plain.filter((_, index) => index !== from); next.splice(to, 0, plain[from]!); moved.current = { to, way: to < from ? 'up' : 'down' }; void save({ blocks: next }) }
  return (
    <div className="screen broad">
      <div className="top">
        <h1>{title}</h1>
        <button type="button" className="button" aria-pressed={changing} onClick={() => { setChanging(!changing); setAdding(false) }}>{changing ? 'Done' : 'Change'}</button>
      </div>
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {changing && <Settings now={now} busy={busy} save={save} remove={() => void call('delete_dashboard', { dashboard: id }).then(() => go('/dashboards'), setFailure)} />}
      {!blocks.length && !adding && <div className="empty"><strong>Nothing on it yet</strong><p>Press Change and then Add something, or ask an agent to fill it.</p></div>}
      <div className="dashboard" ref={list}>
        {blocks.map((block, index) => (
          <section key={index} data-show={block.show} data-wide={block.wide || undefined} aria-label={block.title}>
            <Part block={block} />
            {changing && <div className="actions">
              <button type="button" className="button" data-move="up" disabled={busy || !index} aria-label={`Move ${block.title ?? 'the text'} up`} onClick={() => move(index, index - 1)}>Up</button>
              <button type="button" className="button" data-move="down" disabled={busy || index === blocks.length - 1} aria-label={`Move ${block.title ?? 'the text'} down`} onClick={() => move(index, index + 1)}>Down</button>
              {!['number', 'text'].includes(block.show) && <button type="button" className="button" disabled={busy} onClick={() => void save({ blocks: plain.map((one, at) => (at === index ? { ...one, wide: !one.wide } : one)) })}>{block.wide ? 'Half width' : 'Full width'}</button>}
              <button type="button" className="button" disabled={busy} aria-label={`Remove ${block.title ?? 'the text'}`} onClick={() => void save({ blocks: plain.filter((_, at) => at !== index) })}>Remove</button>
            </div>}
          </section>
        ))}
      </div>
      {changing && (adding ? <Adding busy={busy} add={async (block) => { if (await save({ blocks: [...plain, block] })) setAdding(false) }} stop={() => setAdding(false)} /> : <div className="actions"><button type="button" className="button main" onClick={() => setAdding(true)}><Icon name="add" /> Add something</button></div>)}
      {changing && past.length > 0 && (
        <details className="deleted">
          <summary>What it was before ({past.length})</summary>
          <ul>{past.map((one) => <li key={one.number}><span>{one.title}, with {one.blocks} {one.blocks === 1 ? 'thing' : 'things'}. By {one.by}, <span title={exactly(one.at)}>{ago(one.at)}</span></span><button type="button" className="button" disabled={busy} onClick={() => void act(call('restore_dashboard', { dashboard: id, number: one.number, revision }))}>Go back to this</button></li>)}</ul>
        </details>
      )}
    </div>
  )
}

function Settings({ now, busy, save, remove }: { now: Dashboard; busy: boolean; save: (change: object) => Promise<boolean>; remove: () => void }) {
  const [typed, setTyped] = useState<string>()
  const title = typed ?? now.title
  return (
    <form className="new" onSubmit={(event: FormEvent) => { event.preventDefault(); void save({ title }).then((saved) => { if (saved) setTyped(undefined) }) }}>
      <div className="field"><label htmlFor="dashboard-title">Title</label><input id="dashboard-title" value={title} maxLength={100} onChange={(event) => setTyped(event.target.value)} /></div>
      <div className="actions">
        <button type="submit" className="button main" disabled={busy || !title.trim() || title === now.title}>Save the title</button>
        {now.canHide && <button type="button" className="button" disabled={busy} onClick={() => void save({ private: !now.private })}>{now.private ? 'Show it to everyone' : 'Make it private'}</button>}
        <button type="button" className="button" disabled={busy} onClick={remove}>Delete this dashboard</button>
      </div>
      {now.private && <p className="help">Only you see this, and your agents.</p>}
    </form>
  )
}

const CALLED = { number: 'A number', chart: 'A line chart', table: 'A table', bars: 'Bars', text: 'Text' }
function Adding({ busy, add, stop }: { busy: boolean; add: (block: { show: Shown['show']; title?: string; text?: string; data?: string; input?: Record<string, string | number | boolean> }) => void; stop: () => void }) {
  const [all, setAll] = useState<DataRow[]>()
  const [failure, setFailure] = useState<ApiError>()
  const [data, setData] = useState('')
  const [show, setShow] = useState<Shown['show']>()
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [input, setInput] = useState<Record<string, string>>({})
  useRepeating(() => { if (!all) void call('list_data', {}).then(({ data }) => { setAll(data); setData((before) => before || data[0]!.data) }, setFailure) }, 60)
  if (!all) return failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />
  const chosen = all.find((one) => one.data === data)
  const kind = chosen ? chosen.show.find((one) => one === show) ?? chosen.show[0]! : 'text'
  const takes = Object.entries(chosen?.input ?? {})
  const given = Object.fromEntries(takes.flatMap(([name, { type }]) => { const value = input[name]?.trim(); return value ? [[name, type === 'number' ? Number(value) : type === 'toggle' ? value === 'yes' : value]] : [] }))
  const send = (event: FormEvent) => { event.preventDefault(); add({ show: kind, ...(title.trim() && { title: title.trim() }), ...(chosen ? { data, ...(takes.length && { input: given }) } : { text }) }) }
  return (
    <form className="new" onSubmit={send}>
      <div className="field"><label htmlFor="add-data">What to show</label>
        <select id="add-data" value={data} onChange={(event) => { setData(event.target.value); setInput({}) }}>
          {[...Map.groupBy(all, (one) => one.from)].map(([from, rows]) => <optgroup key={from} label={from}>{rows.map((one) => <option key={one.data} value={one.data}>{one.title}</option>)}</optgroup>)}
          <option value="">Your own words</option>
        </select>
        {chosen && <p className="help">{chosen.description}</p>}
      </div>
      {chosen && chosen.show.length > 1 && <div className="field"><label htmlFor="add-show">How it looks</label><select id="add-show" value={kind} onChange={(event) => setShow(event.target.value as Shown['show'])}>{chosen.show.map((one) => <option key={one} value={one}>{CALLED[one]}</option>)}</select></div>}
      {takes.map(([name, one]) => <div key={name} className="field"><label htmlFor={`add-${name}`}>{name.replace(/^./, (first) => first.toUpperCase()).replaceAll('_', ' ')}{one.optional && ' (optional)'}</label><p className="help" id={`add-${name}-help`}>{one.description}</p>{one.type === 'toggle' ? <select id={`add-${name}`} aria-describedby={`add-${name}-help`} value={input[name] ?? ''} onChange={(event) => setInput({ ...input, [name]: event.target.value })}><option value="">No answer</option><option value="yes">Yes</option><option value="no">No</option></select> : <input id={`add-${name}`} aria-describedby={`add-${name}-help`} type={one.type === 'number' ? 'number' : 'text'} required={!one.optional} value={input[name] ?? ''} onChange={(event) => setInput({ ...input, [name]: event.target.value })} />}</div>)}
      {!chosen && <div className="field"><label htmlFor="add-text">Words</label><textarea id="add-text" rows={3} maxLength={2000} required value={text} onChange={(event) => setText(event.target.value)} /></div>}
      <div className="field"><label htmlFor="add-title">Title (optional)</label><input id="add-title" maxLength={100} placeholder={chosen?.title} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
      <div className="actions"><button type="submit" className="button main" disabled={busy}>Add it</button><button type="button" className="button" onClick={stop}>Cancel</button></div>
    </form>
  )
}
