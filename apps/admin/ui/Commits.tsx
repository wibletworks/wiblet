// The branch's commits: which one is in Wiblet, which one visitors have, and what's new in git. Each one has a page that says what it does.
import { useEffect, useState, type ReactNode } from 'react'
import type { Build, CommitRow, Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { Addresses, ago, byWhom, count, Copy, exactly, Fact, Icon, Initials, Notice, Who } from './parts.tsx'
import { pagePath } from './PagesTable.tsx'
import { Table, type Column } from './Table.tsx'

/** What it's busy with, in the order it does them. */
export const DOING = [['code', 'Get the code'], ['packages', 'Install its packages'], ['build', 'Build the website'], ['draft', 'Start the draft website']] as const
type Said = Pick<Build, 'commit' | 'message' | 'author' | 'committedAt'>
export const words = (one: Said) => one.message || 'A new commit'
export const commitPath = (one: { commit: string }) => `/publish/commits/${one.commit}`
/** The start of a commit's id, which is how people say it. */
export const Sha = ({ of }: { of: string }) => <span className="path">{of.slice(0, 7)}</span>
export type Act = (what: string, work: Promise<Deploys>) => void

const tag = (colour: string, said: string) => <span className="state" data-state={colour}>{said}</span>
const isBuilding = (now: Deploys) => now.builds.some((one) => one.state === 'building')

/** What's wrong with any of them, in words. */
/** Why Wiblet stopped bringing in commits by itself. */
export const saysPaused = ({ why, by, at }: NonNullable<NonNullable<Deploys['itself']>['paused']>) => `${by} ${why === 'undone' ? 'undid code that was live' : 'went to another commit than the newest'}, ${ago(at)}, so Wiblet doesn’t go past that.`

export function Troubles({ now, latest }: { now: Deploys; /** What went wrong with this one is said beside it. */ latest?: string }) {
  const here = now.builds.find((one) => one.id === now.test?.now)
  const { live, test } = now
  return <>
    {now.trouble && <Notice title="Wiblet can’t read the repository"><p>{now.trouble} So this may not be the newest commit. The website isn’t affected. <a href="/settings/repository">Look at the repository</a></p></Notice>}
    {now.notBroughtIn && now.notBroughtInCommit !== latest && <Notice tone="stop" title="That commit isn’t in Wiblet"><p className="said-by">{now.notBroughtIn}</p></Notice>}
    {now.itself?.paused && <Notice title="New commits don’t come in by themselves for now"><p>{saysPaused(now.itself.paused)} An owner can turn it on again, under <a href="/settings/repository">Repository</a>.</p></Notice>}
    {test?.trouble && <Notice title="The draft website isn’t running"><p>{test.trouble}</p></Notice>}
    {live.trouble && <Notice title="Something is wrong with the live website"><p>{live.trouble}</p></Notice>}
    {here?.problems && <Notice title={here.problems.length === 1 ? 'A page fails on the draft website' : 'Some pages fail on the draft website'}><p>{here.problems.map(({ path }) => path).join(', ')}: {here.problems[0]!.message} If it needs a key or another setting, give it a test value for the draft website, on <a href="/settings/plugins">its plugin’s page</a> or under <a href="/settings/secrets">Secrets</a>.</p></Notice>}
    {live.faults && <Notice title={`${live.faults.length === 1 ? 'A page has' : 'Some pages have'} failed for visitors`}>{live.faults.slice(0, 3).map((one) => <p key={one.path}><code>{one.path}</code> {one.message}. {one.count > 1 && `${one.count} times, last `}{ago(one.at)}</p>)}</Notice>}
  </>
}

const SAME = 'It’s in Wiblet, and it makes the same website as the one that’s live. So there’s no code to publish.'
/** Where a commit is, and how its build went. */
function where(one: CommitRow, now: Deploys) {
  if (one.commit === now.bringingIn && !one.inWiblet || one.state === 'building') return tag('changed', 'Bringing it in')
  if (one.live && one.inWiblet) return tag('live', 'Live, and in Wiblet')
  if (one.sameAsLive) return tag('live', 'In Wiblet, same as live')
  if (one.live) return tag('live', 'Live')
  if (one.inWiblet) return one.problems ? tag('failed', `${count(one.problems.length, 'page')} ${one.problems.length === 1 ? 'fails' : 'fail'}`) : tag('changed', 'In Wiblet, not live')
  if (one.state === 'failed') return tag('failed', 'Didn’t build')
  if (one.isNew) return tag('not_published', 'New in git')
  // What's between the one in Wiblet and the live one goes live with the one in Wiblet.
  const [at, here, live] = [now.commits.indexOf(one), now.commits.findIndex((each) => each.inWiblet), now.commits.findIndex((each) => each.live)]
  return here > -1 && live > here && !now.commits[here]!.sameAsLive && !now.commits[live]!.elsewhere && at > here && at < live ? tag('changed', 'In Wiblet, not live') : null
}
/** What to call the button that brings it in. */
const move = (one: CommitRow) => (one.inWiblet || one.state === 'building' ? undefined : one.state === 'failed' ? 'Try it again' : one.isNew ? 'Bring it in' : 'Go back to this')
/** Nobody can bring in another one until the one that's on its way is there. */
const isComing = (now: Deploys) => !!now.bringingIn || isBuilding(now)

/** What a commit has in it. What it would change depends on what's in Wiblet, and on whether it has been built. */
function useCommit(commit: string, now: Deploys, one: CommitRow | undefined) {
  const [about, setAbout] = useState<Answer<'get_commit'>>()
  const [off, setOff] = useState<ApiError>()
  const [tries, setTries] = useState(0)
  const stamp = `${commit} ${now.test?.now} ${one?.state} ${one?.build}`
  useEffect(() => { let here = true; call('get_commit', { commit }).then((answer) => { if (here) { setAbout(answer); setOff(undefined) } }, (error: ApiError) => { if (here) setOff(error) }); return () => { here = false } }, [stamp, tries])
  return { about: about?.commit.startsWith(commit) ? about : undefined, off, again: () => { setOff(undefined); setTries(tries + 1) } }
}

export function Commits({ now, more, go, act, busy, failure }: { now: Deploys; more: () => void; go: (path: string) => void; act: Act; busy: boolean; failure: ApiError | undefined }) {
  type Row = CommitRow & { id: string }
  const latest = now.commits.find((one) => !one.elsewhere)
  const rows: Row[] = now.commits.filter((one) => one !== latest).map((one) => ({ ...one, id: one.commit }))
  const at = (one: Row) => now.commits.find(({ commit }) => commit === one.commit)!
  const columns: Column<Row>[] = [
    { key: 'title', label: latest ? 'Earlier commits' : 'Commits that Wiblet knows', show: (one) => <div className="names"><div><a href={commitPath(one)} tabIndex={-1}>{words(one)}</a><small>{one.commit.slice(0, 7)}, {one.author}, {ago(one.committedAt)}</small></div></div> },
    // Most of the time, the newest one is everywhere.
    ...(rows.some((one) => where(at(one), now)) ? [{ key: 'where', label: 'Where it is', show: (one: Row) => where(at(one), now) }] : []),
    { key: 'commit', label: 'Commit', leaves: 'early', show: (one) => <Sha of={one.commit} /> },
    { key: 'at', label: 'Who and when', leaves: 'phone', show: (one) => <Who name={one.author} at={one.committedAt} /> },
  ]
  return <>
    <div className="over-table"><Troubles now={now} {...(latest && { latest: latest.commit })} />{failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}</div>
    {latest ? <Latest one={latest} now={now} act={act} busy={busy} /> : <div className="latest"><section aria-busy={!now.trouble}><h2>{now.trouble ? 'The newest commit isn’t known' : 'Looking for the newest commit'}</h2><p>{now.trouble ? 'These are the ones Wiblet has built.' : `It’s the last one on ${now.repository?.branch ?? 'the branch'}, and it shows up here in a moment.`}</p></section><Places now={now} latest={undefined} /></div>}
    {rows.length > 0 && <Table id="commits" one="commit" many="commits" rows={rows} columns={columns} views={[{ key: 'all', label: 'All', has: () => true }]} plain={rows.length < 8} name={words} words={(one) => `${words(one)} ${one.commit} ${one.author}`} open={commitPath} go={go}
      keyed={false}
      edit={(one) => { const label = move(one); return label && !isComing(now) ? { path: commitPath(one), label: one.isNew && label === 'Bring it in' ? 'Bring in only up to here' : label } : undefined }}
      more={now.moreCommits && <button type="button" className="plain" onClick={more}>Show older commits</button>} empty={null} />}
  </>
}

/** The newest commit leads. It says what it would do before anyone presses anything, and its one filled button is the next step. */
function Latest({ one, now, act, busy }: { one: CommitRow; now: Deploys; act: Act; busy: boolean }) {
  const { about, off, again } = useCommit(one.commit, now, one)
  const doing = now.builds.find((each) => each.state === 'building')
  const mine = one.state === 'building' || now.bringingIn === one.commit && !one.inWiblet
  const failed = !mine && !one.inWiblet && one.state === 'failed'
  const refused = !mine && !one.inWiblet && now.notBroughtInCommit === one.commit && !failed ? now.notBroughtIn : undefined
  const brings = one.isNew ? now.newCommits : 0
  const live = now.live.url
  const bring = (label: string) => <button type="button" className="button main" disabled={busy || isComing(now)} onClick={() => act(one.commit, call('bring_in_commit', { commit: one.commit }))}>{busy ? 'Bringing it in…' : label}</button>
  return (
    <div className="latest">
      <section aria-labelledby="latest">
        <p className="help">Latest commit {where(one, now)}</p>
        <h2 id="latest"><a href={commitPath(one)}>{words(one)}</a></h2>
        <p className="by"><Initials name={one.author} /><span>{one.author}, <span title={exactly(one.committedAt)}>{ago(one.committedAt)}</span></span><Sha of={one.commit} /></p>
        {mine ? <><Steps doing={one.doing ?? doing?.doing} started={one.state === 'building'} /><p className="help">The admin, draft and live stay as they are until it’s ready. You can leave this page.</p></>
          : failed ? <><p>Wiblet still has the one from before, so draft and live carry on. Push a fix to <span className="path">{now.repository?.branch}</span>, and it shows up here.</p>{one.log && <div className="said-last"><p className="help">The end of what it said</p><pre className="log" tabIndex={0}>{endOf(one.log)}</pre></div>}</>
          : one.live && one.inWiblet ? <p>Wiblet has the newest commit, and so do visitors. The next one shows up here within a minute of a push to <span className="path">{now.repository?.branch}</span>.</p>
          : one.sameAsLive ? <p>{SAME}</p>
          : off && !about ? <Notice title="Wiblet couldn’t look at this commit"><p>{off.message}</p><button type="button" className="button" onClick={again}>Try again</button></Notice>
          : <>{refused && <Notice tone="stop" title="It isn’t in Wiblet"><p className="said-by">{refused}</p></Notice>}<Effect about={about} row={one} /></>}
        <div className="actions">
          {mine ? null : failed ? <>{bring('Try it again')}{one.log && <Copy text={forAgent(one)} label="Copy it for an agent" />}<a className="button calm" href={commitPath(one)}>See the whole log</a></>
            : one.inWiblet && (one.live || one.sameAsLive) ? <><a className="button" href={live} target="_blank" rel="noreferrer">Open the live website <Icon name="external" /></a><a className="button calm" href={commitPath(one)}>What was in it</a></>
            : one.inWiblet ? <><a className="button main" href="/publish">Review and publish</a>{now.test?.now && <a className="button" href="/open-draft" target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</>
            : <>{bring(brings > 1 ? `Bring in all ${brings}` : one.isNew ? 'Bring it in' : 'Go back to this')}<a className="button calm" href={commitPath(one)}>See the files</a></>}
        </div>
      </section>
      <Places now={now} latest={one} />
    </div>
  )
}

/** Which commit git, Wiblet and live each have, in small print. */
export function Places({ now, latest }: { now: Deploys; latest: CommitRow | undefined }) {
  const find = (id: string | undefined) => now.builds.find((one) => one.id === id)
  const [here, live] = [find(now.test?.now), find(now.live.now)]
  const coming = isComing(now)
  const behind = (one: Said) => { const by = now.commits.find(({ commit }) => commit === one.commit)?.behind; return !latest ? ago(one.committedAt) : by === undefined ? 'Not among the newest' : by ? `${by} behind` : 'Up to date' }
  const line = (name: string, one: Said | undefined, says: string) => <li><span>{name}</span>{one?.commit ? <a href={commitPath(one)} title={words(one)}><Sha of={one.commit} /></a> : <span />}<span className="help">{says}</span></li>
  return (
    <aside aria-label="Where things are">
      <h3>Where things are</h3>
      <ul className="places">
        {line('Git', latest, now.trouble ? 'Can’t be read now' : latest ? ago(latest.committedAt) : 'Looking')}
        {line('Wiblet and draft', here, coming ? 'Until the next one is ready' : now.test?.trouble ? 'The draft website is off' : here ? behind(here) : 'Nothing yet')}
        {line('Live', live, now.live.trouble ? 'Needs a look' : live ? now.commits.some((one) => one.sameAsLive) ? 'Same website as in Wiblet' : behind(live) : 'Nothing is live yet')}
      </ul>
    </aside>
  )
}

/** What went wrong is said last. */
const endOf = (log: string) => log.trimEnd().split('\n').slice(-6).join('\n')
export const forAgent = (one: Pick<CommitRow, 'commit' | 'log'>) => `Our website didn’t build at commit ${one.commit.slice(0, 7)}. This is the end of what it said:\n\n${one.log}`

const GITHUB = /^(?:https:\/\/|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/
/** One commit: what bringing it in does here, which files it changed, and how it built. */
export function Commit({ commit, now, act, busy, failure }: { commit: string; now: Deploys; act: Act; busy: boolean; failure: ApiError | undefined }) {
  const one = now.commits.find((row) => row.commit.startsWith(commit))
  const { about, off, again } = useCommit(commit, now, one)
  const said = one ?? about
  if (!said) return off ? <div className="empty"><strong>That commit isn’t here</strong><p>{off.message}</p><a className="button main" href="/publish/commits">See the commits</a></div> : <div className="screen" aria-busy="true"><div className="waiting" /><div className="waiting" /></div>
  const mine = about?.commit === said.commit ? about : undefined
  const row: CommitRow = one ?? said as CommitRow
  const label = move(row)
  const at = now.commits.findIndex((each) => each.commit === said.commit)
  const beside = (to: CommitRow | undefined, name: string, icon: 'up' | 'down') => <a className="button calm small" aria-label={name} title={name} aria-disabled={!to || undefined} href={to && commitPath(to)}><Icon name={icon} /></a>
  const [, github] = GITHUB.exec(now.repository?.address ?? '') ?? []
  const files = mine?.files ?? []
  return (
    <div className="details">
      <p className="crumb"><a href="/publish/commits">Commits</a> <span aria-hidden="true">/</span> <span>{said.commit.slice(0, 7)}</span>{at > -1 && row.behind === at && <span className="neighbours">{at ? `${at} behind the newest` : 'The newest'} {beside(now.commits[at - 1], 'The newer one', 'up')}{beside(now.commits[at + 1]?.behind === at + 1 ? now.commits[at + 1] : undefined, 'The older one', 'down')}</span>}</p>
      <header>
        <h1>{words(said)}</h1>{where(row, now)}
        <div className="actions">
          {label && <button type="button" className="button main" disabled={busy || isComing(now)} onClick={() => act(said.commit, call('bring_in_commit', { commit: said.commit }))}>{busy || now.bringingIn === said.commit ? 'Bringing it in…' : label}</button>}
          {row.inWiblet && !row.live && !row.sameAsLive && <a className="button main" href="/publish">Review and publish</a>}
        </div>
      </header>
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.notBroughtIn && now.notBroughtInCommit === said.commit && !row.inWiblet && <Notice tone="stop" title="That commit isn’t in Wiblet"><p className="said-by">{now.notBroughtIn}</p></Notice>}
      <div className="columns">
        <div>
          <h2>{row.inWiblet ? 'What it did' : row.isNew ? 'What bringing it in does' : 'What going back does'}</h2>
          {off && !mine && !row.inWiblet ? <Notice title="Wiblet couldn’t look at this commit"><p>{off.message}</p><button type="button" className="button" onClick={again}>Try again</button></Notice> : <Effect about={mine} row={row} />}
          {(mine || !off) && <h2>What it changed</h2>}
          {mine?.pages.length ? <p>{mine.pages.map((page, index) => <span key={page.id}>{index > 0 && ', '}<a href={pagePath(page.id)}>{page.title}</a></span>)} {mine.pages.length === 1 ? 'has its' : 'have their'} own file in it. Other pages may change through files they share.</p> : null}
          {row.outside && <p>It only changed files outside {now.repository?.folder}. That still matters if the website uses files from there.</p>}
          {row.elsewhere && <p>It isn’t in the list of the branch’s commits. It may be older, or not on the branch any more.</p>}
          {files.length ? <Files files={files} all={mine!.howMany ?? files.length} /> : mine && <p>{!mine.files ? 'It’s too old for Wiblet to know which files it changed.' : mine.outside ? 'It changed nothing in the website’s own folder.' : 'It changed no files.'}</p>}
          {!!mine?.outside && !row.outside && <p className="help">It also changed {count(mine.outside, 'file')} outside {now.repository?.folder}.</p>}
          <h2>How it went</h2>
          <Went row={row} />
        </div>
        <div className="about">
          <dl className="facts">
            <Fact name="Commit"><Sha of={said.commit} /></Fact>
            <Fact name="By">{said.author}</Fact>
            {said.committedAt && <Fact name="When">{exactly(said.committedAt)}</Fact>}
            {row.inWiblet && now.broughtIn && <Fact name="Brought in"><span title={exactly(now.broughtIn.at)}>By {byWhom(now.broughtIn)}, {ago(now.broughtIn.at)}</span></Fact>}
            {!!mine?.howMany && <Fact name="Files">{mine.howMany.toLocaleString()}</Fact>}
          </dl>
          {github && <p className="after"><a href={`https://github.com/${github}/commit/${said.commit}`} target="_blank" rel="noreferrer">See the code on GitHub <Icon name="external" /></a></p>}
        </div>
      </div>
    </div>
  )
}

/** What a commit does to the admin and the draft website, before anyone brings it in. */
function Effect({ about, row }: { about: Answer<'get_commit'> | undefined; row: CommitRow }) {
  const names = (all: { title: string }[]) => all.map(({ title }) => `“${title}”`).join(', ')
  const off = row.live ? [] : about?.would?.takesOff ?? []
  const loses = off.length > 0 && <div className="takes-off"><strong><Icon name="warning" /> Takes {count(off.length, 'page')} off your live website once you publish it</strong><p>Visitors get “not found” there{off.some(({ back }) => back) ? ', unless you publish what’s waiting at those addresses along with it' : ''}.</p><Addresses all={off} /></div>
  if (row.sameAsLive) return <p>{SAME}</p>
  if (row.inWiblet) return <><p>It’s in Wiblet now, so this admin and the draft website have its pages and fields.{!row.live && ' Look at the draft website first. Visitors still have the version before.'}</p>{loses}</>
  if (!about) return <p aria-busy="true">Looking at what it changes…</p>
  const { would, fromHere } = about
  const back = !row.isNew
  const line = (key: string, icon: 'add' | 'check' | 'warning' | 'pages' | 'history', said: ReactNode) => <li key={key} data-bad={icon === 'warning' || undefined} data-plain={icon === 'pages' || icon === 'history' || undefined}><Icon name={icon} /> <span>{said}</span></li>
  const changed = fromHere?.pages.filter(({ id }) => !would?.adds.some((one) => one.id === id)) ?? []
  const some = changed.length > 4 ? `${changed.slice(0, 3).map(({ title }) => title).join(', ')} and ${changed.length - 3} more` : changed.map(({ title }) => title).join(', ')
  return <>
    {loses}
    <ul className="does">
      {!!would?.takesAway.length && line('takes', 'warning', <>{names(would.takesAway)} {would.takesAway.length === 1 ? 'leaves' : 'leave'} the admin until you bring in a commit that has {would.takesAway.length === 1 ? 'it' : 'them'}</>)}
      {would?.hides.map(({ id, title, fields }) => line(`hides ${id}`, 'warning', <>“{title}” won’t show {fields.join(', ')}</>))}
      {!!would?.plugins.adds.length && line('plugins', 'add', <>Adds the plugin{would.plugins.adds.length > 1 && 's'} {names(would.plugins.adds)}, to try on the draft website and in here</>)}
      {!!would?.plugins.takesAway.length && line('less', 'warning', <>{names(would.plugins.takesAway)} {would.plugins.takesAway.length === 1 ? 'goes' : 'go'} from the draft website, and from the live one once you publish it</>)}
      {!!would?.adds.length && line('adds', 'add', <>Adds {names(would.adds)}</>)}
      {would?.gains.map(({ id, title, fields }) => line(`gains ${id}`, 'add', <>“{title}” gets {fields.join(', ')}</>))}
      {would?.says.map(({ id, title, fields }) => line(`says ${id}`, 'pages', <>“{title}” has new words from the code: {fields.join(', ')}</>))}
      {changed.length > 0 && line('changed', 'pages', <>{back ? 'Takes back changes to' : 'Changes'} {count(changed.length, 'page')}: {some}</>)}
      {!back && fromHere && fromHere.ahead > 1 && line('others', 'history', <>The {fromHere.ahead - 1} before it {fromHere.ahead === 2 ? 'comes' : 'come'} with it, because each one builds on the last</>)}
      {would ? line('kept', 'check', would.takesAway.length || would.hides.length ? 'What people wrote is kept' : 'No page or field goes away, so nothing that people wrote is hidden')
        : line('later', 'history', 'Wiblet builds it first. If that doesn’t work, everything stays as it is, and what people wrote is kept either way')}
    </ul>
    <p className="help">Live stays as it is until you publish.</p>
  </>
}

const DID = { added: 'New', changed: 'Changed', removed: 'Gone' } as const
function Files({ files, all }: { files: NonNullable<Answer<'get_commit'>['files']>; all: number }) {
  const [most, setMost] = useState(12)
  const left = all - Math.min(most, files.length)
  return <>
    <ul className="files">{files.slice(0, most).map((one) => <li key={one.path}><span className="path">{one.path}</span><span className="when">{DID[one.did]}</span></li>)}</ul>
    {left > 0 && (most < files.length ? <button type="button" className="plain" onClick={() => setMost(files.length)}>Show {left.toLocaleString()} more</button> : <p className="help">And {left.toLocaleString()} more.</p>)}
  </>
}

function Went({ row }: { row: CommitRow }) {
  if (row.state === 'building') return <Steps doing={row.doing} started />
  if (row.state === 'failed') return <><p>It didn’t build, so everything stayed as it was. Push a fix, then bring that in.</p>{row.log && <><pre className="log" tabIndex={0}>{row.log}</pre><div className="actions after"><Copy text={forAgent(row)} label="Copy it for an agent" /></div></>}</>
  if (row.problems) return <ul className="does">{row.problems.map((one) => <li key={one.path} data-bad><Icon name="warning" /> <span><span className="path">{one.path}</span> {one.message}</span></li>)}</ul>
  if (row.state === 'ready') return <ul className="does"><li><Icon name="check" /> <span>It built, and every page draws with it</span></li></ul>
  return <p>Wiblet has no build of it now. It builds it when you bring it in, and tries every page before anything changes.</p>
}

export function Steps({ doing, started }: { doing: Build['doing']; started: boolean }) {
  const at = DOING.findIndex(([name]) => name === doing)
  return (
    <ol className="steps" aria-live="polite">
      <li data-state={started ? 'done' : 'now'}>Find the newest commit</li>
      {DOING.map(([name, said], index) => <li key={name} data-state={!started || index > at ? undefined : index < at ? 'done' : 'now'}>{said}</li>)}
    </ol>
  )
}
