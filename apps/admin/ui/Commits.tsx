// The branch's commits: which one is in Wiblet, which one visitors have, and what's new in git. Each one has a page that says what it does.
import { useEffect, useState, type ReactNode } from 'react'
import type { Build, CommitRow, Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, count, Copy, exactly, Fact, Icon, Notice, Who } from './parts.tsx'
import { pagePath } from './PagesTable.tsx'
import { Table, type Column, type View } from './Table.tsx'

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

/** Git, Wiblet and live side by side: which commit each one has, and the one thing to do next. */
export function Stages({ now }: { now: Deploys }) {
  const find = (id: string | undefined) => now.builds.find((one) => one.id === id)
  const [here, shown, newest] = [find(now.test?.now), find(now.live.now), now.commits.find((one) => !one.elsewhere)]
  const doing = now.builds.find((one) => one.state === 'building')
  const { newCommits, live, test } = now
  const part = (name: string, what: string, one: Said | undefined, state: ReactNode, act?: ReactNode) => (
    <section aria-label={name}><strong>{name}</strong><span className="help">{what}</span>{one && <><a href={commitPath(one)}>{words(one)}</a><span><Sha of={one.commit} />{one.committedAt && <span className="when" title={exactly(one.committedAt)}>, {ago(one.committedAt)}</span>}</span></>}{state}{act}</section>
  )
  return (
    <div className="stages">
      {part('In git', `The newest on ${now.repository?.branch ?? 'the branch'}`, newest, now.trouble ? tag('failed', 'Can’t be read now') : !newest ? tag('off', 'Looking for it') : newCommits ? tag('not_published', now.commits.some((one) => one.live && one.isNew) ? `${newCommits} newer than Wiblet’s` : `${newCommits} new, not brought in`) : newest.commit === here?.commit || newest.outside ? tag('live', 'Same as Wiblet') : tag('off', 'Not the one in Wiblet'), newest && newCommits > 0 && !doing && <a className="button" href={commitPath(newest)}>{newCommits === 1 ? 'See what it does' : 'See the newest'}</a>)}
      <Icon name="next" />
      {part('In Wiblet', 'This admin and the draft website have it', here, doing ? tag('changed', `Bringing in ${doing.commit.slice(0, 7)}`) : test?.trouble ? tag('failed', 'The draft website is off') : !here ? tag('off', 'Nothing yet') : here.problems ? tag('failed', `${count(here.problems.length, 'page')} ${here.problems.length === 1 ? 'fails' : 'fail'}`) : here.id === shown?.id || here.commit === shown?.commit ? tag('live', 'Same as live') : tag('changed', 'Waiting to go live'), here && here.commit !== shown?.commit && !doing && <a className="button" href="/publish">Review and publish</a>)}
      <Icon name="next" />
      {part('Live', 'Visitors get this', shown, live.trouble ? tag('failed', 'Needs a look') : shown ? tag('live', 'Running') : tag('off', 'Nothing is live yet'))}
    </div>
  )
}

/** What's wrong with any of them, in words. */
export function Troubles({ now }: { now: Deploys }) {
  const here = now.builds.find((one) => one.id === now.test?.now)
  const { live, test } = now
  return <>
    {now.trouble && <Notice title="Wiblet can’t read the repository"><p>{now.trouble} New commits don’t show up until it can. The website isn’t affected. <a href="/settings/repository">Look at the repository</a></p></Notice>}
    {now.notBroughtIn && <Notice tone="stop" title="That commit isn’t in Wiblet"><p className="said-by">{now.notBroughtIn}</p></Notice>}
    {test?.trouble && <Notice title="The draft website isn’t running"><p>{test.trouble}</p></Notice>}
    {live.trouble && <Notice title="Something is wrong with the live website"><p>{live.trouble}</p></Notice>}
    {here?.problems && <Notice title={here.problems.length === 1 ? 'A page fails on the draft website' : 'Some pages fail on the draft website'}><p>{here.problems.map(({ path }) => path).join(', ')}: {here.problems[0]!.message} If it needs a key or another setting, give it a test value under <a href="/settings/secrets">Secrets</a>.</p></Notice>}
    {live.faults && <Notice title={`${live.faults.length === 1 ? 'A page has' : 'Some pages have'} failed for visitors`}>{live.faults.slice(0, 3).map((one) => <p key={one.path}><code>{one.path}</code> {one.message}. {one.count > 1 && `${one.count} times, last `}{ago(one.at)}</p>)}</Notice>}
  </>
}

