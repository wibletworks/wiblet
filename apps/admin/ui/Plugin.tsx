// Draws what a plugin says. The plugin runs with the website, so all that gets here is words and numbers.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Act, Block, Cell, Params, ScreenPlace, Target } from 'wiblet'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, Art, exactly, Notice, useRepeating } from './parts.tsx'

const isTime = (text: string) => /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text)
const said = (text: string, short = false) => (isTime(text) ? <time dateTime={text} title={exactly(text)}>{short ? ago(text) : exactly(text)}</time> : text)

type Described = Answer<'list_pages'>['plugins'][number]

/** Where a page is in the admin. What it's asked to show is in its address, so it can be linked to, and Back works. */
export interface Place { path: string; search: string; go: (to: string) => void }

export function PluginScreen({ plugin, page, at }: { plugin: Described; page: string | undefined; at: Place }) {
  return (
    <div className="screen">
      <h1>{plugin.pages.find(({ name }) => name === page)?.title ?? plugin.title}</h1>
      <Setup plugin={plugin} />
      <PluginPart plugin={plugin.name} place="menu" page={page} at={at} />
      {!page && plugin.reads && <p className="when">Its code can also read {plugin.reads.map((one, index) => <span key={one}>{index > 0 && ', '}{one === 'content' ? 'everything that’s published' : <code>{one}</code>}</span>)}.</p>}
    </div>
  )
}

/** Every plugin that the website's code has, and what each one still needs. */
export function Plugins({ plugins }: { plugins: Described[] }) {
  return (
    <div className="screen reading">
      <h1>Plugins</h1>
      <p>They come from the website’s code. Its developer adds one there, and it shows up here.</p>
      {!plugins.length && <div className="empty"><Art name="spanner" /><strong>No plugins yet</strong><p>A plugin adds something the website doesn’t do by itself, such as forms or email.</p></div>}
      <ul className="settings after">{plugins.map(({ name, title, screens, settings, reads }) => {
        const missing = settings.filter((one) => !one.set && !one.optional)
        return (
          <li key={name}>
            <div><strong>{title}</strong><span>{missing.length ? `Needs ${missing.map(({ label }) => label).join(', and ')}` : reads ? `Its code can also read ${reads.map((one) => (one === 'content' ? 'everything that’s published' : one)).join(', ')}` : ''}</span></div>
            {missing.length ? <a className="button" href="/settings/secrets">Set {missing.length > 1 ? 'them' : 'it'}</a> : <><span className="state" data-state="live">Ready</span>{screens.includes('menu') ? <a className="button" href={`/plugins/${name}`}>Open</a> : screens.includes('seo') && <a className="button" href={`/seo/plugins/${name}`}>Open</a>}</>}
          </li>
        )
      })}</ul>
    </div>
  )
}

/** Says which settings a plugin still needs. */
export function Setup({ plugin: { title, settings } }: { plugin: Described }) {
  const missing = settings.filter((one) => !one.set && !one.optional)
  return missing.length > 0 && <Notice title={`${title} isn’t set up yet`}><p>It needs {missing.map(({ name, label }, index) => <span key={name}>{index > 0 && ', and '}<code>{name}</code>, {label}</span>)}. Set {missing.length > 1 ? 'them' : 'it'} under <a href="/settings/secrets">Secrets</a>.</p></Notice>
}

