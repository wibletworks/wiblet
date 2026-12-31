// Where the entries of a nested collection are: what each one is under, and what it comes after.
import { useState, type FormEvent } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { Panel } from './parts.tsx'
import type { Listed } from './PagesTable.tsx'

type Collection = Answer<'list_entries'>['collection']
/** Takes out some entries and everything under them. The entries come in reading order. */
function without(entries: Listed[], out: (entry: Listed) => boolean) {
  const gone = new Set<string>()
  return entries.filter((one) => { const goes = out(one) || gone.has(one.parent ?? ''); if (goes) gone.add(one.id); return !goes })
}

/** Picks what something goes under. Spaces set the deeper ones in, because that's all a browser's own list can show. */
export function Under({ id, entries, value, change }: { id: string; entries: Listed[]; value: string; change: (id: string) => void }) {
  return <select id={id} value={value} onChange={(event) => change(event.target.value)}>
    <option value="">Nothing, it’s at the top</option>
    {entries.map((one) => <option key={one.id} value={one.id}>{'\u2003'.repeat(one.depth ?? 0)}{one.title}</option>)}
  </select>
}

export function MoveEntries({ collection, entries, picked, done }: { collection: Collection; entries: Listed[]; picked: Listed[]; done: (moved: boolean) => void }) {
  const ids = new Set(picked.map((one) => one.id))
  // What's under one that moves comes along by itself.
  const moving = without(entries, (one) => ids.has(one.parent ?? '')).filter((one) => ids.has(one.id))
  const left = without(entries, (one) => ids.has(one.id))
  const beside = (under: string) => left.filter((one) => (one.parent ?? '') === under)
  const [first] = moving
  const was = first?.parent ?? ''
  const [under, setUnder] = useState(was)
  /** The one that it comes after. Nothing is the first place. */
  const [after, setAfter] = useState(() => { const all = entries.filter((one) => (one.parent ?? '') === was); return all.slice(0, all.findIndex((one) => one.id === first?.id)).findLast((one) => !ids.has(one.id))?.id ?? '' })
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const there = beside(under)
  const move = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    const before = there[there.findIndex((one) => one.id === after) + 1]?.id
    try {
      for (const { id } of moving) await call('place_entry', { entry: id, under, ...(before && { before }) })
      done(true)
    } catch (error) { setFailure(error as ApiError); setBusy(false) }
  }
  return (
    <Panel title={moving.length === 1 ? `Move ${first!.title}` : `Move ${moving.length} ${collection.title.toLowerCase()}`} shut={() => done(false)}>
      <form onSubmit={(event) => void move(event)}>
        <div>
          <div className="field"><label htmlFor="move-under">Under</label><Under id="move-under" entries={left} value={under} change={(id) => { setUnder(id); setAfter(beside(id).at(-1)?.id ?? '') }} /></div>
          <div className="field">
            <label htmlFor="move-after">Place</label>
            <select id="move-after" value={after} onChange={(event) => setAfter(event.target.value)}>
              <option value="">First</option>
              {there.map((one) => <option key={one.id} value={one.id}>After {one.title}</option>)}
            </select>
          </div>
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
          <p className="help">Everything under {moving.length === 1 ? 'it' : 'them'} comes along. Visitors see the new place once you publish it{collection.nested === true ? ', and old addresses lead to the new ones' : '. Addresses stay the same'}.</p>
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={busy}>Move</button><button type="button" className="button" onClick={() => done(false)}>Cancel</button></div>
      </form>
    </Panel>
  )
}
