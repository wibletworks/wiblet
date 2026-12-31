// Everything that visitors don't see yet, code and content together. A short overview first, and one button that puts it live.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Deploys } from '../src/deploys.ts'
import type { ChangeWaiting, Publishing } from '../src/publishing.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { Commits, words } from './Commits.tsx'
import { editPath } from './PagesTable.tsx'
import { FIELD, pathsOf } from './page-typing.ts'
import { ready } from './Preview.tsx'
import { ago, Art, count, exactly, Icon, Notice, OutOfDate, useLook, websiteTrouble } from './parts.tsx'

type Waiting = Answer<'waiting_changes'>
const CODE = 'code'
/** What someone ticked or unticked, and what they'd ticked in a list before they came here. It's here so that it's the same after they've been in the editor. */
let ticks: { chosen: Record<string, boolean>; only: string[] | undefined } = { chosen: {}, only: undefined }
const list = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

export function Publish({ path, onServer, waits, go }: { path: string; onServer: boolean; /** How many changes. */ waits: number | undefined; go: (path: string) => void }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const [most, setMost] = useState(30)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => setBusy(undefined)) }
  // Only a server has commits. On someone's own computer, the website follows its code.
  const { off } = useLook(() => call('deploys', { commits: most }), setNow, 3, !onServer || !!busy)
  /** The change that someone looks at by itself, with the page before and after it. */
  const seeing = /^\/publish\/changes\/([^/]+)$/.exec(path)?.[1]
  const tab = path === '/publish/commits' && onServer ? 'commits' : 'waiting'
  return (
    <div className={seeing ? 'seeing' : 'screen publish'}>
      {!seeing && <div className="top"><h1>Publish</h1>{now?.test?.now && <a className="button" href={now.test.link} target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</div>}
      {!seeing && onServer && <nav className="tabs" aria-label="Publish"><a href="/publish" aria-current={tab === 'waiting' ? 'page' : undefined}>Waiting{!!waits && <> <span className="many">{waits}</span></>}</a><a href="/publish/commits" aria-current={tab === 'commits' ? 'page' : undefined}>Commits{!!now?.newCommits && <> <span className="many">{now.newCommits} new</span></>}</a></nav>}
      {tab === 'commits' && now && <OutOfDate off={off} />}
      {tab === 'waiting' ? <WaitingChanges deploys={now} onServer={onServer} seeing={seeing && decodeURIComponent(seeing)} go={go} /> : now ? <Commits now={now} act={act} busy={busy} failure={failure} more={() => setMost(most + 60)} /> : off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />}
    </div>
  )
}