/** Which websites run a commit, and how its build went. */
function where(one: CommitRow) {
  if (one.state === 'building') return tag('changed', DOING.find(([name]) => name === one.doing)?.[1] ?? 'Building')
  if (one.live && one.inWiblet) return tag('live', 'Live, and in Wiblet')
  if (one.live) return tag('live', 'Live')
  if (one.inWiblet) return tag('changed', 'In Wiblet')
  return one.state === 'failed' ? tag('failed', 'Didn’t build') : one.isNew ? tag('not_published', 'New in git') : null
}
/** What to call the button that brings it in. */
const move = (one: CommitRow) => (one.inWiblet || one.state === 'building' ? undefined : one.state === 'failed' ? 'Try it again' : one.isNew ? 'Bring in' : 'Go back to this')

export function Commits({ now, more, go }: { now: Deploys; more: () => void; go: (path: string) => void }) {
  type Row = CommitRow & { id: string }
  const rows: Row[] = now.commits.map((one) => ({ ...one, id: one.commit }))
  const at = rows.findIndex((one) => one.inWiblet)
  const isLive = rows.findIndex((one) => one.live)
  const place = (one: Row) => one.live ? 'Live now' : one.isNew ? 'New in git' : one.elsewhere ? one.inWiblet ? 'In Wiblet, waiting to go live' : 'Older' : one.inWiblet || at > -1 && isLive > at && !rows[isLive]!.elsewhere && rows.indexOf(one) > at && rows.indexOf(one) < isLive ? 'In Wiblet, waiting to go live' : 'Older'
  const columns: Column<Row>[] = [
    { key: 'title', label: 'Change', show: (one) => <div className="names"><div><a href={commitPath(one)} tabIndex={-1}>{words(one)}</a><small>{one.commit.slice(0, 7)}, {one.author}, {ago(one.committedAt)}</small></div></div> },
    { key: 'where', label: 'Where it is', leaves: 'phone', show: where },
    { key: 'build', label: 'How it went', leaves: 'early', show: (one) => one.state === 'failed' ? <span className="trouble">It didn’t build</span> : one.problems ? <span className="waits">{count(one.problems.length, 'page')} {one.problems.length === 1 ? 'fails' : 'fail'}</span> : one.state === 'ready' ? 'It built, and every page draws' : one.state === 'building' ? 'Building now' : <span className="when">{one.outside ? 'It only changed other folders' : 'It builds when you bring it in'}</span> },
    { key: 'commit', label: 'Commit', leaves: 'early', show: (one) => <Sha of={one.commit} /> },
    { key: 'at', label: 'Who and when', leaves: 'phone', show: (one) => <Who name={one.author} at={one.committedAt} /> },
  ]
  const views: View<Row>[] = [{ key: 'all', label: 'All', has: () => true }, { key: 'new', label: 'New in git', has: (one) => place(one) === 'New in git' }, { key: 'wait', label: 'In Wiblet, not live', has: (one) => place(one) === 'In Wiblet, waiting to go live' }]
  return <>
    <div className="over-table"><Stages now={now} /><Troubles now={now} /></div>
    <Table id="commits" one="commit" many="commits" rows={now.commits.length ? rows : now.trouble ? [] : undefined} columns={columns} views={views} group={place} name={words} words={(one) => `${words(one)} ${one.commit} ${one.author}`} open={commitPath} go={go}
      keyed={false}
      edit={(one) => { const label = move(one); return label && !isBuilding(now) ? { path: commitPath(one), label } : undefined }}
      more={now.moreCommits && <button type="button" className="plain" onClick={more}>Show older commits</button>}
      empty={<div className="empty"><strong>No commits to show</strong><p>They show up here once Wiblet can read the repository.</p></div>} />
  </>
}

