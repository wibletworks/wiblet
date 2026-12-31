// The agents and scripts that may work on the website. Each has a page with what it changed, and connecting one has a page of its own.
import { useId, useState, type FormEvent } from 'react'
import { agents, call, type AgentList, type ApiError } from './api.ts'
import type { Level } from '../src/access.ts'
import { ago, Copy, exactly, Fact, Icon, Notice, OutOfDate, Panel, useLook } from './parts.tsx'
import { CanDo, Changed, failed, Gone, isAway, Ladder, lastly, never, OnePage, Remove, type Change } from './Settings.tsx'
import { Table, type Column } from './Table.tsx'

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

type Agent = AgentList['agents'][number]
const HOME = { path: '/settings/agents', title: 'Agents' }
/** What it changes shows under this name. */
const nameOf = ({ name, person }: Agent) => (person ? `${name} for ${person.name}` : name)
const Robot = () => <span className="badge" data-who="Agent" aria-hidden="true"><Icon name="agent" /></span>

export function Agents({ onServer = false, onlyHere = false, one, go }: { onServer?: boolean | undefined; onlyHere?: boolean | undefined; /** The agent whose page is open, or new. */ one: string | undefined; go: (path: string) => void }) {
  const [list, setList] = useState<AgentList>()
  const [latest, setLatest] = useState<Change[]>([])
  const { off, look } = useLook(() => agents(), setList, one === 'new' ? 4 : 10)
  useLook(() => call('list_changes', { most: 1 }), (answer) => setLatest(answer.latest), 60)
  const none = list && !list.agents.length
  // Once the first one is in, what it needs stays in sight until someone goes on.
  const [first, setFirst] = useState(false)
  if (none && !first && !one) setFirst(true)
  if (first && one && one !== 'new') setFirst(false)
  if (list && (first && !one || one === 'new')) return <ConnectOne list={list} none={first && !one} done={() => { setFirst(false); go(HOME.path) }} onServer={onServer} onlyHere={onlyHere} look={look} go={go} />
  if (list && one) {
    const agent = list.agents.find(({ id }) => id === one)
    return agent ? <AgentPage key={agent.id} agent={agent} look={look} twice={list.agents.filter((each) => nameOf(each) === nameOf(agent)).length > 1} gone={() => { void look(); go(HOME.path) }} /> : <Gone up={HOME} what="That agent isn’t here" />
  }
  type Row = Agent & { last?: Change | undefined }
  const rows = list?.agents.map((agent): Row => ({ ...agent, last: latest.find(({ by }) => by === nameOf(agent)) })).sort((a, b) => (b.lastUsed ?? '').localeCompare(a.lastUsed ?? ''))
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Agent', by: ({ name }) => name, show: ({ id, name, level, person }) => <div className="names"><Robot /><div><a href={`${HOME.path}/${id}`} tabIndex={-1}>{name}</a><small>{LEVELS[level].can}{person && `, for ${person.name}`}</small></div></div> },
    ...(list?.agents.some(({ person }) => person) ? [{ key: 'for', label: 'For', leaves: 'phone' as const, by: ({ person }: Row) => person?.name ?? '', show: ({ person }: Row) => person?.name }] : []),
    { key: 'can', label: 'What it can do', leaves: 'phone', by: ({ level }) => ORDER.indexOf(level), show: ({ level }) => <Ladder level={level} /> },
    { key: 'last', label: 'Last change', leaves: 'early', by: ({ last }) => last?.at ?? '', show: ({ last, lastUsed }) => (last || !lastUsed ? lastly(last) : <span className="when">Only looked</span>) },
    { key: 'kind', label: 'Connected with', leaves: 'early', off: true, by: ({ kind }) => kind, show: ({ kind }) => (kind === 'token' ? 'A token' : 'Signing in') },
    { key: 'here', label: 'Last here', leaves: 'phone', by: ({ lastUsed }) => lastUsed ?? '', show: ({ lastUsed }) => <span className="when" title={lastUsed && exactly(lastUsed)}>{lastUsed ? ago(lastUsed) : 'Not yet'}</span> },
  ]
  return (
    <div className="list-screen">
      <header><h1>Agents</h1><div className="actions"><a className="button main" href={`${HOME.path}/new`}><Icon name="add" /> Connect an agent</a></div></header>
      <div className="over-table">{list ? <OutOfDate off={off} /> : off && <Notice tone="stop" title="The list didn’t load"><p>{off.message}</p></Notice>}</div>
      {!(off && !list) && <Table<Row> id="agents" one="agent" many="agents" tight rows={rows} columns={columns} name={({ name }) => name} words={(row) => nameOf(row)} open={({ id }) => `${HOME.path}/${id}`} go={go} empty={null}
        facets={[{ key: 'can', label: 'What it can do', of: ({ level }) => LEVELS[level].can }, { key: 'kind', label: 'Connected with', of: ({ kind }) => (kind === 'token' ? 'A token' : 'Signing in') }]}
        views={[{ key: 'all', label: 'All', has: () => true }, { key: 'publish', label: 'Can publish', has: ({ level }) => level === 'publish' }, { key: 'token', label: 'With a token', has: ({ kind }) => kind === 'token' }, { key: 'away', label: 'Not used for 30 days', has: ({ lastUsed }) => isAway(lastUsed) }]} />}
    </div>
  )
}

