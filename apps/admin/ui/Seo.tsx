// What search engines see of the whole website: what to do next, every page, the words they get, and where old addresses lead.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { SeoPage, SeoReport } from '../src/seo.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, Copy, count, Icon, Notice, OutOfDate, Panel, State, useLook, Who } from './parts.tsx'
import { SITE } from 'wiblet/settings'
import { editPath, pagePath } from './PagesTable.tsx'
import { NotLive, OnWebsite, PluginPart, Setup, Versions, type Place } from './Plugin.tsx'
import { asOn, versionFor, withoutDraft, type On } from './versions.ts'
import { fineIn, NOTHING, Tasks, tasksIn, ToDo, type Fixes } from './SeoTasks.tsx'
import { Fill, FITS, Titles, wordsOf, type Typed, type Words, type Writing } from './SeoWords.tsx'
import { Table, type Column, type View } from './Table.tsx'

type Addresses = Answer<'list_redirects'>
type Plugins = Answer<'list_pages'>['plugins']
const ofPlugin = (name: string) => `/seo/plugins/${name}`

export function Seo({ path: whole, search, go, owner, plugins, asked }: Place & { /** Which version of a plugin someone wants to see here. */ asked: On; owner: boolean; /** The ones that add to this. */ plugins: Plugins }) {
  const path = withoutDraft(whole)
  const [report, setReport] = useState<SeoReport>()
  const [failure, setFailure] = useState<ApiError>()
  /** What was pressed and isn't done yet. */
  const [doing, setDoing] = useState<'check' | 'publish' | 'other'>()
  const busy = !!doing
  const act = (what: 'check' | 'publish' | 'other', work: Promise<SeoReport>) => { setDoing(what); setFailure(undefined); void work.then(setReport, setFailure).finally(() => setDoing(undefined)) }
  const [saves, setSaves] = useState(0)
  const { off } = useLook(() => call('seo_report', {}), setReport, 10, busy || saves > 0)
  const [redirects, setRedirects] = useState<Addresses>()
  const { off: lost } = useLook(() => call('list_redirects', {}), setRedirects, 10)
  /** The address that a redirect is being written for, which is empty for a new one. */
  const [from, setFrom] = useState<string>()
  const tab = useRef<HTMLElement>(null)
  // On a phone the tabs are wider than the screen.
  useEffect(() => { setFailure(undefined); setFrom(undefined); tab.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) }, [path])

  // Titles and descriptions save one after the other, without holding up anything else. What was typed stays until it's saved.
  const [typed, setTyped] = useState<Typed>({})
  const saved = useRef(Promise.resolve<ApiError | undefined>(undefined))
  const writing: Writing = {
    typed, saving: saves > 0,
    type: (page, words) => setTyped((all) => ({ ...all, [page]: { ...all[page], ...words } })),
    save: (page) => {
      const written = report?.pages.find((one) => one.id === page)?.written
      const given = Object.fromEntries(Object.entries(typed[page] ?? {}).filter(([name, words]) => words !== written?.[name as keyof Words])) as Partial<Words>
      const without = () => setTyped((all) => ({ ...all, [page]: Object.fromEntries(Object.entries(all[page] ?? {}).filter(([name, words]) => words !== ({ ...written, ...given })[name as keyof Words])) }))
      if (!Object.keys(given).length) return without()
      setFailure(undefined); setSaves((many) => many + 1)
      saved.current = saved.current.then(() => call('save_seo', { pages: [{ page, ...given }] })).then((next) => { setReport(next); without(); return undefined }, (off: ApiError) => { setFailure(off); return off }).finally(() => setSaves((many) => many - 1))
    },
  }

  const plugin = plugins.find((one) => path === ofPlugin(one.name))
  const version = plugin && versionFor(plugin, 'seo', asked)
  const fixes: Fixes = {
    busy, writing,
    ignore: (key, ignored) => act('other', call('ignore_problem', { key, ignored })),
    link: (ideas) => act('other', (async () => {
      const failed: ApiError[] = []
      for (const one of ideas) await call('link_words', { page: one.page, field: one.field!, words: one.words, to: one.toPath }).catch((off: ApiError) => failed.push(off))
      const next = await call('seo_report', {})
      if (!failed.length) return next
      // One can stand in the way of another, where two pages' names share words.
      setReport(next)
      throw ideas.length === 1 ? failed[0] : Object.assign(new Error(`${failed.length} of ${ideas.length} links weren’t added. ${failed[0]!.message}`), { code: failed[0]!.code })
    })()),
  }
  const publish = () => act('publish', (async () => {
    // Pressing the button leaves the box that someone was in, and that saves it first.
    const off = await saved.current
    if (off) { saved.current = Promise.resolve(undefined); throw off }
    for (const { id } of (await call('seo_report', {})).pages.filter((one) => one.state === 'changed' && one.onlySeo)) { const { revision } = await call('get_page', { page: id }); await call('publish_page', { page: id, revision }) }
    return call('seo_report', {})
  })())
  const tabs: [string, string, number?][] = [['/seo', 'Overview'], ['/seo/to-do', 'To do', report?.checkedAt ? tasksIn(report).length : undefined], ['/seo/pages', 'Pages'], ...plugins.map((one): [string, string] => [ofPlugin(one.name), one.title]), ['/seo/titles', 'Titles and descriptions'], ['/seo/redirects', 'Redirects', redirects?.redirects.length]]

  const checking = doing === 'check' || !!report?.checking
  const inside = () => {
    if (plugin && version) return <div className="inside-tab">{version.both && <Versions path={path} on={version.on} />}<OnWebsite key={`${plugin.name} ${version.on}`} on={version.on}><NotLive plugin={plugin} on={version.on} /><Setup plugin={asOn(plugin, version.on)} on={version.on} /><PluginPart plugin={plugin.name} website={version.on} place="seo" at={{ path: whole, search, go }} /></OnWebsite></div>
    if (path === '/seo/redirects') return !redirects ? lost ? <Broken failure={lost} /> : <Loading /> : <Redirects now={redirects} went={setRedirects} from={from} write={setFrom} changing={new URLSearchParams(search).get('change') ?? undefined} failed={setFailure} go={go} />
    if (!report) return off ? <Broken failure={off} /> : <Loading />
    if (path === '/seo/titles') return <Titles pages={report.pages} writing={writing} publish={publish} publishing={doing === 'publish'} />
    if (!report.checkedAt && checking) return <div className="inside-tab"><div className="empty"><strong>It’s reading the live website</strong><p>What’s worth doing shows up here by itself.</p></div></div>
    if (!report.checkedAt) return <div className="inside-tab"><div className="empty"><strong>{report.trouble ? 'The first check didn’t finish' : 'Nothing has been checked yet'}</strong><p>{report.trouble ?? 'Wiblet reads the live website after anything is published, and lists what’s worth doing here.'}</p></div></div>
    if (path === '/seo/pages') return <PagesSeen report={report} go={go} />
    return (
      <div className="inside-tab">
        {path === '/seo/to-do' ? <ToDo report={report} fixes={fixes} /> : <Overview report={report} fixes={fixes} owner={owner} plugins={plugins} tell={(on) => act('other', call('tell_search_engines', { on }))} />}
      </div>
    )
  }
  return (
    <div className="list-screen seo">
      <header>
        <div className="beside-title"><h1>SEO</h1>{report?.checkedAt && <span className="help">Checked {ago(report.checkedAt)}</span>}</div>
        {path === '/seo/redirects' ? redirects && <button type="button" className="button main" onClick={() => setFrom('')}><Icon name="add" /> New redirect</button>
          : report && !plugin && <button type="button" className="button" disabled={busy || checking} onClick={() => act('check', call('check_site', {}))}>{checking ? 'Checking…' : 'Check now'}</button>}
      </header>
      <nav className="views" aria-label="SEO" ref={tab}>{tabs.map(([to, name, many]) => <a key={to} href={to} aria-current={path === to ? 'page' : undefined}>{name}{many !== undefined && <span className="many">{many}</span>}</a>)}</nav>
      {(path === '/seo/redirects' ? redirects : report) && <OutOfDate off={path === '/seo/redirects' ? lost : off} />}
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {report?.hidden && path !== '/seo/redirects' && <Notice title="The whole website is kept out of search engines"><p>None of this shows in Google until you turn that off and publish. <a href={editPath(SITE, 'site_hidden')}>Change it in Settings</a></p></Notice>}
      {report?.trouble && report.checkedAt && !plugin && path !== '/seo/redirects' && <Notice title="The last check didn’t finish"><p>{report.trouble} What’s below is from {ago(report.checkedAt)}.</p></Notice>}
      {inside()}
    </div>
  )
}

