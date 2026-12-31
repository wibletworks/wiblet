// Where an agent's sign-in lands: someone sees what it asks for, and lets it in or doesn't.
import { useEffect, useId, useState, type FormEvent } from 'react'
import { approve, type ApiError, type Asking, type Session } from './api.ts'
import { LevelPicker } from './Agents.tsx'
import { CanDo } from './Settings.tsx'
import { Door } from './SignIn.tsx'
import { Notice } from './parts.tsx'

export function Approve({ session: { me, signIn } }: { session: Session & { me: NonNullable<Session['me']> } }) {
  const id = useId()
  const [asking, setAsking] = useState<Asking>()
  const [typed, setTyped] = useState<Pick<Asking, 'name' | 'level'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  useEffect(() => { approve({}).then((given) => { setAsking(given); setTyped({ name: given.name, level: given.level }) }, setFailure) }, [])
  const answer = (given: object) => {
    setBusy(true)
    setFailure(undefined)
    approve<{ url: string }>(given).then(({ url }) => location.assign(url), (error) => { setFailure(error); setBusy(false) })
  }
  if (!asking || !typed) return <Door title={failure ? 'That agent can’t connect' : 'Asking the agent…'}>{failure && <><p>{failure.message}</p><p><a href="/">Go to Wiblet</a></p></>}</Door>
  return (
    <Door title={`Let ${asking.name} in?`} wide>
      <p>It wants to {asking.level === 'read' ? 'look at this website’s content' : 'work on this website'} for you{signIn && <>, <strong>{me.name}</strong></>}. You can remove it under Settings, Agents at any time.</p>
      <form className="account" onSubmit={(event: FormEvent) => { event.preventDefault(); answer({ answer: 'yes', ...typed }) }}>
        <div className="field">
          <label htmlFor={id}>What to call it</label>
          <p className="help" id={id + 'help'}>What it changes shows as “{typed.name.trim() || '…'}{signIn && ` for ${me.name}`}”.</p>
          <input id={id} value={typed.name} required maxLength={60} autoComplete="off" aria-describedby={id + 'help'} onChange={({ target }) => setTyped({ ...typed, name: target.value })} />
          {asking.others.includes(typed.name.trim()) && <p className="help" role="status">You already have one called that, and this takes its place. Give it another name to keep both.</p>}
        </div>
        <div className="how-far">
          <LevelPicker value={typed.level} most={asking.level} change={(level) => setTyped({ ...typed, level })} />
          <div className="with-that"><h2>With that, it can</h2><CanDo level={typed.level} /></div>
        </div>
        {asking.here
          ? <p className="help">{asking.from ? <>It says it’s from <strong>{asking.from}</strong>.</> : 'Wiblet can’t check who made it.'} Only go on if you just started this yourself. You’ll go back to it on your own computer.</p>
          : <Notice title={`You’ll go to ${asking.backTo}`}><p>That isn’t on your own computer. Only go on if you know it, and just started this yourself there.</p></Notice>}
        {failure && <p className="trouble" role="alert">{failure.message}</p>}
        <div className="actions"><button type="submit" className="button main" disabled={busy}>Let it in</button><button type="button" className="button" disabled={busy} onClick={() => answer({ answer: 'no' })}>Don’t let it in</button></div>
      </form>
    </Door>
  )
}
