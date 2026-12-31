// The repository that the website's code comes from: connecting it, the first build, and letting go of it.
import { useState, type FormEvent, type ReactNode } from 'react'
import type { Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { commitPath, Sha, Steps, words } from './Commits.tsx'
import { ago, Copy, count, exactly, Fact, Icon, Notice, Opens, OutOfDate, useLook } from './parts.tsx'
import { Remove } from './Settings.tsx'

export function Repository({ owner, site }: { owner: boolean; site: Answer<'list_pages'> | undefined }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const { off } = useLook(() => call('deploys', {}), setNow, 3, !!busy)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => setBusy(undefined)) }
  if (!now) return <div className="screen reading" aria-busy={!off}><h1>Repository</h1>{off ? <Notice tone="stop" title="This didn’t load"><p>{off.message}</p></Notice> : <div className="waiting" />}</div>

  const { repository, test, live, builds } = now
  const newest = builds[0]
  const here = builds.find((one) => one.id === test?.now)
  const isLive = builds.some((one) => one.id === live.now)
  const building = newest?.state === 'building'
  const disconnect = () => act('disconnect', call('disconnect_repository', {}))
  if (!repository) return (
    <div className="screen reading">
      <h1>{now.asked ? 'Repository' : 'Connect the website’s repository'}</h1>
      {(failure || now.trouble) && <Notice tone="stop" title="Not connected"><p>{failure?.message ?? now.trouble}</p></Notice>}
      {now.asked ? <LetIn asked={now.asked} owner={owner} keyText={now.key} busy={!!busy} again={() => act('connect', call('connect_repository', { address: now.asked!.address, folder: now.asked!.folder, ...(now.asked!.branch && { branch: now.asked!.branch }) }))} cancel={disconnect} /> : <>
        <p>Wiblet builds it, starts a draft website, and fills this admin with its pages, collections and starting words by itself. Visitors see nothing until you publish.</p>
        {owner ? <Connect busy={!!busy} connect={(given) => act('connect', call('connect_repository', given))} /> : <p className="after">Only an owner can connect it.</p>}
      </>}
    </div>
  )
  const { address, branch, folder } = repository
  const again = (given: { branch?: string; folder?: string }) => act('connect', call('connect_repository', { address, branch, folder, ...given }))
  const code = [
    { id: 'branch', cells: ['Branch', <span className="path">{branch}</span>], inside: <Change key={branch} id="branch" label="Branch" help="Wiblet looks here every minute for new commits. Changing it brings in that branch’s newest one." value={branch} may={owner} busy={!!busy || building} save={(value) => again({ branch: value })} /> },
    { id: 'folder', cells: ['Folder', folder ? <span className="path">{folder}</span> : 'At the top of the repository'], inside: <Change key={folder} id="folder" label="Folder" help="Only if the website isn’t at the top of the repository. Wiblet sets the draft website up again with it, so the pages are away until that build is done. Visitors notice nothing." value={folder} may={owner} busy={!!busy || building} empty save={(value) => again({ folder: value })} /> },
  ]
  // Until there has been a build that worked, there's nothing else to see here.
  if (!here && !isLive) return (
    <div className="screen reading">
      <h1>Setting up the website</h1>
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble}</p></Notice>}
      {test?.trouble && <Notice tone="stop" title="The draft website isn’t running"><p>{test.trouble}</p></Notice>}
      {live.trouble && <Notice title="This can’t go live there"><p>{live.trouble}</p></Notice>}
      {newest?.state === 'failed' ? <>
        <Notice tone="stop" title="The website didn’t build"><p>Push a fix to <strong>{repository.branch}</strong>, and Wiblet tries again by itself within a minute. What it said is below.</p></Notice>
        <pre className="log" tabIndex={0}>{newest.log}</pre>
        <div className="actions after"><button type="button" className="button" disabled={!!busy} onClick={() => act('build', call('build_now', {}))}>Try again now</button>{owner && <button type="button" className="button" disabled={!!busy} onClick={disconnect}>Use another repository</button>}</div>
        {owner && <><h2>Or look somewhere else in it</h2><Opens head={['What', 'Now']} wide="minmax(110px, 170px) minmax(0, 1fr)" cells={({ cells }) => cells} inside={({ inside }) => inside} rows={code} /></>}
      </> : <>
        <p>Wiblet is setting up <code>{repository.address}</code>. You can leave this page. Your pages show up in the menu when it’s done.</p>
        <Steps doing={newest?.doing} started={!!newest} />
        {owner && !newest && <div className="actions after"><button type="button" className="button" disabled={!!busy} onClick={disconnect}>Use another repository</button></div>}
      </>}
    </div>
  )
  const [, github] = /^(?:https:\/\/|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(address) ?? []
  const done = builds.filter((one) => one.state !== 'building' && one.commit).slice(0, 5)
  return (
    <div className="list-screen">
      <header><h1>Repository</h1><div className="actions"><a className="button" href="/publish/commits">See every commit</a></div></header>
      <div className="inside-tab">
        <OutOfDate off={off} />
        {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
        {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble} New commits don’t show up until it can. The website isn’t affected.</p></Notice>}
        {test?.trouble && <Notice tone="stop" title="The draft website isn’t running"><p>{test.trouble}</p></Notice>}
        {live.trouble && <Notice title="This can’t go live there"><p>{live.trouble}</p></Notice>}
        {here && !isLive && <div className="ready">
          <p><strong>The website is ready to look at.</strong> {site && <>It has {count(site.pages.length, 'page')}{site.collections.length > 0 && <> and {count(site.collections.length, 'collection')}</>}, and all of it is in this admin now.</>} Visitors see nothing yet.</p>
          <div className="actions"><a className="button main" href="/publish">Put the website live</a>{test && <a className="button" href="/open-draft" target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</div>
        </div>}
        <p className="which"><Icon name="deploy" />{github ? <a className="path" href={`https://github.com/${github}`} target="_blank" rel="noreferrer">{github}</a> : <span className="path">{address}</span>}<span className="when">on <span className="path">{branch}</span>{folder && <>, in <span className="path">{folder}</span></>}</span><span className="state at-end" data-state={now.trouble ? 'failed' : 'live'}>{now.trouble ? 'Can’t be read' : 'Checked every minute'}</span></p>
        <Stages now={now} act={act} busy={!!busy || building} waits={site?.waiting ?? 0} />
        <h2>Where the code comes from</h2>
        <Opens head={['What', 'Now']} wide="minmax(110px, 170px) minmax(0, 1fr)" cells={({ cells }) => cells} inside={({ inside }) => inside} rows={[
          { id: 'address', cells: ['Repository', <span className="path">{address}</span>], inside: <><p>To use another one, disconnect this one first. What people wrote stays here, under the pages and fields that both have.</p></> },
          ...code,
          ...(owner && now.key ? [{ id: 'key', cells: ['Key', 'It can only read'], inside: <><p>A private repository needs it. On GitHub, it’s under <strong>Settings</strong>, <strong>Deploy keys</strong>. If it’s gone from there, add it again.</p><div className="command"><code>{now.key}</code><Copy text={now.key} label="Copy the key" /></div></> }] : []),
        ]} />
        {done.length > 0 && <><h2>Last builds</h2>
          <div className="plugin"><div className="wide"><table><thead><tr><th scope="col">Commit</th><th scope="col">How it went</th><th scope="col">Took</th><th scope="col">When</th></tr></thead><tbody>{done.map((one) => (
            <tr key={one.id}><td><a href={commitPath(one)}>{words(one)}</a></td><td><span className="state" data-state={one.state === 'failed' || one.problems ? 'failed' : 'live'}>{one.state === 'failed' ? 'Didn’t build' : one.problems ? `${count(one.problems.length, 'page')} ${one.problems.length === 1 ? 'fails' : 'fail'}` : 'Every page drew'}</span></td><td>{one.took === undefined ? '' : one.took < 90 ? `${one.took} sec` : `${Math.round(one.took / 60)} min`}</td><td><span className="when" title={exactly(one.startedAt)}>{ago(one.startedAt)}</span></td></tr>
          ))}</tbody></table></div></div>
          <p><button type="button" className="button" disabled={!!busy || building} onClick={() => act('build', call('build_now', {}))}>{building ? 'Building…' : 'Build the newest one again'}</button> <span className="help">For when a build failed for a reason that’s gone.</span></p></>}
        <h2>Addresses</h2>
        <dl className="facts narrow">
          {live.url && <Fact name="Live"><a className="path" href={live.url} target="_blank" rel="noreferrer">{live.url.replace(/^https?:\/\//, '')}</a><br /><span className="when">Everyone can open it</span></Fact>}
          {test && <Fact name="Draft"><a className="path" href="/open-draft" target="_blank" rel="noreferrer">{test.url.replace(/^https?:\/\//, '')}</a><br /><span className="when">Only people who are signed in here</span></Fact>}
        </dl>
        {owner && <Remove title="Disconnect" about="The draft website goes off, and new commits don’t show up here. The live website carries on as it is." sure="Disconnect it" busy={!!busy} run={disconnect} />}
      </div>
    </div>
  )
}

/** Something that's typed here and saved with a button of its own. */
function Change({ id, label, help, value, may, busy, empty = false, save }: { id: string; label: string; help: string; value: string; may: boolean; busy: boolean; empty?: boolean; save: (value: string) => void }) {
  const [typed, setTyped] = useState(value)
  if (!may) return <p>{help} Only an owner can change it.</p>
  return <form className="field" onSubmit={(event) => { event.preventDefault(); save(typed.trim()) }}><label htmlFor={`its-${id}`}>{label}</label><p className="help" id={`its-${id}-help`}>{help}</p><input id={`its-${id}`} value={typed} autoComplete="off" spellCheck={false} aria-describedby={`its-${id}-help`} onChange={({ target }) => setTyped(target.value)} /><div className="actions"><button type="submit" className="button" disabled={busy || typed.trim() === value || !empty && !typed.trim()}>{busy ? 'Trying it…' : 'Save'}</button></div></form>
}

/** The code's way to visitors: git, Wiblet, live. Each says which commit it has, and what the next step is. */
function Stages({ now, act, busy, waits }: { now: Deploys; act: (what: string, work: Promise<Deploys>) => void; busy: boolean; waits: number }) {
  const find = (id: string | undefined) => now.builds.find((one) => one.id === id)
  const [git, here, live] = [now.commits.find((one) => !one.elsewhere), find(now.test?.now), find(now.live.now)]
  const part = (name: string, what: string, one: { commit: string; message: string; committedAt: string } | undefined, state: ReactNode, does?: ReactNode) => <div><strong>{name}</strong><span className="help">{what}</span>{one?.commit ? <><a href={commitPath(one)}>{words(one as Parameters<typeof words>[0])}</a><span className="when"><Sha of={one.commit} />, {ago(one.committedAt)}</span></> : <span className="when">Nothing yet</span>}{state}{does}</div>
  const state = (colour: string, said: string) => <span className="state" data-state={colour}>{said}</span>
  return (
    <div className="stages">
      {part('In git', `The newest on ${now.repository!.branch}`, git, now.newCommits ? state('not_published', `${now.newCommits} new, not brought in`) : git && state('live', 'Same as Wiblet'), !!now.newCommits && git && <button type="button" className="button" disabled={busy || !!now.bringingIn} onClick={() => act(git.commit, call('bring_in_commit', { commit: git.commit }))}>{busy || now.bringingIn ? 'Bringing it in…' : now.newCommits > 1 ? `Bring in all ${now.newCommits}` : 'Bring it in'}</button>)}
      <Icon name="next" />
      {part('In Wiblet', 'The admin and draft have this', here, waits ? state('changed', `${waits} waiting to go live`) : here && state('live', 'Same as live'), waits > 0 && <a className="button" href="/publish">Review and publish</a>)}
      <Icon name="next" />
      {part('Live', 'Visitors get this', live, now.live.trouble ? state('failed', 'Needs a look') : live && state('live', 'Running'))}
    </div>
  )
}

/** Where GitHub takes a key for one repository. */
const keysAt = (address: string) => { const [, path] = /^(?:https:\/\/|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(address) ?? []; return path && `https://github.com/${path}/settings/keys/new` }

/** Wiblet can't read the repository yet. Most often that's because it's private. */
function LetIn({ asked, owner, keyText, busy, again, cancel }: { asked: NonNullable<Deploys['asked']>; owner: boolean; keyText: string | undefined; busy: boolean; again: () => void; cancel: () => void }) {
  const keys = keysAt(asked.address)
  if (!owner) return <p>Wiblet is waiting to be let into <code>{asked.address}</code>. An owner can do that.</p>
  return <>
    <h2 className="first">Let Wiblet into the repository</h2>
    <p>Wiblet can’t read <code>{asked.address}</code> yet. If the address is right, the repository is private and needs Wiblet’s key. The key only reads this one repository.</p>
    <ol className="numbered">
      <li><p>Copy the key.</p>{keyText && <div className="command"><code>{keyText}</code><Copy text={keyText} label="Copy the key" /></div>}</li>
      <li><p>{keys ? <>Paste it into <a href={keys} target="_blank" rel="noreferrer">a new deploy key on GitHub <Icon name="external" /></a>.</> : <>Add it to the repository as a deploy key. On GitHub, that’s under <strong>Settings</strong>, <strong>Deploy keys</strong>.</>} Any title will do. Leave <strong>Allow write access</strong> off.</p></li>
      <li>{asked.late ? <p>Wiblet stopped checking after an hour. Press <strong>Check again</strong> once the key is there.</p> : <p role="status">Come back here. Wiblet checks every few seconds, and carries on by itself.</p>}</li>
    </ol>
    <div className="actions after">
      {asked.late && <button type="button" className="button main" disabled={busy} onClick={again}>Check again</button>}
      <button type="button" className="button" disabled={busy} onClick={cancel}>Use another address</button>
    </div>
  </>
}

function Connect({ busy, connect }: { busy: boolean; connect: (given: { address: string; branch?: string; folder?: string }) => void }) {
  const [address, setAddress] = useState('')
  const [branch, setBranch] = useState('')
  const [folder, setFolder] = useState('')
  const send = (event: FormEvent) => { event.preventDefault(); connect({ address, ...(branch.trim() && { branch }), ...(folder.trim() && { folder }) }) }
  return <>
    <form className="account" onSubmit={send}>
      <div className="field"><label htmlFor="repository">Repository</label><p className="help" id="repository-help">The address you clone it with, such as https://github.com/you/website.</p><input id="repository" value={address} required autoComplete="off" spellCheck={false} aria-describedby="repository-help" onChange={({ target }) => setAddress(target.value)} /></div>
      <div className="field"><label htmlFor="branch">Branch <span className="optional">(optional)</span></label><p className="help" id="branch-help">Its main branch, unless you say.</p><input id="branch" value={branch} autoComplete="off" spellCheck={false} aria-describedby="branch-help" onChange={({ target }) => setBranch(target.value)} /></div>
      <div className="field"><label htmlFor="folder">Folder <span className="optional">(optional)</span></label><p className="help" id="folder-help">Only if the website isn’t at the top of the repository.</p><input id="folder" value={folder} autoComplete="off" spellCheck={false} aria-describedby="folder-help" onChange={({ target }) => setFolder(target.value)} /></div>
      <div className="actions"><button type="submit" className="button main" disabled={busy || !address.trim()}>{busy ? 'Connecting…' : 'Connect'}</button></div>
    </form>
    <h2>Before you connect it</h2>
    <p>Building the website runs the repository’s code on this server. Only connect one whose authors you trust.</p>
  </>
}