const Broken = ({ failure }: { failure: ApiError }) => <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice>
const Loading = () => <div className="inside-tab" aria-busy="true"><div className="waiting" /><div className="waiting" /></div>

function Overview({ report, fixes, owner, plugins, tell }: { report: SeoReport; fixes: Fixes; owner: boolean; plugins: Plugins; tell: (on: boolean) => void }) {
  const tasks = tasksIn(report)
  const live = report.pages.filter((one) => one.live)
  const hidden = live.filter((one) => one.live!.hidden)
  const { telling } = report
  const fine = fineIn(report)
  const fact = (name: string, said: ReactNode) => <div><dt>{name}</dt><dd>{said}</dd></div>
  return (
    <div className="two">
      <section>
        <h2>Do next{tasks.length > 6 && <a href="/seo/to-do">All {tasks.length}</a>}</h2>
        {tasks.length ? <Tasks tasks={tasks.slice(0, 6)} report={report} fixes={fixes} /> : <p>{live.length ? NOTHING : 'Nothing is live yet. Wiblet reads each page once visitors can open it.'}</p>}
        {!plugins.length && <div className="join"><Icon name="search" /><div><strong>See what people search for</strong><p>Wiblet’s Google Search Console plugin adds clicks, searches and positions. It’s free, and goes in the website’s code.</p></div><Copy label="Copy words for an agent" text="Please turn on Wiblet’s own Google Search Console plugin on our website, and tell me which settings it needs. Wiblet’s guide to plugins says how." /></div>}
      </section>
      <div>
        <h2>What search engines get</h2>
        <dl className="facts">
          {fact('Pages in the website’s map', live.length - hidden.length)}
          {fact('Kept out of search', hidden.length ? hidden.map((one, index) => <span key={one.id}>{index > 0 && ', '}<a href={pagePath(one.id)}>{one.title}</a></span>) : 'No pages')}
          {fact('Last check', `${ago(report.checkedAt!)}, and after every publish`)}
        </dl>
        {telling && <div className="field toggle telling">
          <input id="telling" type="checkbox" checked={telling.on} disabled={!owner || fixes.busy} aria-describedby="telling-help" onChange={({ target }) => tell(target.checked)} />
          <label htmlFor="telling">Tell Bing when something changes</label>
          <p className="help" id="telling-help">The others that use IndexNow hear too. Google isn’t one of them. {!owner && 'Only an owner can change this. '}{telling.last && (telling.last.trouble ? `The last time didn’t work, ${ago(telling.last.at)}. ${telling.last.trouble}` : `Last sent ${ago(telling.last.at)}.`)}</p>
        </div>}
        {fine.length > 0 && <><h2>Checked, and fine</h2><ul className="fine">{fine.map((one) => <li key={one}><Icon name="check" /> {one}</li>)}</ul></>}
      </div>
    </div>
  )
}

