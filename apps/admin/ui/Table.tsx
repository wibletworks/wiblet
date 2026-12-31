// The one table that every list uses: views, search, filters, columns, sorting and ticks. Arrow keys move, Enter opens, X ticks and / searches.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon } from './parts.tsx'

export interface Column<Row> {
  key: string
  label: string
  /** The second one says that the rows are all here, in the order they came in. */
  show: (row: Row, asTheyCame: boolean) => ReactNode
  /** What it sorts by. Without it, nobody can sort by this one. */
  by?: (row: Row) => string | number
  /** It starts out of sight, and someone can turn it on. */
  off?: true
  /** Where there isn't room for it: on anything smaller than a wide screen, or only on a phone. */
  leaves?: 'early' | 'phone'
}
export interface View<Row> { key: string; label: string; has: (row: Row) => boolean }
export interface Facet<Row> { key: string; label: string; of: (row: Row) => string }
interface Kept { search: string; view: string; sort?: string; down?: boolean; filters: Record<string, string> }

/** How someone left each table, for when they come back to it. */
const kept = new Map<string, Kept>()
const shownFor = (id: string): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(`columns-${id}`) ?? '{}') } catch { return {} } }

export function Table<Row extends { id: string }>({ id, one, many, rows, columns, views, facets = [], name, words, open, edit, go, empty, plain, tight, more, keyed, chosen }: {
  id: string
  /** What one row is, as in “page”. */
  one: string
  /** What several are called, as in “pages”. */
  many: string
  rows: Row[] | undefined
  /** The first one names the row, and always shows. */
  columns: Column<Row>[]
  views: View<Row>[]
  facets?: Facet<Row>[]
  name: (row: Row) => string
  /** What a search looks through. */
  words: (row: Row) => string
  /** Where a row leads. */
  open: (row: Row) => string | undefined
  /** False when what's beside a row isn't editing it, so E isn't offered. */
  keyed?: false
  /** Where E on a row leads, and its button. */
  edit?: (row: Row) => { path: string; label: string } | undefined
  go: (path: string) => void
  empty: ReactNode
  /** There's too little in it to search. */
  plain?: boolean
  /** It may hold one row or hundreds. With a few, search, columns and views that say nothing new are left out. */
  tight?: true
  /** Something more beside how many there are. */
  more?: ReactNode
  /** What someone can do with the rows they ticked. */
  chosen?: (rows: Row[]) => ReactNode
}) {
  const [now, setNow] = useState<Kept>(() => kept.get(id) ?? { search: '', view: views[0]!.key, filters: {} })
  const [shown, setShown] = useState(() => shownFor(id))
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [popped, pop] = useState<'filter' | 'columns'>()
  /** The row that the keyboard is on. */
  const [at, setAt] = useState<string>()
  /** Drawing hundreds at once is slow, so more come as someone goes down. */
  const [most, setMost] = useState(200)
  const search = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLTableSectionElement>(null)
  const change = (more: Partial<Kept>) => { const next = { ...now, ...more }; kept.set(id, next); setNow(next) }
  useEffect(() => {
    const typed = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest?.('input, textarea, select, [contenteditable]')) return
      event.preventDefault()
      search.current?.focus()
    }
    document.addEventListener('keydown', typed)
    return () => document.removeEventListener('keydown', typed)
  }, [])

  const big = !tight || (rows?.length ?? 0) >= 8
  const some = tight ? views.filter(({ key, has }, index) => !index || key === now.view || rows?.some(has)) : views
  const tabs = tight && now.view === views[0]!.key && some.every(({ has }) => rows?.every(has)) ? [] : some
  const view = views.find(({ key }) => key === now.view) ?? views[0]!
  const looksFor = now.search.trim().toLowerCase()
  // A filter may name something that has gone since.
  const options = facets.map((facet) => ({ ...facet, all: [...new Set((rows ?? []).map(facet.of))].filter(Boolean).sort((a, b) => a.localeCompare(b)) })).filter(({ all }) => all.length > 1)
  const filters = options.filter(({ key, all }) => all.includes(now.filters[key]!))
  const cut = !!looksFor || filters.length > 0
  const sorting = columns.find(({ key, by }) => by && key === now.sort)?.by
  const listed = (rows ?? []).filter((row) => view.has(row) && words(row).toLowerCase().includes(looksFor) && filters.every(({ key, of }) => of(row) === now.filters[key]))
  if (sorting) listed.sort((a, b) => { const [one, other] = [sorting(a), sorting(b)]; return (typeof one === 'string' ? one.localeCompare(String(other), undefined, { numeric: true }) : one - Number(other)) * (now.down ? -1 : 1) })
  const visible = columns.filter(({ key, off }, index) => !index || (shown[key] ?? !off))
  const picked = listed.filter((row) => ticked.has(row.id))
  const here = listed.some((row) => row.id === at) ? at : listed[0]?.id
  const asTheyCame = !sorting && !cut && view === views[0]
  const find = `Find ${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`
  const clear = () => change({ search: '', filters: {} })

  const tick = (row: Row) => setTicked((was) => { const next = new Set(was); if (!next.delete(row.id)) next.add(row.id); return next })
  const sort = (key: string) => change(now.sort !== key ? { sort: key, down: false } : now.down ? { sort: undefined, down: false } : { down: true })
  const turn = (key: string, on: boolean) => { const next = { ...shown, [key]: on }; setShown(next); try { localStorage.setItem(`columns-${id}`, JSON.stringify(next)) } catch { /* It still holds until the screen is loaded again. */ } }
  const move = (event: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return
    const to = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (to) { if (listed.indexOf(row) > most - 20) setMost(most + 100); body.current!.querySelectorAll<HTMLElement>('tr')[listed.indexOf(row) + to]?.focus() }
    else if (event.key === 'Enter') { const path = open(row); if (path) go(path) }
    else if (event.key === 'e' && edit && keyed !== false) { const to = edit(row); if (to) go(to.path) }
    else if (event.key === 'x' && chosen) tick(row)
    else return
    event.preventDefault()
  }
  const press = (event: MouseEvent, row: Row) => {
    // Its links and buttons do their own work, and someone may be selecting words to copy.
    if ((event.target as Element).closest('a, button, input, label') || document.getSelection()?.toString()) return
    const path = open(row)
    if (path) go(path)
  }

  return <>
    {tabs.length > 1 && <div className="views" role="group" aria-label="Views">{tabs.map(({ key, label, has }) => <button key={key} type="button" aria-pressed={key === view.key} onClick={() => change({ view: key })}>{label} {rows && <span className="many">{rows.filter(has).length}</span>}</button>)}</div>}
    {!plain && (big || cut) && <div className="table-tools" onKeyDown={(event) => { if (event.key === 'Escape') pop(undefined) }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) pop(undefined) }}>
      <label className="find"><Icon name="search" /><input ref={search} type="search" value={now.search} placeholder={find} aria-label={find} spellCheck={false} onChange={(event) => change({ search: event.target.value })} onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); body.current?.querySelector<HTMLElement>('tr')?.focus() } }} /><kbd>/</kbd></label>
      {options.length > 0 && <span className="pops">
        <button type="button" className="button" aria-expanded={popped === 'filter'} onClick={() => pop(popped === 'filter' ? undefined : 'filter')}><Icon name="filter" /> Filter</button>
        {popped === 'filter' && <div className="drop">{options.map(({ key, label, all }) => <div key={key} role="group" aria-label={label}><h3>{label}</h3>{all.map((value) => <button key={value} type="button" aria-pressed={now.filters[key] === value} onClick={() => { const { [key]: was, ...others } = now.filters; change({ filters: was === value ? others : { ...others, [key]: value } }) }}>{value}{now.filters[key] === value && <Icon name="check" />}</button>)}</div>)}</div>}
      </span>}
      {filters.map(({ key, label }) => <span key={key} className="chip">{label}: {now.filters[key]}<button type="button" aria-label={`Stop filtering by ${label.toLowerCase()}`} onClick={() => { const { [key]: _, ...others } = now.filters; change({ filters: others }) }}><Icon name="close" /></button></span>)}
      {columns.length > 2 && <span className="pops last-one">
        <button type="button" className="button calm" aria-expanded={popped === 'columns'} onClick={() => pop(popped === 'columns' ? undefined : 'columns')}><Icon name="columns" /> Columns</button>
        {popped === 'columns' && <div className="drop" role="group" aria-label="Columns">{columns.slice(1).filter(({ label }) => label).map(({ key, label, off }) => <label key={key}><input type="checkbox" checked={shown[key] ?? !off} onChange={(event) => turn(key, event.target.checked)} />{label}</label>)}</div>}
      </span>}
    </div>}
    {!rows ? <div className="rows" aria-busy="true"><table><tbody>{Array.from({ length: 9 }, (_, row) => <tr key={row} className="grey"><td /><td><i style={{ width: 130 + (row * 37) % 90 }} /></td><td data-leaves="phone"><i style={{ width: 170 - (row * 23) % 60 }} /></td><td data-leaves="phone"><i style={{ width: 80 }} /></td></tr>)}</tbody></table></div>
      : !rows.some(views[0]!.has) && view === views[0] ? <div className="rows">{empty}</div>
      : !listed.length ? <div className="rows"><div className="empty"><strong>{cut ? `No ${one} matches` : 'Nothing here now'}</strong><p>{cut ? 'Try fewer words, or clear the filters.' : `Every ${one} is under ${views[0]!.label}.`}</p><button type="button" className="button" onClick={cut ? clear : () => change({ view: views[0]!.key })}>{cut ? 'Clear' : `Show ${views[0]!.label.toLowerCase()}`}</button></div></div>
      : <div className="rows" onScroll={({ currentTarget: box }) => { if (most < listed.length && box.scrollHeight - box.scrollTop - box.clientHeight < 600) setMost(most + 100) }}>
        <table>
          <thead><tr>
            <th className="tick">{chosen && <input type="checkbox" aria-label="Tick all" checked={picked.length === listed.length} ref={(box) => { if (box) box.indeterminate = picked.length > 0 && picked.length < listed.length }} onChange={() => setTicked(new Set(picked.length === listed.length ? [] : listed.map((row) => row.id)))} />}</th>
            {visible.map(({ key, label, by, leaves }) => <th key={key} data-leaves={leaves} aria-sort={by && now.sort === key ? now.down ? 'descending' : 'ascending' : undefined}>{by ? <button type="button" onClick={() => sort(key)}>{label}{now.sort === key && <Icon name={now.down ? 'down' : 'up'} />}</button> : label}</th>)}
            {edit && <th data-leaves="phone"><span className="unseen">{keyed === false ? 'What you can do' : 'Open to edit'}</span></th>}
          </tr></thead>
          <tbody ref={body}>{listed.slice(0, most).map((row) => (
            <tr key={row.id} tabIndex={row.id === here ? 0 : -1} data-opens={open(row) ? '' : undefined} data-ticked={ticked.has(row.id) ? '' : undefined} onFocus={() => setAt(row.id)} onKeyDown={(event) => move(event, row)} onClick={(event) => press(event, row)}>
              <td className="tick">{chosen && <input type="checkbox" tabIndex={-1} aria-label={`Tick ${name(row)}`} checked={ticked.has(row.id)} onChange={() => tick(row)} />}</td>
              {visible.map(({ key, show, leaves }) => <td key={key} data-leaves={leaves}>{show(row, asTheyCame)}</td>)}
              {edit && <td className="to-edit" data-leaves="phone">{((to) => to && <a className="button" href={to.path} tabIndex={-1} aria-label={`${to.label} ${name(row)}`}>{to.label}</a>)(edit(row))}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>}
    {chosen && picked.length > 0 && <div className="with-ticked" role="toolbar" aria-label="With what’s ticked"><span>{picked.length} ticked</span>{chosen(picked)}<button type="button" className="button" aria-label="Untick all" onClick={() => setTicked(new Set())}><Icon name="close" /></button></div>}
    {!!rows?.length && <p className="foot"><span role="status">{listed.length} {listed.length === 1 ? one : many}</span>{more}<span className="keys" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> open {edit && keyed !== false && <><kbd>E</kbd> edit </>}{chosen && <><kbd>X</kbd> tick</>}</span></p>}
  </>
}
