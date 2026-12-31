// The branch's commits: which one is in Wiblet, which one visitors have, and what's new in git.
import { useEffect, useState, type ReactNode } from 'react'
import type { Build, CommitRow, Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, count, exactly, Notice } from './parts.tsx'

/** What it's busy with, in the order it does them. */
export const DOING = [['code', 'Get the code'], ['packages', 'Install its packages'], ['build', 'Build the website'], ['draft', 'Start the draft website']] as const
type Said = Pick<Build, 'commit' | 'message' | 'author' | 'committedAt'>
export const words = (one: Said) => one.message || 'A new commit'
const by = (one: Said) => <span title={one.committedAt && exactly(one.committedAt)}>{[one.commit.slice(0, 7), one.author, one.committedAt && ago(one.committedAt)].filter(Boolean).join(', ')}</span>

export function Commits({ now, act, busy, failure, more }: { now: Deploys; act: (what: string, work: Promise<Deploys>) => void; busy: string | undefined; failure: ApiError | undefined; more: () => void }) {
  const [asking, setAsking] = useState<string>()
  const { repository, test, live, builds, commits, broughtIn, newCommits } = now
  const find = (id: string | undefined) => builds.find((one) => one.id === id)
  const [here, shown] = [find(test?.now), find(live.now)]
  const building = builds.some((one) => one.state === 'building')
  if (!repository || !here && !shown) return <>
    <p>{repository ? 'Wiblet is setting up the website. Its commits show up here once that’s done.' : 'The website’s repository isn’t connected, so there are no commits to show.'}</p>
    <div className="actions after"><a className="button main" href="/settings/repository">{repository ? 'See how it’s going' : 'Connect the repository'}</a></div>
  </>
  const side = (id: string, title: string, colour: string, said: string, one: Build | undefined, more: ReactNode) => (
    <section aria-labelledby={id}><h2 id={id} className="state" data-state={colour}>{title}<small>{said}</small></h2>{one && <><strong>{words(one)}</strong>{by(one)}</>}{more}</section>
  )
  return <>
    {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
    {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble} New commits don’t show up until it can. The website isn’t affected. <a href="/settings/repository">Look at the repository</a></p></Notice>}
    {live.faults && <Notice title={`${live.faults.length === 1 ? 'A page has' : 'Some pages have'} failed for visitors`}>{live.faults.slice(0, 3).map((one) => <p key={one.path}><code>{one.path}</code> {one.message}. {one.count > 1 && `${one.count} times, last `}{ago(one.at)}</p>)}</Notice>}
    <div className="places">
      {side('in-wiblet', 'In Wiblet', 'changed', 'This admin and the draft website have this', here, <>
        {test?.trouble ? <p>{test.trouble}</p> : !here && <p>Nothing has been built yet.</p>}
        {broughtIn && <span title={exactly(broughtIn.at)}>Brought in by {broughtIn.by}, {ago(broughtIn.at)}</span>}
        {here?.problems && <><p className="trouble">On the draft website, {here.problems.map(({ path }) => path).join(', ')} {here.problems.length === 1 ? 'fails' : 'fail'}. {here.problems[0]!.message}</p><p>If it needs a key or another setting, give it a test value under <a href="/settings/secrets">Secrets</a>.</p></>}
      </>)}
      {side('on-live', 'Live', shown ? 'live' : 'off', 'Visitors get this', shown, <>
        {!shown && <p>{live.trouble ?? 'Nothing is live yet.'}</p>}
        {shown && live.trouble && <p className="trouble">{live.trouble}</p>}
      </>)}
    </div>
    {now.notBroughtIn && <Notice tone="stop" title="That commit isn’t in Wiblet"><p className="said-by">{now.notBroughtIn}</p></Notice>}
    <p>{newCommits > 0 ? <><strong>{newCommits === 1 ? 'There’s 1 new commit' : `There are ${newCommits} new commits`} in git.</strong> Nothing changes here until you bring one in.</> : 'Wiblet has the newest commit. You can go back to an older one.'} What people wrote is kept, and visitors see nothing until you publish.</p>
    {commits.length === 0 ? <p className="after">Wiblet is looking for the newest commit.</p> : (
      <ul className="builds">
        {commits.map((one, index) => (
          <li key={one.commit}>
            <div><strong>{words(one)}</strong>{by(one)}</div>
            <span className="states"><Where one={one} /></span>
            <div className="actions">
              {!one.inWiblet && one.state !== 'building' && asking !== one.commit && <button type="button" className="button" disabled={!!busy || building} aria-label={`${one.isNew ? 'Bring in' : 'Go back to'} “${words(one)}”`} onClick={() => setAsking(one.commit)}>{one.state === 'failed' ? 'Try it again' : one.isNew ? 'Bring in' : 'Go back to this'}</button>}
              {one.inWiblet && !one.live && <a className="button" href="/publish">Review and publish</a>}
            </div>
            {asking === one.commit && <Switch one={one} busy={!!busy} put={() => { act(one.commit, call('bring_in_commit', { commit: one.commit })); setAsking(undefined) }} cancel={() => setAsking(undefined)} />}
            {one.outside && <p className="help">It only changed files outside {repository.folder}. That still matters if the website uses files from there.</p>}
            {one.elsewhere && <p className="help">This one isn’t in the list of the branch’s commits. It may be older, or not on the branch any more.</p>}
            {one.log && <details open={index === 0}><summary>What it said</summary><pre tabIndex={0}>{one.log}</pre></details>}
          </li>
        ))}
      </ul>
    )}
    {now.moreCommits && <div className="actions after"><button type="button" className="button" onClick={more}>Show older commits</button></div>}
  </>
}

