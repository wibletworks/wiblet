import { Fragment, StrictMode, useEffect, useRef, useState, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { call, door, signedOut, whoAmI, type Answer, type ApiError, type Session } from './api.ts'
import { Agents } from './Agents.tsx'
import { Approve } from './Approve.tsx'
import { CollectionScreen } from './CollectionScreen.tsx'
import { Dashboards, DashboardScreen } from './Dashboards.tsx'
import { Deploy } from './Deploy.tsx'
import { Editor } from './Editor.tsx'
import { MediaScreen } from './Media.tsx'
import { Icon, Initials, Notice, useRepeating } from './parts.tsx'
import { Publish } from './Publish.tsx'
import { Pages } from './Pages.tsx'
import { Seo } from './Seo.tsx'
import { PluginScreen } from './Plugin.tsx'
import { People } from './People.tsx'
import { Secrets } from './Secrets.tsx'
import { Join, SignIn } from './SignIn.tsx'

/** Follows links inside the admin without loading it again. */
function usePath() {
  const [{ path, search }, set] = useState({ path: location.pathname, search: location.search })
  useEffect(() => {
    const moved = () => set({ path: location.pathname, search: location.search })
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])
  const go = (to: string) => { history.pushState(null, '', to); set({ path: location.pathname, search: location.search }) }
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link || link.target || link.origin !== location.origin || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    go(link.pathname + link.search)
  }
  return { path, search, follow, go }
}