/** Each live page, as search engines see it. */
function PagesSeen({ report, go }: { report: SeoReport; go: (path: string) => void }) {
  const problems = (page: SeoPage) => report.problems.filter((one) => one.page === page.id && !one.ignored).length
  const ideas = (page: SeoPage) => report.ideas.filter((one) => one.page === page.id).length
  const long = (page: SeoPage, name: keyof typeof FITS) => (page.live?.[name] ?? '').length
  const columns: Column<SeoPage>[] = [
    { key: 'title', label: 'Page', by: (page) => page.title, show: (page) => <div className="names"><State state={page.state} /><div><a href={`${pagePath(page.id)}?tab=search`} tabIndex={-1}>{page.title}</a><small>{page.path}</small></div></div> },
    { key: 'path', label: 'Address', leaves: 'early', off: true, by: (page) => page.path, show: (page) => <span className="path">{page.path}</span> },
    { key: 'length', label: 'Title', leaves: 'phone', by: (page) => long(page, 'title'), show: (page) => <span title={page.live!.title}><Fill of={long(page, 'title')} most={FITS.title} /></span> },
    { key: 'description', label: 'Description', leaves: 'phone', by: (page) => long(page, 'description'), show: (page) => long(page, 'description') ? <span title={page.live!.description}><Fill of={long(page, 'description')} most={FITS.description} /></span> : <span className="waits">Empty</span> },
    { key: 'in', label: 'Links in', leaves: 'early', by: (page) => page.linksIn, show: (page) => page.linksIn },
    { key: 'out', label: 'Links out', leaves: 'early', by: (page) => page.linksOut, show: (page) => page.linksOut },
    { key: 'words', label: 'Words', leaves: 'early', by: (page) => page.words ?? -1, show: (page) => page.words?.toLocaleString() },
    { key: 'todo', label: 'To do', leaves: 'phone', by: (page) => -problems(page) * 1000 - ideas(page), show: (page) => problems(page) ? <span className="waits">{problems(page)} to fix</span> : ideas(page) > 0 && count(ideas(page), 'idea') },
  ]
  const views: View<SeoPage>[] = [
    { key: 'all', label: 'All', has: () => true },
    { key: 'todo', label: 'Something to do', has: (page) => problems(page) + ideas(page) > 0 },
    { key: 'alone', label: 'Few links in', has: (page) => page.linksIn < 2 && page.path !== '/' },
    ...(report.pages.some((page) => page.live?.hidden) ? [{ key: 'hidden', label: 'Kept out of search', has: (page) => !!page.live?.hidden }] satisfies View<SeoPage>[] : []),
  ]
  return <Table id="seo-pages" one="page" many="pages" rows={report.pages.filter((page) => page.live)} columns={columns} views={views} name={(page) => page.title} words={(page) => `${page.title} ${page.path} ${Object.values(wordsOf(page)).join(' ')}`} open={(page) => `${pagePath(page.id)}?tab=search`} go={go}
    empty={<div className="empty"><strong>No pages have been checked yet</strong><p>Each page is here once it’s live and Wiblet has read it.</p></div>} />
}

