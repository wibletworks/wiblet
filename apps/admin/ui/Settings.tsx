// What the screens in Settings share: a page for each person, agent and plugin, and what someone changed.
import { useState, type ReactNode } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { commitPath } from './Commits.tsx'
import { exactly, Icon, Notice, useLook } from './parts.tsx'
import { pagePath } from './PagesTable.tsx'
import type { Level } from '../src/access.ts'

export type Change = Answer<'list_changes'>['changes'][number]
const DID = { published: 'Published', edited: 'Edited', changed: 'Changed', brought_in: 'Brought in' } as const
const leadsTo = ({ what, id, gone }: Change) => (gone ? undefined : what === 'dashboard' ? `/dashboards/${id}` : what === 'commit' ? commitPath({ commit: id }) : pagePath(id))
/** The last thing that someone did, as a sentence. */
const sentence = ({ did, title, fields, waits }: Change) => (did !== 'edited' ? `${DID[did]} ${title}` : fields ? `${fields.length > 1 ? `${fields.length} fields` : fields[0]} on ${title}` : `${waits ? 'Wrote' : 'Edited'} ${title}`)
export const lastly = (one: Change | undefined) => (one ? <span className="one-line" title={sentence(one)}>{sentence(one)}</span> : <span className="when">Nothing yet</span>)

const dayOf = (time: string) => { const day = new Date(time); return day.toDateString() === new Date().toDateString() ? 'Today' : day.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) }
/** How many show first. A phone has what to know about someone under them. */
const most = () => (matchMedia('(max-width: 760px)').matches ? 5 : 15)
/** What a person or an agent changed, newest first, under the day that it was. */
export function Changed({ by, twice, none }: { by: string; /** Another one has this name too, and a change only knows the name. */ twice?: boolean; none: string }) {
  const [list, setList] = useState<Change[]>()
  const [all, setAll] = useState(false)
  const [first] = useState(most)
  const { off } = useLook(() => call('list_changes', { by, most: 200 }), ({ changes }) => setList(changes), 30)
  if (!list) return off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />
  if (!list.length) return <p className="help">{none}</p>
  const days = Map.groupBy(all ? list : list.slice(0, first), ({ at }) => dayOf(at))
  return <>
    {twice && <p className="help">Another one here has the same name, so this has what both of them changed.</p>}
    <div className="feed">{[...days].map(([day, changes]) => <section key={day}><h3>{day}</h3><ul>{changes.map((one) => {
      const to = leadsTo(one)
      return <li key={`${one.id} ${one.did} ${one.at}`}><time dateTime={one.at} title={exactly(one.at)}>{new Date(one.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(' ', '\u00a0')}</time><div>{to ? <a href={to}>{one.title}</a> : <strong>{one.title}</strong>} <span className="when">{one.what}</span><small>{one.fields ? one.fields.join(', ') : one.did === 'edited' && one.waits ? 'Wrote it' : DID[one.did]}</small></div>{one.waits ? <span className="state" data-state="changed">Waiting to go live</span> : one.gone ? <span className="when">Not there any more</span> : <span />}</li>
    })}</ul></section>)}</div>
    {!all && list.length > first && <button type="button" className="button after" onClick={() => setAll(true)}>Show all {list.length}{list.length === 200 && ' of the newest'}</button>}
  </>
}

/** A screen of its own for one of a list: what it did or holds on the left, and what to know about it on the right. */
export const OnePage = ({ up, title, beside, actions, children, about, notices }: { up: { path: string; title: string }; title: string; /** Small, after the title. */ beside?: ReactNode; actions?: ReactNode; notices?: ReactNode; children: ReactNode; about: ReactNode }) => (
  <div className="details">
    <p className="crumb"><a href={up.path}>{up.title}</a> <span aria-hidden="true">/</span> <span>{title}</span></p>
    <header><h1>{title}</h1>{beside}{actions && <div className="actions">{actions}</div>}</header>
    {notices}
    <div className="columns" data-under><div>{children}</div><div className="about">{about}</div></div>
  </div>
)
/** Nobody has it, or whoever looks may not see it. */
export const Gone = ({ up, what }: { up: { path: string; title: string }; what: string }) => <div className="empty"><strong>{what}</strong><p>It may have been removed since.</p><a className="button main" href={up.path}>{up.title}</a></div>

/** The last thing on the page, because it takes something away. It asks first. */
export function Remove({ title, about, sure, busy, run }: { title: string; about: string; /** The button that does it. */ sure: string; busy: boolean; run: () => void }) {
  const [asking, setAsking] = useState(false)
  return <div className="end-act"><div><strong>{title}</strong><p className="help">{about}</p></div>{asking ? <div className="actions" role="group" aria-label={title}><button type="button" className="button stop" autoFocus disabled={busy} onClick={run}>{sure}</button><button type="button" className="button" onClick={() => setAsking(false)}>Cancel</button></div> : <button type="button" className="button" onClick={() => setAsking(true)}>{sure.split(' ')[0]}</button>}</div>
}

const ORDER: Level[] = ['read', 'edit', 'publish']
export const CAN: Record<Level, string> = { read: 'Look only', edit: 'Edit, but not publish', publish: 'Edit and publish' }
/** Look, Edit, Publish: filled as far as an agent may go. */
export const Ladder = ({ level }: { level: Level }) => <span className="ladder" role="img" aria-label={CAN[level]}>{['Look', 'Edit', 'Publish'].map((one, index) => <i key={one} data-on={index <= ORDER.indexOf(level) || undefined}>{one}</i>)}</span>
const LETS: Record<Level, string[]> = {
  read: ['Read every page, draft, picture and answer', 'See what’s waiting, and how the website does'],
  edit: ['Read everything here', 'Change words and pictures, and add entries', 'Build dashboards'],
  publish: ['Read everything here', 'Change words and pictures, and add entries', 'Put changes live, and undo that', 'Take a page down'],
}
const NEVER = ['Read or set a secret', 'Decide who gets in', 'Connect a repository, or change the code']
export const never = (level: Level) => (level === 'read' ? ['Change anything', ...NEVER.slice(0, 2)] : level === 'edit' ? ['Put anything live', ...NEVER] : NEVER)
export const CanDo = ({ level }: { level: Level }) => <ul className="can">{LETS[level].map((one) => <li key={one}><Icon name="check" /> {one}</li>)}{never(level).map((one) => <li key={one} data-never><Icon name="close" /> Never: {one[0]!.toLowerCase() + one.slice(1)}</li>)}</ul>

export const failed = (failure: ApiError | undefined, title = 'That didn’t work') => failure && <Notice tone="stop" title={title}><p className="said-by">{failure.message}</p></Notice>
/** Not here for this long is worth a look. */
export const isAway = (last: string | undefined) => !last || Date.now() - Date.parse(last) > 30 * 24 * 60 * 60_000
