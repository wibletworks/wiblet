// How people sign in, for owners: with a password, or with accounts that they have already.
import { useEffect, useId, useState } from 'react'
import { signInSettings, type ApiError, type Session, type SignInSettings } from './api.ts'
import { Copy, Fact, Lockup, Notice, Opens, Panel } from './parts.tsx'
import { failed } from './Settings.tsx'

export function HowPeopleSignIn({ session, site }: { session: Session; site: string | undefined }) {
  const [now, setNow] = useState<SignInSettings>()
  const [setting, setSetting] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  useEffect(() => { signInSettings().then(setNow, setFailure) }, [])
  const change = (what: object) => {
    setBusy(true)
    setFailure(undefined)
    // The rest of the admin says how people sign in too, so it starts again.
    signInSettings(what).then(() => location.reload(), (error) => { setFailure(error); setBusy(false) })
  }
  if (!now) return <div className="list-screen"><header><h1>Sign in</h1></header><div className="inside-tab">{failure ? failed(failure, 'The settings didn’t load') : <div className="waiting" />}</div></div>
  const { provider } = now
  const connected = !!session.me?.connected
  const rows = provider ? [
    { id: 'provider', cells: [provider.name, 'On'], inside: <><dl className="facts"><Fact name="Its address"><span className="path">{provider.issuer}</span></Fact><Fact name="Client ID"><span className="path">{provider.clientId}</span></Fact><Fact name="Client secret">Set. Nobody can read it here</Fact></dl><div className="actions"><button type="button" className="button" onClick={() => { setSetting(true); setFailure(undefined) }}>Change {provider.name}</button>{now.passwords && <button type="button" className="button calm" disabled={busy} onClick={() => change({ remove: true })}>Stop using {provider.name}</button>}</div></> },
    { id: 'joins', cells: ['Who can join', provider.everyone ? `Everyone that ${provider.name} lets in` : 'Only people with an invite'], inside: provider.everyone ? <><p>They can edit and publish, and never become an owner that way. Choose at {provider.name} who may use Wiblet.</p></> : <><p>Wiblet can leave it to {provider.name} who gets in. Then everyone that it lets in can join, edit and publish. Nobody becomes an owner that way. Check who may use Wiblet there first.</p><button type="button" className="button" disabled={busy} onClick={() => change({ everyone: true })}>Let everyone in</button></> },
    { id: 'passwords', cells: ['Passwords', now.passwords ? `On, beside ${provider.name}` : 'Off'], inside: now.passwords ? connected ? <><p>Your own {provider.name} account is connected, so you can turn these off.</p><button type="button" className="button" disabled={busy} onClick={() => change({ passwords: false })}>Turn off passwords</button></> : <><p>To turn passwords off, connect your own {provider.name} account first, so you know that it works.</p><a className="button" href="/settings/account">Your account</a></> : <><p>{provider.name} is the only way in. If it ever stops, run <code>{session.onServer ? 'node apps/admin/src/main.ts password' : 'npx wiblet password'}</code> in {session.onServer ? 'Wiblet’s folder on the server' : 'the website’s folder'}.</p><button type="button" className="button" disabled={busy} onClick={() => change({ passwords: true })}>Turn on passwords</button></> },
  ] : []
  const give = (
    <div className="uris"><dl>
      {([['Redirect URI', now.back, 'To the letter, with no / at the end.'], ['Launch URL', new URL('/', now.back).href, 'Its home page, if it wants one.'], ['Scopes', 'openid profile email'], ['Logout URI', undefined, 'Leave it empty.']] as [string, string | undefined, string?][]).map(([name, value, help]) => <div key={name}><dt>{name}</dt><dd>{value && <code>{value}</code>}{help && <span className="help">{help}</span>}</dd>{value && <Copy text={value} label={`Copy ${name}`} />}</div>)}
    </dl></div>
  )
  return (
    <div className="list-screen">
      <header><h1>Sign in</h1>{provider && <span className="state" data-state="live">{provider.name}{now.passwords && ' and passwords'}</span>}</header>
      <div className="columns after-title">
        <div>
          {!setting && failed(failure)}
          {provider ? <>
            {!provider.everyone && <Notice title={`People still need an invite with ${provider.name}`}><p>Everyone that it lets in could join by themselves.</p><button type="button" className="button" disabled={busy} onClick={() => change({ everyone: true })}>Let everyone in</button></Notice>}
            <Opens head={['How', 'Now']} wide="minmax(110px, 180px) minmax(0, 1fr)" rows={rows} cells={({ cells }) => cells} inside={({ inside }) => inside} />
            <h2>What {provider.name} needs from Wiblet</h2>{give}
          </> : <>
            <p>People sign in with an email address and a password. You can use accounts that they have already, with Authentik or anything else that speaks OpenID Connect.</p>
            <h2>1. Give these to your provider</h2>{give}
            <h2>2. Tell Wiblet about it</h2><p className="help">Wiblet checks the address before it saves anything, and the client ID and secret too if the provider says whether they’re right. Then sign in with it once, in a private window, to be sure.</p>
            <button type="button" className="button main after" onClick={() => { setSetting(true); setFailure(undefined) }}>Set up a provider</button>
          </>}
        </div>
        <div className="about"><p className="help">What people see</p><div className="door-picture" aria-hidden="true"><Lockup /><strong>Sign in{site && ` to ${site}`}</strong>{provider && <span className="filled">Continue with {provider.name}</span>}{now.passwords && <><i /><i /><span>Sign in</span></>}</div></div>
      </div>
      {setting && <Provider now={provider} busy={busy} failure={failure} save={change} shut={() => { setSetting(false); setFailure(undefined) }} />}
    </div>
  )
}