function WaitingChanges({ deploys, onServer, seeing, go }: { deploys: Deploys | undefined; onServer: boolean; seeing: string | undefined; go: (path: string) => void }) {
  const [now, setNow] = useState<Waiting>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<'publish' | 'undo' | 'toss'>()
  const [asking, setAsking] = useState(false)
  const [chosen, choose] = useState(ticks.chosen)
  /** Without it, everything starts with a tick. */
  const [only, setOnly] = useState(() => new URLSearchParams(location.search).get('only')?.split(',').map(decodeURIComponent) ?? ticks.only)
  ticks = { chosen, only }
  const everything = () => { if (location.pathname === '/publish') history.replaceState(null, '', '/publish'); setOnly(undefined); choose({}) }
  const [open, setOpen] = useState<Set<string>>(new Set())
  /** What someone just put back to what's live, so that they can have it again. */
  const [tossed, setTossed] = useState<{ id: string; title: string; revision: number; content: Record<string, unknown> }[]>([])
  /** Each draft as it was when it was first on this screen. */
  const first = useRef(new Map<string, number>())
  const take = (answer: Waiting) => { for (const { id, revision } of answer.changes) if (!first.current.has(id)) first.current.set(id, revision); setNow(answer) }
  const { off } = useLook(() => call('waiting_changes', {}), take, 3, !!busy)
  if (!now) return off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" aria-busy="true" />

  const { code, building, changes, publishing, last, website } = now
  const byId = new Map(changes.map((one) => [one.id, one]))
  const codeStuck = !!code?.problems?.length
  /** Whoever goes back is in a hurry, and what's being written has nothing to do with it. */
  const goesBack = !!code?.goesBack
  const wants = (id: string, otherwise: boolean) => chosen[id] ?? (!only ? otherwise : id === CODE ? otherwise && changes.some((one) => only.includes(one.id) && one.needsCode === 'all') : only.includes(id))
  const takesCode = !!code && wants(CODE, !codeStuck)
  /** Why it can't go now, if it can't. */
  const stuck = (one: ChangeWaiting, on: string[] = []): string | undefined => {
    if (one.problems.length) return 'Fix this first'
    if (one.needsCode === 'all' && !takesCode) return 'Needs the code'
    const other = one.needs.find(({ id }) => !on.includes(id) && (!byId.has(id) || !goes(byId.get(id)!, [...on, one.id])))
    return other && `Shows “${other.title}”, which isn’t going`
  }
  const goes = (one: ChangeWaiting, on: string[] = []): boolean => wants(one.id, one.kind !== 'back' && !goesBack) && !stuck(one, on)
  const going = changes.filter((one) => goes(one))
  const toFix = changes.filter((one) => one.problems.length)
  const all = going.length + (takesCode ? 1 : 0)
  const act = (what: 'publish' | 'undo' | 'toss', work: Promise<Waiting>) => { setBusy(what); setFailure(undefined); work.then((answer) => { if (what !== 'toss') { first.current.clear(); everything(); setTossed([]) } take(answer) }, setFailure).finally(() => { setBusy(undefined); setAsking(false) }) }
  const publish = () => act('publish', call('publish_changes', { ...(takesCode && { build: code!.build }), pages: going.map(({ id, revision }) => ({ page: id, revision })) }))
  const toss = (one: ChangeWaiting) => act('toss', call('discard_draft', { page: one.id, revision: one.revision }).then(({ discarded, revision }) => { first.current.delete(one.id); setTossed((was) => [...was.filter(({ id }) => id !== one.id), { id: one.id, title: one.title, revision, content: discarded }]); return call('waiting_changes', {}) }))
  const untoss = ({ id, revision, content }: (typeof tossed)[number]) => act('toss', call('save_draft', { page: id, revision, changes: content }).then(() => { first.current.delete(id); setTossed((was) => was.filter((one) => one.id !== id)); return call('waiting_changes', {}) }))
  const firstTime = !!code?.first
  const nothing = !code && !changes.length

  const button = <button type="button" className="button main" disabled={!all || !!busy || !!publishing || !website.on} onClick={publish}>{busy === 'publish' || publishing ? 'Publishing…' : firstTime && takesCode ? 'Put the website live' : all ? `Publish ${count(all, 'change')}` : 'Nothing ticked'}</button>

  const tick = (id: string, on: boolean) => choose({ ...chosen, [id]: on })
  const flip = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const kept = changes.length - going.length - toFix.length

  if (seeing) {
    const at = changes.findIndex((one) => one.id === seeing)
    const one = changes[at]
    if (!one) return <div className="empty"><strong>That isn’t waiting any more</strong><p>Someone published it or put it back.</p><a className="button main" href="/publish">Back to Publish</a></div>
    return <Compare one={one} at={at} all={changes} on={goes(one)} why={stuck(one)} busy={!!busy} website={website} tick={(on) => tick(one.id, on)} go={go} many={all} of={changes.length + (code ? 1 : 0)} live={last?.id ?? ''} after={code && !takesCode ? 'With the code in Wiblet, which isn’t ticked' : 'After you publish'} />
  }

  const trouble = failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>
  return <>
    <OutOfDate off={off} />
    {trouble}
    {!website.on && <Notice title={websiteTrouble(website)}><p>{website.message}</p></Notice>}
    {publishing && <p className="note" role="status">{publishing.by} is publishing: {publishing.pages.length + (publishing.code ? 1 : 0)} of {publishing.of} done.</p>}
    {only && <p className="note">Only what you ticked in the list is ticked here{takesCode && chosen[CODE] === undefined && ', and the code that it needs'}. <button type="button" className="plain" onClick={everything}>Tick everything</button></p>}
    {tossed.map((one) => <p key={one.id} className="note" role="status">“{one.title}” says what visitors see again. <button type="button" className="plain" autoFocus onClick={() => { if (!busy) untoss(one) }}>Undo</button></p>)}
    {last && <Last last={last} url={website.url} asking={asking} busy={!!busy} ask={setAsking} undo={() => act('undo', call('undo_publish', { publish: last.id }))} />}
    {nothing ? <>
      <div className="empty">
        <Art name="pages" />
        <strong>Nothing is waiting</strong>
        <p>{website.notLive ? 'Nothing is live yet, and there’s nothing to publish either.' : 'Visitors see everything that’s in here. When someone edits a page or brings in a commit, it waits here until you publish it.'}</p>
        {website.notLive && <a className="button main" href="/settings/repository">Connect the repository</a>}
      </div>
      <InGit deploys={deploys} building={building} />
    </> : <div className="with-sum">
     <div>
      {changes.length > 0 && <>
        <h2 className="first">Content <small>{count(changes.length, 'page')}</small></h2>
        {goesBack && <p className="help">These aren’t ticked, because the code goes back.</p>}
        <ul className="changes">{changes.map((one) => {
          const why = stuck(one)
          const [problem] = one.problems
          return (
            <Row key={one.id} id={one.id} on={goes(one)} fixed={!!why || !!busy} tick={(on) => tick(one.id, on)} open={open.has(one.id)} flip={() => flip(one.id)} title={one.title}
              said={problem ? <span className="trouble">{problem.label}: {problem.message}{one.problems.length > 1 && ` And ${one.problems.length - 1} more.`}</span> : why ? `${why}.` : <>{what(one)}{one.needsCode === 'some' && !takesCode && '. Some of it needs the code, and waits'}</>}
              who={one.editedAt && <><span title={exactly(one.editedAt)}>{one.editedBy}, {ago(one.editedAt)}</span>{first.current.get(one.id) !== one.revision && <span>Changed while you were looking</span>}</>}>
              {one.fields.length > 0 ? <Fields fields={one.fields} /> : <p>{one.kind === 'back' ? 'Someone took it down before. Publishing it puts it back.' : 'Visitors can’t see this page yet, so all of it is new.'}</p>}
              <div className="actions">
                <a className="button" href={`/publish/changes/${encodeURIComponent(one.id)}`}>{one.kind === 'changed' ? 'See before and after' : 'See the page'}</a>
                <a className="button" href={editPath(one.id)} aria-label={problem ? `Fix ${one.title}` : `Edit ${one.title}`}>{problem ? 'Fix it' : 'Edit'}</a>
                {one.kind === 'changed' && <button type="button" className="button calm" disabled={!!busy} onClick={() => toss(one)}>Discard these changes</button>}
              </div>
            </Row>
          )
        })}</ul>
      </>}
      {(code || onServer && website.on) && <h2 className={changes.length ? undefined : 'first'}>Code <small>{code ? 'In Wiblet, and not live yet' : ''}</small></h2>}
      {code ? <ul className="changes">
        <Row id={CODE} on={takesCode} fixed={!!busy} tick={(on) => tick(CODE, on)} open={open.has(CODE)} flip={() => flip(CODE)} title={code.message || 'The code in Wiblet'}
          said={<span className="when" title={exactly(code.committedAt)}>{[code.commit.slice(0, 7), code.commits.length > 1 && `with ${count(code.commits.length - 1, 'other commit')}`].filter(Boolean).join(', ')}</span>}
          who={<span title={exactly(code.committedAt)}>{[code.author, ago(code.committedAt)].filter(Boolean).join(', ')}</span>}
          warns={<>
            {codeStuck && <p className="trouble">{list(code.problems!.map(({ path }) => path))} {code.problems!.length === 1 ? 'fails' : 'fail'} on the draft website with this code. {code.problems![0]!.message} The live website tries every page itself first, and stays as it is if one fails there too.</p>}
            {code.goesBack && <p className="trouble">This is older than what’s live. Visitors lose {count(code.goesBack.length, 'commit')}: {list(code.goesBack.slice(0, 3).map(({ message }) => `“${message}”`))}{code.goesBack.length > 3 && ' and more'}.</p>}
            {code.takesAway.length > 0 && <p className="trouble">It doesn’t have {list(code.takesAway.map(({ title }) => `“${title}”`))}. Visitors get “not found” there. What {code.takesAway.length === 1 ? 'it says' : 'they say'} is kept, and comes back with the code.</p>}
            {code.hides.map(({ id, title, fields }) => <p key={id} className="trouble">“{title}” no longer shows {list(fields)}. The words are kept.</p>)}
          </>}>
          {code.adds.length > 0 && <p>Adds {list(code.adds.map(({ title }) => `“${title}”`))}.</p>}
          {code.gains.length > 0 && <p>New fields: {code.gains.map(({ title, fields }) => `${list(fields)} on “${title}”`).join(', ')}.</p>}
          {!code.adds.length && !code.gains.length && <p>The pages and their fields stay the same. It may still change how they look.</p>}
          {code.commits.length > 0 && <ul className="inside">{code.commits.map((one) => <li key={one.commit}>{one.message} <span className="when">{one.author}, {ago(one.committedAt)}</span></li>)}</ul>}
        </Row>
      </ul> : onServer && website.on && <p className="help">Visitors have the same code as this.</p>}
      <InGit deploys={deploys} building={building} />
     </div>
     <section className="sum" aria-label="What goes live">
       <h2>{firstTime && takesCode ? 'All of it goes live at once' : all ? `${count(all, 'change')} ${all === 1 ? 'goes' : 'go'} live${all === 1 ? '' : ' together'}` : 'Pick what goes live'}</h2>
       {firstTime && <p>Your website isn’t live yet. This puts all of it up at once: its code and {count(going.length, 'page')}.</p>}
       <ul>
         {code && !codeStuck && <li><Icon name="check" /> Every page draws with this code</li>}
         {codeStuck && <li data-bad><Icon name="warning" /> The code has a page that fails</li>}
         {toFix.length > 0 && <li data-bad><Icon name="warning" /> {toFix.length === 1 ? '1 page needs' : `${toFix.length} pages need`} fixing first</li>}
         {kept > 0 && <li><Icon name="history" /> {count(kept, 'page')} {kept === 1 ? 'keeps' : 'keep'} waiting</li>}
       </ul>
       {button}
       <p className="help">{firstTime ? 'You can change anything afterwards.' : 'You can undo it in one go.'}</p>
     </section>
    </div>}
  </>
}

