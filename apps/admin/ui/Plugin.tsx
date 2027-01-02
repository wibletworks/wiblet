// Draws what a plugin says. The plugin runs with the website, so all that gets here is words and numbers.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { Act, Block, Cell, ListCell, Out, Params, ScreenPlace, ShownPage, Target } from 'wiblet'
import { call, type ApiError } from './api.ts'
import { ago, Art, Copy, exactly, Icon, Notice, useRepeating } from './parts.tsx'
import { Picture } from './Picture.tsx'
import { Table } from './Table.tsx'
import { editPath } from './PagesTable.tsx'
import { asOn, DRAFT, versionFor, type On, type Plugin as Described } from './versions.ts'

const isTime = (text: string) => /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text)
const said = (text: string, short = false) => (isTime(text) ? <time dateTime={text} title={exactly(text)}>{short ? ago(text) : exactly(text)}</time> : text)

/** Where visitors open the website, for what leads there. */
export const WebsiteAt = createContext<string | undefined>(undefined)
/** The website's plugins, for one that can't work until another has its key. */
export const PluginsHere = createContext<Described[]>([])

/** Where the draft website is, for what leads there from a plugin that isn't live yet. */
export const DraftAt = createContext<string | undefined>(undefined)
/** Where a page is in the admin. What it's asked to show is in its address, so it can be linked to, and Back works. */
export interface Place { path: string; search: string; go: (to: string) => void }

/** Says that this isn't what visitors have, where what it shows is from, and what's left to do. */
export function NotLive({ plugin, on, toSetUp = true }: { plugin: Described; on: On; /** False where its keys are, because that's where this leads. */ toSetUp?: boolean }) {
  const { title, notLive, leaves } = plugin
  const publish = <a className="button" href="/publish">Review and publish</a>
  if (leaves) return <Notice title={`${title} goes when you publish`}><p>The code in Wiblet doesn’t have it any more. Visitors keep it until that code is live. What it kept stays in the website’s database, in case it comes back.</p>{publish}</Notice>
  if (on === 'live') return null
  const missing = notLive && toSetUp ? missingOf(plugin) : []
  return <Notice title={notLive ? `${title} isn’t live yet` : `This is ${title} in the code that isn’t live yet`}>
    <p>What you see and do here is on the draft website, with data of its own. Nothing here changes what’s live, and none of it goes along when you publish.{missing.length > 0 && ` Before ${title} goes live, set it up, and then it works from the first minute.`}</p>
    <div className="actions">{missing.length > 0 && <a className="button" href={`/settings/plugins/${plugin.name}?set=${missing[0]!.name}`}>Set up {title}</a>}<a className="button" href="/open-draft" target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>{publish}</div>
  </Notice>
}
/** Goes from what visitors have to what's in the code that isn't live yet, and back. */
export function Versions({ path, on }: { /** Without what makes it the draft's. */ path: string; on: On }) {
  return <nav className="seg" aria-label="Which website">{([['live', 'Live', path], ['draft', 'Draft', DRAFT + path]] as const).map(([name, label, to]) => <a key={name} href={to} aria-current={name === on ? 'page' : undefined}>{label}</a>)}</nav>
}
/** What a plugin leads to is on the website that it runs on. */
export function OnWebsite({ on, children }: { on: On; children: ReactNode }) {
  const [live, draft] = [useContext(WebsiteAt), useContext(DraftAt)]
  return <WebsiteAt.Provider value={on === 'draft' ? draft : live}><IsDraft.Provider value={on === 'draft'}>{children}</IsDraft.Provider></WebsiteAt.Provider>
}
const IsDraft = createContext(false)

