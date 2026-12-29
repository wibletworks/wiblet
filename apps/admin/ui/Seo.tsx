// What search engines see of the whole website.
import { useState, type FormEvent } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, Icon, Notice, useRepeating } from './parts.tsx'

type Addresses = Answer<'list_redirects'>

export function Redirects() {
  const [now, setNow] = useState<Addresses>()
  const [failure, setFailure] = useState<ApiError>()
  /** The address that a redirect is being written for. */
  const [from, setFrom] = useState<string>()
  useRepeating(() => { call('list_redirects', {}).then(setNow, setFailure) }, 10)
  const remove = (path: string) => { setFailure(undefined); call('remove_redirect', { from: path }).then(setNow, setFailure) }
  if (!now) return <div className="screen reading" aria-busy={!failure}><h1>Redirects</h1>{failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>
  const { redirects, missing } = now
  const form = (path: string) => <NewRedirect key={path} from={path} done={(next) => { if (next) setNow(next); setFrom(undefined) }} />
  return (
    <div className="screen">
      <div className="top"><h1>Redirects</h1>{from !== '' && <button type="button" className="button main" onClick={() => setFrom('')}><Icon name="add" /> New redirect</button>}</div>
      <p>When a page or a post moves, its old address leads to the new one by itself. Add one here for anything else, such as an address from an older website.</p>
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {from === '' && form('')}

      {missing.length > 0 && <>
        <h2>Not found</h2>
        <p>Addresses that visitors asked for, and that have no page.</p>
        <ul className="addresses">
          {missing.slice(0, 30).map((one) => (
            <li key={one.path}>
              <div><strong className="path">{one.path}</strong><span>{one.count === 1 ? 'Once' : `${one.count} times`}, last {ago(one.last)}{one.from && <>. Linked from <span className="path">{one.from}</span></>}</span></div>
              <div className="actions"><button type="button" className="button" aria-label={`Send visitors of ${one.path} somewhere`} onClick={() => setFrom(one.path)}>Send them somewhere</button><button type="button" className="tool" aria-label={`Leave ${one.path} out`} title="Leave it out" onClick={() => remove(one.path)}><Icon name="remove" /></button></div>
              {from === one.path && form(one.path)}
            </li>
          ))}
        </ul>
      </>}

      <h2>Where old addresses lead</h2>
      {redirects.length === 0 ? <p>Nothing has moved yet.</p> : (
        <ul className="addresses">
          {redirects.map((one) => (
            <li key={one.from}>
              <div><strong className="path">{one.from}</strong><span>{one.to === null ? 'Gone for good' : <>to <span className="path">{one.to}</span></>}</span></div>
              <div className="actions"><span className="when">{one.by === 'Wiblet' ? 'It moved' : `Added by ${one.by}`}, {ago(one.at)}</span><button type="button" className="tool" aria-label={`Remove the redirect from ${one.from}`} title="Remove" onClick={() => remove(one.from)}><Icon name="remove" /></button></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NewRedirect({ from, done }: { from: string; done: (now?: Addresses) => void }) {
  const [old, setOld] = useState(from)
  const [to, setTo] = useState('')
  const [gone, setGone] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const add = (event: FormEvent) => { event.preventDefault(); call('add_redirect', { from: old, ...(!gone && { to }) }).then(done, setFailure) }
  const box = { spellCheck: false, autoCapitalize: 'none', autoComplete: 'off' }
  return (
    <form className="new" onSubmit={add}>
      {!from && <div className="field"><label htmlFor="old">Old address</label><input id="old" value={old} required autoFocus placeholder="/old-page" {...box} onChange={({ target }) => setOld(target.value)} /></div>}
      {!gone && <div className="field"><label htmlFor="to">Leads to</label><input id="to" value={to} required autoFocus={!!from} placeholder="/new-page or https://" {...box} onChange={({ target }) => setTo(target.value)} /></div>}
      <div className="field toggle"><input id="gone" type="checkbox" checked={gone} aria-describedby="gone-help" onChange={({ target }) => setGone(target.checked)} /><label htmlFor="gone">It’s gone for good</label><p className="help" id="gone-help">Search engines drop it sooner than one that’s only not found.</p></div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
      <div className="actions"><button type="submit" className="button main">Add it</button><button type="button" className="button" onClick={() => done()}>Cancel</button></div>
    </form>
  )
}