const REDIRECTS = '/seo/redirects'
function Redirects({ now: { redirects, missing }, went, from, write, changing, failed, go }: { now: Addresses; went: (now: Addresses) => void; from: string | undefined; write: (from: string | undefined) => void; /** The old address of the one that someone opened. */ changing: string | undefined; failed: (failure: ApiError | undefined) => void; go: (path: string) => void }) {
  type Redirect = Addresses['redirects'][number] & { id: string }
  const [all, setAll] = useState(false)
  /** What was just done, for as long as nothing else is. */
  const [undo, setUndo] = useState<{ said: string; run: () => Promise<Addresses | undefined> }>()
  const act = (work: () => Promise<Addresses | undefined>, then?: { said: string; run: () => Promise<Addresses | undefined> }) => { failed(undefined); setUndo(undefined); void work().then((next) => { if (next) went(next); setUndo(then) }, failed) }
  const each = async <One,>(all: One[], ask: (one: One) => Promise<Addresses>) => { let last: Addresses | undefined; for (const one of all) last = await ask(one); return last }
  const remove = (paths: string[]) => {
    const were = redirects.filter((one) => paths.includes(one.from))
    act(() => each(paths, (path) => call('remove_redirect', { from: path })), were.length ? { said: were.length === 1 ? `The redirect from ${were[0]!.from} is gone.` : `${were.length} redirects are gone.`, run: () => each(were, ({ from, to }) => call('add_redirect', { from, ...(to !== null && { to }) })) } : undefined)
  }
  const pathOf = (one: Redirect) => `${REDIRECTS}?change=${encodeURIComponent(one.from)}`
  const open = redirects.find((one) => one.from === changing)
  const moved = (one: Redirect) => one.by === 'Wiblet'
  const columns: Column<Redirect>[] = [
    { key: 'from', label: 'Old address', by: (one) => one.from, show: (one) => <div className="names"><div><strong className="path">{one.from}</strong><small>{one.to ? `To ${one.to}` : 'Gone for good'}. {moved(one) ? 'It moved' : `By ${one.by}`}, {ago(one.at)}</small></div></div> },
    { key: 'to', label: 'Leads to', leaves: 'phone', by: (one) => one.to ?? '', show: (one) => one.to === null ? 'Gone for good' : <span className="path">{one.to}</span> },
    { key: 'why', label: 'Why', leaves: 'early', by: (one) => (moved(one) ? 0 : 1), show: (one) => moved(one) ? 'It moved' : 'Someone set it' },
    { key: 'at', label: 'Who and when', leaves: 'phone', by: (one) => one.at, show: (one) => <Who name={one.by} at={one.at} /> },
    { key: 'remove', label: '', show: (one) => <button type="button" className="button calm small" aria-label={`Remove the redirect from ${one.from}`} title="Remove" onClick={() => remove([one.from])}><Icon name="remove" /></button> },
  ]
  return <>
    {from !== undefined && <RedirectPanel key={from} from={from} done={(next) => { if (next) went(next); setUndo(undefined); write(undefined) }} />}
    {open && from === undefined && <RedirectPanel key={open.from} was={open} moved={moved({ ...open, id: open.from })} from={open.from} done={(next, now) => {
      const { from: old, to } = open
      if (next) went(next)
      if (next && now) setUndo({ said: `The redirect from ${now} is changed.`, run: () => call('change_redirect', { from: now, new_from: old, ...(to === null ? { gone: true } : { to }) }) })
      go(REDIRECTS)
    }} />}
    {undo && <p className="done-line" role="status">{undo.said} <button type="button" className="button small" onClick={() => act(undo.run)}>Undo</button></p>}
    {missing.length > 0 && <section className="lost">
      <h2>Visitors didn’t find</h2>
      <ul className="inner">{missing.slice(0, all ? undefined : 4).map((one) => (
        <li key={one.path}><div><strong className="path">{one.path}</strong><span>{one.count === 1 ? 'Once' : `${one.count} times`}, last {ago(one.last)}{one.from && <>. Linked from <span className="path">{one.from}</span></>}</span></div>
          <div className="actions"><button type="button" className="button" aria-label={`Send visitors of ${one.path} somewhere`} onClick={() => write(one.path)}>Send them somewhere</button><button type="button" className="button calm small" aria-label={`Leave ${one.path} out`} title="Leave it out" onClick={() => remove([one.path])}><Icon name="close" /></button></div></li>
      ))}</ul>
      {missing.length > 4 && !all && <button type="button" className="plain" onClick={() => setAll(true)}>Show all {missing.length}</button>}
    </section>}
    <p className="help">Redirects work at once, on the live website. They don’t wait for Publish.</p>
    <Table id="redirects" one="redirect" many="redirects" rows={redirects.map((one) => ({ ...one, id: one.from }))} columns={columns} go={go} open={pathOf} edit={(one) => ({ path: pathOf(one), label: 'Change' })} name={(one) => one.from} words={(one) => `${one.from} ${one.to ?? ''} ${one.by}`}
      views={[{ key: 'all', label: 'All', has: () => true }, { key: 'moved', label: 'Moved by themselves', has: moved }, { key: 'added', label: 'Set by someone', has: (one) => !moved(one) }]}
      chosen={(picked) => <button type="button" className="button" onClick={() => remove(picked.map((one) => one.from))}>Remove {count(picked.length, 'redirect')}</button>}
      empty={<div className="empty"><strong>No redirects yet</strong><p>When a page or a post moves, its old address leads to the new one by itself. Add one for anything else, such as an address from an older website.</p><button type="button" className="button main" onClick={() => write('')}><Icon name="add" /> New redirect</button></div>} />
  </>
}

