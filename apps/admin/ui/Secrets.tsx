// The keys and other settings that the website needs, and whether each one is set. What one says goes in here once, and never comes back.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SecretRow } from '../src/operations.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Notice, useRepeating } from './parts.tsx'

type Where = 'test' | 'live'
const PLACES = { test: 'Draft', live: 'Live' } as const

export function Secrets({ owner, onServer }: { owner: boolean; onServer: boolean }) {
  const [list, setList] = useState<Answer<'list_secrets'>>()
  /** Why the list didn't load, and why a change didn't work. */
  const [off, setOff] = useState<ApiError>()
  const [failure, setFailure] = useState<ApiError>()
  const [done, setDone] = useState<{ said: string; problems: { path: string; message: string }[] }>()
  const [open, setOpen] = useState<{ name: string; where: Where; what: 'set' | 'remove' }>()
  const [busy, setBusy] = useState(false)
  useRepeating(() => { if (!busy) call('list_secrets', {}).then((now) => { setList(now); setOff(undefined) }, setOff) }, 10)
  const act = (work: Promise<Answer<'set_secret'>>, said: string) => { setBusy(true); setFailure(undefined); void work.then((now) => { setList(now); setDone({ said, problems: now.problems }); close() }, setFailure).finally(() => setBusy(false)) }
  const begin = (next: NonNullable<typeof open>) => { setOpen(next); setFailure(undefined); setDone(undefined) }
  /** Whoever uses the keyboard goes on from the row they were in. */
  const back = useRef<string>(undefined)
  const close = () => { back.current = open && `${open.name} ${open.where}`; setOpen(undefined); setFailure(undefined) }
  useEffect(() => { if (!open && back.current) { document.getElementById(back.current)?.focus(); back.current = undefined } }, [open])
  if (!list) return <div className="screen reading" aria-busy={!off}><h1>Secrets</h1>{off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />}</div>

  const { secrets, canSet, hasTest, folder, trouble } = list
  const missing = secrets.filter((one) => one.for.length && !one.optional && (!one.live.from || one.live.lost))
  const places: Where[] = hasTest ? ['test', 'live'] : ['live']
  const row = (one: SecretRow, where: Where) => {
    const now = one[where] ?? {}
    const isOpen = open?.name === one.name && open.where === where
    const mayChange = owner && now.from !== 'server' && (where === 'test' || canSet)
    const [colour, said] = now.lost ? ['failed', 'Set it again'] : now.from ? ['live', now.in ? `Set in ${now.in === '.env' ? now.in : 'the terminal'}` : now.from === 'server' && onServer ? 'Set on the server' : 'Set'] : [one.optional || where === 'test' ? 'off' : 'changed', 'Not set']
    const its = folder ? one.name : `${one.name}, ${PLACES[where]}`
    return (
      <div className="place" key={where} id={`${one.name} ${where}`} tabIndex={-1} role="group" aria-label={its}>
        {hasTest && <span>{PLACES[where]}</span>}
        <span className="state" data-state={colour}>{said}</span>
        <span className="when">{now.lost ? 'The website’s key changed, so it can’t be read' : now.from === 'server' ? now.at ? 'That one wins over the one set here' : now.in === '.env' && 'To set it here, take it out of there' : now.at && <span title={exactly(now.at)}>by {now.by}, {ago(now.at)}</span>}</span>
        {mayChange && !isOpen && <div className="actions">
          {(one.for.length > 0 || trouble && now.from) && <button type="button" className="button" disabled={busy} aria-label={`${now.from ? 'Replace' : 'Set'} ${its}`} onClick={() => begin({ name: one.name, where, what: 'set' })}>{now.from ? 'Replace' : 'Set'}</button>}
          {now.from && <button type="button" className="button" disabled={busy} aria-label={`Remove ${its}`} onClick={() => begin({ name: one.name, where, what: 'remove' })}>Remove</button>}
        </div>}
        {isOpen && open.what === 'set' && <Value one={one} where={where} here={!!folder} busy={busy} cancel={close} send={(value) => act(call('set_secret', { name: one.name, where, value }), `${one.name} is set${folder ? '' : ` for ${where}`}.`)} />}
        {isOpen && open.what === 'remove' && <div className="asking">
          <p className="help">{one.for.length ? `${one.for.join(' and ')} ${one.for.length > 1 ? 'stop' : 'stops'} having it at once. ` : ''}Wiblet keeps no copy, so to bring it back you need the value again.</p>
          <div className="actions"><button type="button" className="button stop" disabled={busy} onClick={() => act(call('remove_secret', { name: one.name, where }), `${one.name} is removed${folder ? '' : ` from ${where}`}.`)}>{busy ? 'Removing…' : 'Remove it'}</button><button type="button" className="button" autoFocus disabled={busy} onClick={close}>Cancel</button></div>
        </div>}
        {isOpen && failure && <Notice tone="stop" title="That wasn’t changed"><p className="said-by">{failure.message}</p></Notice>}
      </div>
    )
  }
  return (
    <div className="screen">
      <h1>Secrets</h1>
      {off && <Notice tone="stop" title="This may be out of date"><p>{off.message}</p></Notice>}
      {done && (done.problems.length ? <Notice title={done.said}><p>The website still doesn’t work everywhere. It may need another one too.</p>{done.problems.slice(0, 3).map((one) => <p key={one.path} className="said-by">{one.path && <><code>{one.path}</code> </>}{one.message}</p>)}</Notice> : <p className="after" role="status">{done.said}</p>)}
      {trouble && folder && <Notice tone="stop" title="The website’s code doesn’t run"><p className="said-by">{trouble}</p></Notice>}
      {missing.length > 0 && <Notice title={`The ${folder ? '' : 'live '}website still needs ${missing.length === 1 ? 'one' : missing.length}`}><p>{missing.map((one, index) => <span key={one.name}>{index > 0 && ', '}<code>{one.name}</code></span>)}</p></Notice>}
      <p>These are the keys and other settings that the website’s code and its plugins ask for.{folder ? canSet && <> Each one stays on this computer, in the website’s <code>.wiblet</code> folder, and is never sent to a server. Once it’s set, nobody can read it here again.</> : onServer && ' Each one is kept on the website’s own server, encrypted. Once it’s set, nobody can read it here again.'}</p>
      {!canSet ? <p className="after">{onServer ? 'This website’s server can’t take them from here. Set them in the settings it’s started with, or update its Wiblet and run it with Wiblet’s website image.'
        : folder ? <>This website’s Wiblet is older and can’t take them from here. In Wiblet’s folder, run <code>npx wiblet update {folder}</code>. Until then, write each one in a file called <code>.env</code> in the website’s folder, such as <code>SHOP_KEY=…</code>, and start it again.</>
        : <>This is the finished website that <code>npm start</code> runs, and it gets them as it starts. To change one, stop it, run <code>npm run dev</code>, and set it here.</>}</p>
        : !owner && <p className="after">Only an owner can set them.</p>}
      {secrets.length === 0 ? <p className="after">{trouble ? 'Once its code runs, what it needs shows here.' : 'The website doesn’t ask for any yet.'}</p> : (
        <ul className="secrets">
          {secrets.map((one) => (
            <li key={one.name}>
              <div><strong><code>{one.name}</code></strong>{one.optional && <span className="optional"> (optional)</span>}<p className="help">{one.for.length > 0 && `${one.for.join(', ')}: `}{one.label}</p></div>
              {places.map((where) => row(one, where))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Value({ one, where, here, busy, send, cancel }: { one: SecretRow; where: Where; /** The website runs from its code on this computer. */ here: boolean; busy: boolean; send: (value: string) => void; cancel: () => void }) {
  const [value, setValue] = useState('')
  const submit = (event: FormEvent) => { event.preventDefault(); if (value.trim()) send(value) }
  return (
    <form className="asking field" onSubmit={submit}>
      <label htmlFor="secret">New value{!here && ` for ${PLACES[where]}`}</label>
      <p className="help" id="secret-help">{where === 'test' ? 'Use a test key or a made-up value, because code that nobody has looked at yet runs there. Drafts are drawn with it too.' : here ? 'The website’s code runs again with it by itself. It’s only for this computer, so a test key is best.' : 'The website starts again with it by itself, and visitors notice nothing.'}</p>
      {/* Hidden like a password, but a key can have several lines. No browser or writing helper should keep it or send it anywhere. */}
      <textarea id="secret" className="hidden-words" rows={1} value={value} autoFocus required autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-gramm="false" data-1p-ignore data-lpignore="true" aria-describedby="secret-help" onChange={({ target }) => setValue(target.value)} />
      <div className="actions"><button type="submit" className="button main" disabled={busy || !value.trim()}>{busy ? 'Trying it…' : one[where]?.from ? 'Replace it' : 'Set it'}</button><button type="button" className="button" disabled={busy} onClick={cancel}>Cancel</button></div>
    </form>
  )
}
