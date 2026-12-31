import { useEffect, useState, type FormEvent } from 'react'
import { slugFrom } from 'wiblet/content'
import { partId } from 'wiblet/settings'
import { call, type Answer, type ApiError } from './api.ts'
import { PagesTable, editPath, pagePath, type Listed } from './PagesTable.tsx'
import { Art, Icon, Notice, OutOfDate, Panel, useLook, websiteTrouble } from './parts.tsx'
import { MoveEntries, Under } from './Placing.tsx'

export function CollectionScreen({ id, adds, go }: { id: string; /** It opens with a new one to fill in. */ adds: boolean; go: (path: string, instead?: boolean) => void }) {
  const [list, setList] = useState<Answer<'list_entries'>>()
  const [failure, setFailure] = useState<ApiError>()
  /** What the new one goes under. Empty is the top. */
  const [adding, setAdding] = useState<string>()
  // Once it's open, Back mustn't open it again.
  useEffect(() => { if (adds) { setAdding(''); go(`/collections/${id}`, true) } }, [adds])
  const [moving, setMoving] = useState<Listed[]>()
  const { off, look } = useLook(() => call('list_entries', { collection: id }), setList, 5)

  if (off && !list) return <div className="screen"><Notice tone="stop" title="This list didn’t open"><p>{off.message}</p></Notice></div>
  const { collection, entries, deleted, website } = list ?? {}
  const add = collection && <button type="button" className="button main" onClick={() => setAdding('')}><Icon name="add" /> New {collection.item}</button>
  return (
    <div className="list-screen">
      <header><h1>{collection?.title ?? ' '}</h1><div className="actions">{collection && <a className="button" href={pagePath(partId(id))}>Settings</a>}{!!(entries?.length || deleted?.length) && add}</div></header>
      {website && !website.on && <Notice title={websiteTrouble(website)}><p>{website.message} You can still add and edit drafts.</p></Notice>}
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {adding !== undefined && collection && entries && <NewEntry collection={collection} entries={entries} into={adding} done={(made) => (made ? go(editPath(made)) : setAdding(undefined))} />}
      {moving && <MoveEntries collection={collection!} entries={entries!} picked={moving} done={(moved) => { setMoving(undefined); if (moved) void look() }} />}
      <PagesTable key={id} id={`collection-${id}`} one={collection?.item ?? 'entry'} many={collection?.title.toLowerCase() ?? 'entries'} pages={list && [...entries!, ...deleted!.map((entry) => ({ ...entry, deleted: true as const }))]} go={go}
        more={collection?.nested && ((picked) => { const here = picked.filter((one) => !one.deleted); return <><button type="button" className="button" disabled={!here.length} onClick={() => setMoving(here)}>Move</button>{here.length === 1 && <button type="button" className="button" onClick={() => setAdding(here[0]!.id)}>Add one under it</button>}</> })}
        bringBack={(entry) => { setFailure(undefined); void call('undelete_entry', { entry }).then(look, setFailure) }}
        empty={<div className="empty"><Art name="ink-pot" /><strong>No {collection?.title.toLowerCase()} yet</strong><p>Each new {collection?.item} starts from the template in the website’s code. Give it a title, fill it in, and publish it when it’s ready.</p>{!deleted?.length && add}</div>} />
    </div>
  )
}

function NewEntry({ collection, entries, into, done }: { collection: Answer<'list_entries'>['collection']; entries: Listed[]; into: string; done: (id?: string) => void }) {
  const [title, setTitle] = useState('')
  const [address, setAddress] = useState<string>()
  const [under, setUnder] = useState(into)
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const create = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      done((await call('create_entry', { collection: collection.id, title, ...(address && { slug: address }), ...(under && { under }) })).id)
    } catch (error) {
      setFailure(error as ApiError)
      setBusy(false)
    }
  }
  return (
    <Panel title={`New ${collection.item}`} shut={() => done()}>
      <form onSubmit={(event) => void create(event)}>
        <div>
          <div className="field">
            <label htmlFor="new-title">Title</label>
            <input id="new-title" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          {collection.nested && entries.length > 0 && <div className="field"><label htmlFor="new-under">Under</label><Under id="new-under" entries={entries} value={under} change={setUnder} /></div>}
          <div className="field">
            <label htmlFor="new-address">Address</label>
            <p className="help" id="new-address-help">It comes from the title. If you change it later, the old address leads to the new one.</p>
            <div className="address">
              <span className="path">{collection.nested === true && entries.find((one) => one.id === under)?.path || collection.path}/</span>
              <input id="new-address" aria-describedby="new-address-help" value={address ?? slugFrom(title)} spellCheck={false} autoCapitalize="none" onChange={(event) => setAddress(event.target.value)} />
            </div>
          </div>
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
          <p className="help">It starts from the template in the website’s code. Visitors don’t see it until you publish it.</p>
        </div>
        <div className="actions">
          <button type="submit" className="button main" disabled={busy || !title.trim()}>Create {collection.item}</button>
          <button type="button" className="button" onClick={() => done()}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}
