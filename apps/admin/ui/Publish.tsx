// Everything that visitors don't see yet, code and content together. A short overview first, and one button that puts it live.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Deploys } from '../src/deploys.ts'
import type { ChangeWaiting, Publishing, WordsAsked } from '../src/publishing.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { Commit, Commits, commitPath, Sha, words } from './Commits.tsx'
import { editPath, pagePath } from './PagesTable.tsx'
import { FIELD, pathsOf } from './page-typing.ts'
import { CODE, pick, pickAll, type Picks } from './picks.ts'
import { Picture } from './Picture.tsx'
import { takeIt } from './Fields.tsx'
import { ready } from './Preview.tsx'
import { Addresses, ago, Art, byWhom, count, exactly, Fact, Icon, Notice, Opens, OutOfDate, useLook, websiteTrouble, Who } from './parts.tsx'

type Waiting = Answer<'waiting_changes'>
type Site = Answer<'list_pages'> | undefined
/** A draft that someone just put back to what's live, so that they can have it again. */
interface Tossed { id: string; title: string; revision: number; content: Record<string, unknown> }
/** What someone ticked or unticked, and the drafts they put back. It's here so that it's the same after they've been in the editor. */
let ticks: { picks: Picks; tossed: Tossed[] } = { picks: { chosen: {} }, tossed: [] }
/** Moves the keyboard to something that takes the place of what was pressed. */
const grab = (one: HTMLElement | null) => one?.focus()
const list = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

export function Publish({ path, onServer, waits, go, site }: { path: string; onServer: boolean; /** How many changes. */ waits: number | undefined; go: (path: string) => void; site: Site }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const [most, setMost] = useState(30)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => setBusy(undefined)) }
  useEffect(() => setFailure(undefined), [path])
  // Only a server has commits. On someone's own computer, the website follows its code.
  const { off } = useLook(() => call('deploys', { commits: most }), setNow, 3, !onServer || !!busy)
  /** The change that someone looks at by itself, with the page before and after it. */
  const seeing = /^\/publish\/changes\/([^/]+)$/.exec(path)?.[1]
  const commit = onServer ? /^\/publish\/commits\/([^/]+)$/.exec(path)?.[1] : undefined
  if (seeing) return <div className="seeing"><WaitingChanges deploys={now} onServer={onServer} seeing={decodeURIComponent(seeing)} go={go} site={site} /></div>
  const broken = off && <div className="inside-tab"><Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice></div>
  if (commit) return now ? <Commit key={commit} commit={commit} now={now} act={act} busy={!!busy} failure={failure} /> : broken || <Loading />
  const isSetUp = !!now?.repository && now.builds.some(({ id }) => id === now.test?.now || id === now.live.now)
  const tab = (to: string, name: string, many?: ReactNode) => <a href={to} aria-current={path === to ? 'page' : undefined}>{name}{many !== undefined && <span className="many">{many}</span>}</a>
  return (
    <div className="list-screen">
      <header><h1>Publish</h1>{now?.test?.now && <a className="button" href="/open-draft" target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</header>
      <nav className="views" aria-label="Publish">{tab('/publish', 'Waiting', waits)}{onServer && tab('/publish/commits', 'Commits', now?.newCommits ? `${now.newCommits} new` : undefined)}{tab('/publish/before', 'Went live before')}</nav>
      {path === '/publish/before' ? <Before go={go} onServer={onServer} />
        : path === '/publish/commits' && onServer ? !now ? broken || <Loading /> : <>
          <OutOfDate off={off} />
          {isSetUp ? <div className="commits"><Commits now={now} go={go} act={act} busy={!!busy} failure={failure} more={() => setMost(Math.min(300, most + 60))} /></div> : <div className="rows"><div className="empty"><Art name="compositor" /><strong>{now.repository ? 'Wiblet is setting up the website' : 'There’s no repository yet'}</strong><p>{now.repository ? 'Its commits show up here once that’s done.' : 'Connect the website’s repository, and its commits show up here.'}</p><a className="button main" href="/settings/repository">{now.repository ? 'See how it’s going' : 'Connect the repository'}</a></div></div>}
        </> : <div className="inside-tab publish"><WaitingChanges deploys={now} onServer={onServer} seeing={undefined} go={go} site={site} /></div>}
    </div>
  )
}

