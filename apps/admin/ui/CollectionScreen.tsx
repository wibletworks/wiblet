import { useState, type FormEvent } from 'react'
import { slugFrom } from 'wiblet/content'
import { call, type Answer, type ApiError } from './api.ts'
import { PagesTable, editPath } from './PagesTable.tsx'
import { Icon, Notice, Panel, useRepeating, websiteTrouble } from './parts.tsx'

export function CollectionScreen({ id, go }: { id: string; go: (path: string) => void }) {
  const [list, setList] = useState<Answer<'list_entries'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [adding, setAdding] = useState(false)
  const refresh = () => call('list_entries', { collection: id }).then((answer) => { setList(answer); setFailure(undefined) }, setFailure)
  useRepeating(() => void refresh(), 5)

  if (failure && !list) return <div className="screen"><Notice tone="stop" title="This list didn’t open"><p>{failure.message}</p></Notice></div>
  const { collection, entries, deleted, website } = list ?? {}
  const add = collection && <button type="button" className="button main" onClick={() => setAdding(true)}><Icon name="add" /> New {collection.item}</button>
  return (
    <div className="list-screen">
      <header><h1>{collection?.title ?? ' '}</h1>{!!(entries?.length || deleted?.length) && add}</header>
      {website && !website.on && <Notice title={websiteTrouble(website)}><p>{website.message} You can still add and edit drafts.</p></Notice>}
      {failure && <Notice tone="stop" title="The list may be out of date"><p>{failure.message}</p></Notice>}
      {adding && <NewEntry collection={collection!} done={(made) => (made ? go(editPath(made)) : setAdding(false))} />}
      <PagesTable key={id} id={`collection-${id}`} one={collection?.item ?? 'entry'} many={collection?.title.toLowerCase() ?? 'entries'} pages={list && [...entries!, ...deleted!.map((entry) => ({ ...entry, deleted: true as const }))]} go={go}
        bringBack={(entry) => void call('undelete_entry', { entry }).then(refresh, setFailure)}
        empty={<div className="empty"><strong>No {collection?.title.toLowerCase()} yet</strong><p>Each new {collection?.item} starts from the template in the website’s code. Give it a title, fill it in, and publish it when it’s ready.</p>{!deleted?.length && add}</div>} />
    </div>
  )
}

function NewEntry({ collection, done }: { collection: Answer<'list_entries'>['collection']; done: (id?: string) => void }) {
  const [title, setTitle] = useState('')
  const [address, setAddress] = useState<string>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const create = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      done((await call('create_entry', { collection: collection.id, title, ...(address && { slug: address }) })).id)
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
          <div className="field">
            <label htmlFor="new-address">Address</label>
            <p className="help" id="new-address-help">It comes from the title. If you change it later, the old address leads to the new one.</p>
            <div className="address">
              <span className="path">{collection.path}/</span>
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
