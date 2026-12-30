// The keys and other settings that the website needs, and whether each one is set. What one says goes in here once, and never comes back.
import { useState, type FormEvent } from 'react'
import type { SecretRow } from '../src/operations.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Notice, useRepeating } from './parts.tsx'

type Where = 'test' | 'live'
const PLACES = { test: 'Test', live: 'Live' } as const

export function Secrets({ owner }: { owner: boolean }) {
  const [list, setList] = useState<Answer<'list_secrets'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [open, setOpen] = useState<{ name: string; where: Where; what: 'set' | 'remove' }>()
  const [busy, setBusy] = useState(false)
  useRepeating(() => { if (!busy) call('list_secrets', {}).then((now) => { setList(now); if (!open) setFailure(undefined) }, setFailure) }, 10)
  const act = (work: Promise<Answer<'list_secrets'>>) => { setBusy(true); setFailure(undefined); void work.then((now) => { setList(now); setOpen(undefined) }, setFailure).finally(() => setBusy(false)) }
  if (!list) return <div className="screen reading" aria-busy={!failure}><h1>Secrets</h1>{failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>

  const { secrets, canSet, hasTest, folder } = list
  const missing = secrets.filter((one) => one.for.length && !one.optional && (!one.live.from || one.live.lost))
  const places: Where[] = hasTest ? ['test', 'live'] : ['live']
  const row = (one: SecretRow, where: Where) => {
    const now = one[where] ?? {}
    const isOpen = open?.name === one.name && open.where === where
    const mayChange = owner && now.from !== 'server' && (where === 'test' || canSet)
    const [colour, said] = now.lost ? ['failed', 'Set it again'] : now.from ? ['live', now.from === 'server' ? 'Set on the server' : 'Set'] : [one.optional || where === 'test' ? 'off' : 'changed', 'Not set']
    return (
      <div className="place" key={where} role="group" aria-label={`${one.name}, ${PLACES[where]}`}>
        {hasTest && <span>{PLACES[where]}</span>}
        <span className="state" data-state={colour}>{said}</span>
        <span className="when">{now.lost ? 'The website’s key changed, so it can’t be read' : now.from === 'admin' && now.at && <span title={exactly(now.at)}>by {now.by}, {ago(now.at)}</span>}</span>
        {mayChange && !isOpen && <div className="actions">
          {one.for.length > 0 && <button type="button" className="button" disabled={busy} aria-label={`${now.from ? 'Replace' : 'Set'} ${one.name}, ${PLACES[where]}`} onClick={() => { setOpen({ name: one.name, where, what: 'set' }); setFailure(undefined) }}>{now.from ? 'Replace' : 'Set'}</button>}
          {now.from && <button type="button" className="button" disabled={busy} aria-label={`Remove ${one.name}, ${PLACES[where]}`} onClick={() => { setOpen({ name: one.name, where, what: 'remove' }); setFailure(undefined) }}>Remove</button>}
        </div>}
        {isOpen && open.what === 'set' && <Value one={one} where={where} busy={busy} cancel={() => setOpen(undefined)} send={(value) => act(call('set_secret', { name: one.name, where, value }))} />}
        {isOpen && open.what === 'remove' && <div className="asking">
          <p className="help">{one.for.length ? `${one.for.join(' and ')} ${one.for.length > 1 ? 'stop' : 'stops'} having it at once. ` : ''}Wiblet keeps no copy, so to bring it back you need the value again.</p>
          <div className="actions"><button type="button" className="button stop" autoFocus disabled={busy} onClick={() => act(call('remove_secret', { name: one.name, where }))}>{busy ? 'Removing…' : 'Remove it'}</button><button type="button" className="button" disabled={busy} onClick={() => setOpen(undefined)}>Cancel</button></div>
        </div>}
        {isOpen && failure && <Notice tone="stop" title="That wasn’t changed"><p className="said-by">{failure.message}</p></Notice>}
      </div>
    )
  }
  return (
    <div className="screen">
      <h1>Secrets</h1>
      {failure && !open && <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice>}
      {missing.length > 0 && <Notice title={missing.length === 1 ? 'The live website still needs one' : `The live website still needs ${missing.length}`}><p>{missing.map((one, index) => <span key={one.name}>{index > 0 && ', '}<code>{one.name}</code></span>)}</p></Notice>}
      <p>These are the keys and other settings that the website’s code and its plugins ask for. Each one is kept on the website’s own server, encrypted. Once it’s set, nobody can read it here again.</p>
      {folder ? <p className="after">This website runs from its code on your computer, so set them there. Write each one on a line of its own in a file called <code>.env</code> in <code>{folder}</code>, such as <code>SHOP_KEY=…</code>, and start the website again.</p>
        : !canSet ? <p className="after">This website’s server can’t take them from here. Set them in the settings it’s started with, or update its Wiblet and run it with Wiblet’s website image.</p>
        : !owner && <p className="after">Only an owner can set them.</p>}
      {secrets.length === 0 ? <p className="after">The website doesn’t ask for any yet.</p> : (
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

function Value({ one, where, busy, send, cancel }: { one: SecretRow; where: Where; busy: boolean; send: (value: string) => void; cancel: () => void }) {
  const [value, setValue] = useState('')
  const submit = (event: FormEvent) => { event.preventDefault(); if (value.trim()) send(value) }
  return (
    <form className="asking field" onSubmit={submit}>
      <label htmlFor="secret">New value for {PLACES[where]}</label>
      <p className="help" id="secret-help">{where === 'test' ? 'Use a test key or a made-up value, because code that nobody has looked at yet runs there. Drafts are drawn with it too.' : 'The website starts again with it by itself, and visitors notice nothing.'}</p>
      {/* Hidden like a password, but a key can have several lines. No browser or writing helper should keep it or send it anywhere. */}
      <textarea id="secret" className="hidden-words" rows={1} value={value} autoFocus required autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-gramm="false" data-1p-ignore data-lpignore="true" aria-describedby="secret-help" onChange={({ target }) => setValue(target.value)} />
      <div className="actions"><button type="submit" className="button main" disabled={busy || !value.trim()}>{busy ? 'Trying it…' : one[where]?.from ? 'Replace it' : 'Set it'}</button><button type="button" className="button" disabled={busy} onClick={cancel}>Cancel</button></div>
    </form>
  )
}