/** What's different, in a few words. */
const what = ({ kind, fields }: ChangeWaiting) => (kind === 'new' ? 'New' : kind === 'back' ? 'Taken down before' : fields.length < 4 ? `${list(fields.map(({ label }) => label))} changed` : `${fields.length} things changed`)

/** One change. A press shows what's in it, right here. */
function Row({ id, on, fixed, tick, open, flip, title, said, who, warns, children }: { id: string; on: boolean; /** Nobody can tick it now. */ fixed: boolean; tick: (on: boolean) => void; open: boolean; flip: () => void; title: string; said: ReactNode; who: ReactNode; warns?: ReactNode; children: ReactNode }) {
  return (
    <li data-off={!on || undefined}>
      <input type="checkbox" checked={on} disabled={fixed} aria-label={`Publish ${title}`} onChange={({ target }) => tick(target.checked)} />
      <button type="button" className="opens" aria-expanded={open} aria-controls={`in-${id}`} onClick={flip}><span><strong>{title}</strong><span>{said}</span></span>{who && <span className="by-who">{who}</span>}<Icon name={open ? 'up' : 'down'} /></button>
      {(warns || open) && <div className="in" id={`in-${id}`}>{warns}{open && children}</div>}
    </li>
  )
}

/** What's in git and not in Wiblet yet. It isn't something to publish. */
function InGit({ deploys, building }: { deploys: Deploys | undefined; building: Waiting['building'] }) {
  if (building) return <p className="help after">A commit is being brought in, “{building.message || building.commit.slice(0, 7)}”. This list changes once it’s there.</p>
  const newest = deploys?.newCommits ? deploys.commits.find((one) => one.isNew) : undefined
  return newest && <div className="new-in-git"><Icon name="deploy" /><p><strong>{deploys!.newCommits === 1 ? '1 new commit' : `${deploys!.newCommits} new commits`} in git.</strong> {words(newest)}. Nothing changes here until you bring it in.</p><a className="button" href="/publish/commits">See {deploys!.newCommits === 1 ? 'it' : 'them'}</a></div>
}

