// One page on its own, before anyone edits it: what waits to go live, what it says, how it does in search, its links and its history.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { History } from './Editor.tsx'
import { ago, Copy, exactly, Icon, Notice, OutOfDate, State, useLook, websiteTrouble } from './parts.tsx'
import { editPath, pagePath } from './PagesTable.tsx'
import { PluginPart } from './Plugin.tsx'
import { ready } from './Preview.tsx'
import { Fields } from './Publish.tsx'

type Page = Answer<'page_overview'>
type Site = Answer<'list_pages'>

export function Details({ id, search, go, site }: { id: string; /** It can say which part to open at. */ search: string; go: (path: string) => void; site: Site | undefined }) {
  const [page, setPage] = useState<Page>()
  const [tab, setTab] = useState(() => new URLSearchParams(search).get('tab') ?? 'overview')
  /** What someone did here, and how to take it back. */
  const [did, setDid] = useState<{ undo?: () => void; trouble?: ApiError; busy?: boolean }>()
  const latest = useRef(id)
  latest.current = id
  const { off: failure, look: refresh } = useLook(() => call('page_overview', { page: id }), (answer) => { if (answer.id === latest.current) setPage(answer) }, 5)
  // The next page takes this one's place once it's here, so the tab and the keyboard stay where they are.
  useEffect(() => { setDid(undefined); if (page && page.id !== id) void refresh() }, [id])
  const act = (work: () => Promise<(() => void) | undefined>) => {
    setDid({ busy: true })
    const say = (now: typeof did) => { if (latest.current === id) { setDid(now); void refresh() } }
    void work().then((undo) => say(undo && { undo }), (trouble: ApiError) => say({ trouble }))
  }
  const bringBack = (version: string) => act(async () => {
    const { revision } = await call('get_page', { page: id })
    const { discarded, revision: now } = await call('restore_version', { page: id, version, revision })
    return () => act(async () => { await call('save_draft', { page: id, revision: now, changes: discarded }); return undefined })
  })

  if (!page || (failure && page.id !== id)) return <div className="screen" aria-busy={!failure}>{failure ? <Notice tone="stop" title="This page didn’t open"><p>{failure.message}</p><button type="button" className="button" onClick={() => void refresh()}>Try again</button></Notice> : <><div className="waiting" /><div className="waiting" /></>}</div>
  const collection = site?.collections.find((one) => one.id === page.collection)
  const { before, after, at, of } = page.beside
  const waits = page.state !== 'live'
  const live = page.state !== 'not_published'
  const problems = page.search?.problems.filter((one) => !one.ignored) ?? []
  const plugins = live ? site?.plugins.filter((one) => one.screens.includes('page')) ?? [] : []
  const tabs: [string, string, number?][] = [['overview', 'Overview'], ...(page.search ? [['search', 'Search', problems.length] as [string, string, number]] : []), ...(page.links ? [['links', 'Links', page.links.from.length + page.links.to.length] as [string, string, number]] : []), ...(page.inCode ? [] : [['history', 'History'] as [string, string]])]
  const shown = tabs.some(([name]) => name === tab) ? tab : 'overview'
  const beside = (to: string | undefined, name: string, icon: 'up' | 'down') => <button type="button" className="button calm small" aria-label={name} title={name} aria-disabled={!to} onClick={() => { if (to) go(pagePath(to)) }}><Icon name={icon} /></button>

  return (
    <div className="details" aria-busy={page.id !== id}>
      <p className="crumb"><a href={collection ? `/collections/${collection.id}` : '/'}>{collection?.title ?? 'Pages'}</a> <span aria-hidden="true">/</span> {page.over?.map((one) => <Fragment key={one.id}><a href={pagePath(one.id)}>{one.title}</a> <span aria-hidden="true">/</span> </Fragment>)}<span>{page.title}</span><span className="neighbours">{at} of {of} {beside(before, 'The one before', 'up')}{beside(after, 'The next one', 'down')}</span></p>
      <header>
        <h1>{page.title}</h1><State state={page.state} />
        <div className="actions">
          {live && <a className="button" href={page.url} target="_blank" rel="noreferrer">See it live <Icon name="external" /></a>}
          {waits && (!page.inCode || page.needsCode) && <a className="button" href={page.inCode ? '/publish' : `/publish?only=${encodeURIComponent(id)}`}>Review and publish</a>}
          <a className="button main" href={editPath(id)}>{page.inCode ? 'Preview' : 'Edit page'}</a>
        </div>
      </header>
      {!page.website.on && <Notice title={websiteTrouble(page.website)}><p>{page.website.message} {!page.inCode && 'You can still edit the draft.'}</p></Notice>}
      <OutOfDate off={failure} />
      {did?.trouble && <Notice tone="stop" title="That didn’t work"><p>{did.trouble.message}</p></Notice>}
      {did?.undo && <div className="undo" role="status">That version is in the draft now. Visitors see it once you publish it. <button type="button" className="plain" onClick={did.undo}>Undo</button></div>}
      {tabs.length > 1 && <div className="views" role="group" aria-label="About this page">{tabs.map(([name, label, many]) => <button key={name} type="button" aria-pressed={shown === name} onClick={() => setTab(name)}>{label}{!!many && <span className="many" data-bad={name === 'search' || undefined}>{many}</span>}</button>)}</div>}
      <div className="columns">
        <div>
          {shown === 'overview' ? <><Overview page={page} live={live} />{plugins.map((one) => <PluginPart key={one.name} plugin={one.name} place="page" params={{ page: page.id, path: page.path }} quiet />)}</> : shown === 'search' ? <Search page={page} problems={problems} /> : shown === 'links' ? <Links page={page} go={go} />
            : <History id={id} stamp={page.publishedAt} restore={bringBack} />}
        </div>
        <div className="about">
          <Picture page={page} />
          <dl className="facts">
            <Fact name="Address"><span className="path">{page.path}</span></Fact>
            {!!page.under?.length && <Fact name="Under it">{page.under.slice(0, 8).map((one) => <a key={one.id} href={pagePath(one.id)}>{one.title}</a>)}{page.under.length > 8 && `and ${page.under.length - 8} more`}</Fact>}
            {page.editedAt && waits && <Fact name="Last change"><span title={exactly(page.editedAt)}>{page.editedBy}, {ago(page.editedAt)}</span></Fact>}
            {page.publishedAt && <Fact name="Went live"><span title={exactly(page.publishedAt)}>{page.publishedBy}, {ago(page.publishedAt)}</span></Fact>}
            <Fact name="Written in">{page.inCode ? page.source ? <span className="path">{page.source}</span> : 'The website’s code' : 'Wiblet, so you can edit it here'}</Fact>
            {page.search?.words !== undefined && <Fact name="Words">{page.search.words.toLocaleString()}</Fact>}
            {page.links && <Fact name="Links">{page.links.from.length} in, {page.links.to.length} out</Fact>}
          </dl>
        </div>
      </div>
    </div>
  )
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children}</dd></div>

