// Who can open the admin. Each person has a page with what they changed, and an invite is a row until someone uses it.
import { useState, type FormEvent } from 'react'
import { agents, call, door, type AgentList, type Answer, type ApiError, type Session } from './api.ts'
import { ago, Copy, exactly, Fact, Icon, Initials, Notice, OutOfDate, Panel, useLook } from './parts.tsx'
import { AccountForm } from './SignIn.tsx'
import { CAN, Changed, failed, Gone, isAway, lastly, OnePage, Remove, type Change } from './Settings.tsx'
import { Table, type Column } from './Table.tsx'

type List = Answer<'list_people'>
type Person = List['people'][number]
type Invite = List['invites'][number]
interface Row { id: string; name: string; person?: Person; invite?: Invite; last?: Change | undefined }
const HOME = { path: '/settings/people', title: 'People' }

export function People({ session, changed, one, go }: { session: Session; changed: (session: Session) => void; /** The person whose page is open, an invite, or a panel. */ one: string | undefined; go: (path: string) => void }) {
  const [list, setList] = useState<List>()
  const [latest, setLatest] = useState<Change[]>([])
  const { off, look } = useLook(() => call('list_people', {}), setList, 10)
  useLook(() => call('list_changes', { most: 1 }), (answer) => setLatest(answer.latest), 60)
  const me = session.me
  const owner = !!me?.owner
  if (list && !list.signIn) return (
    <div className="screen reading">
      <h1>People</h1>
      <p>Nobody has to sign in yet, because only this computer can open the admin. To work with someone else, make an account for yourself first. From then on everybody signs in, and each change says who made it.</p>
      <h2>Make your account</h2>
      <AccountForm parts={['name', 'email', 'password']} start={me && me.name !== 'You' ? { name: me.name } : {}} isNew action="Turn on sign-in" send={async (typed) => { changed(await door('start', typed)); await look() }} />
    </div>
  )
  const invite = one?.startsWith('invite-') ? list?.invites.find(({ id }) => `invite-${id}` === one) : undefined
  if (one && list && !['invite', 'roles'].includes(one) && !invite) {
    const person = list.people.find(({ id }) => id === one)
    return person ? <PersonPage key={person.id} person={person} twice={list.people.filter(({ name }) => name === person.name).length > 1} session={session} look={look} go={go} /> : <Gone up={HOME} what="That person isn’t here" />
  }
  // Whoever hasn't come yet is first, because someone waits for them.
  const rows = list && [
    ...list.invites.map((each): Row => ({ id: `invite-${each.id}`, name: each.name, invite: each })),
    ...list.people.map((person): Row => ({ id: person.id, name: person.name, person, last: latest.find(({ by }) => by === person.name) })).sort((a, b) => (b.person!.lastSeen ?? '').localeCompare(a.person!.lastSeen ?? '')),
  ]
  const joins = <span className="state" data-state="not_published">Hasn’t joined yet</span>
  const role = ({ person }: Row) => (person ? person.owner ? 'Owner' : 'Edits and publishes' : joins)
  const here = ({ person }: Row) => person && (person.id === me?.id ? <span className="state" data-state="live">Now</span> : person.lastSeen ? <span className="when" title={exactly(person.lastSeen)}>{ago(person.lastSeen)}</span> : <span className="when">Not yet</span>)
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Person', by: ({ name }) => name, show: (row) => <div className="names">{row.person ? <Initials name={row.name} /> : <span className="badge" data-who="nobody" aria-hidden="true" />}<div><span><a href={`${HOME.path}/${row.id}`} tabIndex={-1}>{row.name}</a>{row.id === me?.id && <> <span className="when">you</span></>}</span><small>{role(row)}</small></div></div> },
    ...(owner ? [{ key: 'email', label: 'Email', leaves: 'early' as const, by: ({ person }: Row) => person?.email ?? '', show: ({ person }: Row) => <span className="when">{person?.email}</span> }] : []),
    { key: 'can', label: 'What they can do', leaves: 'phone', by: ({ person }) => (person ? person.owner ? 0 : 1 : 2), show: role },
    { key: 'last', label: 'Last change', leaves: 'early', by: ({ last }) => last?.at ?? '', show: ({ invite: by, last }) => (by ? <span className="when">Invited by {by.madeBy}</span> : lastly(last)) },
    { key: 'since', label: 'Joined', leaves: 'early', off: true, by: ({ person }) => person?.madeAt ?? '', show: ({ person }) => person && <span className="when">{ago(person.madeAt)}</span> },
    { key: 'here', label: 'Last here', leaves: 'phone', by: ({ person }) => person?.lastSeen ?? '', show: here },
  ]
  const shut = () => go(HOME.path)
  return (
    <div className="list-screen">
      <header><h1>People</h1><div className="actions"><a className="button calm" href={`${HOME.path}/roles`}>Who can do what</a>{owner && <a className="button main" href={`${HOME.path}/invite`}><Icon name="add" /> Invite someone</a>}</div></header>
      <div className="over-table">{list ? <OutOfDate off={off} /> : off && <Notice tone="stop" title="The list didn’t load"><p>{off.message} People who are signed in carry on.</p></Notice>}</div>
      {!(off && !list) && <Table<Row> id="people" one="person" many="people" tight rows={rows} columns={columns} name={({ name }) => name} words={({ name, person }) => `${name} ${person?.email ?? ''}`} open={({ id }) => `${HOME.path}/${id}`} go={go} empty={null}
        views={[{ key: 'all', label: 'All', has: () => true }, { key: 'owners', label: 'Owners', has: ({ person }) => !!person?.owner }, { key: 'invited', label: 'Haven’t joined yet', has: ({ invite: by }) => !!by }, { key: 'away', label: 'Not here for 30 days', has: ({ person }) => !!person && person.id !== me?.id && isAway(person.lastSeen) }]} />}
      {one === 'invite' && owner && <InvitePanel provider={session.provider} done={shut} look={look} />}
      {one === 'roles' && <Roles shut={shut} />}
      {invite && <Invited invite={invite} owner={owner} shut={shut} look={look} />}
    </div>
  )
}