function AgentPage({ agent, look, twice, gone }: { agent: Agent; look: () => Promise<void>; twice: boolean; gone: () => void }) {
  const { id, name, level, person, kind, madeAt, lastUsed } = agent
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const [changing, setChanging] = useState(false)
  return (
    <OnePage up={HOME} title={name} beside={person && <span className="when">for {person.name}</span>} notices={failed(failure)} actions={<button type="button" className="button" onClick={() => setChanging(true)}>Change</button>} about={<>
      <h2 className="first">What it can do</h2>
      <Ladder level={level} />
      <CanDo level={level} />
      <dl className="facts after"><Fact name="Connected">{exactly(madeAt)}, {kind === 'token' ? 'with a token' : 'by signing in'}</Fact><Fact name="Last here">{lastUsed ? <span title={exactly(lastUsed)}>{ago(lastUsed)}</span> : 'Not yet'}</Fact></dl>
      <Remove title={`Remove ${name}`} about="It stops at once. What it changed stays." sure={`Remove ${name}`} busy={busy} run={() => { setBusy(true); agents({ remove: id }).then(gone, (error) => { setFailure(error); setBusy(false) }) }} />
    </>}>
      <h2>What it changed</h2>
      <Changed key={nameOf(agent)} by={nameOf(agent)} twice={twice} none={lastUsed ? 'Nothing. It only looked.' : 'Nothing yet.'} />
      {changing && <ChangeAgent agent={agent} shut={() => setChanging(false)} done={() => { void look().then(() => setChanging(false)) }} />}
    </OnePage>
  )
}

function ChangeAgent({ agent: { id, name: was, level: before, kind }, shut, done }: { agent: Agent; shut: () => void; done: () => void }) {
  const [name, setName] = useState(was)
  const [level, setLevel] = useState(before)
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const save = (event: FormEvent) => { event.preventDefault(); setBusy(true); setFailure(undefined); agents({ change: id, name, level }).then(done, (error) => { setFailure(error); setBusy(false) }) }
  return (
    <Panel title={`Change ${was}`} shut={shut}>
      <form onSubmit={save}>
        <div>
          <div className="field"><label htmlFor="agent-name">Name</label><input id="agent-name" value={name} autoComplete="off" maxLength={60} onChange={({ target }) => setName(target.value)} /></div>
          <LevelPicker value={level} change={setLevel} />
          <p className="help">{kind === 'token' ? 'The token stays the same.' : 'It stays connected.'} What it can do changes at once. It may need a new session before it knows.</p>
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={busy || !name.trim() || name.trim() === was && level === before}>Save</button><button type="button" className="button" onClick={shut}>Cancel</button></div>
      </form>
    </Panel>
  )
}