function Overview({ page, live }: { page: Page; live: boolean }) {
  const code = page.source ? `It’s written in ${page.source}.` : 'It’s written in the website’s code.'
  return <>
    {(page.state !== 'live' || page.toFix.length > 0) && <>
      <h2>Waiting to go live</h2>
      {page.toFix.length > 0 && <ul className="fixes">{page.toFix.map(({ field, label, message }) => <li key={field}><Icon name="warning" /> <span><strong>{label}:</strong> {message}</span> <a href={editPath(page.id)}>Fix it</a></li>)}</ul>}
      {page.waiting.length > 0 ? <Fields fields={page.waiting} /> : <p>{page.inCode ? 'This page is new, and goes live with its code.' : !live && 'Visitors can’t see this yet, so all of it is new.'}</p>}
      {!page.inCode && page.needsCode && <p className="help">{page.needsCode === 'all' ? 'It needs code that isn’t live yet, and goes live with it.' : 'Some of it needs code that isn’t live yet.'}</p>}
    </>}
    {page.inCode ? <>
      <h2>On the page</h2>
      <p>All of this page comes from the code, so there’s nothing to fill in here. {code}</p>
      <div className="actions after"><Copy label="Copy words for an agent" text={`Change the page “${page.title}” at ${page.path} on our website. ${code} Here’s what should change: `} /></div>
      <p className="help">Paste them to an agent that works in the website’s repository, and add what should change.</p>
    </> : <>
      <h2>Content</h2>
      <dl className="says">{page.says.map(({ field, label, words }) => <Fact key={field} name={label}>{words || <span className="nothing">Nothing yet</span>}</Fact>)}</dl>
    </>}
  </>
}