/** One change by itself: the page that visitors have, beside the one they'd get. */
function Compare({ one, at, all, on, why, busy, website, tick, go, many, of, live, after }: { one: ChangeWaiting; at: number; all: ChangeWaiting[]; on: boolean; why: string | undefined; busy: boolean; website: Waiting['website']; tick: (on: boolean) => void; go: (path: string) => void; many: number; of: number; /** Which publish visitors have. */ live: string; after: string }) {
  const [view, setView] = useState<'both' | 'before' | 'after'>('both')
  const to = (other: ChangeWaiting | undefined) => { if (other) go(`/publish/changes/${encodeURIComponent(other.id)}`) }
  const beside = (other: ChangeWaiting | undefined, name: string, icon: 'up' | 'down') => <button type="button" className="button calm small" aria-label={name} title={name} aria-disabled={!other} onClick={() => to(other)}><Icon name={icon} /></button>
  const next = all[at + 1]
  const [problem] = one.problems
  const fields = one.fields.map(({ field }) => field)
  return <>
    <p className="crumb"><a href="/publish">Publish</a> <span aria-hidden="true">/</span> <span>{one.title}</span><span className="neighbours">{at + 1} of {all.length} {beside(all[at - 1], 'The one before', 'up')}{beside(next, 'The next one', 'down')}</span></p>
    <header>
      <h1>{one.title}</h1>
      <span className="help">{what(one)}{one.editedAt && <span title={exactly(one.editedAt)}>, {ago(one.editedAt)}, by {one.editedBy}</span>}</span>
      <div className="seg" role="group" aria-label="Show">{([['both', 'Side by side'], ['before', 'Before'], ['after', 'After']] as const).map(([name, label]) => <button key={name} type="button" aria-pressed={view === name} onClick={() => setView(name)}>{label}</button>)}</div>
    </header>
    {problem && <Notice title="It can’t go live yet"><p>{problem.label}: {problem.message} The others can go without it.</p></Notice>}
    {!website.on && <Notice title={websiteTrouble(website)}><p>{website.message}</p></Notice>}
    <div className="both" data-view={view}>
      {view !== 'after' && (one.kind === 'changed' ? <Drawn key={`${one.id} live`} label="Live now" id={one.id} live stamp={live} fields={fields} website={website} /> : <figure><figcaption>Live now</figcaption><div className="not-there">{one.kind === 'back' ? 'Someone took this page down, so visitors can’t see it.' : 'Visitors can’t see this page yet.'}</div></figure>)}
      {view !== 'before' && <Drawn key={one.id} label={after} id={one.id} stamp={String(one.revision)} fields={fields} website={website} />}
    </div>
    <div className="dock">
      <label><input type="checkbox" checked={on} disabled={!!why || busy} onChange={({ target }) => tick(target.checked)} /> {why ?? 'Goes live with the rest'}</label>
      <span className="help">{many} of {of} ticked</span>
      <a className="button" href={editPath(one.id)}>{problem ? 'Fix it' : 'Edit'}</a>
      {next ? <button type="button" className="button main" onClick={() => to(next)}>Next change</button> : <a className="button main" href="/publish">Back to the list</a>}
    </div>
  </>
}