export function PluginScreen({ plugin, page, at, asked }: { plugin: Described; page: string | undefined; at: Place; asked: On }) {
  const { on, both } = versionFor(plugin, 'menu', asked)!
  // The other version's words never stay on the screen, and a press never goes to another website than the one it was for.
  return <OnWebsite key={on} on={on}><Running plugin={asOn(plugin, on)} whole={plugin} on={on} both={both} page={page} at={at} /></OnWebsite>
}
function Running({ plugin, whole, on: website, both, page, at }: { plugin: Described; /** As it is in both. */ whole: Described; on: On; both: boolean; page: string | undefined; at: Place }) {
  const part = usePart({ plugin: plugin.name, website, place: 'menu', page, at })
  const { blocks, failure, back, lead, use, busy } = part
  // Until the next page is here, what shows is still the last one.
  const on = blocks ? part.page : page
  const head = blocks?.[0]?.kind === 'head' ? blocks[0] : undefined
  const rest = blocks?.slice(head ? 1 : 0) ?? []
  /** One that takes the rest of the screen, and what's in it moves by itself. */
  const box = rest.findIndex(({ kind }) => kind === 'mailbox' || kind === 'list')
  const list = rest[box]
  const title = head?.title ?? plugin.pages.find(({ name }) => name === on)?.title ?? plugin.title
  return (
    <div className="list-screen">
      {head?.back && <p className="crumb"><Leading {...lead(head.back)}>{head.back.label}</Leading> <span aria-hidden="true">/</span> <span>{title}</span></p>}
      <header><h1>{title}</h1>{both && <Versions path={`/plugins/${plugin.name}`} on={website} />}{head && (head.acts || head.out || head.edit) && <div className="actions">{head.edit && <a className="button" href={editPath(head.edit.page)}>{head.edit.label}</a>}{head.out?.map((one) => <Away key={one.label} out={one} />)}{head.acts?.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div>}</header>
      {head?.tabs && <nav className="views" aria-label={title}>{head.tabs.map((one) => <Leading key={one.label} current={!!one.current} {...lead(one)}>{one.label}{one.note && <span className="many">{one.note}</span>}</Leading>)}</nav>}
      <div className={box < 0 ? 'inside-tab plugin' : 'inside-tab plugin above'}>
        <NotLive plugin={whole} on={website} />
        <Setup plugin={plugin} on={website} />
        {failure && <Notice tone="stop" title={blocks ? 'That didn’t work' : 'This didn’t load'}><p>{failure.message}</p>{back}</Notice>}
        {!blocks && !failure && <div aria-busy="true"><div className="waiting" /><div className="waiting" /></div>}
        <Pieces blocks={box < 0 ? rest : rest.slice(0, box)} part={part} />
        {blocks && !page && box < 0 && plugin.reads && <p className="when">Its code can also read {plugin.reads.map((one, index) => <span key={one}>{index > 0 && ', '}{one === 'content' ? 'everything that’s published' : <code>{one}</code>}</span>)}.</p>}
      </div>
      {list?.kind === 'list' ? <List id={`${plugin.name} ${on ?? ''}`} block={list} lead={lead} go={at.go} /> : box >= 0 && <Pieces blocks={rest.slice(box)} part={part} />}
    </div>
  )
}

/** Says which settings a plugin still needs. */
const missingOf = ({ settings }: Described) => settings.filter((one) => !one.set && !one.optional)
export function Setup({ plugin, on = 'live' }: { /** As it is on that website. */ plugin: Described; on?: On }) {
  const { name: whose, title } = plugin
  const missing = missingOf(plugin)
  return missing.length > 0 && <Notice title={on === 'draft' ? `${title} isn’t set up on the draft website` : `${title} isn’t set up yet`}><p>It needs {missing.map(({ name, label }, index) => <span key={name}>{index > 0 && ', and '}{label}</span>)}.{on === 'draft' && ' Give it one for testing.'}</p><a className="button" href={`${on === 'draft' ? DRAFT : ''}/settings/plugins/${whose}?set=${missing[0]!.name}`}>{on === 'draft' ? 'Set it for draft' : `Set up ${title}`}</a></Notice>
}

const NONE: Params = {}
interface Asked { plugin: string; /** The website that it's asked on. */ website?: On | undefined; place: ScreenPlace; page?: string | undefined; /** Without it, what's open is only known here. */ at?: Place; /** Goes along each time. */ params?: Params }
type Part = ReturnType<typeof usePart>
/** What a plugin says now, and what someone can do with it. */
function usePart({ plugin, website = 'live', place, page, at, params: always = NONE }: Asked) {
  const [inside, setInside] = useState<Params>(NONE)
  const params = at ? Object.fromEntries(new URLSearchParams(at.search)) : inside
  const key = JSON.stringify([page, params])
  // What shows stays with where it's from, so a box never gets another part's words, or saves its own there.
  const [shown, setShown] = useState<{ blocks: Block[]; key: string; path?: string | undefined; page?: string | undefined }>()
  const blocks = shown?.blocks
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const asked = useRef(0)
  const missed = useRef(0)
  const box = shown?.key === key ? shown.blocks.find((one) => one.kind === 'mailbox') : undefined
  // Something new in the list doesn't take the place of what someone is reading.
  const kept = box?.open && !box.open.picked ? { ...box.items.find(({ current }) => current)?.open, kept: 'yes' } : NONE
  const look = () => { const mine = ++asked.current; return call('plugin_screen', { plugin, website, place, ...(page && { page }), params: { ...always, ...params, ...kept } }).then((answer) => { if (mine === asked.current) { missed.current = 0; setShown({ blocks: answer.blocks, key, path: at?.path, page }); setFailure(undefined) } }, (error) => { if (mine !== asked.current) return; if (latest.current.key !== latest.current.shown) setShown(undefined); if (++missed.current > 1 || latest.current.key !== latest.current.shown) setFailure(error) }) }
  // What's open may have changed by the time that something is done.
  const latest = useRef({ look, key, shown: shown?.key })
  latest.current = { look, key, shown: shown?.key }
  useRepeating(() => { if (!busy) void look() }, 20)
  const opened = useRef(key)
  useEffect(() => { if (opened.current !== key) { opened.current = key; void look() } }, [key])
  const lead: Lead = ({ open = NONE, to }) => {
    const search = new URLSearchParams(open).toString()
    const path = to === undefined ? shown?.path ?? at?.path : `${website === 'draft' ? DRAFT : ''}/plugins/${plugin}${to === 'menu' ? '' : `/${to}`}`
    return path ? { href: path + (search && `?${search}`) } : { onClick: () => setInside(open) }
  }
  const use = async (tool: string, input: Record<string, unknown> = {}) => {
    setBusy(true)
    setFailure(undefined)
    try {
      const answer = await call('use_plugin', { plugin, website, tool, input }) as { file?: { name: string; text: string } }
      if (answer.file) save(answer.file)
      // What it was about may be gone now.
      await latest.current.look()
      return true
    } catch (error) { setFailure(error as ApiError); return false } finally { setBusy(false) }
  }
  const back = Object.keys(params).length > 0 && <Leading className="button" {...lead({})}>Go back</Leading>
  return { blocks, page: shown?.page, key: shown?.key, failure, busy, lead, use, back, plugin }
}
export function PluginPart({ quiet, above, ...asked }: Asked & { /** Shows nothing until there's something to show. */ quiet?: boolean; /** Shows with it, and not without it. */ above?: ReactNode }) {
  const part = usePart(asked)
  const { blocks, failure, back } = part
  if (quiet && !blocks?.length) return null
  if (!blocks) return failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p>{back}</Notice> : <div className="waiting" />
  return (
    <div className={asked.place === 'page' ? 'plugin of-page' : 'plugin'}>
      {above}
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p>{back}</Notice>}
      <Pieces blocks={blocks} part={part} />
    </div>
  )
}
/** What plugins have to say about a page. One that isn't live yet says it about the page on the draft website. */
export const BesidePage = ({ plugins = [], page: { id, path, state } }: { plugins: Described[] | undefined; page: { id: string; path: string; state: string } }) => plugins.map((one) => {
  const on = versionFor(one, 'page')?.on
  return on && (on === 'draft' || state !== 'not_published') && <OnWebsite key={`${one.name} ${on}`} on={on}><PluginPart plugin={one.name} website={on} place="page" params={{ page: id, path }} quiet above={on === 'draft' && <p className="help">{one.title} isn’t live yet. This is from the draft website.</p>} /></OnWebsite>
})
/** Picking another one keeps the list, and where someone was in it. */
const listOf = ({ label, list, filters }: Block & { kind: 'mailbox' }) => JSON.stringify([label, list ?? filters?.find((one) => one.current)?.open])
/** Bars that follow each other sit side by side where there's room. */
function Pieces({ blocks, part: { key, lead, use, busy, plugin } }: { blocks: Block[]; part: Pick<Part, 'key' | 'lead' | 'use' | 'busy'> & { plugin: string | undefined } }) {
  const groups: Block[][] = []
  for (const block of blocks) if (block.kind === 'bars' && groups.at(-1)?.[0]?.kind === 'bars') groups.at(-1)!.push(block); else groups.push([block])
  return groups.map((group, index) => { const pieces = group.map((block, at) => <Piece key={block.kind === 'mailbox' ? listOf(block) : `${key} ${index} ${at}`} block={block} lead={lead} use={use} busy={busy} plugin={plugin} />); return group.length > 1 ? <div key={`${key} ${index}`} className="side-by-side">{pieces}</div> : pieces })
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

/** Leads out of the admin, in a tab of its own. Anything but a page of the website, another website or an email address leads nowhere. */
function Away({ out: { label, href }, main }: { out: Out; main?: boolean }) {
  const website = useContext(WebsiteAt)
  const mail = href.startsWith('mailto:')
  const to = /^\/(?!\/)/.test(href) ? website && website.replace(/\/$/, '') + href : mail || href.startsWith('https://') ? href : undefined
  return to ? <a className={main ? 'button main' : 'button'} href={to} {...(!mail && { target: '_blank', rel: 'noreferrer' })}>{label} <Icon name="external" /></a> : null
}

/** Leads to the page of whichever plugin waits for a key: this one, or another that it uses. */
function SetUp({ own }: { own: string | undefined }) {
  const on = useContext(IsDraft) ? 'draft' : 'live'
  const all = useContext(PluginsHere).map((one) => asOn(one, on))
  const mine = all.find(({ name }) => name === own)
  const to = mine?.settings.some((one) => !one.set) ? mine : all.find((one) => missingOf(one).length > 0)
  return <a className="button" href={to ? `${on === 'draft' ? DRAFT : ''}/settings/plugins/${to.name}?set=${(missingOf(to)[0] ?? to.settings.find((one) => !one.set))?.name ?? ''}` : '/settings/plugins'}>{to ? `Set up ${to.title}` : 'See the plugins'}</a>
}

export interface PieceProps { /** The plugin that says it. */ plugin?: string | undefined; lead: Lead; use: (tool: string, input?: Record<string, unknown>) => Promise<boolean>; busy: boolean }
export function Piece({ block, lead, use, busy, plugin }: PieceProps & { block: Block }) {
  if (block.kind === 'heading') return <h2>{block.text}</h2>
  if (block.kind === 'text') return <p>{said(block.text)}</p>
  if (block.kind === 'head') return <h2>{block.title}</h2>
  if (block.kind === 'notice') return <Notice tone={block.tone ?? 'warning'} title={block.title}>{block.text && <p>{block.text}</p>}{block.link && <Leading className="button" {...lead(block.link)}>{block.link.label}</Leading>}{block.secrets && <SetUp own={plugin} />}</Notice>
  if (block.kind === 'numbers') return <dl className="numbers">{block.items.map((one) => <div key={one.label} data-plain={!one.note || undefined}><dt>{one.label}</dt><dd>{one.value}</dd>{one.note && <dd className="when">{one.note}</dd>}</div>)}</dl>
  if (block.kind === 'links') return <nav className="tabs" aria-label={block.label}>{block.items.map((one) => <Leading key={one.label} current={!!one.current} {...lead(one)}>{one.label}</Leading>)}</nav>
  if (block.kind === 'details') return <Facts items={block.items} />
  if (block.kind === 'empty' && block.steps) return <First block={block} lead={lead} />
  if (block.kind === 'empty') return <div className="empty"><Art name={block.art ?? 'tray'} /><strong>{block.title}</strong><p>{block.text}</p>{(block.link || block.out) && <div className="actions">{block.link && <Leading className="button main" {...lead(block.link)}>{block.link.label}</Leading>}{block.out?.map((one) => <Away key={one.label} out={one} />)}</div>}</div>
  if (block.kind === 'list') return null
  if (block.kind === 'rows') return <Each block={block} lead={lead} use={use} busy={busy} />
  if (block.kind === 'mailbox') return <Mailbox block={block} lead={lead} use={use} busy={busy} />
  if (block.kind === 'beside') return <div className="side-by-side" data-facts={block.facts}><div className="plugin"><Pieces blocks={block.left} part={{ key: 'left', lead, use, busy, plugin }} /></div><div className="plugin"><Pieces blocks={block.right} part={{ key: 'right', lead, use, busy, plugin }} /></div></div>
  if (block.kind === 'page') return <Shown page={block} named />
  if (block.kind === 'acts') return <div className="actions after">{block.items.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div>
  if (block.kind === 'form') return <Asking block={block} use={use} busy={busy} />
  if (block.kind === 'chart') return block.points.length > 1 && block.points.length < 32 ? <Columns block={block} /> : <Chart block={block} />
  if (block.kind === 'bars') return <Bars block={block} />
  if (block.kind !== 'table') return null
  if (!block.rows.length) return <p className="quiet">{block.empty ?? 'Nothing yet.'}</p>
  return (
    <div className="wide"><table>
      <thead><tr>{block.columns.map((one) => <th key={one} scope="col">{one}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, index) => (
        <tr key={index}>{row.cells.map((cell, at) => <td key={at}>{!at && row.share !== undefined ? <span className="share" style={{ '--share': `${Math.min(1, Math.max(0, row.share)) * 100}%` } as CSSProperties}><Inside cell={cell} lead={lead} /></span> : <Inside cell={cell} lead={lead} />}</td>)}{row.acts && <td><div className="actions">{row.acts.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div></td>}</tr>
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

const Facts = ({ items }: { items: { label: string; value: string; copy?: true }[] }) => <dl className="facts">{items.map((one) => <div key={one.label}><dt>{one.label}</dt>{one.copy ? <dd className="to-copy"><code>{one.value}</code><Copy text={one.value} label="Copy" /></dd> : <dd>{said(one.value)}</dd>}</div>)}</dl>

/** A page of the website, as visitors have it. */
function Shown({ page: { page, label, at }, named }: { page: ShownPage; /** Says what it is under it too. */ named?: true }) {
  const [website, isDraft] = [useContext(WebsiteAt), useContext(IsDraft)]
  return website ? <figure className="shown-page"><Picture above={named && <figcaption className="help">{label}</figcaption>} page={page} {...(!isDraft && { live: true })} stamp="" url={website} to={`/pages/${encodeURIComponent(page)}`} label={label} tall={300} at={at} /></figure> : null
}

/** Nothing here yet, and what to do first. */
function First({ block: { art = 'tray', title, text, steps = [], page }, lead }: { block: Block & { kind: 'empty' }; lead: Lead }) {
  const next = steps.find(({ done }) => !done)
  return (
    <div className="first-steps">
      <div>
        <Art name={art} /><h2>{title}</h2><p className="help">{text}</p>
        <ol>{steps.map((one) => <li key={one.title} data-done={one.done || undefined}><Icon name={one.done ? 'check' : 'circle'} /><div><strong>{one.title}</strong><span className="when">{one.text}</span></div>{one.out ? <Away out={one.out} main={one === next} /> : one.link && <Leading className={one === next ? 'button main' : 'button'} {...lead(one.link)}>{one.link.label}</Leading>}</li>)}</ol>
      </div>
      {page && <Shown page={page} named />}
    </div>
  )
}

/** Each row opens its own page, wherever someone presses it. */
function Each({ block: { items, empty = 'Nothing yet.' }, lead, use, busy }: PieceProps & { block: Block & { kind: 'rows' } }) {
  if (!items.length) return <p className="help">{empty}</p>
  return (
    <ul className="each" data-numbers={items.some(({ value }) => value !== undefined) || undefined}>{items.map(({ title, note, days, value, valueNote, said: words, at, acts, ...target }) => {
      const opens = target.to !== undefined || target.open
      return (
        <li key={`${title} ${JSON.stringify(target)}`} data-opens={opens ? '' : undefined}>
          <div className="its-name">{opens ? <Leading {...lead(target)}>{title}</Leading> : <strong>{title}</strong>}{note && <span className="when">{note}</span>}</div>
          {days && small(days)}
          {value !== undefined && <div className="its-number"><strong>{value}</strong>{valueNote && <span className="when">{valueNote}</span>}</div>}
          {(words || at) && <div className="its-last">{at && <span className="when">{said(at, true)}</span>}{words && <p>{words}</p>}</div>}
          {acts && <div className="actions">{acts.map((one) => <Doing key={one.label} act={one} use={use} busy={busy} />)}</div>}
          {opens && <Icon name="next" />}
        </li>
      )
    })}</ul>
  )
}

const small = (days: number[]) => { const most = Math.max(...days, 1); return <span className="small-columns" aria-hidden="true">{days.map((one, index) => <i key={index} style={{ height: one ? `${Math.max(one / most * 100, 14)}%` : 0 }} />)}</span> }
const sum = (days: number[]) => days.reduce((all, day) => all + day, 0)
/** However many there are, in the table that every list of the admin uses. */
function List({ id, block: { one, many, columns, rows, views = [], empty }, lead, go }: { id: string; block: Block & { kind: 'list' }; lead: Lead; go: (to: string) => void }) {
  type Row = typeof rows[number] & { id: string; path: string | undefined }
  const all = rows.map((row): Row => { const to = lead(row); return { ...row, id: `${row.title} ${JSON.stringify([row.to, row.open])}`, path: 'href' in to ? to.href : undefined } })
  const words = (cell: ListCell | undefined) => (!cell ? '' : typeof cell === 'string' ? cell : 'days' in cell ? '' : cell.text)
  const drawn = (cell: ListCell | undefined) => (cell && typeof cell === 'object' && 'days' in cell ? small(cell.days) : cell && typeof cell === 'object' && cell.quiet ? <span className="when">{said(cell.text, true)}</span> : said(words(cell), true))
  return <Table<Row> id={id} one={one} many={many} rows={all} tight name={({ title }) => title} words={(row) => [row.title, ...row.cells.map(words)].join(' ')} open={({ path }) => path} go={go} empty={<div className="empty"><strong>{empty}</strong></div>}
    views={[{ key: '', label: 'All', has: () => true }, ...views.map((name) => ({ key: name, label: name, has: (row: Row) => !!row.views?.includes(name) }))]}
    columns={columns.map(({ label, leaves }, index) => ({
      key: label, label, ...(leaves && { leaves }),
      by: (row) => { const cell = row.cells[index - 1]; return !index ? row.title : cell && typeof cell === 'object' ? 'days' in cell ? sum(cell.days) : cell.by ?? cell.text : cell ?? '' },
      show: (row) => (index ? drawn(row.cells[index - 1]) : <div className="names"><div>{row.path ? <a href={row.path} tabIndex={-1}>{row.title}</a> : row.title}{row.note && <small>{row.note}</small>}</div></div>),
    }))} />
}

/** What people sent, as mail is read. On a phone it's the list, and then the one that someone picked. */
function Mailbox({ block: { label, filters, items, empty, more, list, open }, lead, use, busy }: PieceProps & { block: Block & { kind: 'mailbox' } }) {
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('li > :is(a, button)')]
    const next = by && all[all.indexOf(document.activeElement as HTMLElement) + by]
    if (next) { event.preventDefault(); next.focus() }
  }
  return (
    <div className="mailbox" data-picked={open?.picked}>
      <section aria-label={label}>
        {filters && <nav className="chips" aria-label="Show">{filters.map((one) => <Leading key={one.label} current={!!one.current} {...lead(one)}>{one.label}{one.note && <span className="many">{one.note}</span>}</Leading>)}</nav>}
        {items.length ? <ul onKeyDown={move}>{items.map((one) => <li key={JSON.stringify(one.open)}><Leading current={!!one.current} {...lead(one)}><span className="its-top"><strong>{one.title}</strong><span className="when">{said(one.at, true)}</span></span>{one.text && <span className="its-words">{one.text}</span>}{one.warning && <span className="waits">{one.warning}</span>}</Leading></li>)}</ul> : <p className="help">{empty}</p>}
        {more && <Leading className="plain" {...lead(more)}>{more.label}</Leading>}
      </section>
      {open && <article key={JSON.stringify(items.find((one) => one.current)?.open)}>
        <p className="only-phone"><Leading className="button calm" {...lead(list ?? filters?.find((one) => one.current) ?? {})}><Icon name="back" /> {label}</Leading></p>
        <p className="when">{said(open.at)}{open.from && <>, from <Inside cell={open.from} lead={lead} /></>}</p>
        {open.said && <p className="said">{open.said}</p>}
        <Facts items={open.details} />
        {(open.out || open.acts) && <div className="actions">{open.out?.map((one) => <Away key={one.href} out={one} />)}{open.acts?.map((one) => <Doing key={`${one.label} ${JSON.stringify(one.input)}`} act={one} use={use} busy={busy} />)}</div>}
      </article>}
    </div>
  )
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
  // One that already says something may be long, so its button goes under it.
  return (
    <form className="new" data-one={block.fields.length === 1 ? block.fields[0]!.value ? 'long' : '' : undefined} ref={form} onSubmit={(event) => void send(event)}>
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

/** One column a day. Pointing at one, or moving to it with the arrow keys, reads it out. */
function Columns({ block: { label, points } }: { block: Block & { kind: 'chart' } }) {
  const [on, setOn] = useState(points.length - 1)
  // A few answers shouldn't look like a full house.
  const top = Math.max(...points.map(({ value }) => value), 4)
  const day = (time: string) => new Date(time).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const to = { ArrowLeft: on - 1, ArrowRight: on + 1, Home: 0, End: points.length - 1 }[event.key]
    if (to === undefined || !points[to]) return
    event.preventDefault()
    setOn(to)
    ;(event.currentTarget.children[to] as HTMLElement).focus()
  }
  return (
    <figure className="columns-chart">
      <figcaption>{label}</figcaption>
      <div className="scale" aria-hidden="true"><span>{top.toLocaleString()}</span><span>0</span></div>
      <div className="days" role="group" aria-label={`${label}, ${day(points[0]!.at)} to ${day(points.at(-1)!.at)}`} onKeyDown={move}>{points.map(({ at, value }, index) => <button key={at} type="button" tabIndex={index === Math.min(on, points.length - 1) ? 0 : -1} data-said={`${value.toLocaleString()}, ${day(at)}`} aria-label={`${value.toLocaleString()} on ${day(at)}`} onFocus={() => setOn(index)}><i style={{ height: `${Math.max(0, value) / top * 100}%` }} /></button>)}</div>
      <div className="ends" aria-hidden="true"><span>{day(points[0]!.at)}</span><span>{day(points[Math.floor(points.length / 2)]!.at)}</span><span>{day(points.at(-1)!.at)}</span></div>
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
