import { useEffect, useId, useState, type FormEvent } from 'react'
import { call, door, signInSettings, type Answer, type ApiError, type Session, type SignInSettings } from './api.ts'
import { ago, Copy, exactly, Icon, Initials, Notice, useRepeating } from './parts.tsx'
import { AccountForm, Elsewhere } from './SignIn.tsx'

export function People({ session, changed, signOut }: { session: Session; changed: (session: Session) => void; signOut: () => void }) {
  const [list, setList] = useState<Answer<'list_people'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [inviting, setInviting] = useState(false)
  const [link, setLink] = useState<{ said: string; link: string }>()
  const [removing, setRemoving] = useState<string>()
  /** Whose row has its buttons out. */
  const [changing, setChanging] = useState<string>()
  const owner = !!session.me?.owner
  const refresh = () => call('list_people', {}).then((answer) => { setList(answer); setFailure(undefined) }, setFailure)
  useRepeating(() => void refresh(), 10)
  const act = (work: Promise<unknown>) => void work.then(() => { setRemoving(undefined); setChanging(undefined); return refresh() }, setFailure)

  if (!list) return <div className="screen reading" aria-busy={!failure}><h1>People</h1>{failure ? <Notice tone="stop" title="The list didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>
  if (!list.signIn) return (
    <div className="screen reading">
      <h1>People</h1>
      <p>Nobody has to sign in yet, because only this computer can open the admin. To work with someone else, make an account for yourself first. From then on everybody signs in, and each change says who made it.</p>
      <h2>Make your account</h2>
      <AccountForm parts={['name', 'email', 'password']} start={session.me && session.me.name !== 'You' ? { name: session.me.name } : {}} isNew action="Turn on sign-in" send={async (typed) => { changed(await door('start', typed)); await refresh() }} />
    </div>
  )
  return (
    <div className="screen">
      <div className="top">
        <h1>People</h1>
        {owner && !inviting && <button type="button" className="button main" onClick={() => { setInviting(true); setLink(undefined) }}><Icon name="add" /> Invite someone</button>}
      </div>
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {inviting && <Invite done={(made) => { setInviting(false); if (made) { setLink({ said: `Send this to ${made.name} yourself. It works once, for 7 days, and lets them make an account.`, link: made.link }); void refresh() } }} />}
      {link && <div className="command" role="status"><p>{link.said}</p><code>{link.link}</code><Copy text={link.link} label="Copy the link" /></div>}
      <p>Everyone here can edit and publish. Owners also decide who can sign in{owner ? '' : ', so ask one of them to invite someone'}.</p>
      <ul className="people">
        {list.people.map(({ id, name, email, lastSeen, owner: owns }) => (
          <li key={id}>
            <Initials name={name} />
            <div><strong>{name}{id === session.me?.id && ' (you)'}</strong><span>{[owns ? 'Owner' : '', email].filter(Boolean).join(' · ')}</span></div>
            <span className="when">{lastSeen ? <span title={exactly(lastSeen)}>Here {ago(lastSeen)}</span> : 'Hasn’t been here yet'}</span>
            {removing === id ? (
              <div className="actions" role="group" aria-label={`Remove ${name}?`}>
                <button type="button" className="button stop" autoFocus onClick={() => act(call('remove_person', { person: id }))}>Remove {name}</button>
                <button type="button" className="button" onClick={() => setRemoving(undefined)}>Cancel</button>
              </div>
            ) : (
              <div className="actions">
                {id === session.me?.id && session.provider && !session.me.connected && <Elsewhere name={session.provider} why={{ connect: true }} plain>Connect {session.provider}</Elsewhere>}
                {owner && changing !== id && <button type="button" className="button" aria-label={`Change ${name}`} onClick={() => setChanging(id)}>Change…</button>}
                {owner && changing === id && <>
                  {session.passwords && <button type="button" className="button" onClick={() => void call('new_password_link', { person: id }).then((made) => { setInviting(false); setFailure(undefined); setChanging(undefined); setLink({ said: `${id === session.me?.id ? 'Open this to choose a new password.' : `Send this to ${made.name} yourself, and to nobody else. It lets them choose a new password.`} It works once, for 7 days.`, link: made.link }) }, setFailure)}>New password</button>}
                  <button type="button" className="button" onClick={() => act(call('set_owner', { person: id, owner: !owns }).then(() => { if (id === session.me?.id) location.reload() }))}>{owns ? 'Stop being an owner' : 'Make an owner'}</button>
                  {id !== session.me?.id && <button type="button" className="button" onClick={() => setRemoving(id)}>Remove</button>}
                </>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.invites.length > 0 && (
        <>
          <h2>Invited</h2>
          <ul className="people">
            {list.invites.map(({ id, name, madeBy, expiresAt }) => (
              <li key={id}><Initials name={name} /><div><strong>{name}</strong><span>Invited by {madeBy}</span></div><span className="when">Works until {exactly(expiresAt)}</span><div className="actions">{owner && <button type="button" className="button" onClick={() => act(call('cancel_invite', { invite: id }))}>Cancel the invite</button>}</div></li>
            ))}
          </ul>
        </>
      )}
      {owner && <HowTo connected={!!session.me?.connected} />}
    </div>
  )
}

/** How people sign in, for owners. */
function HowTo({ connected }: { connected: boolean }) {
  const id = useId()
  const [now, setNow] = useState<SignInSettings>()
  const [typed, setTyped] = useState<Record<'name' | 'issuer' | 'clientId' | 'clientSecret', string>>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  useEffect(() => { signInSettings().then(setNow, setFailure) }, [])
  const change = (what: object) => {
    setBusy(true)
    setFailure(undefined)
    // The rest of the screen says who can sign in and how, so it starts again.
    signInSettings(what).then(() => location.reload(), (error) => { setFailure(error); setBusy(false) })
  }
  if (!now) return failure ? <Notice tone="stop" title="The settings didn’t load"><p>{failure.message}</p></Notice> : null
  const { provider } = now
  const box = (name: keyof NonNullable<typeof typed>, label: string, help?: string, more: object = {}) => (
    <div className="field">
      <label htmlFor={id + name}>{label}</label>
      {help && <p className="help" id={`${id + name}-help`}>{help}</p>}
      <input id={id + name} value={typed![name]} spellCheck={false} autoCapitalize="none" autoComplete="off" aria-describedby={help && `${id + name}-help`} onChange={({ target }) => setTyped({ ...typed!, [name]: target.value })} {...more} />
    </div>
  )
  return (
    <section className="howto">
      <h2>How people sign in</h2>
      {!typed && <p>{provider ? <>With <strong>{provider.name}</strong>{now.passwords ? ', or with an email address and password' : ''}. {provider.everyone ? `Everyone that ${provider.name} lets in can join.` : 'Each person needs an invite.'}</> : 'With an email address and password. If your team already has accounts in Authentik or another OpenID Connect provider, they can use those.'}</p>}
      {provider && !provider.everyone && !typed && <Notice title={`People still need an invite with ${provider.name}`}><p>Wiblet can leave it to {provider.name} who gets in. Then everyone that it lets in can join, edit and publish. Nobody becomes an owner that way. Check who may use Wiblet there first.</p><button type="button" className="button" disabled={busy} onClick={() => change({ everyone: true })}>Let everyone in</button></Notice>}
      <div className="uris">
        <h3>Give these to {provider?.name ?? 'your provider'}</h3>
        <dl>
          {([['Redirect URI', now.back, 'It has to match exactly.'], ['Launch URL', new URL('/', now.back).href, 'Optional. Some call it the home page.'], ['Scopes', 'openid profile email'], ['Logout URI', undefined, 'Leave it empty. Wiblet has none.']] as [string, string | undefined, string?][]).map(([name, value, help]) => <div key={name}><dt>{name}</dt><dd>{value && <code>{value}</code>}{help && <span className="help">{help}</span>}</dd>{value && <Copy text={value} label={`Copy ${name}`} />}</div>)}
        </dl>
      </div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      {typed ? (
        <form className="new" onSubmit={(event) => { event.preventDefault(); change(typed) }}>
          <p><strong>Everyone that the provider lets in can join, edit and publish.</strong> Choose there who may use Wiblet. With one where anybody can have an account, such as Google, that would be anybody.</p>
          {box('name', 'What people call it', 'It goes on the button, such as Continue with Authentik.')}
          {box('issuer', 'Address', 'The provider calls this the issuer. In Authentik it’s https://, your Authentik address, then /application/o/ and the application’s slug.', { type: 'url', inputMode: 'url' })}
          {box('clientId', 'Client ID')}
          {box('clientSecret', 'Client secret', provider ? 'Leave it empty to keep the one you have.' : undefined, { type: 'password', autoComplete: 'new-password' })}
          <div className="actions"><button type="submit" className="button main" disabled={busy}>{busy ? 'Trying it…' : 'Save'}</button><button type="button" className="button" onClick={() => { setTyped(undefined); setFailure(undefined) }}>Cancel</button></div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" className="button" onClick={() => setTyped({ name: '', issuer: '', clientId: '', ...provider, clientSecret: '' })}>{provider ? `Change ${provider.name}` : 'Set up a provider'}</button>
          {provider && now.passwords && connected && <button type="button" className="button" disabled={busy} onClick={() => change({ passwords: false })}>Turn off passwords</button>}
          {provider && !now.passwords && <button type="button" className="button" disabled={busy} onClick={() => change({ passwords: true })}>Turn on passwords</button>}
          {provider && now.passwords && <button type="button" className="button" disabled={busy} onClick={() => change({ remove: true })}>Stop using {provider.name}</button>}
        </div>
      )}
      {provider && now.passwords && !connected && !typed && <p className="help">To turn passwords off, connect your own {provider.name} account first, so you know that it works.</p>}
    </section>
  )
}

function Invite({ done }: { done: (made?: Answer<'invite_person'>) => void }) {
  const [name, setName] = useState('')
  const [failure, setFailure] = useState<ApiError>()
  const invite = (event: FormEvent) => { event.preventDefault(); call('invite_person', { name }).then(done, setFailure) }
  return (
    <form className="new" onSubmit={invite}>
      <div className="field"><label htmlFor="invite-name">Who is it for?</label><input id="invite-name" value={name} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} /></div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      <div className="actions"><button type="submit" className="button main" disabled={!name.trim()}>Make an invite link</button><button type="button" className="button" onClick={() => done()}>Cancel</button></div>
    </form>
  )
}
