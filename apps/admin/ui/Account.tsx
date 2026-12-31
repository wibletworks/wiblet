// What's only about whoever is looking: how the admin looks here, who they are, and how they sign in.
import { useState } from 'react'
import { call, type ApiError, type Session } from './api.ts'
import { Copy, Fact, lookNow, LOOKS, setLook } from './parts.tsx'
import { ChangePerson } from './People.tsx'
import { failed } from './Settings.tsx'
import { Elsewhere } from './SignIn.tsx'

const SAID: Record<string, string> = { '': 'Like this device', day: 'Day', ink: 'Ink' }
export function Account({ session, signOut }: { session: Session & { me: NonNullable<Session['me']> }; signOut: () => void }) {
  const [look, pick] = useState(lookNow)
  const [link, setLink] = useState<string>()
  const [failure, setFailure] = useState<ApiError>()
  const [changing, setChanging] = useState(false)
  const { me, provider, passwords, signIn } = session
  return (
    <div className="list-screen">
      <header><h1>{signIn ? 'Your account' : 'Look'}</h1>{signIn && <div className="actions"><button type="button" className="button" onClick={signOut}>Sign out</button></div>}</header>
      <div className="inside-tab">
        {failed(failure)}
        <section>{signIn && <h2 className="first">How it looks</h2>}<div className="look-picks" role="group" aria-label="How it looks">{LOOKS.map(([key]) => <button key={key} type="button" aria-pressed={look === key} onClick={() => { setLook(key); pick(key) }}><i data-of={key || 'auto'} aria-hidden="true"><b /><span /><span /></i>{SAID[key]}</button>)}</div><p className="help after">Only in this browser.</p></section>
        {signIn && <>
          <section className="narrow"><h2>You</h2><dl className="facts"><Fact name="Name">{me.name}</Fact><Fact name="Can do">{me.owner ? 'Everything, as an owner' : 'Edit and publish'}</Fact></dl><p className="help after">People see your name on what you change. <a href={`/settings/people/${me.id}`}>See what you changed</a></p><button type="button" className="button after" onClick={() => setChanging(true)}>Change your name</button></section>
          <section className="narrow"><h2>How you sign in</h2>
            <ul className="settings">
              {provider && <li><div><strong>{provider}</strong><span>{me.connected ? 'Connected' : 'Not connected to this account yet'}</span></div>{!me.connected && <Elsewhere name={provider} why={{ connect: true }} plain>Connect {provider}</Elsewhere>}</li>}
              <li><div><strong>Password</strong><span>{passwords ? me.owner ? 'You can choose a new one with a link' : 'For a new one, ask an owner. They can make you a link' : 'Off for everyone'}</span></div>{passwords && me.owner && !link && <button type="button" className="button" onClick={() => void call('new_password_link', { person: me.id }).then((made) => setLink(made.link), setFailure)}>New password</button>}</li>
            </ul>
            {link && <div className="command" role="status"><p>Open this to choose a new password. It works once, for 7 days, and signs you out everywhere else.</p><code>{link}</code><Copy text={link} label="Copy the link" /></div>}
          </section>
        </>}
      </div>
      {changing && <ChangePerson id={me.id} name={me.name} email={undefined} isMe shut={() => setChanging(false)} done={() => location.reload()} />}
    </div>
  )
}
