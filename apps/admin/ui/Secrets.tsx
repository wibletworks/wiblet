// The keys and other settings that the website's own code needs, and whether each one is set. A plugin's are on the plugin's own page. What one says goes in here once, and never comes back.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { SecretRow } from '../src/operations.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Notice, OutOfDate, Panel, useLook, Who } from './parts.tsx'
import { Table, type Column } from './Table.tsx'

export type Where = 'test' | 'live'
const PLACES = { test: 'Draft', live: 'Live' } as const
const HOME = '/settings/secrets'
const isMissing = (one: SecretRow) => one.for.length > 0 && !one.optional && (!one.live.from || !!one.live.lost)
/** Where one stands in one place: a colour, and words. */
function stands(one: SecretRow, where: Where, onServer: boolean): [string, string] {
  const now = one[where] ?? {}
  if (now.lost) return ['failed', 'Set it again']
  if (now.from) return ['live', now.in ? `Set in ${now.in === '.env' ? now.in : 'the terminal'}` : now.from === 'server' && onServer ? 'Set on the server' : 'Set']
  return [one.optional || where === 'test' ? 'off' : 'changed', one.optional || where === 'test' ? 'Not set' : 'Missing']
}
export const State = ({ one, where, onServer }: { one: SecretRow; where: Where; onServer: boolean }) => { const [colour, said] = stands(one, where, onServer); return <span className="state" data-state={colour}>{said}</span> }

/** Why nothing can be set from here, if so. */
export const cannotSet = ({ canSet, folder }: { canSet: boolean; folder?: string }, onServer: boolean): ReactNode => !canSet && (onServer ? 'This website’s server can’t take them from here. Set them in the settings it’s started with, or update its Wiblet and run it with Wiblet’s website image.'
  : folder ? <>This website’s Wiblet is older and can’t take them from here. In Wiblet’s folder, run <code>npx wiblet update {folder}</code>. Until then, write each one in a file called <code>.env</code> in the website’s folder, such as <code>SHOP_KEY=…</code>, and start it again.</>
  : <>This is the finished website that <code>npm start</code> runs, and it gets them as it starts. To change one, stop it, run <code>npm run dev</code>, and set it here.</>)

