// Everything that visitors don't see yet, code and content together. A short overview first, and one button that puts it live.
import { useRef, useState } from 'react'
import type { ChangeWaiting, Publishing } from '../src/publishing.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Icon, Notice, useRepeating, websiteTrouble } from './parts.tsx'

type Waiting = Answer<'waiting_changes'>
const CODE = 'code'
export const count = (many: number, what: string) => `${many} ${what}${many === 1 ? '' : 's'}`
const list = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const KINDS = { new: ['not_published', 'New'], back: ['not_published', 'Taken down before'], changed: ['changed', 'Changed'] } as const

export function Publish() {
  const [now, setNow] = useState<Waiting>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<'publish' | 'undo'>()
  const [asking, setAsking] = useState(false)
  /** What someone ticked or unticked themselves. */
  const [chosen, choose] = useState<Record<string, boolean>>({})
  /** Each draft as it was when it was first on this screen. */
  const first = useRef(new Map<string, number>())
  const take = (answer: Waiting) => { for (const { id, revision } of answer.changes) if (!first.current.has(id)) first.current.set(id, revision); setNow(answer) }
  useRepeating(() => { if (!busy) call('waiting_changes', {}).then((answer) => { take(answer); setFailure((was) => (was?.code === 'admin_off' ? undefined : was)) }, setFailure) }, 3)
  if (!now) return <div className="screen reading" aria-busy={!failure}><h1>Publish</h1>{failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>

  const { code, building, changes, publishing, last, website } = now
  const byId = new Map(changes.map((one) => [one.id, one]))
  const codeStuck = !!code?.problems?.length
  /** Whoever goes back is in a hurry, and what's being written has nothing to do with it. */
  const goesBack = !!code?.goesBack
  const wants = (id: string, otherwise: boolean) => chosen[id] ?? otherwise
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
  const act = (what: 'publish' | 'undo', work: Promise<Waiting>) => { setBusy(what); setFailure(undefined); work.then((answer) => { first.current.clear(); choose({}); take(answer) }, setFailure).finally(() => { setBusy(undefined); setAsking(false) }) }
  const publish = () => act('publish', call('publish_changes', { ...(takesCode && { build: code!.build }), pages: going.map(({ id, revision }) => ({ page: id, revision })) }))
  const firstTime = !!code?.first
  const nothing = !code && !changes.length

  return (
    <div className="screen publish">
      <header>
        <h1>Publish</h1>
        {!nothing && <button type="button" className="button main" disabled={!all || !!busy || !!publishing || !website.on} onClick={publish}>{busy === 'publish' || publishing ? 'Publishing…' : firstTime && takesCode ? 'Put the website live' : all ? `Publish ${count(all, 'change')}` : 'Nothing ticked'}</button>}
      </header>
      <p>{nothing ? website.notLive ? 'Nothing is live yet, and there’s nothing to publish either.' : 'Nothing is waiting. Visitors see everything that’s in here.'
        : firstTime ? <>Your website isn’t live yet. This puts all of it up at once: its code and {count(going.length, 'page')}.</>
        : <>{list([...(code ? [code.commits.length ? count(code.commits.length, 'commit') : 'newer code'] : []), ...(changes.length ? [count(changes.length, 'page')] : [])])} {(code?.commits.length ?? 0) + changes.length === 1 ? 'is' : 'are'} waiting to go live.</>}
        {toFix.length > 0 && <> {toFix.length === 1 ? '1 needs' : `${toFix.length} need`} fixing first.</>}</p>
      {website.notLive && nothing && <div className="actions after"><a className="button main" href="/deploy">Connect the repository</a></div>}

      {failure && <Notice tone="stop" title={busy === 'undo' ? 'Not undone' : 'That didn’t work'}><p className="said-by">{failure.message}</p></Notice>}
      {!website.on && <Notice title={websiteTrouble(website)}><p>{website.message}</p></Notice>}
      {publishing && <p className="note" role="status">{publishing.by} is publishing: {publishing.pages.length + (publishing.code ? 1 : 0)} of {publishing.of} done.</p>}
      {last && <Last last={last} url={website.url} asking={asking} busy={!!busy} ask={setAsking} undo={() => act('undo', call('undo_publish', { publish: last.id }))} />}
      {building && <p className="help after">A newer commit is being built, “{building.message || building.commit.slice(0, 7)}”. It shows up here once it’s on draft.</p>}

      {code && <>
        <h2>Code</h2>
        <ul className="changes">
          <li>
            <input type="checkbox" id="tick-code" checked={takesCode} disabled={!!busy} onChange={({ target }) => choose({ ...chosen, [CODE]: target.checked })} />
            <div>
              <label htmlFor="tick-code"><strong>{code.message || 'The code on draft'}</strong></label>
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
        <h2>Pages</h2>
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
                {one.problems.length > 0 && <p className="trouble">{one.problems[0]!.label}: {one.problems[0]!.message}{one.problems.length > 1 && ` And ${one.problems.length - 1} more.`} <a href={`/pages/${encodeURIComponent(one.id)}`}>Fix it</a></p>}
                {!one.problems.length && why && <p className="help">{why}.</p>}
                {one.needsCode === 'some' && !takesCode && <p className="help">Some of it needs the code, and waits.</p>}
                {one.fields.length > 0 && <Differences fields={one.fields} />}
              </div>
              <span className="state" data-state={colour}>{said}</span>
              <a className="button" href={`/pages/${encodeURIComponent(one.id)}`} aria-label={`Open ${one.title}`}>Open</a>
            </li>
          )
        })}</ul>
      </>}
    </div>
  )
}

/** What a page said and says, field by field. */
function Differences({ fields }: { fields: ChangeWaiting['fields'] }) {
  return (
    <details>
      <summary>{fields.length < 4 ? list(fields.map(({ label }) => label)) : `${fields.length} things changed`}</summary>
      <dl>{fields.map(({ field, label, live, draft }) => <div key={field}><dt>{label}</dt><dd>{live ? <del>{live}</del> : <span className="when">Nothing before</span>}</dd><dd>{draft ? <ins>{draft}</ins> : <span className="when">Nothing now</span>}</dd></div>)}</dl>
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