const LinkToSend = ({ said, link }: { said: string; link: string }) => <div className="command" role="status"><p>{said}</p><code>{link}</code><Copy text={link} label="Copy the link" /></div>

function InvitePanel({ provider, done, look }: { provider: string | undefined; done: () => void; look: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [made, setMade] = useState<Answer<'invite_person'>>()
  const [failure, setFailure] = useState<ApiError>()
  const invite = (event: FormEvent) => { event.preventDefault(); setFailure(undefined); call('invite_person', { name }).then((answer) => { setMade(answer); void look() }, setFailure) }
  return (
    <Panel title="Invite someone" shut={done}>
      {made ? <><div className="in"><LinkToSend said={`Send this to ${made.name} yourself. It works once, for 7 days, and lets them make an account.`} link={made.link} /></div><div className="actions"><button type="button" className="button main" onClick={done}>Done</button></div></> : (
        <form onSubmit={invite}>
          <div>
            {provider && <p className="help">Everyone that {provider} lets in may get in by themselves. <a href="/settings/sign-in">See how people sign in</a></p>}
            <div className="field"><label htmlFor="invite-name">Who is it for?</label><input id="invite-name" value={name} autoComplete="off" onChange={(event) => setName(event.target.value)} /></div>
            {failure && <p className="trouble" role="alert">{failure.message}</p>}
            <p className="help">You get a link to send them yourself. They can change what the website says and publish it. You can make them an owner afterwards.</p>
          </div>
          <div className="actions"><button type="submit" className="button main" disabled={!name.trim()}>Make an invite link</button><button type="button" className="button" onClick={done}>Cancel</button></div>
        </form>
      )}
    </Panel>
  )
}

const Roles = ({ shut }: { shut: () => void }) => (
  <Panel title="Who can do what" shut={shut}>
    <div className="in">
      <section><h3>Everyone here</h3><ul className="can">{['Change what the website says, and publish it', 'Add and take down entries, pictures and dashboards', 'Bring in a commit, and put it live', 'Connect agents of their own'].map((one) => <li key={one}><Icon name="check" /> {one}</li>)}</ul></section>
      <section><h3>Only owners</h3><ul className="can">{['Decide who gets in, and how', 'Set the website’s secrets', 'Connect or disconnect the repository', 'See and remove everyone’s agents'].map((one) => <li key={one}><Icon name="check" /> {one}</li>)}</ul></section>
      <p className="help">There’s always at least one owner.</p>
    </div>
  </Panel>
)

function Invited({ invite: { id, name, madeBy, expiresAt }, owner, shut, look }: { invite: Invite; owner: boolean; shut: () => void; look: () => Promise<void> }) {
  const [failure, setFailure] = useState<ApiError>()
  const [typed, setTyped] = useState(name)
  const act = (work: Promise<unknown>) => void work.then(() => { shut(); void look() }, setFailure)
  return (
    <Panel title={name} shut={shut}>
      <div className="in">
        {failed(failure)}
        {owner && <form className="field" onSubmit={(event) => { event.preventDefault(); act(call('change_invite', { invite: id, name: typed })) }}><label htmlFor="invite-for">Who is it for?</label><input id="invite-for" value={typed} autoComplete="off" maxLength={60} onChange={({ target }) => setTyped(target.value)} /><div className="actions"><button type="submit" className="button" disabled={!typed.trim() || typed.trim() === name}>Save the name</button></div></form>}
        <p>{name} hasn’t used the link yet. For safety it’s only shown once, so if it got lost, cancel this one and make another.</p>
        <dl className="facts"><Fact name="Invited by">{madeBy}</Fact><Fact name="Works until">{exactly(expiresAt)}</Fact></dl>
      </div>
      {owner && <div className="actions"><button type="button" className="button" onClick={() => act(call('cancel_invite', { invite: id }))}>Cancel the invite</button></div>}
    </Panel>
  )
}

function PersonPage({ person: { id, name, email, owner: owns, lastSeen, madeAt, connected }, twice, session, look, go }: { person: Person; twice: boolean; session: Session; look: () => Promise<void>; go: (path: string) => void }) {
  const [its, setIts] = useState<AgentList['agents']>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<string>()
  const [changing, setChanging] = useState(false)
  const isMe = id === session.me?.id
  const owner = !!session.me?.owner
  useLook(() => agents(), (list) => setIts(list.agents.filter((one) => one.person?.id === id)), 30)
  const act = (work: Promise<unknown>, then?: () => void) => { setBusy(true); setFailure(undefined); void work.then(() => { then?.(); return look() }, setFailure).finally(() => setBusy(false)) }
  return (
    <OnePage up={HOME} title={name} beside={isMe && <span className="when">you</span>} notices={failed(failure)} actions={<>
      {isMe && <a className="button" href="/settings/account">Your account</a>}
      {(owner || isMe) && <button type="button" className="button" onClick={() => setChanging(true)}>{owner ? 'Change name or email' : 'Change your name'}</button>}
      {owner && <button type="button" className="button" disabled={busy} onClick={() => act(call('set_owner', { person: id, owner: !owns }), () => { if (isMe) location.reload() })}>{owns ? 'Stop being an owner' : 'Make an owner'}</button>}
    </>} about={<>
      <dl className="facts">
        <Fact name="Can do">{owns ? 'Everything, as an owner' : 'Edit and publish'}</Fact>
        {email && <Fact name="Email">{email}</Fact>}
        {owner && session.provider && <Fact name="Signs in with">{connected ? session.provider : 'A password'}</Fact>}
        <Fact name="Last here">{isMe ? 'Now' : lastSeen ? <span title={exactly(lastSeen)}>{ago(lastSeen)}</span> : 'Not yet'}</Fact>
        <Fact name="Joined">{exactly(madeAt)}</Fact>
      </dl>
      {(owner || isMe) && <><h2>{isMe ? 'Your agents' : 'Their agents'}</h2>{its?.length ? <ul className="facts">{its.slice(0, 5).map((one) => <li key={one.id}><a href={`/settings/agents/${one.id}`}>{one.name}</a> <span className="when">{CAN[one.level]}</span></li>)}</ul> : <p className="help">None. Any that {isMe ? 'you connect' : 'they connect'} show here{!isMe && ', and stop when they’re removed'}.</p>}{!!its && its.length > 5 && <p className="after"><a href="/settings/agents">See all {its.length}</a></p>}</>}
      {owner && session.passwords && <><h2>Password</h2>{link ? <LinkToSend said={`${isMe ? 'Open this to choose a new password.' : `Send this to ${name} yourself, and to nobody else. It lets them choose a new password.`} It works once, for 7 days.`} link={link} /> : <button type="button" className="button" disabled={busy} onClick={() => act(call('new_password_link', { person: id }).then((made) => setLink(made.link)))}>New password</button>}</>}
      {owner && !isMe && <Remove title={`Remove ${name}`} about="They’re signed out at once and stay out, and so do their agents. What they wrote stays." sure={`Remove ${name}`} busy={busy} run={() => act(call('remove_person', { person: id }), () => go(HOME.path))} />}
    </>}>
      <h2>What {isMe ? 'you' : 'they'} changed</h2>
      <Changed key={name} by={name} twice={twice} none="Nothing yet." />
      {changing && <ChangePerson id={id} name={name} email={owner ? email : undefined} by={connected ? session.provider : undefined} isMe={isMe} shut={() => setChanging(false)} done={() => { if (isMe) location.reload(); else void look().then(() => setChanging(false)) }} />}
    </OnePage>
  )
}

/** The name that someone's work shows under, and for an owner what they sign in with. */
export function ChangePerson({ id, name: was, email: before, by, isMe, shut, done }: { id: string; name: string; /** Without it, only the name can change. */ email: string | undefined; /** The provider they sign in with, if it isn't a password. */ by?: string | undefined; isMe: boolean; shut: () => void; done: () => void }) {
  const [name, setName] = useState(was)
  const [email, setEmail] = useState(before ?? '')
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const save = (event: FormEvent) => { event.preventDefault(); setBusy(true); setFailure(undefined); call('change_person', { person: id, ...(name.trim() !== was && { name }), ...(before !== undefined && email.trim() !== before && { email }) }).then(done, (error) => { setFailure(error); setBusy(false) }) }
  return (
    <Panel title={isMe ? 'Change your account' : `Change ${was}`} shut={shut}>
      <form onSubmit={save}>
        <div>
          <div className="field"><label htmlFor="person-name">Name</label><p className="help" id="person-name-help">What {isMe ? 'you' : 'they'} change shows under it from now on. Older versions of a page keep the name that they have.</p><input id="person-name" value={name} autoComplete="off" maxLength={60} aria-describedby="person-name-help" onChange={({ target }) => setName(target.value)} /></div>
          {before !== undefined && <div className="field"><label htmlFor="person-email">Email</label><p className="help" id="person-email-help">{isMe ? 'You' : 'They'} {by ? `sign in with ${by}, and that stays the same. A password here, if ${isMe ? 'you' : 'they'} have one, goes with this address.` : `sign in with this and ${isMe ? 'your' : 'their'} password. The password stays the same.`}</p><input id="person-email" type="email" value={email} autoComplete="off" aria-describedby="person-email-help" onChange={({ target }) => setEmail(target.value)} /></div>}
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={busy || !name.trim() || name.trim() === was && (before === undefined || email.trim() === before)}>Save</button><button type="button" className="button" onClick={shut}>Cancel</button></div>
      </form>
    </Panel>
  )
}