const NONE: Params = {}
export function PluginPart({ plugin, place, page, at, params: always = NONE, quiet }: { plugin: string; place: ScreenPlace; page?: string | undefined; /** Without it, what's open is only known here. */ at?: Place; /** Goes along each time. */ params?: Params; /** Shows nothing until there's something to show. */ quiet?: boolean }) {
  const [inside, setInside] = useState<Params>(NONE)
  const params = at ? Object.fromEntries(new URLSearchParams(at.search)) : inside
  const key = JSON.stringify(params)
  // What shows stays with where it's from, so a box never gets another part's words, or saves its own there.
  const [shown, setShown] = useState<{ blocks: Block[]; key: string }>()
  const blocks = shown?.blocks
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const asked = useRef(0)
  const missed = useRef(0)
  const look = () => { const mine = ++asked.current; return call('plugin_screen', { plugin, place, ...(page && { page }), params: { ...always, ...params } }).then((answer) => { if (mine === asked.current) { missed.current = 0; setShown({ blocks: answer.blocks, key }); setFailure(undefined) } }, (error) => { if (mine === asked.current && (++missed.current > 1 || shown?.key !== key)) setFailure(error) }) }
  // What's open may have changed by the time that something is done.
  const latest = useRef(look)
  latest.current = look
  useRepeating(() => { if (!busy) void look() }, 20)
  const opened = useRef(key)
  useEffect(() => { if (opened.current !== key) { opened.current = key; void look() } }, [key])
  const lead: Lead = ({ open = NONE, to }) => {
    const search = new URLSearchParams(open).toString()
    const path = to === undefined ? at?.path : `/plugins/${plugin}${to === 'menu' ? '' : `/${to}`}`
    return path ? { href: path + (search && `?${search}`) } : { onClick: () => setInside(open) }
  }
  const use = async (tool: string, input: Record<string, unknown> = {}) => {
    setBusy(true)
    setFailure(undefined)
    try {
      const answer = await call('use_plugin', { plugin, tool, input }) as { file?: { name: string; text: string } }
      if (answer.file) save(answer.file)
      // What it was about may be gone now.
      await latest.current()
      return true
    } catch (error) { setFailure(error as ApiError); return false } finally { setBusy(false) }
  }
  if (quiet && !blocks?.length) return null
  const back = Object.keys(params).length > 0 && <Leading className="button" {...lead({})}>Go back</Leading>
  if (!blocks) return failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p>{back}</Notice> : <div className="waiting" />
  return (
    <div className={place === 'page' ? 'plugin of-page' : 'plugin'}>
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p>{back}</Notice>}
      {blocks.map((block, index) => <Piece key={`${shown!.key} ${index}`} block={block} lead={lead} use={use} busy={busy} />)}
    </div>
  )
}

function save({ name, text }: { name: string; text: string }) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export type Lead = (target: Target) => { href: string } | { onClick: () => void }
/** A link, or a button where there's no address to go to. */
const Leading = ({ href, onClick, current, ...rest }: { href?: string; onClick?: () => void; current?: boolean; className?: string; children: ReactNode }) => (href ? <a href={href} aria-current={current ? 'page' : undefined} {...rest} /> : <button type="button" aria-pressed={current} onClick={onClick} {...rest} />)

export interface PieceProps { lead: Lead; use: (tool: string, input?: Record<string, unknown>) => Promise<boolean>; busy: boolean }
export function Piece({ block, lead, use, busy }: PieceProps & { block: Block }) {
  if (block.kind === 'heading') return <h2>{block.text}</h2>
  if (block.kind === 'text') return <p>{said(block.text)}</p>
  if (block.kind === 'notice') return <Notice tone={block.tone ?? 'warning'} title={block.title}>{block.text && <p>{block.text}</p>}{block.link && <Leading className="button" {...lead(block.link)}>{block.link.label}</Leading>}</Notice>
  if (block.kind === 'numbers') return <dl className="numbers">{block.items.map((one) => <div key={one.label}><dt>{one.label}</dt><dd>{one.value}</dd>{one.note && <dd className="when">{one.note}</dd>}</div>)}</dl>
  if (block.kind === 'links') return <nav className="tabs" aria-label={block.label}>{block.items.map((one) => <Leading key={one.label} current={!!one.current} {...lead(one)}>{one.label}</Leading>)}</nav>
  if (block.kind === 'details') return <dl className="answer">{block.items.map((one) => <div key={one.label}><dt>{one.label}</dt><dd>{said(one.value)}</dd></div>)}</dl>
  if (block.kind === 'acts') return <div className="actions after">{block.items.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div>
  if (block.kind === 'form') return <Asking block={block} use={use} busy={busy} />
  if (block.kind === 'chart') return <Chart block={block} />
  if (block.kind === 'bars') return <Bars block={block} />
  if (block.kind !== 'table') return null
  if (!block.rows.length) return <p className="quiet">{block.empty ?? 'Nothing yet.'}</p>
  return (
    <div className="wide"><table>
      <thead><tr>{block.columns.map((one) => <th key={one} scope="col">{one}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, index) => (
        <tr key={index}>{row.cells.map((cell, at) => <td key={at}><Inside cell={cell} lead={lead} /></td>)}{row.acts && <td><div className="actions">{row.acts.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div></td>}</tr>
      ))}</tbody>
    </table></div>
  )
}

function Inside({ cell, lead }: { cell: Cell; lead: Lead }) {
  if (typeof cell === 'string') return said(cell, true)
  if (cell.open || cell.to !== undefined) return <Leading className="plain" {...lead(cell)}>{said(cell.text, true)}</Leading>
  if (cell.page) return <a href={`/pages/${encodeURIComponent(cell.page)}`}>{cell.text}</a>
  return cell.quiet ? <span className="when">{said(cell.text, true)}</span> : said(cell.text, true)
}

function Doing({ act, use, busy }: { act: Act; use: PieceProps['use']; busy: boolean }) {
  const [asking, setAsking] = useState(false)
  const go = () => { setAsking(false); void use(act.tool, act.input) }
  if (asking) return <span className="sure" role="alertdialog" aria-label={act.sure}>{act.sure} <button type="button" className="button stop" autoFocus onClick={go}>{act.label}</button> <button type="button" className="button" onClick={() => setAsking(false)}>Cancel</button></span>
  return <button type="button" className="button" disabled={busy} onClick={() => (act.sure ? setAsking(true) : go())}>{act.label}</button>
}

function Asking({ block, use, busy }: { block: Block & { kind: 'form' }; use: PieceProps['use']; busy: boolean }) {
  const form = useRef<HTMLFormElement>(null)
  const [done, setDone] = useState(false)
  useEffect(() => { if (!done) return; const timer = setTimeout(() => setDone(false), 4000); return () => clearTimeout(timer) }, [done])
  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (await use(block.tool, { ...Object.fromEntries(block.fields.map(({ name }) => [name, (form.current!.elements.namedItem(name) as HTMLInputElement).value])), ...block.input })) { form.current?.reset(); setDone(true) }
  }
  return (
    <form className="new" ref={form} onSubmit={(event) => void send(event)}>
      {block.fields.map(({ name, label, help, value }) => <div key={name} className="field"><label htmlFor={`plugin-${name}`}>{label}</label>{help && <p className="help" id={`plugin-${name}-help`}>{help}</p>}<input key={value} id={`plugin-${name}`} name={name} defaultValue={value} required aria-describedby={help && `plugin-${name}-help`} /></div>)}
      <div className="actions"><button type="submit" className="button main" disabled={busy}>{block.label}</button>{done && <span role="status">Done</span>}</div>
    </form>
  )
}