const GITHUB = /^(?:https:\/\/|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/
/** One commit: what bringing it in does here, which files it changed, and how it built. */
export function Commit({ commit, now, act, busy, failure }: { commit: string; now: Deploys; act: Act; busy: boolean; failure: ApiError | undefined }) {
  const [about, setAbout] = useState<Answer<'get_commit'>>()
  const [off, setOff] = useState<ApiError>()
  const [tries, setTries] = useState(0)
  const one = now.commits.find((row) => row.commit.startsWith(commit))
  // What it would change depends on what's in Wiblet, and on whether it has been built.
  const stamp = `${commit} ${now.test?.now} ${one?.state} ${one?.build}`
  useEffect(() => { let here = true; call('get_commit', { commit }).then((answer) => { if (here) { setAbout(answer); setOff(undefined) } }, (error: ApiError) => { if (here) setOff(error) }); return () => { here = false } }, [stamp, tries])
  const said = one ?? (about?.commit.startsWith(commit) ? about : undefined)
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
      <p className="crumb"><a href="/publish/commits">Commits</a> <span aria-hidden="true">/</span> <span>{said.commit.slice(0, 7)}</span>{at > -1 && <span className="neighbours">{at + 1} of {now.commits.length} {beside(now.commits[at - 1], 'The newer one', 'up')}{beside(now.commits[at + 1], 'The older one', 'down')}</span>}</p>
      <header>
        <h1>{words(said)}</h1>{where(row)}
        <div className="actions">
          {label && <button type="button" className="button main" disabled={busy || isBuilding(now)} onClick={() => act(said.commit, call('bring_in_commit', { commit: said.commit }))}>{busy ? 'Bringing it in…' : row.isNew ? 'Bring it in' : label}</button>}
          {row.inWiblet && !row.live && <a className="button main" href="/publish">Review and publish</a>}
        </div>
      </header>
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.notBroughtIn && now.notBroughtInCommit === said.commit && !row.inWiblet && <Notice tone="stop" title="That commit isn’t in Wiblet"><p className="said-by">{now.notBroughtIn}</p></Notice>}
      <div className="columns">
        <div>
          <h2>{row.inWiblet ? 'What it did' : 'What bringing it in does'}</h2>
          {off && !mine && !row.inWiblet ? <Notice title="Wiblet couldn’t look at this commit"><p>{off.message}</p><button type="button" className="button" onClick={() => { setOff(undefined); setTries(tries + 1) }}>Try again</button></Notice> : <Effect would={mine?.would} row={row} asking={!mine} />}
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
            {row.inWiblet && now.broughtIn && <Fact name="Brought in"><span title={exactly(now.broughtIn.at)}>By {now.broughtIn.by}, {ago(now.broughtIn.at)}</span></Fact>}
            {!!mine?.howMany && <Fact name="Files">{mine.howMany.toLocaleString()}</Fact>}
          </dl>
          {github && <p className="after"><a href={`https://github.com/${github}/commit/${said.commit}`} target="_blank" rel="noreferrer">See the code on GitHub <Icon name="external" /></a></p>}
        </div>
      </div>
    </div>
  )
}

/** What a commit does to the admin and the draft website, before anyone brings it in. */
function Effect({ would, row, asking }: { would: Answer<'get_commit'>['would']; row: CommitRow; asking: boolean }) {
  const names = (all: { title: string }[]) => all.map(({ title }) => `“${title}”`).join(', ')
  if (row.inWiblet) return <p>It’s in Wiblet now, so this admin and the draft website have its pages and fields.{!row.live && ' Visitors get it once you publish it.'}</p>
  if (asking) return <p aria-busy="true">Looking at what it changes…</p>
  if (!would) return <><p>Wiblet has to build this one first, so it can’t tell yet which pages it has.</p><p className="help">Whatever it lacks is kept, and everything stays as it is if it doesn’t build. Visitors see nothing until you publish.</p></>
  const same = !would.adds.length && !would.gains.length && !would.takesAway.length && !would.hides.length
  const line = (key: string, icon: 'add' | 'check' | 'warning', said: ReactNode) => <li key={key} data-bad={icon === 'warning' || undefined}><Icon name={icon} /> <span>{said}</span></li>
  return <>
    <ul className="does">
      {would.adds.length > 0 && line('adds', 'add', <>Adds {names(would.adds)}</>)}
      {would.gains.map(({ id, title, fields }) => line(`gains ${id}`, 'add', <>“{title}” gets {fields.join(', ')}</>))}
      {would.takesAway.length > 0 && line('takes', 'warning', <>It doesn’t have {names(would.takesAway)}, so {would.takesAway.length === 1 ? 'that leaves' : 'those leave'} the admin until you bring in a commit that does</>)}
      {would.hides.map(({ id, title, fields }) => line(`hides ${id}`, 'warning', <>“{title}” won’t show {fields.join(', ')}</>))}
      {same && line('same', 'check', 'The pages and their fields stay as they are')}
      {line('kept', 'check', would.takesAway.length || would.hides.length ? 'All the words in them are kept' : 'Nothing that people wrote is hidden')}
    </ul>
    <p className="help">Live stays as it is. You publish it after you’ve looked at the draft website.</p>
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
  if (row.state === 'failed') return <><p>It didn’t build, so everything stayed as it was. Push a fix, then bring that in.</p>{row.log && <><pre className="log" tabIndex={0}>{row.log}</pre><div className="actions after"><Copy text={`Our website didn’t build at commit ${row.commit.slice(0, 7)}. This is the end of what it said:\n\n${row.log}`} label="Copy it for an agent" /></div></>}</>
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
