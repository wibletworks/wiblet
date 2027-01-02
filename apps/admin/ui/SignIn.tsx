// Signing in, and what an invite or a new password link opens.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { door, frontPage, whoAmI, type ApiError, type Session } from './api.ts'
import { Lockup, Notice } from './parts.tsx'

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

export const Door = ({ title, children, beside, wide }: { title: string; children: ReactNode; /** What stands next to it, where there's room. Small screens leave it out. */ beside?: ReactNode; /** For one with two columns in it. */ wide?: true }) => (
  <div className="door" data-beside={!!beside || undefined} data-wide={wide}><main><p className="lockup"><Lockup /></p><h1>{title}</h1>{children}</main>{beside && <div className="beside-door">{beside}</div>}</div>
)

type Front = Awaited<ReturnType<typeof frontPage>>
/** The website that they're about to work on. Without one that visitors can open, there's only the form. */
function useFront() {
  const [front, setFront] = useState<Front>({})
  useEffect(() => { let here = true; frontPage().then((answer) => { if (here) setFront(answer) }, () => undefined); return () => { here = false } }, [])
  return front
}
const WIDE = 1280
function Website({ front: { url, html } }: { front: Front }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(560 / WIDE)
  useEffect(() => { const fit = () => { if (box.current?.clientWidth) setScale(box.current.clientWidth / WIDE) }; fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit) }, [])
  return <>
    <div className="its-website" ref={box} aria-hidden="true"><iframe title="" tabIndex={-1} sandbox="" srcDoc={html!.replace(/^(<!doctype html>)?/i, (start) => `${start}<base href="${url}/" target="_blank">`)} style={{ width: WIDE, transform: `scale(${scale})` }} /></div>
    <p className="help"><span className="path">{url!.replace(/^https?:\/\//, '')}</span>, as visitors see it now</p>
  </>
}

/** The draft website sent them here. Once they're known, the server sends them back to the page that they wanted. */
export const isToDraft = () => location.pathname === '/open-draft'

/** Goes to the other place to sign in. In another tab, what's open here stays as it is. */
export function Elsewhere({ name, why = {}, apart = false, children, plain = false }: { name: string; why?: { token?: string; connect?: true }; apart?: boolean; children?: ReactNode; plain?: boolean }) {
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const go = () => {
    // A browser only allows a new tab right when something is pressed, before the address is known.
    const tab = apart ? window.open('about:blank') : null
    setBusy(true)
    setFailure(undefined)
    door('elsewhere', { ...why, to: location.pathname + (isToDraft() ? location.search : '') }).then(({ url }) => { if (tab) { tab.location.href = url; setBusy(false) } else location.assign(url) }, (error) => { tab?.close(); setBusy(false); setFailure(error) })
  }
  return <>
    <button type="button" className={plain ? 'button' : 'button main'} disabled={busy} onClick={go}>{children ?? `Continue with ${name}`}</button>
    {failure && <p className="trouble" role="alert">{failure.message}</p>}
  </>
}

/** For someone who was given a code, and has no account. It only opens the draft website. */
function GuestCode() {
  const [code, setCode] = useState('')
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const enter = (event: FormEvent) => { event.preventDefault(); setBusy(true); setFailure(undefined); door('guest', { code, to: new URLSearchParams(location.search).get('to') ?? '/' }).then(({ url }) => location.assign(url), (error) => { setFailure(error); setBusy(false) }) }
  return (
    <form className="account" onSubmit={enter}>
      <div className="field"><label htmlFor="guest-code">Guest code</label><input id="guest-code" required value={code} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={({ target }) => setCode(target.value)} /></div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      <div className="actions"><button type="submit" className="button" disabled={busy || !code.trim()}>Look as a guest</button></div>
    </form>
  )
}

const Forgot = ({ onServer, off }: { onServer: true | undefined; /** Nobody signs in with a password here now. */ off: boolean }) => <p role="status">Ask an owner. They can {off && 'turn passwords on and '}make you a link, on your page under <strong>Settings</strong>, <strong>People</strong>. If there’s nobody to ask, run <code>{onServer ? 'node apps/admin/src/main.ts password' : 'npx wiblet password'}</code> in {onServer ? 'Wiblet’s folder on the server' : 'the website’s folder'}.</p>

/** With over, it goes on top of what someone was doing when they were signed out, so nothing they typed is lost. */
export function SignIn({ session: { passwords, provider, problem, onServer, nobodyYet, same }, done, over = false }: { session: Session; done: (session: Session) => void; over?: boolean }) {
  const [forgot, setForgot] = useState(false)
  const front = useFront()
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
    <Door title={over ? 'Sign in again' : isToDraft() ? 'Sign in to see the draft website' : `Sign in${front.name ? ` to ${front.name}` : ''}`} beside={!over && front.html && <Website front={front} />}>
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
      {isToDraft() && <><p className="or">or with a code that someone gave you</p><GuestCode /></>}
    </Door>
  )
}

export function Join() {
  const [token] = useState(() => location.hash.slice(1))
  const [link, setLink] = useState<{ name: string; for: 'join' | 'password' | 'first' }>()
  const [session, setSession] = useState<Session>()
  const [failure, setFailure] = useState<ApiError>()
  const front = useFront()
  useEffect(() => { whoAmI().then(setSession, setFailure); door('link', { token }).then(setLink, setFailure) }, [token])
  if (failure) return <Door title="This link doesn’t work"><p>{failure.message}</p><p><a href="/">Go to Wiblet</a></p></Door>
  if (!link || !session) return <Door title="Opening your link…">{null}</Door>
  const send = async (typed: Typed) => { await door('join', { token, ...typed }); location.replace('/') }
  if (link.for === 'first') return <Door title="Make the first account"><p>You’ll be the owner, so you decide who else can sign in. Nobody can use this admin until you’ve done this.</p><AccountForm parts={['name', 'email', 'password']} isNew action="Make my account" send={send} />{session.onServer && <p className="help">Next, you connect the website’s repository.</p>}</Door>
  return link.for === 'password'
    ? <Door title="Choose a new password"><p>This is for {link.name}. It signs you out everywhere else.</p><AccountForm parts={['password']} isNew action="Save and sign in" send={send} /></Door>
    : <Door title={`Hello ${link.name}`} beside={front.html && <Website front={front} />}><p>You’re invited to work on {front.name ?? 'the website'}. You can change what it says, and publish. People see your name on what you change.</p>{session.provider && <Elsewhere name={session.provider} why={{ token }} />}{session.provider && session.passwords && <p className="or">or with a password</p>}{session.passwords && <AccountForm parts={['name', 'email', 'password']} start={{ name: link.name }} isNew plain={!!session.provider} action="Make my account" send={send} />}</Door>
}