const WIDE = 1280
/** The page as the website draws it, with a line around what's different. It starts at the first of those. */
function Drawn({ label, id, live, stamp, fields, website }: { label: string; id: string; live?: true; stamp: string; fields: string[]; website: Waiting['website'] }) {
  const [html, setHtml] = useState<string>()
  const [failure, setFailure] = useState<ApiError>()
  const [size, setSize] = useState({ width: WIDE / 2, height: 600 })
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let here = true
    let again: ReturnType<typeof setTimeout> | undefined
    call('preview_page', { page: id, ...(live && { live }) }).then((answer) => { if (here) { setHtml(answer.html); setFailure(undefined) } }, (error: ApiError) => {
      if (!here) return
      setFailure(error)
      if (['website_off', 'admin_off', 'fault'].includes(error.code)) again = setTimeout(() => setTries((count) => count + 1), 3000)
    })
    return () => { here = false; clearTimeout(again) }
  }, [id, live, stamp, website.on, website.codeVersion, tries])
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => { if (entry?.contentRect.width) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }) })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  // On a narrow box the page is drawn as a phone would.
  const wide = size.width < 480 ? 390 : WIDE
  const scale = size.width / wide
  const loaded = () => {
    const page = frame.current?.contentDocument
    const changed = [...page?.querySelectorAll<HTMLElement>(`[${FIELD}]`) ?? []].filter((one) => pathsOf(one).some((at) => fields.some((field) => at === field || at.startsWith(`${field}.`))))
    for (const one of changed) { one.style.outline = '2px solid #c98a1b'; one.style.outlineOffset = '4px' }
    // It's for looking at. Links go nowhere, and the keyboard doesn't stop at each one.
    for (const one of page?.querySelectorAll<HTMLElement>('a, button, input, select, textarea') ?? []) one.tabIndex = -1
    page?.addEventListener('click', (event) => event.preventDefault())
    // Only the page inside moves, not this screen.
    if (changed[0] && page) page.documentElement.scrollTop = changed[0].getBoundingClientRect().top + page.documentElement.scrollTop - 120
  }
  return <figure><figcaption>{label}</figcaption><div ref={box} aria-busy={!html && !failure}>{failure ? <p className="not-there">{failure.message}</p> : html && <iframe ref={frame} title={label} sandbox="allow-same-origin" srcDoc={ready(html, website.url)} onLoad={loaded} style={{ width: wide, height: size.height / scale, transform: `scale(${scale})` }} />}</div></figure>
}

