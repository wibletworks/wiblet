// Everything that visitors don't see yet, code and content together. A short overview first, and one button that puts it live.
import { useRef, useState } from 'react'
import type { Deploys } from '../src/deploys.ts'
import type { ChangeWaiting, Publishing } from '../src/publishing.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { Commits, words } from './Commits.tsx'
import { editPath, pagePath } from './PagesTable.tsx'
import { ago, count, exactly, Icon, Notice, useRepeating, websiteTrouble } from './parts.tsx'

type Waiting = Answer<'waiting_changes'>
const CODE = 'code'
const list = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const KINDS = { new: ['not_published', 'New'], back: ['not_published', 'Taken down before'], changed: ['changed', 'Changed'] } as const

export function Publish({ path, onServer }: { path: string; onServer: boolean }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const [most, setMost] = useState(30)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => setBusy(undefined)) }
  // Only a server has commits. On someone's own computer, the website follows its code.
  useRepeating(() => { if (onServer && !busy) call('deploys', { commits: most }).then(setNow, setFailure) }, 3)
  const tab = path === '/publish/commits' && onServer ? 'commits' : 'waiting'
  return (
    <div className="screen publish">
      <div className="top"><h1>Publish</h1>{now?.test?.now && <a className="button" href={now.test.link} target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</div>
      {onServer && <nav className="tabs" aria-label="Publish"><a href="/publish" aria-current={tab === 'waiting' ? 'page' : undefined}>Waiting</a><a href="/publish/commits" aria-current={tab === 'commits' ? 'page' : undefined}>Commits{!!now?.newCommits && <> <span className="many">{now.newCommits} new</span></>}</a></nav>}
      {tab === 'waiting' ? <WaitingChanges deploys={now} /> : now ? <Commits now={now} act={act} busy={busy} failure={failure} more={() => setMost(most + 60)} /> : failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}
    </div>
  )
}