/** A new one, or one that's there already. */
function RedirectPanel({ from, was, moved, done }: { from: string; was?: Addresses['redirects'][number]; /** Wiblet added it when a page moved. */ moved?: boolean; done: (next?: Addresses, now?: string) => void }) {
  const [old, setOld] = useState(from)
  const [to, setTo] = useState(was?.to ?? '')
  const [gone, setGone] = useState(was?.to === null)
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const send = (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setFailure(undefined)
    if (was) call('change_redirect', { from, ...(old !== from && { new_from: old }), ...(gone ? { gone: true } : { to }) }).then((next) => done(next, next.changed), setFailure).finally(() => setBusy(false))
    else call('add_redirect', { from: old, ...(!gone && { to }) }).then((next) => done(next), setFailure).finally(() => setBusy(false))
  }
  const box = { spellCheck: false, autoCapitalize: 'none', autoComplete: 'off' }
  return (
    <Panel title={was ? 'Change this redirect' : 'New redirect'} shut={() => done()}>
      <form onSubmit={send}>
        <div>
          {moved && <p className="help">Wiblet added this when a page moved. What you set here stays, unless a page gets this address again.</p>}
          {from && !was ? <p>Visitors asked for <span className="path">{from}</span>, and there’s nothing there.</p> : <div className="field"><label htmlFor="old">Old address</label><input id="old" value={old} required placeholder="/old-page" {...box} onChange={({ target }) => setOld(target.value)} /></div>}
          {!gone && <div className="field"><label htmlFor="to">Leads to</label><input id="to" value={to} required placeholder="/new-page or https://" {...box} onChange={({ target }) => setTo(target.value)} /></div>}
          <div className="field toggle"><input id="gone" type="checkbox" checked={gone} aria-describedby="gone-help" onChange={({ target }) => setGone(target.checked)} /><label htmlFor="gone">It’s gone for good</label><p className="help" id="gone-help">Search engines drop it sooner than one that’s only not found.</p></div>
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={busy || !!was && old === from && (gone ? was.to === null : was.to === to)}>{was ? 'Save' : 'Add it'}</button><button type="button" className="button" onClick={() => done()}>Cancel</button></div>
      </form>
    </Panel>
  )
}
