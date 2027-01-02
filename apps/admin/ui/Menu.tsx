// The menu beside every screen: what people do each day, then the website, and what's only set up once is in Settings.
import { useEffect, useState } from 'react'
import { SITE } from 'wiblet/settings'
import type { Answer, Session } from './api.ts'
import { Icon, Initials, Lockup } from './parts.tsx'
import { asOn, DRAFT, versionFor, type On } from './versions.ts'

type Site = Answer<'list_pages'>
export interface At { path: string; /** The collection that the open screen is about. */ collection?: string | undefined; /** The page that's open. */ page?: string | undefined; plugin?: Site['plugins'][number] | undefined; /** Which version of it. */ on?: On | undefined; pluginPage?: string | undefined }

/** The screens in Settings, in groups. */
export function settingsOf(session: Session, site: Site | undefined) {
  const needsSecrets = [...site?.settings ?? [], ...site?.plugins.flatMap((one) => one.settings) ?? []].length > 0
  // An older website has nothing to set there.
  const website = [...(!site || site.parts.some(({ id }) => id === SITE) ? [['website', 'Website', 'desktop'] as const] : []), ...(session.onServer ? [['repository', 'Repository', 'deploy'] as const] : []), ['plugins', 'Plugins', 'plugin'] as const, ...(session.onServer || needsSecrets ? [['secrets', 'Secrets', 'secret'] as const] : [])]
  return [['The website', website], ['Who gets in', [['people', 'People', 'people'] as const, ...(session.signIn && session.me?.owner ? [['sign-in', 'Sign in', 'tab'] as const] : []), ['agents', 'Agents', 'agent'] as const]],
    // With nobody signed in, no name at the bottom leads to it.
    ...(session.signIn ? [] : [['This browser', [['account', 'Look', 'columns'] as const]] as const])] as const
}

export function Menu({ site, session, at, find, signOut }: { site: Site | undefined; session: Session & { me: NonNullable<Session['me']> }; at: At; /** Opens the way to everything by name. */ find: () => void; signOut: () => void }) {
  const { path, collection, page, plugin, on, pluginPage } = at
  const [shown, show] = useState(false)
  /** Collections stay open or shut the way someone left them. */
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('collections') === 'open' } catch { return false } })
  const press = () => { setOpen(!open); try { localStorage.setItem('collections', open ? 'shut' : 'open') } catch { /* It isn't kept. */ } }
  useEffect(() => { show(false) }, [path])
  const here = (on: boolean | undefined) => (on ? 'page' as const : undefined)
  const website = site?.website
  const waits = site?.collections.reduce((sum, one) => sum + one.waiting, 0) ?? 0
  const settings = path.startsWith('/settings')
  const state = website && (website.notLive ? ['off', 'Not live yet'] : website.on ? ['live', 'Live'] : website.refused ? ['failed', 'Needs updating'] : ['failed', 'Not answering'])
  const opens = website && !website.notLive
  const name = <><strong>{website?.name ?? 'Wiblet'}</strong><span>{session.onlyHere && (!website || website.on) ? <small>On this computer</small> : state && <small className="state" data-state={state[0]}>{state[1]}</small>}{opens && <small className="opens-it">Open website <Icon name="external" /></small>}</span></>
  return <>
    <div className="phone-bar">
      <button type="button" className="tool" aria-label="Menu" aria-expanded={shown} onClick={() => show(!shown)}><Icon name={shown ? 'close' : 'menu'} /></button>
      <img src="/mark.svg" alt="" width="24" height="24" /><strong>{website?.name ?? 'Wiblet'}</strong>
      <button type="button" className="tool" aria-label="Find anything" onClick={find}><Icon name="search" /></button>
    </div>
    <aside data-shown={shown || undefined}>
      <a className="lockup" href="/"><Lockup /></a>
      {opens ? <a className="brand" href={website.url} target="_blank" rel="noreferrer" title="It opens in a new tab">{name}</a> : <div className="brand">{name}</div>}
      <button type="button" className="find-all" onClick={find}><Icon name="search" /> Find anything <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button>
      {settings ? (
        <nav aria-label="Settings">
          <a className="back" href="/"><Icon name="back" /> Settings</a>
          {settingsOf(session, site).map(([title, places]) => <div key={title} role="group" aria-label={title}><h2>{title}</h2>{places.map(([name, words, icon]) => <a key={name} href={`/settings/${name}`} aria-current={here(path === `/settings/${name}`)}><Icon name={icon} /> {words}</a>)}</div>)}
        </nav>
      ) : (
        <nav aria-label="Admin">
          <a href="/" aria-current={here(path === '/' || (!!page && !collection))}><Icon name="pages" /> Pages</a>
          {!!site?.collections.length && <>
            <button type="button" aria-expanded={open} data-inside={!open && !!collection || undefined} onClick={press}><Icon name="entries" /> Collections{!open && waits > 0 && <span className="many" aria-label={`${waits} waiting`}>{waits}</span>}<Icon name={open ? 'up' : 'down'} /></button>
            {open && site.collections.map((one) => <a key={one.id} className="under" href={`/collections/${one.id}`} aria-current={here(collection === one.id)}>{one.title}{one.waiting > 0 && <span className="many" aria-label={`${one.waiting} waiting`}>{one.waiting}</span>}</a>)}
          </>}
          <a href="/media" aria-current={here(path === '/media' || path.startsWith('/media/'))}><Icon name="media" /> Media</a>
          <div role="group" aria-label="The website">
            <h2>The website</h2>
            <a href="/publish" aria-current={here(/^\/publish(\/|$)/.test(path))}><Icon name="publish" /> Publish{!!site?.waiting && <span className="how-many" aria-label={`${site.waiting} waiting`}>{site.waiting}</span>}</a>
            <a href="/seo" aria-current={here(/^\/seo(\/|$)/.test(path))}><Icon name="search" /> SEO</a>
            {site?.plugins.map((one) => {
              const shows = versionFor(one, 'menu', one === plugin ? on : 'live')
              const its = shows && asOn(one, shows.on)
              return its && <div key={one.name}>
                <a href={`/plugins/${one.name}`} aria-current={here(path === `/plugins/${one.name}` || one === plugin && its.pages.some(({ name, inside }) => inside && name === pluginPage))}><Icon name="plugin" /> {its.title}{shows.on === 'draft' && <span className="many" title="It’s on the draft website, and not live yet">Draft</span>}</a>
                {one === plugin && its.pages.filter(({ inside }) => !inside).map(({ name, title }) => <a key={name} className="under" href={`${shows.on === 'draft' ? DRAFT : ''}/plugins/${one.name}/${name}`} aria-current={here(pluginPage === name)}>{title}</a>)}
              </div>
            })}
            <a href="/dashboards" aria-current={here(/^\/dashboards(\/|$)/.test(path))}><Icon name="dashboard" /> Dashboards</a>
          </div>
        </nav>
      )}
      <div className="end">
        {website?.draft && <a href="/open-draft" target="_blank" rel="noreferrer" title="Everything as it is in here, published or not. It opens in a new tab"><Icon name="external" /> Open the draft website</a>}
        {!settings && <a href="/settings"><Icon name="settings" /> Settings</a>}
        {session.signIn && <div className="me"><Initials name={session.me.name} /><a href="/settings/account" aria-current={here(path === '/settings/account')}>{session.me.name}</a><button type="button" className="plain" onClick={signOut}>Sign out</button></div>}
      </div>
    </aside>
    {shown && <div className="behind" onClick={() => show(false)} />}
  </>
}