export function Secrets({ owner, onServer, name, go }: { owner: boolean; onServer: boolean; /** The key whose panel is open. */ name: string | undefined; go: (path: string) => void }) {
  const [list, setList] = useState<Answer<'list_secrets'>>()
  const [failure, setFailure] = useState<ApiError>()
  const [done, setDone] = useState<{ said: string; problems: { path: string; message: string }[] }>()
  const [busy, setBusy] = useState(false)
  const { off } = useLook(() => call('list_secrets', {}), setList, 10, busy)
  const act = (work: Promise<Answer<'set_secret'>>, said: string) => { setBusy(true); setFailure(undefined); setDone(undefined); void work.then((now) => { setList(now); setDone({ said, problems: now.problems }); if (location.pathname.startsWith(`${HOME}/`)) go(HOME) }, setFailure).finally(() => setBusy(false)) }
  if (!list) return <div className="list-screen"><header><h1>Secrets</h1></header>{off ? <div className="over-table"><Notice tone="stop" title="The website isn’t answering"><p>{off.message} Nothing you set before is lost.</p></Notice></div> : <Table id="secrets" one="key" many="keys" tight rows={undefined} columns={[]} views={[{ key: 'all', label: 'All', has: () => true }]} name={() => ''} words={() => ''} open={() => undefined} go={go} empty={null} />}</div>

  const { secrets, canSet, hasTest, folder, trouble, elsewhere } = list
  const missing = secrets.filter(isMissing)
  const open = name ? secrets.find((one) => one.name === name) : undefined
  const cannot = cannotSet(list, onServer)
  type Row = SecretRow & { id: string }
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Key', by: (one) => one.name, show: (one) => <div className="names"><div><a className="path" href={`${HOME}/${one.name}`} tabIndex={-1}>{one.name}</a><small><State one={one} where="live" onServer={onServer} /></small></div></div> },
    { key: 'for', label: 'For', leaves: 'phone', by: (one) => one.for.join(', '), show: (one) => one.for.join(', ') || <span className="when">Nothing now</span> },
    { key: 'live', label: folder ? 'Here' : 'Live', leaves: 'phone', by: (one) => stands(one, 'live', onServer)[1], show: (one) => <State one={one} where="live" onServer={onServer} /> },
    ...(hasTest ? [{ key: 'test', label: 'Draft', leaves: 'early' as const, by: (one: Row) => stands(one, 'test', onServer)[1], show: (one: Row) => <State one={one} where="test" onServer={onServer} /> }] : []),
    { key: 'at', label: 'Set', leaves: 'early', by: (one) => one.live.at ?? '', show: (one) => one.live.at && one.live.by && <Who name={one.live.by} at={one.live.at} /> },
  ]
  return (
    <div className="list-screen">
      <header><h1>Secrets</h1>{secrets.length > 0 && canSet && <span className="when only-wide">{folder ? 'Only for this computer. None of them is ever sent to a server.' : 'Nobody can read one here once it’s set, and no agent can either.'}</span>}</header>
      <div className="over-table">
        <OutOfDate off={off} />
        {done && (done.problems.length ? <Notice title={done.said}><p>The website still doesn’t work everywhere. It may need another one too.</p>{done.problems.slice(0, 3).map((one) => <p key={one.path} className="said-by">{one.path && <><code>{one.path}</code> </>}{one.message}</p>)}</Notice> : <p role="status">{done.said}</p>)}
        {trouble && folder && <Notice tone="stop" title="The website’s code doesn’t run"><p className="said-by">{trouble}</p></Notice>}
        {missing.length > 0 && <Notice title={`The ${folder ? '' : 'live '}website still needs ${missing.length === 1 ? 'one' : missing.length}`}><p>{missing.slice(0, 3).map((one, index) => <span key={one.name}>{index > 0 && ', '}{one.for.join(' and ')} can’t work without <code>{one.name}</code></span>)}.</p>{owner && canSet && <a className="button" href={`${HOME}/${missing[0]!.name}`}>Set {missing.length > 1 ? 'the first' : 'it'}</a>}</Notice>}
        {secrets.length > 0 && cannot ? <p>{cannot}</p> : !owner && secrets.length > 0 && <p>Only an owner can set them.</p>}
        {elsewhere.map((one) => <p key={one.name}><code>{one.name}</code> is on <a href={`/settings/plugins/${one.plugin}`}>the page of {one.title}</a>, because that plugin needs it too.</p>)}
      </div>
      {secrets.length === 0 ? <None trouble={!!trouble} cannot={cannot} onServer={onServer} /> : <Table<Row> id="secrets" one="key" many="keys" tight rows={secrets.map((one) => ({ ...one, id: one.name })).sort((a, b) => Number(isMissing(b)) - Number(isMissing(a)) || Number(!a.for.length) - Number(!b.for.length))} columns={columns} views={[{ key: 'all', label: 'All', has: () => true }, { key: 'missing', label: 'Missing', has: isMissing }, ...(secrets.some((one) => !one.for.length) ? [{ key: 'left', label: 'Not used now', has: (one: Row) => !one.for.length }] : [])]} name={(one) => one.name} words={(one) => `${one.name} ${one.label} ${one.for.join(' ')}`} open={(one) => `${HOME}/${one.name}`} go={go} empty={null} />}
      {open && <Panel title={open.name} shut={() => { if (busy) return; setFailure(undefined); go(HOME) }}><One key={open.name} one={open} places={hasTest ? ['live', 'test'] : ['live']} here={!!folder} may={(where) => owner && open[where]?.from !== 'server' && (where === 'test' || canSet)} left={!!trouble} onServer={onServer} busy={busy} failure={failure} act={act} forget={() => setFailure(undefined)} /></Panel>}
    </div>
  )
}

/** Nothing asks for a key, so this says how one gets here. */
const None = ({ trouble, cannot, onServer }: { trouble: boolean; cannot: ReactNode; onServer: boolean }) => (
  <div className="inside-tab">
    <h2 className="large under-title">{trouble ? 'Once its code runs, what it needs shows here' : 'The website’s own code needs no keys'}</h2>
    <p>This is for keys that the website’s code asks for itself, such as the one for a shop’s stock list. A plugin’s keys are on the plugin’s own page.</p>
    <ol className="three">
      <li><strong>The code asks</strong><p className="help">{onServer ? 'You bring in a commit' : 'Someone changes the code'} that names a key. It shows up here as missing.</p></li>
      <li><strong>You paste it once</strong><p className="help">{onServer ? 'It goes straight to the website’s own server, encrypted.' : 'It stays on this computer.'} Nobody can read it again, and no agent can either.</p></li>
      <li><strong>The website uses it</strong><p className="help">You can put in a new one or take it out at any time.</p></li>
    </ol>
    {cannot && <p>{cannot}</p>}
    <p><a className="button" href="/settings/plugins">See the plugins</a></p>
  </div>
)

