import { StrictMode, useEffect, useState, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { call, type Answer, type ApiError } from './api.ts'
import { Agents } from './Agents.tsx'
import { CollectionScreen } from './CollectionScreen.tsx'
import { Editor } from './Editor.tsx'
import { MediaScreen } from './Media.tsx'
import { Icon, Notice, useRepeating } from './parts.tsx'
import { Pages } from './Pages.tsx'

/** Follows links inside the admin without loading it again. */
function usePath() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const moved = () => setPath(location.pathname)
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])
  const go = (to: string) => { history.pushState(null, '', to); setPath(to) }
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link || link.target || link.origin !== location.origin || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    go(link.pathname)
  }
  return { path, follow, go }
}

export function App() {
  const { path, follow, go } = usePath()
  const [site, setSite] = useState<Answer<'list_pages'>>()
  const [failure, setFailure] = useState<ApiError>()
  const refresh = () => { call('list_pages', {}).then((answer) => { setSite(answer); setFailure(undefined) }, setFailure) }
  useRepeating(refresh, 5)
  useEffect(refresh, [path])

  const pageId = /^\/pages\/([^/]+)$/.exec(path)?.[1]
  const editing = pageId && decodeURIComponent(pageId)
  const collectionId = /^\/collections\/([^/]+)$/.exec(path)?.[1] ?? (editing && editing.includes('/') ? editing.split('/')[0] : undefined)
  const website = site?.website
  return (
    <div className="app" onClick={follow}>
      <aside>
        <a className="brand" href="/"><img src="/mark.svg" alt="" width="26" height="26" /> Wiblet</a>
        <nav aria-label="Admin">
          <a href="/" aria-current={path === '/' || (editing && !collectionId) ? 'page' : undefined}><Icon name="pages" /> Pages</a>
          {site?.collections.map((one) => <a key={one.id} href={`/collections/${one.id}`} aria-current={collectionId === one.id ? 'page' : undefined}><Icon name="entries" /> {one.title}</a>)}
          <a href="/media" aria-current={path === '/media' ? 'page' : undefined}><Icon name="media" /> Media</a>
          <a href="/agents" aria-current={path === '/agents' ? 'page' : undefined}><Icon name="agent" /> Agents</a>
        </nav>
        {website && (
          <div className="website">
            <strong>{website.name ?? 'Website'}</strong>
            <span className="state" data-state={website.on ? 'live' : 'off'}>{website.on ? 'Website is on' : website.refused ? 'Website needs updating' : 'Website is off'}</span>
            <a href={website.url} target="_blank" rel="noreferrer">Open the website <Icon name="external" /></a>
          </div>
        )}
      </aside>
      <main>
        {failure && <Notice tone="stop" title="The admin has a problem"><p>{failure.message}</p></Notice>}
        {path === '/agents' ? <Agents /> : path === '/media' ? <MediaScreen /> : editing ? <Editor key={editing} id={editing} go={go} /> : collectionId ? <CollectionScreen key={collectionId} id={collectionId} go={go} /> : path === '/' ? <Pages site={site} retry={refresh} /> : (
          <div className="screen"><h1>There’s nothing at this address</h1><p><a href="/">Go to your pages</a></p></div>
        )}
      </main>
    </div>
  )
}

export const root = createRoot(document.getElementById('app')!)
root.render(<StrictMode><App /></StrictMode>)