const KINDS = [['claude', 'Claude Code'], ['codex', 'Codex'], ['other', 'Another agent'], ['script', 'A script']] as const
const IDEAS = [
  ['Write the missing picture descriptions', 'It looks at each picture and the words around it'],
  ['Turn this week’s commits into a changelog entry', 'It waits as a draft until someone publishes it'],
  ['Find guides that say something the code no longer does', 'It reads the code too, and can’t change it'],
  ['Build a dashboard of what visitors look for', 'Everyone here sees it'],
] as const
/** One way in at a time, in three steps, with what to ask it for beside them. */
function ConnectOne({ list, none, done, onServer, onlyHere, look, go }: { list: AgentList; none: boolean; done: () => void; onServer: boolean; onlyHere: boolean; look: () => Promise<void>; go: (path: string) => void }) {
  // An agent can have both, so the one on this computer has a name of its own.
  const called = onlyHere ? 'wiblet-local' : 'wiblet'
  const [kind, setKind] = useState<typeof KINDS[number][0]>('claude')
  const [before] = useState(() => new Set(list.agents.map(({ id }) => id)))
  const come = list.agents.find(({ id, kind }) => !before.has(id) && kind === 'signed_in')
  const line = (text: string, label: string) => <div className="command"><code>{text}</code><Copy text={text} label={label} /></div>
  const title = none ? 'Agents' : 'Connect an agent'
  return (
    <div className="details">
      {!none && <p className="crumb"><a href={HOME.path}>Agents</a> <span aria-hidden="true">/</span> <span>{title}</span></p>}
      <header><h1>{title}</h1>{none && list.agents.length > 0 && <div className="actions"><button type="button" className="button" onClick={done}>See every agent</button></div>}</header>
      <div className="hook">
        <section>
          {none && <><p>An agent such as Claude Code can do what you do here, as far as you let it. It writes, fills in and tidies up, and you see every change before visitors do, if you want that.</p></>}
          <div className="choice" role="group" aria-label="Which agent">{KINDS.map(([key, label]) => <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}</div>
          {kind === 'script' ? <Token url={list.url} look={look} /> : (
            <ol className="big-steps">
              <li><strong>{kind === 'other' ? 'Give it this address' : `Run this in a terminal${onServer ? '' : ' on this computer'}`}</strong>
                {kind === 'claude' ? line(`claude mcp add --transport http ${called} ${list.url} && claude mcp login ${called}`, 'Copy the command') : kind === 'codex' ? line(`codex mcp add ${called} --url ${list.url}`, 'Copy the command') : line(list.url, 'Copy the address')}
                {kind === 'claude' && <p className="help">If an agent runs it for you, signing in may fail, because it needs a terminal that you can type in.</p>}</li>
              <li><strong>Choose what it can do</strong><p className="help">It opens a page here that asks you. Edit without publishing is a good start.{onlyHere && ' Nothing that it does here reaches the real website.'}</p></li>
              <li role="status">{come ? <><strong>{come.name} is in</strong><p className="help">Start a new session with it, and ask away.</p><button type="button" className="button after" onClick={() => go(`${HOME.path}/${come.id}`)}>See its page</button></> : <><strong>That’s it</strong><p className="help">It shows up here as soon as it’s in. Start a new session with it afterwards.</p></>}</li>
            </ol>
          )}
        </section>
        <section className="asks">
          <h2>Then ask for things like</h2>
          <ul>{IDEAS.map(([ask, about]) => <li key={ask}><div><q>{ask}</q><span className="help">{about}</span></div><Copy text={ask} label="Copy" /></li>)}</ul>
          <h2>Whatever you let it do, it can never</h2>
          <ul className="can">{never('publish').map((each) => <li key={each} data-never><Icon name="close" /> {each}</li>)}</ul>
          <details className="after"><summary>Everything it can do ({list.tools.length})</summary><ul className="tools">{list.tools.map(({ name, title, level, plugin }) => <li key={name}>{title}{plugin && <span>, from {plugin}</span>}{level === 'publish' && <span> (visitors see this)</span>}</li>)}</ul></details>
        </section>
      </div>
    </div>
  )
}

/** For what can't open a browser. It's shown once. */
function Token({ url, look }: { url: string; look: () => Promise<void> }) {
  const [making, setMaking] = useState<{ name: string; level: Level }>()
  const [made, setMade] = useState<{ name: string; token: string }>()
  const [failure, setFailure] = useState<ApiError>()
  const make = (event: FormEvent) => { event.preventDefault(); if (making) agents(making).then(({ token }) => { setMade({ name: making.name.trim(), token: token! }); setMaking(undefined); setFailure(undefined); void look() }, setFailure) }
  return (
    <ol className="big-steps">
      <li><strong>Make a token</strong>
        {made ? <div className="command" role="status"><p>This is the token for {made.name}. Copy it now, because Wiblet won’t show it again. Whoever has it can use it, so treat it like a password.</p><code>{made.token}</code><Copy text={made.token} label="Copy the token" /></div>
          : making ? (
            <form className="new after" onSubmit={make}>
              <div className="field"><label htmlFor="token-name">What is it for?</label><input id="token-name" value={making.name} autoFocus autoComplete="off" maxLength={60} onChange={({ target }) => setMaking({ ...making, name: target.value })} /></div>
              <LevelPicker value={making.level} change={(level) => setMaking({ ...making, level })} />
              {failure && <p className="trouble" role="alert">{failure.message}</p>}
              <div className="actions"><button type="submit" className="button main" disabled={!making.name.trim()}>Make the token</button><button type="button" className="button" onClick={() => setMaking(undefined)}>Cancel</button></div>
            </form>
          ) : <><p className="help">You choose what it can do. Wiblet shows it once.</p><button type="button" className="button main after" onClick={() => setMaking({ name: '', level: 'publish' })}>Make a token</button></>}</li>
      <li><strong>Send it with each request</strong><p className="help">As the header <code>Authorization: Bearer</code>, then the token. Over MCP, the address is <code>{url}</code>.</p></li>
      <li><strong>Ask for one thing at a time</strong><p className="help">Each one is a POST to <code>{new URL('/api/', url).href}</code> and its name, such as <code>list_pages</code>. <a href="/api" target="_blank" rel="noreferrer">Open the description</a> to see them all, as OpenAPI that other tools can read. The guide “Using the API” has examples.</p></li>
    </ol>
  )
}
