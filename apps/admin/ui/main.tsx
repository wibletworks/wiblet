import { partId, SITE, wordsId } from 'wiblet/settings'
import { StrictMode, useEffect, useRef, useState, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { call, door, signedOut, whoAmI, type Answer, type ApiError, type Session } from './api.ts'
import { Account } from './Account.tsx'
import { Agents } from './Agents.tsx'
import { Approve } from './Approve.tsx'
import { CollectionScreen } from './CollectionScreen.tsx'
import { Dashboards, DashboardScreen } from './Dashboards.tsx'
import { Repository } from './Repository.tsx'
import { Details } from './Details.tsx'
import { Editor } from './Editor.tsx'
import { MediaScreen } from './Media.tsx'
import { Menu, settingsOf } from './Menu.tsx'
import { Notice, useLook } from './parts.tsx'
import { Publish } from './Publish.tsx'
import { Pages } from './Pages.tsx'
import { Seo } from './Seo.tsx'
import { Find } from './Find.tsx'
import { HowPeopleSignIn } from './HowPeopleSignIn.tsx'
import { DraftAt, PluginScreen, PluginsHere, WebsiteAt } from './Plugin.tsx'
import { Plugins } from './Plugins.tsx'
import { People } from './People.tsx'
import { Secrets } from './Secrets.tsx'
import { isToDraft, Join, SignIn } from './SignIn.tsx'
import { asOn, isOnDraft, versionFor, withoutDraft } from './versions.ts'

/** Where screens were before. */
const NO_PLUGINS: Answer<'list_pages'>['plugins'] = []
const MOVED: Record<string, string> = { '/pages': '/', '/deploy': '/publish/commits', '/secrets': '/settings/secrets', '/people': '/settings/people', '/agents': '/settings/agents', '/plugins/email': '/settings/plugins/email' }

/** Follows links inside the admin without loading it again. */
function usePath() {
  const [{ path, search }, set] = useState(() => { const to = MOVED[location.pathname]; if (to) history.replaceState(null, '', to + location.search); return { path: location.pathname, search: location.search } })
  useEffect(() => {
    const moved = () => set({ path: location.pathname, search: location.search })
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])
  /** With instead, Back doesn't come here again. */
  const go = (to: string, instead = false) => { history[instead ? 'replaceState' : 'pushState'](null, '', to); set({ path: location.pathname, search: location.search }) }
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link || link.target || link.hasAttribute('download') || link.origin !== location.origin || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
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
    whoAmI().then((now) => { if (before !== entries.current) return; if (now.me && isToDraft()) return location.reload(); setSession(now); setWas((one) => one ?? now.me); setFailure(undefined) }, (error) => { if (before === entries.current) setFailure(error) })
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
    if (isToDraft()) return location.reload()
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
    {session.problem && session.me && <div className="went-wrong"><Notice tone="stop" title="That didn’t work"><p>{session.problem}</p><button type="button" className="button" onClick={() => { const { problem: _, ...rest } = session; setSession(rest) }}>Close</button></Notice></div>}
    <Admin session={{ ...session, me: session.me ?? was! }} changed={entered} signOut={signOut} />
    {!session.me && <SignIn session={session} done={entered} over />}
  </>
}

function Admin({ session, changed, signOut }: { session: Session & { me: NonNullable<Session['me']> }; changed: (session: Session) => void; signOut: () => void }) {
  const { path: whole, search, follow, go } = usePath()
  /** What's about a plugin on the draft website has the same address, with /draft in front. */
  const [path, asked] = [withoutDraft(whole), isOnDraft(whole) ? 'draft' as const : 'live' as const]
  const [site, setSite] = useState<Answer<'list_pages'>>()
  const { off: failure, look } = useLook(() => call('list_pages', {}), setSite, 5)
  useEffect(() => void look(), [whole])
  const [finding, setFinding] = useState(false)
  useEffect(() => {
    const press = (event: KeyboardEvent) => { if (!event.defaultPrevented && !document.querySelector('.door') && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') { event.preventDefault(); setFinding((on) => !on) } }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])

  const [, pageId, edits] = /^\/pages\/([^/]+)(\/edit)?$/.exec(path) ?? []
  const editing = pageId && decodeURIComponent(pageId)
  const [, listed, listedSettings] = /^\/collections\/([^/]+)(\/settings)?$/.exec(path) ?? []
  const collectionId = listed ?? (editing && editing.includes('/') ? editing.split('/')[0] : undefined)
  const dashboard = /^\/dashboards\/([^/]+)$/.exec(path)?.[1]
  const [, pluginName, pluginPage] = /^\/plugins\/([^/]+)(?:\/([^/]+))?$/.exec(path) ?? []
  const [, wordsIn, words] = /^\/plugins\/([^/]+)\/words\/([^/]+)$/.exec(path) ?? []
  const found = site?.plugins.find(({ name }) => name === (wordsIn ?? pluginName))
  const version = found && versionFor(found, 'menu', asked)
  const plugin = found && (wordsIn || version && (!pluginPage || asOn(found, version.on).pages.some(({ name }) => name === pluginPage))) ? found : undefined
  // Once that code is live there's nothing on draft to show apart, so what someone had open is the live one's.
  const isOver = asked === 'draft' && !!site && !site.plugins.some((one) => one.draft && one.name === /plugins\/([^/]+)/.exec(path)?.[1])
  useEffect(() => { if (isOver) go(path + search, true) }, [isOver])
  /** Settings opens at its first screen. */
  const [, set, inSet] = /^\/settings\/([\w-]+)(?:\/(.+))?$/.exec(path) ?? []
  const setting = path === '/settings' ? settingsOf(session, site)[0]![1][0]![0] : set
  const inside = inSet && decodeURIComponent(inSet)
  const editor = (id: string) => <Editor key={id} id={id} field={new URLSearchParams(search).get('field')} find={() => setFinding(true)} go={go} me={session.me} plugins={site?.plugins} />
  return (
    <WebsiteAt.Provider value={site?.website.notLive ? undefined : site?.website.url}><DraftAt.Provider value={site?.website.draft}><PluginsHere.Provider value={site?.plugins ?? NO_PLUGINS}><div className="app" onClick={follow}>
      <Menu site={site} session={session} signOut={signOut} find={() => setFinding(true)} at={{ path: setting ? `/settings/${setting}` : path, collection: collectionId, page: editing, plugin, on: asked, pluginPage }} />
      <main>
        {/* A page that's open says what it means for the draft. */}
        {failure && !(edits && failure.code === 'database_off') && <Notice tone="stop" title="The admin has a problem"><p>{failure.message}</p></Notice>}
        {/^\/publish(\/before|\/commits(\/[0-9a-f]+)?|\/changes\/[^/]+)?$/.test(path) ? <Publish path={path} waits={site?.waiting} go={go} onServer={!!session.onServer} site={site} /> : setting === 'repository' && session.onServer ? <Repository owner={session.me.owner} site={site} /> : setting === 'plugins' && site ? <Plugins plugins={site.plugins} one={inside} asked={asked} at={{ path: whole, search, go }} onServer={!!session.onServer} owner={session.me.owner} /> : setting === 'plugins' && !failure ? <div className="list-screen"><header><h1>Plugins</h1></header><div className="inside-tab" aria-busy="true"><div className="waiting" /></div></div> : setting === 'plugins' ? <div className="list-screen"><header><h1>Plugins</h1></header></div> : setting === 'secrets' ? <Secrets owner={session.me.owner} onServer={!!session.onServer} name={inside} go={go} /> : setting === 'agents' ? <Agents onServer={session.onServer} onlyHere={session.onlyHere} one={inside} go={go} /> : setting === 'account' ? <Account session={session} signOut={signOut} /> : setting === 'sign-in' && session.me.owner ? <HowPeopleSignIn session={session} site={site?.website.name} /> : /^\/seo(\/to-do|\/pages|\/titles|\/redirects|\/plugins\/[\w-]+)?$/.test(path) ? <Seo path={whole} asked={asked} search={search} go={go} owner={session.me.owner} plugins={site?.plugins.filter((one) => versionFor(one, 'seo')) ?? []} /> : plugin && !words ? <PluginScreen key={plugin.name} plugin={plugin} asked={asked} page={pluginPage} at={{ path: whole, search, go }} /> : path === '/dashboards' ? <Dashboards go={go} /> : dashboard ? <DashboardScreen key={dashboard} id={dashboard} go={go} plugins={site?.plugins ?? []} onServer={!!session.onServer} search={search} /> : /^\/media(\/[^/]+)?$/.test(path) ? <MediaScreen file={path === '/media/in-code' ? new URLSearchParams(search).get('file') : null} at={path === '/media' ? undefined : decodeURIComponent(path.slice(7))} go={go} /> : setting === 'people' ? <People session={session} changed={changed} one={inside} go={go} /> : editing ? edits ? editor(editing) : <Details id={editing} search={search} go={go} site={site} /> : words ? editor(wordsId(wordsIn!, words)) : setting === 'website' ? editor(SITE) : listedSettings ? editor(partId(listed!)) : collectionId ? <CollectionScreen key={collectionId} id={collectionId} go={go} adds={search === '?new'} /> : path === '/' ? <Pages site={site} retry={() => void look()} onServer={!!session.onServer} go={go} /> : (
          <div className="screen"><h1>There’s nothing at this address</h1><p><a href="/">Go to your pages</a></p></div>
        )}
      </main>
      {finding && <Find site={site} session={session} go={go} shut={() => setFinding(false)} />}
    </div></PluginsHere.Provider></DraftAt.Provider></WebsiteAt.Provider>
  )
}

export const root = createRoot(document.getElementById('app')!)
root.render(<StrictMode><App /></StrictMode>)