function Search({ page, problems }: { page: Page; problems: NonNullable<Page['search']>['problems'] }) {
  const { live, ideas } = page.search!
  const { written } = page.search!
  const now = live ?? written
  /** The draft has another choice about search engines than the live page. */
  const other = page.waiting.some(({ field }) => field === 'seo_hidden')
  return <>
    <h2>What search engines get</h2>
    {now?.hidden ? <p>This page is kept out of search engines{live && other && !written?.hidden && ' until you publish the draft'}.</p> : live && other && written?.hidden && <p>This page is kept out of search engines once you publish the draft.</p>}
    <div className="result"><span className="path">{page.url.replace(/^https?:\/\//, '')}</span><strong>{now?.title || 'No title'}</strong><p>{now?.description || 'No description'}</p></div>
    {!live && <p className="help">{page.state === 'not_published' ? 'This is what the draft says. It’s checked once it’s live.' : 'It went live after the last check, so this is what the draft says.'}</p>}
    <h2>To fix</h2>
    {problems.length ? <ul className="fixes">{problems.map(({ key, message, field }) => <li key={key}><Icon name="warning" /> <span>{message}</span> {field && <a href={editPath(page.id)}>Fix it</a>}</li>)}</ul> : <p>{live ? 'The last check found nothing wrong here.' : 'Nothing has been checked yet.'}</p>}
    {ideas.length > 0 && <><h2>Ideas</h2><ul className="fixes">{ideas.map(({ to, toTitle, words }) => <li key={to}><Icon name="link" /> <span>It says “{words}”, and could link to {toTitle}.</span></li>)}</ul></>}
    <p className="help after"><a href="/seo">See the whole website’s check</a></p>
  </>
}

function Links({ page, go }: { page: Page; go: (path: string) => void }) {
  const { from, to } = page.links!
  const list = (pages: typeof from, none: string) => pages.length ? <div className="rows short"><table><tbody>{pages.map((one) => <tr key={one.id} data-opens="" onClick={(event) => { if (!(event.target as Element).closest('a')) go(pagePath(one.id)) }}><td><div className="names"><div><a href={pagePath(one.id)}>{one.title}</a></div></div></td><td><span className="path">{one.path}</span></td></tr>)}</tbody></table></div> : <p>{none}</p>
  return <>
    <h2>Pages that link here</h2>
    {list(from, 'No other page links here. People only find it from the menu, from search or with its address.')}
    <h2>Where it links to</h2>
    {list(to, 'It doesn’t link to any other page of the website.')}
    <p className="help after">Only links in the page’s own part count, from the last check of the live website. The menu’s and the foot’s are on every page.</p>
  </>
}

const WIDE = 1280
/** The page as its draft draws it, small. A press opens the editor. */
function Picture({ page }: { page: Page }) {
  const [html, setHtml] = useState<string>()
  const box = useRef<HTMLAnchorElement>(null)
  const [scale, setScale] = useState(300 / WIDE)
  const stamp = `${page.id} ${page.editedAt} ${page.publishedAt} ${page.website.on} ${page.website.codeVersion}`
  useEffect(() => { let here = true; call('preview_page', { page: page.id }).then((answer) => { if (here) setHtml(answer.html) }, () => { if (here) setHtml(undefined) }); return () => { here = false } }, [stamp])
  useEffect(() => { if (box.current?.clientWidth) setScale(box.current.clientWidth / WIDE) }, [html])
  if (!html) return null
  return <a ref={box} className="picture-of" href={editPath(page.id)} aria-label={`Open ${page.title} in the editor`}><iframe title="" tabIndex={-1} aria-hidden="true" sandbox="allow-same-origin" srcDoc={ready(html, page.website.url)} style={{ width: WIDE, height: 200 / scale, transform: `scale(${scale})` }} /></a>
}