function WaitingChanges({ deploys }: { deploys: Deploys | undefined }) {
  const [now, setNow] = useState<Waiting>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<'publish' | 'undo'>()
  const [asking, setAsking] = useState(false)
  /** What someone ticked or unticked themselves. */
  const [chosen, choose] = useState<Record<string, boolean>>({})
  /** What someone ticked in a list before they came here. The rest starts without a tick. */
  const [only, setOnly] = useState(() => new URLSearchParams(location.search).get('only')?.split(',').map(decodeURIComponent))
  const everything = () => { history.replaceState(null, '', '/publish'); setOnly(undefined); choose({}) }
  /** Each draft as it was when it was first on this screen. */
  const first = useRef(new Map<string, number>())
  const take = (answer: Waiting) => { for (const { id, revision } of answer.changes) if (!first.current.has(id)) first.current.set(id, revision); setNow(answer) }
  useRepeating(() => { if (!busy) call('waiting_changes', {}).then((answer) => { take(answer); setFailure((was) => (was?.code === 'admin_off' ? undefined : was)) }, setFailure) }, 3)
  if (!now) return failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" aria-busy="true" />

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
  const act = (what: 'publish' | 'undo', work: Promise<Waiting>) => { setBusy(what); setFailure(undefined); work.then((answer) => { first.current.clear(); everything(); take(answer) }, setFailure).finally(() => { setBusy(undefined); setAsking(false) }) }
  const publish = () => act('publish', call('publish_changes', { ...(takesCode && { build: code!.build }), pages: going.map(({ id, revision }) => ({ page: id, revision })) }))
  const firstTime = !!code?.first
  const nothing = !code && !changes.length

  const button = <button type="button" className="button main" disabled={!all || !!busy || !!publishing || !website.on} onClick={publish}>{busy === 'publish' || publishing ? 'Publishing…' : firstTime && takesCode ? 'Put the website live' : all ? `Publish ${count(all, 'change')}` : 'Nothing ticked'}</button>
  const newest = deploys?.newCommits ? deploys.commits.find((one) => one.isNew) : undefined

  return <>
    {failure && <Notice tone="stop" title={busy === 'undo' ? 'Not undone' : 'That didn’t work'}><p className="said-by">{failure.message}</p></Notice>}
    {!website.on && <Notice title={websiteTrouble(website)}><p>{website.message}</p></Notice>}
    {publishing && <p className="note" role="status">{publishing.by} is publishing: {publishing.pages.length + (publishing.code ? 1 : 0)} of {publishing.of} done.</p>}
    {only && <p className="note">Only what you ticked in the list is ticked here{takesCode && chosen[CODE] === undefined && ', and the code that it needs'}. <button type="button" className="plain" onClick={everything}>Tick everything</button></p>}
    {last && <Last last={last} url={website.url} asking={asking} busy={!!busy} ask={setAsking} undo={() => act('undo', call('undo_publish', { publish: last.id }))} />}
    {building && <p className="help after">A commit is being brought in, “{building.message || building.commit.slice(0, 7)}”. This list changes once it’s there.</p>}
    {!building && newest && <div className="new-in-git"><Icon name="deploy" /><p><strong>{deploys!.newCommits === 1 ? '1 new commit' : `${deploys!.newCommits} new commits`} in git.</strong> {words(newest)}. Nothing changes here until you bring it in.</p><a className="button" href="/publish/commits">See {deploys!.newCommits === 1 ? 'it' : 'them'}</a></div>}
    {nothing ? <div className="empty">
      <strong>Nothing is waiting</strong>
      <p>{website.notLive ? 'Nothing is live yet, and there’s nothing to publish either.' : 'Visitors see everything that’s in here. When someone edits a page or brings in a commit, it waits here until you publish it.'}</p>
      {website.notLive && <a className="button main" href="/settings/repository">Connect the repository</a>}
    </div> : <div className="with-sum">
     <div>
      {code && <>
        <h2 className="first">Code</h2>
        <ul className="changes">
          <li>
            <input type="checkbox" id="tick-code" checked={takesCode} disabled={!!busy} onChange={({ target }) => choose({ ...chosen, [CODE]: target.checked })} />
            <div>
              <label htmlFor="tick-code"><strong>{code.message || 'The code in Wiblet'}</strong></label>
              <span className="when" title={exactly(code.committedAt)}>{[code.commit.slice(0, 7), code.author, ago(code.committedAt)].join(', ')}</span>
              {codeStuck && <p className="trouble">{list(code.problems!.map(({ path }) => path))} {code.problems!.length === 1 ? 'fails' : 'fail'} on the draft website with this code. {code.problems![0]!.message} The live website tries every page itself first, and stays as it is if one fails there too.</p>}
              {code.goesBack && <p className="trouble">This is older than what’s live. Visitors lose {count(code.goesBack.length, 'commit')}: {list(code.goesBack.slice(0, 3).map(({ message }) => `“${message}”`))}{code.goesBack.length > 3 && ' and more'}.</p>}
              {code.takesAway.length > 0 && <p className="trouble">It doesn’t have {list(code.takesAway.map(({ title }) => `“${title}”`))}. Visitors get “not found” there. What {code.takesAway.length === 1 ? 'it says' : 'they say'} is kept, and comes back with the code.</p>}
              {code.hides.map(({ id, title, fields }) => <p key={id} className="trouble">“{title}” no longer shows {list(fields)}. The words are kept.</p>)}
              {code.gains.length > 0 && <p>New fields: {code.gains.map(({ title, fields }) => `${list(fields)} on “${title}”`).join(', ')}.</p>}
              {code.adds.length > 0 && <p>Adds {list(code.adds.map(({ title }) => `“${title}”`))}.</p>}
              {code.commits.length > 1 && <details><summary>{count(code.commits.length, 'commit')}</summary><ul>{code.commits.map((one) => <li key={one.commit}>{one.message} <span className="when">{one.author}, {ago(one.committedAt)}</span></li>)}</ul></details>}
            </div>
          </li>
        </ul>
      </>}

      {changes.length > 0 && <>
        <h2 className={code ? undefined : 'first'}>Pages</h2>
        {goesBack && <p className="help">These aren’t ticked, because the code goes back.</p>}
        <ul className="changes">{changes.map((one) => {
          const why = stuck(one)
          const [colour, said] = KINDS[one.kind]
          const since = first.current.get(one.id) !== one.revision
          return (
            <li key={one.id} data-off={!goes(one) || undefined}>
              <input type="checkbox" id={`tick-${one.id}`} checked={goes(one)} disabled={!!why || !!busy} onChange={({ target }) => choose({ ...chosen, [one.id]: target.checked })} />
              <div>
                <label htmlFor={`tick-${one.id}`}><strong>{one.title}</strong> <span className="path">{one.path}</span></label>
                {one.editedAt && <span className="when" title={exactly(one.editedAt)}>{one.editedBy}, {ago(one.editedAt)}{since && ', changed while you were looking'}</span>}
                {one.problems.length > 0 && <p className="trouble">{one.problems[0]!.label}: {one.problems[0]!.message}{one.problems.length > 1 && ` And ${one.problems.length - 1} more.`} <a href={editPath(one.id)}>Fix it</a></p>}
                {!one.problems.length && why && <p className="help">{why}.</p>}
                {one.needsCode === 'some' && !takesCode && <p className="help">Some of it needs the code, and waits.</p>}
                {one.fields.length > 0 && <Differences fields={one.fields} />}
              </div>
              <span className="state" data-state={colour}>{said}</span>
              <a className="button" href={pagePath(one.id)} aria-label={`Open ${one.title}`}>Open</a>
            </li>
          )
        })}</ul>
      </>}
     </div>
     <section className="sum" aria-label="What goes live">
       <h2>{firstTime && takesCode ? 'All of it goes live at once' : all ? `${count(all, 'change')} ${all === 1 ? 'goes' : 'go'} live${all === 1 ? '' : ' together'}` : 'Pick what goes live'}</h2>
       {firstTime && <p>Your website isn’t live yet. This puts all of it up at once: its code and {count(going.length, 'page')}.</p>}
       <ul>
         {code && !codeStuck && <li><Icon name="check" /> Every page draws with this code</li>}
         {codeStuck && <li data-bad><Icon name="warning" /> The code has a page that fails</li>}
         {toFix.length > 0 && <li data-bad><Icon name="warning" /> {toFix.length === 1 ? '1 page needs' : `${toFix.length} pages need`} fixing first</li>}
         {changes.length > going.length + toFix.length && <li><Icon name="history" /> {count(changes.length - going.length - toFix.length, 'page')} {changes.length - going.length - toFix.length === 1 ? 'keeps' : 'keep'} waiting</li>}
       </ul>
       {button}
       <p className="help">{firstTime ? 'You can change anything afterwards.' : 'You can undo it in one go.'}</p>
     </section>
    </div>}
  </>
}

/** What a page said and says, field by field. */
export const Fields = ({ fields }: { fields: ChangeWaiting['fields'] }) => <dl className="differences">{fields.map(({ field, label, live, draft }) => <div key={field}><dt>{label}</dt><dd>{live ? <del>{live}</del> : <span className="when">Nothing before</span>}</dd><dd>{draft ? <ins>{draft}</ins> : <span className="when">Nothing now</span>}</dd></div>)}</dl>

function Differences({ fields }: { fields: ChangeWaiting['fields'] }) {
  return (
    <details>
      <summary>{fields.length < 4 ? list(fields.map(({ label }) => label)) : `${fields.length} things changed`}</summary>
      <Fields fields={fields} />
    </details>
  )
}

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