/** What a page said and says, field by field. */
export const Fields = ({ fields }: { fields: ChangeWaiting['fields'] }) => <dl className="differences">{fields.map(({ field, label, live, draft }) => <div key={field}><dt>{label}</dt><dd>{live ? <del>{live}</del> : <span className="when">Nothing before</span>}</dd><dd>{draft ? <ins>{draft}</ins> : <span className="when">Nothing now</span>}</dd></div>)}</dl>

function Last({ last, url, asking, busy, ask, undo }: { last: Publishing & { canUndo: boolean }; url: string; asking: boolean; busy: boolean; ask: (on: boolean) => void; undo: () => void }) {
  const what = list([...(last.code ? ['the code'] : []), ...(last.pages.length > 3 ? [count(last.pages.length, 'page')] : last.pages.map(({ title }) => title))])
  return (
    <div className="last">
      <p>{last.failed ? <>Nothing went live. <span className="trouble said-by">{last.failed}</span></> : last.undone ? <>{last.undone.by} undid the last publish, {ago(last.undone.at)}.</> : what ? <>{last.by} published {what}, <span title={exactly(last.at)}>{ago(last.at)}</span>. <a href={url} target="_blank" rel="noreferrer">Open the website <Icon name="external" /></a></> : <>Nothing went live when {last.by} last published, {ago(last.at)}.</>}</p>
      {last.left.length > 0 && <ul>{last.left.map(({ id, title, message }) => <li key={id} className="trouble"><strong>{title}</strong> stayed as it was. {message}</li>)}</ul>}
      {last.canUndo && <div className="actions">{asking
        ? <><button type="button" className="button stop" autoFocus disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo it'}</button><button type="button" className="button" disabled={busy} onClick={() => ask(false)}>Cancel</button><span className="help">Visitors see what they saw before {last.code && !last.code.before ? 'these pages. The code stays' : 'it'}. The drafts stay as they are.</span></>
        : <button type="button" className="button" disabled={busy} onClick={() => ask(true)}>Undo all of it</button>}</div>}
    </div>
  )
}
