// What search engines see of the whole website.
import { useState, type FormEvent, type ReactNode } from 'react'
import type { SeoPage, SeoProblem, SeoReport } from '../src/seo.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, Icon, Notice, State, useRepeating } from './parts.tsx'
import { PluginPart, Setup, type Place } from './Plugin.tsx'

type Addresses = Answer<'list_redirects'>

const TABS = [['/seo', 'Check'], ['/seo/titles', 'Titles and descriptions'], ['/seo/redirects', 'Redirects']] as const
type Plugins = Answer<'list_pages'>['plugins']
const ofPlugin = (name: string) => `/seo/plugins/${name}`
const Top = ({ path, plugins, children }: { path: string; plugins: Plugins; children?: ReactNode }) => <>
  <div className="top"><h1>SEO</h1>{children}</div>
  <nav className="tabs" aria-label="SEO">{[...TABS, ...plugins.map((one) => [ofPlugin(one.name), one.title] as const)].map(([to, name]) => <a key={to} href={to} aria-current={path === to ? 'page' : undefined}>{name}</a>)}</nav>
</>

export function Seo({ path, search, go, owner, plugins }: Place & { owner: boolean; /** The ones that add to this. */ plugins: Plugins }) {
  const [report, setReport] = useState<SeoReport>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const act = (work: Promise<SeoReport>) => { setBusy(true); setFailure(undefined); return work.then(setReport, setFailure).finally(() => setBusy(false)) }
  useRepeating(() => { if (!busy) call('seo_report', {}).then(setReport, setFailure) }, 10)
  if (path === '/seo/redirects') return <Redirects plugins={plugins} />
  const plugin = plugins.find((one) => path === ofPlugin(one.name))
  if (plugin) return <div className="screen"><Top path={path} plugins={plugins} /><Setup plugin={plugin} /><PluginPart key={plugin.name} plugin={plugin.name} place="seo" at={{ path, search, go }} /></div>
  return (
    <div className="screen">
      <Top path={path} plugins={plugins}>{path === '/seo' && report && <button type="button" className="button" disabled={busy || report.checking} onClick={() => void act(call('check_site', {}))}>{busy || report.checking ? 'Checking…' : 'Check now'}</button>}</Top>
      {failure && <Notice tone="stop" title={report ? 'That didn’t work' : 'This didn’t load'}><p>{failure.message}</p></Notice>}
      {!report ? !failure && <div className="waiting" /> : path === '/seo' ? <Check report={report} act={act} owner={owner} /> : <Titles report={report} act={act} />}
    </div>
  )
}

type Act = (work: Promise<SeoReport>) => Promise<void>
const editor = (page: string) => `/pages/${encodeURIComponent(page)}`

const YEAR = 365 * 24 * 60 * 60_000

