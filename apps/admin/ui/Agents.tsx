import { useId, useState, type FormEvent } from 'react'
import { agents, type AgentList, type ApiError } from './api.ts'
import type { Level } from '../src/access.ts'
import { ago, Copy, exactly, Icon, Notice, OutOfDate, useLook } from './parts.tsx'

const LEVELS: Record<Level, { can: string; more: string }> = {
  publish: { can: 'Edit and publish', more: 'It can do everything you can, except decide who signs in.' },
  edit: { can: 'Edit, but not publish', more: 'It can change drafts. Someone else makes them live.' },
  read: { can: 'Look only', more: 'It can read every page and draft.' },
}
const ORDER: Level[] = ['read', 'edit', 'publish']

export function LevelPicker({ value, change, most = 'publish' }: { value: Level; change: (level: Level) => void; most?: Level }) {
  const id = useId()
  return (
    <fieldset className="levels">
      <legend>What it can do</legend>
      {(Object.keys(LEVELS) as Level[]).filter((level) => ORDER.indexOf(level) <= ORDER.indexOf(most)).map((level) => (
        <label key={level}><input type="radio" name={id} checked={value === level} onChange={() => change(level)} /><span><strong>{LEVELS[level].can}</strong><span className="help">{LEVELS[level].more}</span></span></label>
      ))}
    </fieldset>
  )
}

export function Agents({ onServer = false, onlyHere = false }: { onServer?: boolean | undefined; onlyHere?: boolean | undefined }) {
  // An agent can have both, so the one on this computer has a name of its own.
  const name = onlyHere ? 'wiblet-local' : 'wiblet'
  const [list, setList] = useState<AgentList>()
  const [failure, setFailure] = useState<ApiError>()
  const [making, setMaking] = useState<{ name: string; level: Level }>()
  const [made, setMade] = useState<{ name: string; token: string }>()
  const [removing, setRemoving] = useState<string>()
  const { off } = useLook(() => agents(), setList, 10)
  const change = (given: object) => agents(given).then((now) => { setList(now); setFailure(undefined); return now })
  const make = (event: FormEvent) => { event.preventDefault(); if (making) change(making).then(({ token }) => { setMade({ name: making.name.trim(), token: token! }); setMaking(undefined) }, setFailure) }
  if (!list) return <div className="screen reading" aria-busy={!off}><h1>Agents</h1>{off ? <Notice tone="stop" title="The list didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />}</div>
  const command = (title: string, text: string, then: string) => <div className="command"><strong>{title}</strong><code>{text}</code><Copy text={text} label="Copy the command" /><p>{then}</p></div>
  return (
    <div className="screen reading">
      <h1>Agents</h1>
      <p>An agent such as Claude Code or Codex can work on the website with you, over MCP. You choose how much it can do, and its name shows on what it changes.</p>
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}

      <h2>Connected</h2>
      {list.agents.length === 0 ? <p>Nothing is connected yet.</p> : (
        <ul className="people">
          {list.agents.map(({ id, name, level, person, kind, madeAt, lastUsed }) => (
            <li key={id}>
              <span className="badge" data-who="Agent" aria-hidden="true"><Icon name="agent" /></span>
              <div><strong>{name}</strong><span>{LEVELS[level].can}{person && `, for ${person.name}`}{kind === 'token' && ', with a token'}</span></div>
              <span className="when" title={exactly(lastUsed ?? madeAt)}>{lastUsed ? `Used ${ago(lastUsed)}` : 'Not used yet'}</span>
              {removing === id ? (
                <div className="actions" role="group" aria-label={`Remove ${name}?`}>
                  <button type="button" className="button stop" autoFocus onClick={() => void change({ remove: id }).then(() => setRemoving(undefined), setFailure)}>Remove {name}</button>
                  <button type="button" className="button" onClick={() => setRemoving(undefined)}>Cancel</button>
                </div>
              ) : <div className="actions"><button type="button" className="button" aria-label={`Remove ${name}`} onClick={() => setRemoving(id)}>Remove</button></div>}
            </li>
          ))}
        </ul>
      )}

      <h2>Connect an agent</h2>
      <p>Run its command in a terminal{!onServer && ' on this computer'}. The agent opens this admin in your browser, and you let it in there.{onlyHere && ' Nothing that it does here reaches the real website.'}</p>
      {command('Claude Code', `claude mcp add --transport http ${name} ${list.url} && claude mcp login ${name}`, 'Start a new Claude Code session afterwards. If an agent runs this for you, signing in may fail, because it needs a terminal that you can type in.')}
      {command('Codex', `codex mcp add ${name} --url ${list.url}`, 'It signs in right away. Start a new Codex session afterwards.')}
      <p className="after">Any other agent needs this address: <code>{list.url}</code></p>

      <h2>Use a token instead</h2>
      <p>A script, or a tool that can’t open a browser, can send an access token.</p>
      {made && <div className="command" role="status"><p>This is the token for {made.name}. Copy it now, because Wiblet won’t show it again. Whoever has it can use it, so treat it like a password.</p><code>{made.token}</code><Copy text={made.token} label="Copy the token" /><p>Send it as the header <code>Authorization: Bearer</code>, then the token.</p></div>}
      {making ? (
        <form className="new after" onSubmit={make}>
          <div className="field"><label htmlFor="token-name">What is it for?</label><input id="token-name" value={making.name} autoFocus autoComplete="off" maxLength={60} onChange={({ target }) => setMaking({ ...making, name: target.value })} /></div>
          <LevelPicker value={making.level} change={(level) => setMaking({ ...making, level })} />
          <div className="actions"><button type="submit" className="button main" disabled={!making.name.trim()}>Make the token</button><button type="button" className="button" onClick={() => setMaking(undefined)}>Cancel</button></div>
        </form>
      ) : <button type="button" className="button after" onClick={() => { setMaking({ name: '', level: 'publish' }); setMade(undefined) }}>Make a token</button>}

      <h2>Use the API</h2>
      <p>With a token, a script or another app can do the same as an agent, one request at a time. Each one is a POST to <code>{new URL('/api/', list.url).href}</code> and its name, such as <code>list_pages</code>. <a href="/api" target="_blank" rel="noreferrer">Open the description</a> to see them all, as OpenAPI that other tools can read. The guide “Using the API” has examples.</p>

      <h2>What an agent can do</h2>
      <ul className="tools">{list.tools.map(({ name, title, level, plugin }) => <li key={name}>{title}{plugin && <span>, from {plugin}</span>}{level === 'publish' && <span> (visitors see this)</span>}</li>)}</ul>
    </div>
  )
}