function Provider({ now, busy, failure, save, shut }: { now: SignInSettings['provider']; busy: boolean; failure: ApiError | undefined; save: (typed: object) => void; shut: () => void }) {
  const id = useId()
  const [typed, setTyped] = useState({ name: '', issuer: '', clientId: '', ...now, clientSecret: '' })
  const box = (name: 'name' | 'issuer' | 'clientId' | 'clientSecret', label: string, help?: string, more: object = {}) => (
    <div className="field">
      <label htmlFor={id + name}>{label}</label>
      {help && <p className="help" id={`${id + name}-help`}>{help}</p>}
      <input id={id + name} value={typed[name]} spellCheck={false} autoCapitalize="none" autoComplete="off" aria-describedby={help && `${id + name}-help`} onChange={({ target }) => setTyped({ ...typed, [name]: target.value })} {...more} />
    </div>
  )
  return (
    <Panel title={now ? `Change ${now.name}` : 'Set up a provider'} shut={shut}>
      <form onSubmit={(event) => { event.preventDefault(); const { name, issuer, clientId, clientSecret } = typed; save({ name, issuer, clientId, clientSecret }) }}>
        <div>
          {box('name', 'What people call it', 'It goes on the button, such as Continue with Authentik.')}
          {box('issuer', 'Address', 'The provider calls this the issuer. In Authentik it’s https://, your Authentik address, then /application/o/ and the application’s slug.', { type: 'url', inputMode: 'url' })}
          {box('clientId', 'Client ID')}
          {box('clientSecret', 'Client secret', now ? 'Leave it empty to keep the one you have.' : undefined, { type: 'password', autoComplete: 'new-password' })}
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
          <p className="help"><strong>Everyone that the provider lets in can join, edit and publish.</strong> Choose there who may use Wiblet. With one where anybody can have an account, such as Google, that would be anybody.</p>
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={busy}>{busy ? 'Trying it…' : 'Save'}</button><button type="button" className="button" onClick={shut}>Cancel</button></div>
      </form>
    </Panel>
  )
}
