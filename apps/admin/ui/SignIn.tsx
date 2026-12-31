// Signing in, and what an invite or a new password link opens.
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { door, whoAmI, type ApiError, type Session } from './api.ts'
import { Notice } from './parts.tsx'

/** What someone types to sign in or make an account. */
export interface Typed { name: string; email: string; password: string }
type Part = keyof Typed
const BOXES: Record<Part, { label: string; type: string; help?: string }> = {
  name: { label: 'Your name', type: 'text' },
  email: { label: 'Email address', type: 'email' },
  password: { label: 'Password', type: 'password', help: 'At least 10 characters. A few words together work well.' },
}

/** A form for some of those, that says what went wrong under them. */
export function AccountForm({ parts, start, isNew = false, plain = false, action, send, children }: { parts: Part[]; start?: Partial<Typed>; isNew?: boolean; /** Something else is the main thing to press. */ plain?: boolean; action: string; send: (typed: Typed) => Promise<void>; children?: ReactNode }) {
  const id = useId()
  const [typed, setTyped] = useState<Typed>({ name: '', email: '', password: '', ...start })
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setFailure(undefined)
    await send(typed).catch(setFailure)
    setBusy(false)
  }
  const first = parts.find((part) => !typed[part])
  const [opened] = useState(first)
  return (
    <form className="account" onSubmit={(event) => void submit(event)}>
      {parts.map((part) => {
        const { label, type, help } = BOXES[part]
        const said = part === 'password' && isNew
        return (
          <div key={part} className="field">
            <label htmlFor={id + part}>{said ? 'Choose a password' : label}</label>
            {said && <p className="help" id={id + 'help'}>{help}</p>}
            <input id={id + part} name={part} type={type} required value={typed[part]} autoFocus={!plain && part === opened} minLength={said ? 10 : undefined} aria-describedby={said ? id + 'help' : undefined}
              autoComplete={part === 'password' ? (isNew ? 'new-password' : 'current-password') : part === 'email' ? 'username' : 'name'} onChange={({ target }) => setTyped({ ...typed, [part]: target.value })} />
          </div>
        )
      })}
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      <div className="actions"><button type="submit" className={plain ? 'button' : 'button main'} disabled={busy}>{action}</button>{children}</div>
    </form>
  )
}

export const Door = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="door"><main><p className="brand"><img src="/mark.svg" alt="" width="26" height="26" /> Wiblet</p><h1>{title}</h1>{children}</main></div>
)

/** Goes to the other place to sign in. In another tab, what's open here stays as it is. */
export function Elsewhere({ name, why = {}, apart = false, children, plain = false }: { name: string; why?: { token?: string; connect?: true }; apart?: boolean; children?: ReactNode; plain?: boolean }) {
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const go = () => {
    // A browser only allows a new tab right when something is pressed, before the address is known.
    const tab = apart ? window.open('about:blank') : null
    setBusy(true)
    setFailure(undefined)
    door('elsewhere', { ...why, to: location.pathname }).then(({ url }) => { if (tab) { tab.location.href = url; setBusy(false) } else location.assign(url) }, (error) => { tab?.close(); setBusy(false); setFailure(error) })
  }
  return <>
    <button type="button" className={plain ? 'button' : 'button main'} disabled={busy} onClick={go}>{children ?? `Continue with ${name}`}</button>
    {failure && <p className="trouble" role="alert">{failure.message}</p>}
  </>
}

const Forgot = ({ onServer, off }: { onServer: true | undefined; /** Nobody signs in with a password here now. */ off: boolean }) => <p role="status">Ask an owner. They can {off && 'turn passwords on and '}make you a link on the <strong>People</strong> screen. If there’s nobody to ask, run <code>{onServer ? 'node apps/admin/src/main.ts password' : 'npx wiblet password'}</code> in {onServer ? 'Wiblet’s folder on the server' : 'the website’s folder'}.</p>

/** With over, it goes on top of what someone was doing when they were signed out, so nothing they typed is lost. */
export function SignIn({ session: { passwords, provider, problem, onServer, nobodyYet, same }, done, over = false }: { session: Session; done: (session: Session) => void; over?: boolean }) {
  const [forgot, setForgot] = useState(false)
  if (nobodyYet) return <Door title="Nobody has an account yet"><p>Wiblet’s log on the server has a link to make the first one. If it’s more than 7 days old, start Wiblet again for a new one.</p></Door>
  if (same) return (
    <Door title={`Connect ${provider} to your account`}>
      <p>There’s already an account here with <strong>{same}</strong>. Type its Wiblet password once to show that it’s yours. After that, {provider} is enough.</p>
      <AccountForm key={same} parts={['password']} action="Connect and sign in" send={async ({ password }) => done(await door('join_up', { password }))}>
        <button type="button" className="button" onClick={() => void door('join_up').then(done)}>Go back</button>
      </AccountForm>
      {forgot ? <Forgot onServer={onServer} off={!passwords} /> : <button type="button" className="plain" onClick={() => setForgot(true)}>Forgot your password?</button>}
    </Door>
  )
  return (
    <Door title={over ? 'Sign in again' : 'Sign in'}>
      {over && <p>You were signed out. What you were doing is still here.</p>}
      {problem && <Notice tone="stop" title="You’re not signed in"><p>{problem}</p></Notice>}
      {provider && <Elsewhere name={provider} apart={over} />}
      {provider && over && <p className="help">It opens in another tab. Come back to this one when you’re done.</p>}
      {provider && passwords && <p className="or">or with a password</p>}
      {passwords && (
        <AccountForm parts={['email', 'password']} plain={!!provider} action="Sign in" send={async ({ email, password }) => done(await door('sign_in', { email, password }))}>
          {!forgot && <button type="button" className="plain" onClick={() => setForgot(true)}>Forgot your password?</button>}
        </AccountForm>
      )}
      {forgot && <Forgot onServer={onServer} off={!passwords} />}
    </Door>
  )
}

export function Join() {
  const [token] = useState(() => location.hash.slice(1))
  const [link, setLink] = useState<{ name: string; for: 'join' | 'password' | 'first' }>()
  const [session, setSession] = useState<Session>()
  const [failure, setFailure] = useState<ApiError>()
  useEffect(() => { whoAmI().then(setSession, setFailure); door('link', { token }).then(setLink, setFailure) }, [token])
  if (failure) return <Door title="This link doesn’t work"><p>{failure.message}</p><p><a href="/">Go to Wiblet</a></p></Door>
  if (!link || !session) return <Door title="Opening your link…">{null}</Door>
  const send = async (typed: Typed) => { await door('join', { token, ...typed }); location.replace('/') }
  if (link.for === 'first') return <Door title="Make the first account"><p>You’ll be the owner, so you decide who else can sign in. Nobody can use this admin until you’ve done this.</p><AccountForm parts={['name', 'email', 'password']} isNew action="Make my account" send={send} /></Door>
  return link.for === 'password'
    ? <Door title="Choose a new password"><p>This is for {link.name}. It signs you out everywhere else.</p><AccountForm parts={['password']} isNew action="Save and sign in" send={send} /></Door>
    : <Door title={`Hello ${link.name}`}><p>Make an account to work on the website. People see your name on what you change.</p>{session.provider && <Elsewhere name={session.provider} why={{ token }} />}{session.provider && session.passwords && <p className="or">or with a password</p>}{session.passwords && <AccountForm parts={['name', 'email', 'password']} start={{ name: link.name }} isNew plain={!!session.provider} action="Make my account" send={send} />}</Door>
}