const Loading = () => <div className="inside-tab" aria-busy="true"><div className="waiting" /><div className="waiting" /><div className="waiting" /></div>

function WaitingChanges({ deploys, onServer, seeing, go, site }: { deploys: Deploys | undefined; onServer: boolean; seeing: string | undefined; go: (path: string) => void; site: Site }) {
  const [latest, setNow] = useState<Waiting>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<'publish' | 'undo' | 'toss' | 'choose'>()
  const [asking, setAsking] = useState(false)
  /** The addresses that someone was shown, and pressed Publish. */
  const [sure, setSure] = useState<string>()
  /** The list as it was when someone pressed Publish, so that each row can say where it's got to. */
  const [held, hold] = useState<Waiting>()
  /** The publish that someone just did here. */
  const [did, setDid] = useState<string>()
  const [picks, choose] = useState<Picks>(() => { const only = new URLSearchParams(location.search).get('only')?.split(',').map(decodeURIComponent); return only ? { ...ticks.picks, only } : ticks.picks })
  const [tossed, setTossed] = useState(ticks.tossed)
  ticks = { picks, tossed }
  const plainAddress = () => { if (location.pathname === '/publish') history.replaceState(null, '', '/publish') }
  const startOver = () => { plainAddress(); choose({ chosen: {} }); setTossed([]) }
  /** Whether the code goes along in what's being published now. */
  const [sending, send] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  /** Each draft as it was when it was first on this screen. */
  const first = useRef(new Map<string, number>())
  const take = (answer: Waiting) => {
    for (const { id, revision } of answer.changes) if (!first.current.has(id)) first.current.set(id, revision)
    // A publish that started before someone went to another tab has ended, and what it took is no longer ticked.
    const went = latest?.publishing && !answer.publishing && !busy ? new Set(answer.last?.pages.map(({ id }) => id)) : undefined
    if (went?.size) choose(({ chosen, only, ...was }) => { const rest = only?.filter((id) => !went.has(id)); return { ...was, chosen: Object.fromEntries(Object.entries(chosen).filter(([id]) => !went.has(id))), ...(rest?.length && { only: rest }) } })
    setNow(answer)
  }
  const { off } = useLook(() => call('waiting_changes', {}), take, 3, !!busy && busy !== 'publish')
  const now = held ?? latest
  if (!now || !latest) return off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <><div className="waiting" aria-busy="true" /><div className="waiting" /></>

  const { code, building, changes } = now
  const { publishing, last, since, website } = latest
  const codeStuck = !!code?.problems?.length
  const goesBack = !!code?.goesBack
  const picked = pick(now, picks)
  const { takesCode, goes, why: stuck, blocked, going } = picked
  const toFix = changes.filter((one) => one.problems.length)
  const all = going.length + (takesCode ? 1 : 0)
  /** What visitors can open now and couldn't after this. What goes along may have some of the addresses. */
  const lost = code && takesCode ? code.takesOff.filter(({ back }) => !going.some(({ id }) => id === back)) : []
  const keepable = lost.filter(({ back }) => back && changes.some(({ id }) => id === back))
  const act = (what: 'publish' | 'undo' | 'toss' | 'choose', work: Promise<Waiting>) => { setBusy(what); setFailure(undefined); work.then((answer) => { if (what === 'publish' || what === 'undo') { first.current.clear(); startOver(); ticks = { picks: { chosen: {} }, tossed: [] }; setDid(what === 'publish' ? (answer.publishing ?? answer.last)?.id : undefined) } take(answer) }, setFailure).finally(() => { setBusy(undefined); setAsking(false); hold(undefined) }) }
  const publish = (withCode = takesCode) => { hold(now); send(withCode); act('publish', call('publish_changes', { ...(withCode && { build: code!.build }), pages: going.map(({ id, revision }) => ({ page: id, revision })), ...(withCode && lost.length > 0 && { takes_off: lost.length }) })) }
  /** Where a row has got to, while it all goes live. The code goes first, because the pages need it. */
  const got = (id: string, on: boolean): ReactNode => {
    if (busy !== 'publish') return undefined
    const done = new Set(publishing?.pages.map((one) => one.id))
    const codeIsThere = !sending || done.size > 0
    const next = codeIsThere ? going.find((one) => !done.has(one.id))?.id : CODE
    return !(id === CODE ? sending : on) ? <span className="help">Stays here</span> : (id === CODE ? codeIsThere : done.has(id)) ? <span className="state" data-state="live">Live</span> : id === next ? <span className="state" data-state="changed">Going live</span> : <span className="help">Next</span>
  }
  const toss = (one: ChangeWaiting) => act('toss', call('discard_draft', { page: one.id, revision: one.revision }).then(({ discarded, revision }) => { first.current.delete(one.id); return call('waiting_changes', {}).then((answer) => { setTossed((was) => [...was.filter(({ id }) => id !== one.id), { id: one.id, title: one.title, revision, content: discarded }]); return answer }) }))
  const untoss = ({ id, revision, content }: (typeof tossed)[number]) => act('toss', call('save_draft', { page: id, revision, changes: content }).then(() => { first.current.delete(id); setTossed((was) => was.filter((one) => one.id !== id)); return call('waiting_changes', {}) }))
  const settle = (one: WordsAsked, keep: 'ours' | 'code') => act('choose', call('choose_words', { page: one.id, revision: one.revision, field: one.field, keep }).then(() => { first.current.delete(one.id); return call('waiting_changes', {}) }))
  const asks = now.asks.length > 0 && <Asks all={now.asks} busy={!!busy || !!publishing} settle={settle} />
  const firstTime = !!code?.first
  const nothing = !code && !changes.length

  const cannot = !all || !!busy || !!publishing || !website.on
  const button = lost.length > 0 && !busy && !publishing && sure === which(lost) ? <div className="sure" role="alertdialog" aria-label={`Take ${count(lost.length, 'page')} off the live website`}><button type="button" className="button stop" autoFocus disabled={cannot} onClick={() => publish()}>Take {lost.length === 1 ? 'it' : `all ${lost.length}`} off and publish</button><button type="button" className="button" onClick={() => setSure(undefined)}>Cancel</button></div>
    : <button type="button" className="button main" disabled={cannot} onClick={() => (lost.length ? setSure(which(lost)) : publish())}>{busy === 'publish' || publishing ? 'Publishing…' : firstTime && takesCode ? 'Put the website live' : all ? `Publish ${count(all, 'change')}` : 'Nothing ticked'}</button>

  const tick = (id: string, on: boolean) => choose({ ...picks, chosen: picked.tick(id, on) })
  const everyOne = (what: 'all' | 'none', onlyPages = false) => { plainAddress(); choose(pickAll(what, onlyPages ? { takesCode } : undefined)) }
  /** Select all and Deselect all. Each is only there to press while it'd change something. */
  const both = (onlyPages: boolean) => {
    const after = (what: 'all' | 'none') => { const next = pick(now, pickAll(what, onlyPages ? { takesCode } : undefined)); return next.going.length !== going.length || next.takesCode !== takesCode }
    return <div className="pick-all" role="group" aria-label={onlyPages ? 'Every page' : 'Everything'}><button type="button" className="plain" disabled={!!busy || !after('all')} onClick={() => everyOne('all', onlyPages)}>Select all</button><button type="button" className="plain" disabled={!!busy || !after('none')} onClick={() => everyOne('none', onlyPages)}>Deselect all</button></div>
  }
  const flip = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const many = changes.length + (code ? 1 : 0)
  const { needCode } = picked
  const kept = changes.length - going.length - toFix.length - needCode.length
  const goesUp = going.filter(({ kind }) => kind === 'back')

  if (seeing) {
    const at = changes.findIndex((one) => one.id === seeing)
    const one = changes[at]
    if (!one) return <div className="empty"><strong>That isn’t waiting any more</strong><p>Someone published it or put it back.</p><a className="button main" href="/publish">Back to Publish</a></div>
    return <Compare one={one} at={at} all={changes} on={goes(one.id)} why={stuck(one.id)} fixed={blocked(one.id) || !!busy} website={website} tick={(on) => tick(one.id, on)} go={go} many={all} of={many} live={last?.id ?? ''} after={code && !takesCode ? 'With the code in Wiblet, which isn’t ticked' : 'After you publish'} />
  }

  const trouble = failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>
  // With a page published since, this would take back something older than the last publish that's named here.
  const undo = last?.canUndo && !since && <Undo last={last} asking={asking} busy={!!busy} ask={setAsking} undo={() => act('undo', call('undo_publish', { publish: last.id }))} />
  const justDid = !!did && last?.id === did && !last.failed && !last.undone && (!!last.code || last.pages.length > 0)
  const liveCommit = deploys?.builds.find(({ id }) => id === deploys.live.now)
  const home = site?.pages.find((one) => one.path === '/' && one.state !== 'not_published')
  const liveNow = (title: string, said: ReactNode, art: 'runner' | 'pages', acts: ReactNode) => (
    <div className="rest">
      <div><Art name={art} /><h2 {...(art === 'runner' && { tabIndex: -1, ref: grab })}>{title}</h2>{said}<div className="actions after">{acts}</div></div>
      {!website.notLive && <div className="about">
        <p className="shown-now"><span className="state" data-state={website.on ? 'live' : 'failed'}>{website.on ? 'Live now' : 'Not answering'}</span><a className="path" href={website.url} target="_blank" rel="noreferrer">{website.url.replace(/^https?:\/\//, '')}</a></p>
        {home && website.on && <Picture page={home.id} live stamp={`${last?.id} ${last?.undone?.at} ${website.codeVersion}`} url={website.url} to={website.url} label="Open the live website" tall={320} out />}
        <dl className="facts">
          {since ? <Fact name="Last publish">{since.by} published {since.title}, <span title={exactly(since.at)}>{ago(since.at)}</span></Fact> : last && <Fact name="Last publish">{last.undone ? <>{last.undone.by} undid the last publish, {ago(last.undone.at)}</> : last.failed ? <>It didn’t work, {ago(last.at)}</> : <>{went(last)}, <span title={exactly(last.at)}>{ago(last.at)}</span></>}</Fact>}
          {liveCommit && <Fact name="Code"><a href={commitPath(liveCommit)}>{words(liveCommit)}</a> <Sha of={liveCommit.commit} /></Fact>}
        </dl>
      </div>}
    </div>
  )

  return <>
    <OutOfDate off={off} />
    {trouble}
    {!website.on && !website.notLive && <Notice title={websiteTrouble(website)}><p>{website.message}</p></Notice>}
    {publishing && busy !== 'publish' && <p className="note" role="status">{publishing.from === undefined ? `${publishing.by} is publishing` : 'New code is going live by itself'}: {publishing.pages.length + (publishing.code ? 1 : 0)} of {publishing.of} done.</p>}
    {last?.failed && !last.undone && busy !== 'publish' && <Notice tone="stop" title={last.code || last.pages.length ? 'It stopped partway' : 'Nothing went live'}>
      <p>{last.code || last.pages.length ? `${sentence(goneLive(last))} went live. The rest stayed as it was.` : 'Visitors still see what they saw before.'}</p><p className="said-by">{last.failed}</p>
      {code && <div className="actions">{going.length > 0 && takesCode && going.every((one) => !one.needsCode) && <button type="button" className="button" disabled={!!busy} onClick={() => publish(false)}>Publish the words without the code</button>}<a className="button" href={commitPath(code)}>Open the commit</a></div>}
    </Notice>}
    {!!last?.left.length && !last.undone && busy !== 'publish' && <Notice title={last.left.length === 1 ? 'One stayed as it was' : `${last.left.length} stayed as they were`}>{last.left.map(({ id, title, message }) => <p key={id}><strong>{title}:</strong> {message}</p>)}</Notice>}
    {picks.only && !picks.pages && <p className="note">Only what you ticked in the list is ticked here{takesCode && picks.chosen[CODE] === undefined && ', and the code that it needs'}.</p>}
    {tossed.map((one) => <p key={one.id} className="note" role="status">“{one.title}” says what visitors see again. <button type="button" className="plain" autoFocus onClick={() => { if (!busy) untoss(one) }}>Undo</button></p>)}
    {justDid ? <>
      {liveNow('It’s live', <p role="status">{last.by} published {goneLive(last)}. {nothing ? 'Nothing else is waiting.' : `${count(many, 'change')} ${many === 1 ? 'stays' : 'stay'} here, waiting.`}</p>, 'runner', <><a className="button main" href={website.url} target="_blank" rel="noreferrer">Open the website <Icon name="external" /></a>{!nothing && <button type="button" className="button" onClick={() => setDid(undefined)}>See what’s waiting</button>}{undo}</>)}
    </> : nothing ? <>
      {liveNow('Nothing is waiting', <p>{website.notLive ? 'Nothing is live yet, and there’s nothing to publish either.' : 'Visitors see everything that’s in here. When someone edits a page or brings in a commit, it waits here until you publish it.'}</p>, 'pages', website.notLive ? <a className="button main" href="/settings/repository">Connect the repository</a> : <><a className="button" href="/">Edit a page</a>{undo}</>)}
      {asks}
      <InGit deploys={deploys} building={building} />
    </> : <div className="with-sum">
     <div>
      {many > 1 && <div className="ticked"><span role="status">{all} of {many} ticked</span>{both(false)}</div>}
      {changes.length > 0 && <>
        <div className="titled first"><h2>Words and pictures <small>{count(changes.length, changes.some((one) => one.id.startsWith('_')) ? 'change' : 'page')}</small></h2>{code && changes.length > 1 && both(true)}</div>
        {goesBack && <p className="help">These aren’t ticked, because the code goes back.</p>}
        <ul className="changes">{changes.map((one) => {
          const why = stuck(one.id)
          const [problem] = one.problems
          return (
            <Row key={one.id} id={one.id} on={goes(one.id)} fixed={blocked(one.id) || !!busy} tick={(on) => tick(one.id, on)} open={open.has(one.id)} flip={() => flip(one.id)} title={one.title}
              said={problem ? <span className="trouble">{problem.label}: {problem.message}{one.problems.length > 1 && ` And ${one.problems.length - 1} more.`}</span> : why ? `${why}.` : <>{what(one)}{one.needsCode === 'some' && !takesCode && '. Some of it needs the code, and stays here'}</>}
              who={got(one.id, goes(one.id)) ?? (one.editedAt && <><span title={exactly(one.editedAt)}>{one.editedBy}, {ago(one.editedAt)}</span>{first.current.get(one.id) !== one.revision && <span>Changed while you were looking</span>}</>)}>
              {one.fields.length > 0 ? <Fields fields={one.fields} /> : <p>{one.kind === 'back' ? 'Someone took it down before. Publishing it puts it back.' : 'Visitors can’t see this page yet, so all of it is new.'}</p>}
              <div className="actions">
                <a className="button" href={`/publish/changes/${encodeURIComponent(one.id)}`}>{one.kind === 'changed' ? 'See before and after' : 'See the page'}</a>
                <a className="button" href={editPath(one.id, problem?.field)} aria-label={problem ? `Fix ${one.title}` : `Edit ${one.title}`}>{problem ? 'Fix it' : 'Edit'}</a>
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
          who={got(CODE, takesCode) ?? <span title={exactly(code.committedAt)}>{[code.author, ago(code.committedAt)].filter(Boolean).join(', ')}</span>}
          warns={<>
            {code.stays && <p className="trouble">It didn’t go live by itself, so it waits for you. {code.stays}</p>}
            {codeStuck && !code.stays && <p className="trouble">{list(code.problems!.map(({ path }) => path))} {code.problems!.length === 1 ? 'fails' : 'fail'} on the draft website with this code. {code.problems![0]!.message} The live website tries every page itself first, and stays as it is if one fails there too.</p>}
            {code.goesBack && <p className="trouble">This is older than what’s live. Visitors lose {count(code.goesBack.length, 'commit')}: {list(code.goesBack.slice(0, 3).map(({ message }) => `“${message}”`))}{code.goesBack.length > 3 && ' and more'}.</p>}
            {lost.length > 0 && <p className="trouble">It takes {count(lost.length, 'page')} off the live website.</p>}
            {!lost.length && code.takesAway.length > 0 && <p className="trouble">It doesn’t have {list(code.takesAway.map(({ title }) => `“${title}”`))}. Visitors get “not found” there. What {code.takesAway.length === 1 ? 'it says' : 'they say'} is kept, and comes back with the code.</p>}
            {code.plugins.takesAway.length > 0 && <p className="trouble">It takes out the plugin{code.plugins.takesAway.length > 1 && 's'} {list(code.plugins.takesAway.map(({ title }) => title))}. What {code.plugins.takesAway.length === 1 ? 'it' : 'they'} kept stays in the database.</p>}
            {code.hides.map(({ id, title, fields }) => <p key={id} className="trouble">“{title}” no longer shows {list(fields)}. The words are kept.</p>)}
          </>}>
          {code.plugins.adds.length > 0 && <p>Adds {code.plugins.adds.length === 1 ? 'the plugin' : 'the plugins'} {code.plugins.adds.map(({ name, title }, index) => <span key={name}>{index > 0 && ', '}<a href={`/settings/plugins/${name}`}>{title}</a></span>)}. You can try {code.plugins.adds.length === 1 ? 'it' : 'them'} here and on the draft website now.</p>}
          {code.adds.length > 0 && <p>Adds {list(code.adds.map(({ title }) => `“${title}”`))}.</p>}
          {code.gains.length > 0 && <p>New fields: {code.gains.map(({ title, fields }) => `${list(fields)} on “${title}”`).join(', ')}.</p>}
          {code.says.length > 0 && <p>New words: {code.says.map(({ title, fields }) => `${list(fields)} on “${title}”`).join(', ')}. Nobody changed them in Wiblet, so they come with the code.</p>}
          {!code.adds.length && !code.gains.length && !code.says.length && !code.plugins.adds.length && <p>The pages and their fields stay the same. It may still change how they look.</p>}
          {code.commits.length > 0 && <ul className="inside">{code.commits.map((one) => <li key={one.commit}><a href={commitPath(one)}>{one.message}</a> <span className="when">{one.author}, {ago(one.committedAt)}</span></li>)}</ul>}
        </Row>
      </ul> : onServer && website.on && <p className="help">Visitors have the same code as this.</p>}
      {asks}
      <InGit deploys={deploys} building={building} />
     </div>
     <section className="sum" aria-label="What goes live">
       <h2>{firstTime && takesCode ? 'All of it goes live at once' : all ? `${count(all, 'change')} ${all === 1 ? 'goes' : 'go'} live${all === 1 ? '' : ' together'}` : 'Pick what goes live'}</h2>
       {firstTime && <p>Your website isn’t live yet. This puts all of it up at once: its code and {count(going.length, 'page')}.</p>}
       <ul>
         {takesCode && !codeStuck && <li><Icon name="check" /> Every page draws with this code</li>}
         {codeStuck && <li data-bad><Icon name="warning" /> The code has a page that fails</li>}
         {toFix.length > 0 && <li data-bad><Icon name="warning" /> {toFix.length === 1 ? '1 page needs' : `${toFix.length} pages need`} fixing first</li>}
         {needCode.length > 0 && <li><Icon name="history" /> {count(needCode.length, 'page')} {needCode.length === 1 ? 'needs the code, and waits' : 'need the code, and wait'} for it</li>}
         {goesUp.length > 0 && <li><Icon name="history" /> {goesUp.length === 1 ? `“${goesUp[0]!.title}” was taken down, and comes back` : `${goesUp.length} pages were taken down, and come back`}</li>}
         {kept > 0 && <li><Icon name="history" /> {count(kept, 'page')} {kept === 1 ? 'keeps' : 'keep'} waiting</li>}
       </ul>
       {lost.length > 0 && busy !== 'publish' && <div className="takes-off">
         <strong><Icon name="warning" /> Takes {count(lost.length, 'page')} off your live website</strong>
         <p>Visitors get “not found” there{keepable.length > 0 ? keepable.length === lost.length ? '. They’re waiting here too, so tick them to keep them' : `. ${keepable.length} of them ${keepable.length === 1 ? 'is' : 'are'} waiting here too, so tick ${keepable.length === 1 ? 'it' : 'them'} to keep ${keepable.length === 1 ? 'it' : 'them'}` : ''}.</p>
         <Addresses all={lost} />
       </div>}
       {busy === 'publish' ? <div role="status" tabIndex={-1} ref={grab}><strong>{sending && !publishing?.pages.length ? 'Putting the code live…' : 'Publishing the pages…'}</strong><div className="bar"><span style={{ width: `${Math.max(5, (publishing ? publishing.pages.length + (publishing.code && publishing.pages.length ? 1 : 0) : 0) / (going.length + (sending ? 1 : 0)) * 100)}%` }} /></div></div> : button}
       <p className="help">{busy === 'publish' ? 'Each one is tried out first. Visitors see the old version until it’s ready.' : firstTime ? 'You can change anything afterwards.' : 'You can undo it in one go.'}</p>
       {last?.canUndo && !busy && <p className="help">{went(last)}, {ago(last.at)}.</p>}
       {last?.canUndo && !busy && undo}
       {last?.undone && <p className="help">{last.undone.by} undid the last publish, {ago(last.undone.at)}.</p>}
     </section>
    </div>}
  </>
}

/** Which addresses someone said yes to. Another list asks again. */
const which = (all: { path: string }[]) => all.map(({ path }) => path).join(' ')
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

/** Where the code has new words, and someone wrote their own in Wiblet. Whatever's published now, those stay until someone chooses. */
function Asks({ all, busy, settle }: { all: WordsAsked[]; busy: boolean; settle: (one: WordsAsked, keep: 'ours' | 'code') => void }) {
  return <>
    <h2 id="asks">New words in the code <small>{count(all.length, 'field')}</small></h2>
    <p className="help">Someone wrote their own words in Wiblet here, and the code has new ones since. Yours stay until you choose, and publishing doesn’t wait for it.</p>
    <ul className="changes both-words" aria-labelledby="asks">{all.map((one) => (
      <li key={`${one.id} ${one.field}`}>
        <p><strong>{one.title}</strong>, <a href={editPath(one.id, one.field)}>{one.label}</a></p>
        <dl><div><dt>Ours</dt><dd>{one.ours || <span className="when">Nothing</span>}</dd></div><div><dt>In the code</dt><dd>{one.code || <span className="when">Nothing</span>}</dd></div></dl>
        <div className="actions"><button type="button" className="button" disabled={busy} aria-label={`Keep ours: ${one.label} on ${one.title}`} onClick={() => settle(one, 'ours')}>Keep ours</button><button type="button" className="button" disabled={busy} aria-label={`${takeIt(one.kind)}: ${one.label} on ${one.title}`} onClick={() => settle(one, 'code')}>{takeIt(one.kind)}</button></div>
      </li>
    ))}</ul>
  </>
}

/** What's in git and not in Wiblet yet. It isn't something to publish. */
function InGit({ deploys, building }: { deploys: Deploys | undefined; building: Waiting['building'] }) {
  if (building) return <p className="help after">A commit is being brought in, “{building.message || building.commit.slice(0, 7)}”. This list changes once it’s there.</p>
  const newest = deploys?.newCommits ? deploys.commits.find((one) => one.isNew) : undefined
  const { itself, stays } = deploys ?? {}
  if (newest && stays?.commit === newest.commit) return <div className="new-in-git"><Icon name="warning" /><p><strong>The newest commit isn’t in Wiblet.</strong> {words(newest)}. {stays.why} Everything stays as it was.</p><a className="button" href={commitPath(newest)}>See what happened</a></div>
  if (newest && itself?.bringIn && !itself.paused) return <p className="help after">“{words(newest)}” comes in by itself, within a minute or so.</p>
  return newest && <div className="new-in-git"><Icon name="deploy" /><p><strong>{deploys!.newCommits === 1 ? '1 new commit' : `${deploys!.newCommits} new commits`} in git.</strong> {words(newest)}. Nothing changes here until you bring it in.</p><a className="button" href={deploys!.newCommits === 1 ? commitPath(newest) : '/publish/commits'}>See {deploys!.newCommits === 1 ? 'it' : 'them'}</a></div>
}

/** One change by itself: the page that visitors have, beside the one they'd get. */
function Compare({ one, at, all, on, why, fixed, website, tick, go, many, of, live, after }: { one: ChangeWaiting; at: number; all: ChangeWaiting[]; on: boolean; why: string | undefined; /** Nobody can tick it now. */ fixed: boolean; website: Waiting['website']; tick: (on: boolean) => void; go: (path: string) => void; many: number; of: number; /** Which publish visitors have. */ live: string; after: string }) {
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
      <label><input type="checkbox" checked={on} disabled={fixed} onChange={({ target }) => tick(target.checked)} /> {why ?? 'Goes live with the rest'}</label>
      <span className="help">{many} of {of} ticked</span>
      <a className="button" href={editPath(one.id, problem?.field)}>{problem ? 'Fix it' : 'Edit'}</a>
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

/** What went live in one go, in a few words. */
const goneLive = ({ code, pages }: Pick<Publishing, 'code'> & { pages: { title: string }[] }) => list([...(code ? ['the code'] : []), ...(pages.length > 3 ? [count(pages.length, 'page')] : pages.map(({ title }) => title))]) || 'nothing'

/** Who published it, and what that was. */
const went = (one: Parameters<typeof goneLive>[0] & Pick<Publishing, 'by' | 'from'>) => (one.from === undefined ? `${one.by} published ${goneLive(one)}` : `The code went live by itself${one.from && `, from ${one.from}’s commit`}`)

function Undo({ last, asking, busy, ask, undo }: { last: Pick<Publishing, 'code'>; asking: boolean; busy: boolean; ask: (on: boolean) => void; undo: () => void }) {
  return asking
    ? <span className="sure" role="alertdialog" aria-label="Undo the last publish">Visitors see what they saw before {last.code && !last.code.before ? 'these pages. The code stays' : 'it'}. The drafts stay as they are. <button type="button" className="button stop" autoFocus disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo it'}</button> <button type="button" className="button" disabled={busy} onClick={() => ask(false)}>Cancel</button></span>
    : <button type="button" className="button" disabled={busy} onClick={() => ask(true)}>Undo all of it</button>
}

/** What went live, and when. Only the newest can be taken back, because the ones after it may need it. */
function Before({ go, onServer }: { go: (path: string) => void; onServer: boolean }) {
  const [now, setNow] = useState<Answer<'list_publishes'>>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const { off, look } = useLook(() => call('list_publishes', {}), setNow, 10, busy)
  if (!now) return off ? <div className="inside-tab"><Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice></div> : <Loading />
  if (!now.publishes.length) return <div className="rows"><div className="empty"><Art name="chest" /><strong>Nothing has gone live yet</strong><p>Each time you publish, it’s kept here: which pages, which code, who and when.</p><button type="button" className="button main" onClick={() => go('/publish')}>See what’s waiting</button></div></div>
  const undo = (id: string) => { setBusy(true); setFailure(undefined); call('undo_publish', { publish: id }).then(look, setFailure).finally(() => { setBusy(false); setAsking(false) }) }
  return (
    <div className="inside-tab">
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      <Opens head={['What', 'Code', 'Who and when']} wide="minmax(0, 1.6fr) minmax(0, 1fr) 170px" rows={now.publishes}
        cells={(one) => [<><strong>{one.failed && !one.code && !one.pages.length ? 'Nothing went live' : sentence(goneLive(one))}</strong>{one.failed && (one.code || one.pages.length > 0) && <span className="help"> It stopped partway</span>}{one.undone && <span className="help"> Undone by {one.undone.by}, {ago(one.undone.at)}</span>}</>, one.code ? <Sha of={one.code.commit} /> : <span className="help">The same</span>, one.from === undefined ? <Who name={one.by} at={one.at} /> : <span className="help" title={`${byWhom(one)}, ${exactly(one.at)}`}>By itself, {ago(one.at)}</span>]}
        inside={(one) => <>
          {one.failed && <p className="trouble said-by">{one.failed}</p>}
          {one.pages.length > 0 ? <ul className="gets">{one.pages.map((page) => <li key={page.id}>{page.gone ? <span>{page.title}</span> : <a href={pagePath(page.id)}>{page.title}</a>}<span className="help">{page.gone ? 'It isn’t here any more' : page.first ? 'Live for the first time' : 'Changed'}</span></li>)}</ul> : !one.failed && <p>No words changed.</p>}
          {one.code && <ul className="gets"><li><a href={commitPath(one.code)}>{one.code.message || 'The code'}</a><Sha of={one.code.commit} /></li></ul>}
          {one.left.map(({ id, title, message }) => <p key={id} className="trouble"><strong>{title}</strong> stayed as it was. {message}</p>)}
          {one.canUndo ? <div className="actions"><Undo last={one} asking={asking} busy={busy} ask={setAsking} undo={() => undo(one.id)} /></div> : one.pages.length === 1 && !one.pages[0]!.gone && !one.code && !one.undone && <p className="help">To have an older version back, open the page and look under History.</p>}
        </>} />
      {(now.publishes.some((one) => one.canUndo) || onServer) && <p className="help">{now.publishes.some((one) => one.canUndo) && 'Only the last publish from this screen can be undone. '}{onServer && 'To go further back in the code, pick a commit under Commits.'}</p>}
    </div>
  )
}
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