/** One key: what it's for, and where it stands on live and on draft. */
function One({ one, places, here, may, left, onServer, busy, failure, act, forget }: { one: SecretRow; places: Where[]; /** The website runs from its code on this computer. */ here: boolean; may: (where: Where) => boolean; /** Its code doesn't run, so one that nothing asks for may still matter. */ left: boolean; onServer: boolean; busy: boolean; failure: ApiError | undefined; act: (work: Promise<Answer<'set_secret'>>, said: string) => void; forget: () => void }) {
  const first = places.find((where) => may(where) && !one[where]?.from && one.for.length > 0 && where === 'live')
  const [open, setOpen] = useState<{ where: Where; what: 'set' | 'remove' } | undefined>(first && { where: first, what: 'set' })
  const back = useRef<string>(undefined)
  const close = () => { back.current = open?.where; setOpen(undefined); forget() }
  useEffect(() => { if (!open && back.current) { document.getElementById(`at-${back.current}`)?.focus(); back.current = undefined } }, [open])
  return (
    <div className="in">
      {one.plain && one.says?.live && <p>It says <code>{one.says.live}</code>. This one isn’t a secret.</p>}
      <p>{one.for.length > 0 ? `${one.for.join(' and ')} ${one.for.length > 1 ? 'need' : 'needs'} it: ${one.label}.` : `${one.label}.`}{one.optional && ' The website works without it.'}</p>
      {places.map((where) => {
        const now = one[where] ?? {}
        const mine = open?.where === where ? open.what : undefined
        const its = here ? one.name : `${one.name}, ${PLACES[where]}`
        return (
          <section key={where} id={`at-${where}`} tabIndex={-1} aria-label={its}>
            <div className="heading">{here ? <span /> : <h3>{PLACES[where]}</h3>}<State one={one} where={where} onServer={onServer} /></div>
            <p className="help">{now.lost ? 'The website’s key changed, so it can’t be read.' : now.from === 'server' ? now.at ? 'That one wins over the one set here.' : now.in === '.env' ? 'To set it here, take it out of there.' : 'It can only be changed there.' : now.at ? <span title={exactly(now.at)}>Set by {now.by}, {ago(now.at)}</span> : where === 'test' ? 'Only if you want to try it on the draft website.' : ''}</p>
            {may(where) && !mine && <div className="actions">
              {(one.for.length > 0 || left && now.from) && <button type="button" className="button" disabled={busy} aria-label={`${now.from ? 'Replace' : 'Set'} ${its}`} onClick={() => { setOpen({ where, what: 'set' }); forget() }}>{now.from ? 'Put in a new one' : 'Set it'}</button>}
              {now.from && <button type="button" className="button" disabled={busy} aria-label={`Remove ${its}`} onClick={() => { setOpen({ where, what: 'remove' }); forget() }}>Take it out</button>}
            </div>}
            {mine === 'set' && <Value one={one} where={where} here={here} busy={busy} cancel={close} send={(value) => act(call('set_secret', { name: one.name, where, value }), `${one.name} is set${here ? '' : ` for ${where === 'test' ? 'draft' : 'live'}`}.`)} />}
            {mine === 'remove' && <div className="asking">
              <p className="help">{one.for.length ? `${one.for.join(' and ')} ${one.for.length > 1 ? 'stop' : 'stops'} having it at once. ` : ''}Wiblet keeps no copy, so to bring it back you need the value again.</p>
              <div className="actions"><button type="button" className="button stop" disabled={busy} onClick={() => act(call('remove_secret', { name: one.name, where }), `${one.name} is removed${here ? '' : ` from ${where === 'test' ? 'draft' : 'live'}`}.`)}>{busy ? 'Taking it out…' : 'Take it out'}</button><button type="button" className="button" autoFocus disabled={busy} onClick={close}>Cancel</button></div>
            </div>}
            {mine && failure && <Notice tone="stop" title="That wasn’t changed"><p className="said-by">{failure.message}</p></Notice>}
          </section>
        )
      })}
      {!places.some(may) && <p className="help">Only an owner can set it{one.live.from === 'server' ? ', on the server itself' : ''}.</p>}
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