export function App() {
  const [session, setSession] = useState<Session>()
  const [failure, setFailure] = useState<ApiError>()
  /** Whoever was here first. If they're signed out, their work stays where it is. */
  const [was, setWas] = useState<Session['me']>()
  /** Goes up each time they sign in. What was asked before that is about someone who was signed out. */
  const entries = useRef(0)
  const look = () => {
    const before = entries.current
    whoAmI().then((now) => { if (before !== entries.current) return; setSession(now); setWas((one) => one ?? now.me); setFailure(undefined) }, (error) => { if (before === entries.current) setFailure(error) })
  }
  useEffect(() => { look(); signedOut.heard = look; return () => { delete signedOut.heard } }, [])
  // Someone may have signed in again in another tab.
  useEffect(() => {
    if (session?.me || !session) return
    const back = () => { if (document.visibilityState === 'visible') whoAmI().then((now) => { if (now.me) entered(now) }, () => {}) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [session])
  const entered = (now: Session) => {
    // Someone else mustn't carry on with what the last person left open.
    if (was?.id && now.me?.id !== was.id) return location.replace('/')
    entries.current++
    setSession(now)
    setWas(now.me)
  }
  const signOut = () => void door('sign_out').then(() => location.replace('/'), setFailure)

  if (location.pathname === '/join') return <Join />
  if (failure && !session) return <main className="door"><Notice tone="stop" title="The admin has a problem"><p>{failure.message}</p><button type="button" className="button" onClick={look}>Try again</button></Notice></main>
  if (!session) return null
  if (!session.me && !was) return <SignIn session={session} done={entered} />
  if (session.me && location.pathname.startsWith('/approve/')) return <Approve session={{ ...session, me: session.me }} />
  return <>
    {session.problem && session.me && <div className="said"><Notice tone="stop" title="That didn’t work"><p>{session.problem}</p><button type="button" className="button" onClick={() => { const { problem: _, ...rest } = session; setSession(rest) }}>Close</button></Notice></div>}
    <Admin session={{ ...session, me: session.me ?? was! }} changed={entered} signOut={signOut} />
    {!session.me && <SignIn session={session} done={entered} over />}
  </>
}

function Admin({ session, changed, signOut }: { session: Session & { me: NonNullable<Session['me']> }; changed: (session: Session) => void; signOut: () => void }) {
  const { path, search, follow, go } = usePath()
  const [site, setSite] = useState<Answer<'list_pages'>>()
  const [failure, setFailure] = useState<ApiError>()
  const refresh = () => { call('list_pages', {}).then((answer) => { setSite(answer); setFailure(undefined) }, setFailure) }
  useRepeating(refresh, 5)
  useEffect(refresh, [path])

  const pageId = /^\/pages\/([^/]+)$/.exec(path)?.[1]
  const editing = pageId && decodeURIComponent(pageId)
  const collectionId = /^\/collections\/([^/]+)$/.exec(path)?.[1] ?? (editing && editing.includes('/') ? editing.split('/')[0] : undefined)
  const dashboard = /^\/dashboards\/([^/]+)$/.exec(path)?.[1]
  const [, pluginName, pluginPage] = /^\/plugins\/([^/]+)(?:\/([^/]+))?$/.exec(path) ?? []
  const plugin = site?.plugins.find((one) => one.name === pluginName && one.screens.includes('menu') && (!pluginPage || one.pages.some(({ name }) => name === pluginPage)))
  const website = site?.website
  const needsSecrets = path === '/secrets' || [...site?.settings ?? [], ...site?.plugins.flatMap((one) => one.settings) ?? []].length > 0
  // On a narrow screen the menu slides, so this brings the current place into it.
  const menu = useRef<HTMLElement>(null)
  const places = `${path} ${!!site}`
  useEffect(() => { menu.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [places])
  return (
    <div className="app" onClick={follow}>
      <aside>
        <a className="brand" href="/"><img src="/mark.svg" alt="" width="26" height="26" /> <span>Wiblet{session.onlyHere && <small>On this computer</small>}</span></a>
        <nav aria-label="Admin" ref={menu}>
          <a href="/" aria-current={path === '/' || (editing && !collectionId) ? 'page' : undefined}><Icon name="pages" /> Pages</a>
          {site?.collections.map((one) => <a key={one.id} href={`/collections/${one.id}`} aria-current={collectionId === one.id ? 'page' : undefined}><Icon name="entries" /> {one.title}</a>)}
          <a href="/publish" aria-current={path === '/publish' ? 'page' : undefined}><Icon name="publish" /> Publish{!!site?.waiting && <span className="how-many" aria-label={`${site.waiting} waiting`}>{site.waiting}</span>}</a>
          <a href="/media" aria-current={path === '/media' ? 'page' : undefined}><Icon name="media" /> Media</a>
          <a href="/dashboards" aria-current={/^\/dashboards(\/|$)/.test(path) ? 'page' : undefined}><Icon name="dashboard" /> Dashboards</a>
          <a href="/seo" aria-current={/^\/seo(\/|$)/.test(path) ? 'page' : undefined}><Icon name="search" /> SEO</a>
          {site?.plugins.filter((one) => one.screens.includes('menu')).map((one) => <Fragment key={one.name}>
            <a href={`/plugins/${one.name}`} aria-current={path === `/plugins/${one.name}` ? 'page' : undefined}><Icon name="plugin" /> {one.title}</a>
            {one === plugin && one.pages.map(({ name, title }) => <a key={name} className="under" href={`/plugins/${one.name}/${name}`} aria-current={pluginPage === name ? 'page' : undefined}>{title}</a>)}
          </Fragment>)}
          {session.onServer && <a href="/deploy" aria-current={path === '/deploy' ? 'page' : undefined}><Icon name="deploy" /> Deploy{!!site?.newCommits && <span className="how-many" aria-label={`${site.newCommits} new`}>{site.newCommits}</span>}</a>}
          {(session.onServer || needsSecrets) && <a href="/secrets" aria-current={path === '/secrets' ? 'page' : undefined}><Icon name="secret" /> Secrets</a>}
          <a href="/agents" aria-current={path === '/agents' ? 'page' : undefined}><Icon name="agent" /> Agents</a>
          <a href="/people" aria-current={path === '/people' ? 'page' : undefined}><Icon name="people" /> People</a>
        </nav>
        {website && (
          <div className="website">
            <strong>{website.name ?? 'Website'}</strong>
            <span className="state" data-state={website.on && !website.notLive ? 'live' : 'off'}>{website.notLive ? 'Nothing is live yet' : website.on ? 'Website is on' : website.refused ? 'Website needs updating' : 'Website is off'}</span>
            {!website.notLive && <a href={website.url} target="_blank" rel="noreferrer">Open the website <Icon name="external" /></a>}
          </div>
        )}
        {session.signIn && <div className="me"><Initials name={session.me.name} /><span>{session.me.name}</span><button type="button" className="plain" onClick={signOut}>Sign out</button></div>}
      </aside>
      <main>
        {/* A page that's open says what it means for the draft. */}
        {failure && !(editing && failure.code === 'database_off') && <Notice tone="stop" title="The admin has a problem"><p>{failure.message}</p></Notice>}
        {path === '/deploy' && session.onServer ? <Deploy owner={session.me.owner} site={site} /> : path === '/publish' ? <Publish /> : path === '/secrets' ? <Secrets owner={session.me.owner} onServer={!!session.onServer} /> : path === '/agents' ? <Agents onServer={session.onServer} onlyHere={session.onlyHere} /> : /^\/seo(\/titles|\/redirects|\/plugins\/[\w-]+)?$/.test(path) ? <Seo path={path} search={search} go={go} owner={session.me.owner} plugins={site?.plugins.filter((one) => one.screens.includes('seo')) ?? []} /> : plugin ? <PluginScreen key={path} plugin={plugin} page={pluginPage} at={{ path, search, go }} /> : path === '/dashboards' ? <Dashboards go={go} /> : dashboard ? <DashboardScreen key={dashboard} id={dashboard} go={go} /> : path === '/media' ? <MediaScreen /> : path === '/people' ? <People session={session} changed={changed} signOut={signOut} /> : editing ? <Editor key={editing} id={editing} go={go} me={session.me} plugins={site?.plugins.filter((one) => one.screens.includes('page')).map((one) => one.name)} /> : collectionId ? <CollectionScreen key={collectionId} id={collectionId} go={go} /> : path === '/' ? <Pages site={site} retry={refresh} onServer={!!session.onServer} /> : (
          <div className="screen"><h1>There’s nothing at this address</h1><p><a href="/">Go to your pages</a></p></div>
        )}
      </main>
    </div>
  )
}

export const root = createRoot(document.getElementById('app')!)
root.render(<StrictMode><App /></StrictMode>)