function Check({ report, act, owner }: { report: SeoReport; act: Act; owner: boolean }) {
  const old = report.pages.filter((one) => one.publishedAt && one.live && !one.live.hidden && Date.now() - Date.parse(one.publishedAt) > YEAR).sort((a, b) => a.publishedAt!.localeCompare(b.publishedAt!))
  const [problems, ignored] = [report.problems.filter((one) => !one.ignored), report.problems.filter((one) => one.ignored)]
  const row = (one: SeoProblem) => (
    <li key={one.key}>
      <div><strong><a href={editor(one.page)}>{one.title}</a>{one.isNew && !one.ignored && <span className="new-one">New</span>}</strong><span>{one.message}</span></div>
      <div className="actions"><button type="button" className="button" aria-label={`${one.ignored ? 'Bring back' : 'Ignore'}: ${one.title}. ${one.message}`} onClick={() => void act(call('ignore_problem', { key: one.key, ignored: !one.ignored }))}>{one.ignored ? 'Bring it back' : 'Ignore'}</button></div>
    </li>
  )
  if (!report.checkedAt) return <p>{report.trouble ?? 'Wiblet reads the live website after anything is published, and lists what’s worth fixing here.'}</p>
  return <>
    <p>{problems.length ? 'What’s worth fixing on the live website.' : 'Nothing needs fixing on the live website.'} <span className="when">Checked {ago(report.checkedAt)}, and again after anything is published.</span></p>
    {report.trouble && <Notice title="The last check didn’t finish"><p>{report.trouble}</p></Notice>}
    {problems.length > 0 && <ul className="addresses">{problems.map(row)}</ul>}
    {report.ideas.length > 0 && <>
      <h2>Links worth adding</h2>
      <p>These pages name another page and don’t link to it. Links help people and search engines find a page.</p>
      <ul className="addresses">{report.ideas.map((one) => (
        <li key={`${one.page} ${one.to}`}><div><strong><a href={editor(one.page)}>{one.title}</a></strong><span>says “{one.words}”, which could link to <span className="path">{one.toPath}</span></span></div>{one.field && <div className="actions"><button type="button" className="button" aria-label={`Link “${one.words}” on ${one.title} to ${one.toPath}`} onClick={() => void act(call('link_words', { page: one.page, field: one.field!, words: one.words, to: one.toPath }).then(() => call('seo_report', {})))}>Link it in the draft</button></div>}</li>
      ))}</ul>
    </>}
    {old.length > 0 && <>
      <h2>Not changed for a year</h2>
      <p>Read these again, in case something in them is no longer true.</p>
      <ul className="addresses">{old.slice(0, 10).map((one) => <li key={one.id}><div><strong><a href={editor(one.id)}>{one.title}</a></strong><span>Last published {ago(one.publishedAt!)}</span></div></li>)}</ul>
    </>}
    {report.telling && <>
      <h2>Tell search engines</h2>
      <div className="field toggle telling">
        <input id="telling" type="checkbox" checked={report.telling.on} disabled={!owner} aria-describedby="telling-help" onChange={({ target }) => void act(call('tell_search_engines', { on: target.checked }))} />
        <label htmlFor="telling">Tell them as soon as something changes</label>
        <p className="help" id="telling-help">It sends the addresses that changed to Bing and the others that use IndexNow, so they look sooner. Google isn’t one of them. {!owner && 'Only an owner can change this. '}{report.telling.last && (report.telling.last.trouble ? `The last time didn’t work, ${ago(report.telling.last.at)}. ${report.telling.last.trouble}` : `Last sent ${ago(report.telling.last.at)}.`)}</p>
      </div>
    </>}
    {ignored.length > 0 && <details className="deleted"><summary>Ignored ({ignored.length})</summary><ul className="addresses">{ignored.map(row)}</ul></details>}
  </>
}

/** Every title and description in one place, to write several at once. */
function Titles({ report, act }: { report: SeoReport; act: Act }) {
  const [publishing, setPublishing] = useState(false)
  const pages = report.pages.filter((one) => one.written)
  const ready = pages.filter((one) => one.state === 'changed' && one.onlySeo)
  const publish = async () => {
    setPublishing(true)
    await act((async () => {
      for (const { id } of ready) { const { revision } = await call('get_page', { page: id }); await call('publish_page', { page: id, revision }) }
      return call('seo_report', {})
    })())
    setPublishing(false)
  }
  return <>
    <div className="top">
      <p>What people see in search results. Leave a box empty and it comes from the page itself.</p>
      {ready.length > 0 && <button type="button" className="button main" disabled={publishing} onClick={() => void publish()}>{publishing ? 'Publishing…' : `Publish ${ready.length === 1 ? 'the change' : `${ready.length} changes`}`}</button>}
    </div>
    <ul className="titles">{pages.map((one) => <Row key={one.id} page={one} save={(given) => act(call('save_seo', { pages: [{ page: one.id, ...given }] }))} />)}</ul>
  </>
}

function Row({ page: { id, title, path, state, written, live, onlySeo, linksIn }, save }: { page: SeoPage; save: (given: { title?: string; description?: string }) => Promise<void> }) {
  const box = (name: 'title' | 'description', most: number) => {
    const said = written![name]
    const about = { key: said, defaultValue: said, 'aria-label': `${name === 'title' ? 'Title' : 'Description'} of ${title}`, placeholder: live?.[name] || (name === 'title' ? title : 'From the page’s first words'), onBlur: ({ target }: { target: { value: string } }) => { if (target.value !== said) void save({ [name]: target.value }) } }
    const { key, ...rest } = about
    const length = (said || live?.[name] || '').length
    return <div>{name === 'title' ? <input key={key} {...rest} /> : <textarea key={key} rows={2} {...rest} />}{length > most && <span className="count" data-over>{length} characters, and about {most} show</span>}</div>
  }
  return (
    <li>
      <div className="about"><strong><a href={editor(id)}>{title}</a></strong><span className="path">{path}</span><State state={state} />{written!.hidden && <span>Kept out of search engines</span>}{state === 'changed' && !onlySeo && <span>It has other changes too, so open it to publish</span>}{live && path !== '/' && <span>{linksIn === 0 ? 'No page links here' : linksIn === 1 ? '1 page links here' : `${linksIn} pages link here`}</span>}</div>
      <div className="field">{box('title', 60)}{box('description', 160)}</div>
    </li>
  )
}