/** Which websites run a commit, and how its build went. */
function Where({ one }: { one: CommitRow }) {
  const tag = (colour: string, said: string) => <span className="state" data-state={colour}>{said}</span>
  if (one.state === 'building') return tag('changed', DOING.find(([name]) => name === one.doing)?.[1] ?? 'Building')
  return <>{one.live && tag('live', 'Live')}{one.inWiblet && tag('changed', 'In Wiblet')}{one.state === 'failed' && !one.live && !one.inWiblet ? tag('failed', 'Didn’t build') : one.isNew && tag('not_published', 'New')}</>
}

/** Says what a commit would change in the admin, before it's brought in. */
function Switch({ one, busy, put, cancel }: { one: CommitRow; busy: boolean; put: () => void; cancel: () => void }) {
  const [would, setWould] = useState<Answer<'bring_in_commit'>['would'] | 'asking'>('asking')
  useEffect(() => { call('bring_in_commit', { commit: one.commit, check: true }).then((answer) => setWould(answer.would), () => setWould(undefined)) }, [one.commit])
  const names = (all: { title: string }[]) => all.map(({ title }) => `“${title}”`).join(', ')
  return (
    <div className="switch">
      {would === 'asking' ? <p aria-busy="true">Looking at what it changes…</p> : would ? <>
        {would.takesAway.length > 0 && <p>It doesn’t have {names(would.takesAway)}, so {would.takesAway.length === 1 ? 'that leaves' : 'those leave'} the admin until you bring in a commit that does.</p>}
        {would.hides.map(({ id, title, fields }) => <p key={id}>“{title}” won’t show {fields.join(', ')}.</p>)}
        {would.adds.length > 0 && <p>It has {names(would.adds)} as well.</p>}
        {would.gains.map(({ id, title, fields }) => <p key={id}>“{title}” gets {fields.join(', ')}.</p>)}
        <p>{would.takesAway.length || would.hides.length ? 'All the words in them are kept.' : would.adds.length || would.gains.length ? '' : 'The pages and fields stay as they are.'}</p>
      </> : <p>Wiblet has to build this one first, so it can’t tell yet which pages it has. Whatever it lacks is kept, and everything stays as it is if it doesn’t build.</p>}
      <div className="actions"><button type="button" className="button main" autoFocus disabled={busy} onClick={put}>{busy ? 'Bringing it in…' : 'Bring it in'}</button><button type="button" className="button" disabled={busy} onClick={cancel}>Cancel</button></div>
    </div>
  )
}