/** The longest is as wide as there's room for, and the others go by that. */
function Bars({ block: { label, items, empty = 'Nothing yet.' } }: { block: Block & { kind: 'bars' } }) {
  const most = Math.max(...items.map(({ value }) => value), 1)
  return (
    <figure className="bars">
      <figcaption>{label}</figcaption>
      {items.length ? <dl>{items.map((one) => <div key={one.label}><dt>{one.label}</dt><dd>{one.value.toLocaleString()}{one.note && <span className="when">{one.note}</span>}</dd><dd className="bar" aria-hidden="true"><span style={{ width: `${Math.max(0, one.value) / most * 100}%` }} /></dd></div>)}</dl> : <p className="quiet">{empty}</p>}
    </figure>
  )
}

/** Numbers over time, as one line. The words say the ends of it, for anyone who can't see it. */
function Chart({ block: { label, points } }: { block: Block & { kind: 'chart' } }) {
  if (points.length < 2) return <figure className="chart"><figcaption>{label}</figcaption><p className="quiet">{points[0] ? `${points[0].value.toLocaleString()}, on the only day there is.` : 'Nothing yet.'}</p></figure>
  const [width, height] = [600, 140]
  const values = points.map(({ value }) => value)
  const [most, least] = [Math.max(...values, Math.min(...values, 0) + 1), Math.min(...values, 0)]
  const at = points.map(({ value }, index) => [Math.round(index / (points.length - 1) * width * 10) / 10, Math.round((height - (value - least) / (most - least) * (height - 12)) * 10) / 10] as const)
  const day = (time: string) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const total = values.reduce((sum, value) => sum + value, 0)
  return (
    <figure className="chart">
      <figcaption>{label}<span className="when">Most in a day: {Math.max(...values).toLocaleString()}</span></figcaption>
      <svg viewBox={`0 0 ${width} ${height + 2}`} preserveAspectRatio="none" role="img" aria-label={`${label}, ${day(points[0]!.at)} to ${day(points.at(-1)!.at)}: ${total.toLocaleString()} in all, and ${Math.max(...values).toLocaleString()} at most in a day`}>
        <path className="under-line" d={`M0 ${height}L${at.map((one) => one.join(' ')).join('L')}L${width} ${height}z`} />
        <path className="line" d={`M${at.map((one) => one.join(' ')).join('L')}`} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="when"><span>{day(points[0]!.at)}</span><span>{day(points.at(-1)!.at)}</span></div>
    </figure>
  )
}