function Redirects({ plugins }: { plugins: Plugins }) {
  const [now, setNow] = useState<Addresses>()
  const [failure, setFailure] = useState<ApiError>()
  /** The address that a redirect is being written for. */
  const [from, setFrom] = useState<string>()
  useRepeating(() => { call('list_redirects', {}).then(setNow, setFailure) }, 10)
  const remove = (path: string) => { setFailure(undefined); call('remove_redirect', { from: path }).then(setNow, setFailure) }
  if (!now) return <div className="screen" aria-busy={!failure}><Top path="/seo/redirects" plugins={plugins} />{failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>
  const { redirects, missing } = now
  const form = (path: string) => <NewRedirect key={path} from={path} done={(next) => { if (next) setNow(next); setFrom(undefined) }} />
  return (
    <div className="screen">
      <Top path="/seo/redirects" plugins={plugins}>{from !== '' && <button type="button" className="button main" onClick={() => setFrom('')}><Icon name="add" /> New redirect</button>}</Top>
      <p>When a page or a post moves, its old address leads to the new one by itself. Add one here for anything else, such as an address from an older website.</p>
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {from === '' && form('')}

      {missing.length > 0 && <>
        <h2>Not found</h2>
        <p>Addresses that visitors asked for, and that have no page.</p>
        <ul className="addresses">
          {missing.slice(0, 30).map((one) => (
            <li key={one.path}>
              <div><strong className="path">{one.path}</strong><span>{one.count === 1 ? 'Once' : `${one.count} times`}, last {ago(one.last)}{one.from && <>. Linked from <span className="path">{one.from}</span></>}</span></div>
              <div className="actions"><button type="button" className="button" aria-label={`Send visitors of ${one.path} somewhere`} onClick={() => setFrom(one.path)}>Send them somewhere</button><button type="button" className="tool" aria-label={`Leave ${one.path} out`} title="Leave it out" onClick={() => remove(one.path)}><Icon name="remove" /></button></div>
              {from === one.path && form(one.path)}
            </li>
          ))}
        </ul>
      </>}

      <h2>Where old addresses lead</h2>
      {redirects.length === 0 ? <p>Nothing has moved yet.</p> : (
        <ul className="addresses">
          {redirects.map((one) => (
            <li key={one.from}>
              <div><strong className="path">{one.from}</strong><span>{one.to === null ? 'Gone for good' : <>to <span className="path">{one.to}</span></>}</span></div>
              <div className="actions"><span className="when">{one.by === 'Wiblet' ? 'It moved' : `Added by ${one.by}`}, {ago(one.at)}</span><button type="button" className="tool" aria-label={`Remove the redirect from ${one.from}`} title="Remove" onClick={() => remove(one.from)}><Icon name="remove" /></button></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NewRedirect({ from, done }: { from: string; done: (now?: Addresses) => void }) {
  const [old, setOld] = useState(from)
  const [to, setTo] = useState('')
  const [gone, setGone] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const add = (event: FormEvent) => { event.preventDefault(); call('add_redirect', { from: old, ...(!gone && { to }) }).then(done, setFailure) }
  const box = { spellCheck: false, autoCapitalize: 'none', autoComplete: 'off' }
  return (
    <form className="new" onSubmit={add}>
      {!from && <div className="field"><label htmlFor="old">Old address</label><input id="old" value={old} required autoFocus placeholder="/old-page" {...box} onChange={({ target }) => setOld(target.value)} /></div>}
      {!gone && <div className="field"><label htmlFor="to">Leads to</label><input id="to" value={to} required autoFocus={!!from} placeholder="/new-page or https://" {...box} onChange={({ target }) => setTo(target.value)} /></div>}
      <div className="field toggle"><input id="gone" type="checkbox" checked={gone} aria-describedby="gone-help" onChange={({ target }) => setGone(target.checked)} /><label htmlFor="gone">It’s gone for good</label><p className="help" id="gone-help">Search engines drop it sooner than one that’s only not found.</p></div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      <div className="actions"><button type="submit" className="button main">Add it</button><button type="button" className="button" onClick={() => done()}>Cancel</button></div>
    </form>
  )
}
