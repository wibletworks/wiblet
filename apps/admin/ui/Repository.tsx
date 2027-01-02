// The repository that the website's code comes from: connecting it, the first build, and letting go of it.
import { useState, type FormEvent, type ReactNode } from 'react'
import type { Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { commitPath, forAgent, saysPaused, Sha, Steps, words } from './Commits.tsx'
import { ago, Art, Copy, count, exactly, Fact, Icon, Notice, Opens, OutOfDate, useLook } from './parts.tsx'
import { Picture } from './Picture.tsx'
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
    <Connecting beside={now.asked ? owner && keysAt(now.asked.address) && <OnGitHub keyText={now.key} /> : <Waits>Your website shows up here while it builds.</Waits>}>
      <h1>{now.asked ? 'Let Wiblet into the repository' : 'Connect the website’s repository'}</h1>
      {(failure || now.trouble) && <Notice tone="stop" title="Not connected"><p>{failure?.message ?? now.trouble}</p></Notice>}
      {now.asked ? <LetIn asked={now.asked} owner={owner} keyText={now.key} busy={!!busy} again={() => act('connect', call('connect_repository', { address: now.asked!.address, folder: now.asked!.folder, ...(now.asked!.branch && { branch: now.asked!.branch }) }))} cancel={disconnect} /> : <>
        <p>Wiblet builds it, starts a draft website, and fills this admin with its pages, collections and starting words by itself. Visitors see nothing until you publish.</p>
        {owner ? <Connect busy={!!busy} connect={(given) => act('connect', call('connect_repository', given))} /> : <p>Only an owner can connect it.</p>}
      </>}
    </Connecting>
  )
  const { address, branch, folder } = repository
  const again = (given: { address?: string; branch?: string; folder?: string }) => act('connect', call('connect_repository', { address, branch, folder, ...given }))
  const code = [
    { id: 'branch', cells: ['Branch', <span className="path">{branch}</span>], inside: <Change key={branch} id="branch" label="Branch" help="Wiblet looks here every minute for new commits. Changing it brings in that branch’s newest one." value={branch} may={owner} busy={!!busy || building} save={(value) => again({ branch: value })} /> },
    { id: 'folder', cells: ['Folder', folder ? <span className="path">{folder}</span> : 'At the top of the repository'], inside: <Change key={folder} id="folder" label="Folder" help="Only if the website isn’t at the top of the repository. Wiblet sets the draft website up again with it, so the pages are away until that build is done. Visitors notice nothing." value={folder} may={owner} busy={!!busy || building} empty save={(value) => again({ folder: value })} /> },
  ]
  // Until there has been a build that worked, there's nothing else to see here.
  if (!here && !isLive) return (
    <Connecting beside={<Waits still={newest?.state === 'failed'}>{newest?.state === 'failed' ? 'Your website shows up here once it builds.' : building ? 'Building it. The first time takes the longest.' : 'Reading the code…'}</Waits>}>
      <h1>{newest?.state === 'failed' ? 'The website didn’t build' : 'Setting up the website'}</h1>
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble}</p></Notice>}
      {test?.trouble && <Notice tone="stop" title="The draft website isn’t running"><p>{test.trouble}</p></Notice>}
      {live.trouble && <Notice title="This can’t go live there"><p>{live.trouble}</p></Notice>}
      {newest?.state === 'failed' ? <>
        <p>{!live.now && !live.trouble ? 'Nothing is live, so no visitor saw this.' : 'The live website is as it was.'} Push a fix to <span className="path">{repository.branch}</span>, and Wiblet tries again by itself within a minute.</p>
        <div><p className="help">What it said</p><pre className="log" tabIndex={0}>{newest.log}</pre></div>
        <div className="actions">{newest.log && <Copy text={forAgent(newest)} label="Copy it for an agent" />}<button type="button" className="button" disabled={!!busy} onClick={() => act('build', call('build_now', {}))}>Try again now</button>{owner && <button type="button" className="button calm" disabled={!!busy} onClick={disconnect}>Use another repository</button>}</div>
        {owner && <div><h2>Or look somewhere else in it</h2><Opens head={['What', 'Now']} wide="minmax(110px, 170px) minmax(0, 1fr)" cells={({ cells }) => cells} inside={({ inside }) => inside} rows={code} /></div>}
      </> : <>
        <p>Wiblet is setting up <span className="path">{repository.address}</span>. You can leave this page. Your pages show up in the menu when it’s done.</p>
        <Steps doing={newest?.doing} started={!!newest} />
        {owner && !newest && <div className="actions"><button type="button" className="button" disabled={!!busy} onClick={disconnect}>Use another repository</button></div>}
      </>}
    </Connecting>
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
        {here && !isLive && <div className="is-ready">
          <div><h2 className="large">The draft website is ready</h2><p>Everything in the code is in this admin now. Look at the draft, then put it live when you’re happy. Visitors see nothing yet.</p>
            {site && <ul className="does">{[count(site.pages.length, 'page'), ...site.collections.map((one) => `${one.title}, with ${one.entries === 1 ? `1 ${one.item}` : one.entries}`)].slice(0, 8).map((one) => <li key={one}><Icon name="check" /> <span>{one}</span></li>)}</ul>}
            <div className="actions"><a className="button main" href="/publish">Review and publish</a>{test && <a className="button" href="/open-draft" target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</div></div>
          {site?.pages[0] && test && <div><Picture page={(site.pages.find((one) => one.path === '/') ?? site.pages[0]).id} stamp={here.id} url={site.website.url} to="/open-draft" out label="Open the draft website" tall={260} above={<p className="help">Draft, as it is now</p>} /></div>}
        </div>}
        <p className="which"><Icon name="deploy" />{github ? <a className="path" href={`https://github.com/${github}`} target="_blank" rel="noreferrer">{github}</a> : <span className="path">{address}</span>}<span className="when">on <span className="path">{branch}</span>{folder && <>, in <span className="path">{folder}</span></>}</span><span className="state at-end" data-state={now.trouble ? 'failed' : 'live'}>{now.trouble ? 'Can’t be read' : 'Checked every minute'}</span></p>
        <Stages now={now} act={act} busy={!!busy || building} waits={site?.waiting ?? 0} />
        {now.itself && <NewCommits itself={now.itself} branch={branch} owner={owner} busy={!!busy} choose={(next) => act('itself', call('change_code_updates', next))} />}
        <h2>Where the code comes from</h2>
        <Opens head={['What', 'Now']} wide="minmax(110px, 170px) minmax(0, 1fr)" cells={({ cells }) => cells} inside={({ inside }) => inside} rows={[
          { id: 'address', cells: ['Repository', <span className="path">{address}</span>], inside: <Change key={address} id="address" label="Address" help="For when the repository moved, or to use another one. Wiblet reads it before anything changes, so a private one needs the key below first. Then it sets the draft website up again. What people wrote stays, under the pages and fields that both have. Visitors notice nothing." value={address} may={owner} busy={!!busy || building} save={(value) => again({ address: value })} /> },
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
          {test && <Fact name="Draft"><a className="path" href="/open-draft" target="_blank" rel="noreferrer">{test.url.replace(/^https?:\/\//, '')}</a><br /><span className="when">Only people who are signed in here, and <a href="/settings/people">guests</a></span></Fact>}
        </dl>
        {owner && <Remove title="Disconnect" about="The draft website goes off, and new commits don’t show up here. The live website carries on as it is." sure="Disconnect it" busy={!!busy} run={disconnect} />}
      </div>
    </div>
  )
}

/** What a push does with nobody asking. Both are off until an owner says so. */
function NewCommits({ itself, branch, owner, busy, choose }: { itself: NonNullable<Deploys['itself']>; branch: string; owner: boolean; busy: boolean; choose: (next: { bring_in?: boolean; publish?: boolean }) => void }) {
  const { bringIn, publish, paused } = itself
  return <>
    <h2>When someone pushes to {branch}</h2>
    {paused && <Notice title="This is paused"><p>{saysPaused(paused)}{!owner && ' Only an owner can turn it on again.'}</p>{owner && <button type="button" className="button" disabled={busy} onClick={() => choose({ bring_in: bringIn, publish })}>Turn it on again</button>}</Notice>}
    <div className="field toggle pushed">
      <input id="bring-in" type="checkbox" checked={bringIn} disabled={!owner || busy} aria-describedby="bring-in-help" onChange={({ target }) => choose({ bring_in: target.checked })} />
      <label htmlFor="bring-in">Bring the new commit in by itself</label>
      <p className="help" id="bring-in-help">Wiblet looks every minute. This admin and the draft website go along with it. Visitors see nothing yet.</p>
    </div>
    <div className="field toggle pushed">
      <input id="publish-too" type="checkbox" checked={publish} disabled={!owner || busy || !bringIn} aria-describedby="publish-too-help" onChange={({ target }) => choose({ publish: target.checked })} />
      <label htmlFor="publish-too">Put its code live too</label>
      <p className="help" id="publish-too-help">Only the code. Changes that nobody has published stay drafts, and words that people wrote here stay. If visitors would lose a page or see something empty, it waits on <a href="/publish">Publish</a> and says why.</p>
    </div>
    {!owner && !paused && <p className="help">Only an owner can change this.</p>}
  </>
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
  if (!owner) return <p>Wiblet is waiting to be let into <span className="path">{asked.address}</span>. An owner can do that.</p>
  return <>
    <p>Wiblet can’t read <span className="path">{asked.address}</span> yet. If the address is right, the repository is private and needs Wiblet’s key. The key only reads this one repository.</p>
    <ol className="big-steps">
      <li><strong>Copy the key</strong>{keyText && <div className="command"><code>{keyText}</code><Copy text={keyText} label="Copy the key" /></div>}</li>
      <li><strong>Paste it {keys ? 'on GitHub' : 'where the repository is'}</strong><p className="help">{keys ? 'Any title will do.' : <>As a deploy key. On GitHub, that’s under <strong>Settings</strong>, <strong>Deploy keys</strong>.</>} Leave <strong>Allow write access</strong> off.</p>{keys && <a className="button after" href={keys} target="_blank" rel="noreferrer">Open a new deploy key <Icon name="external" /></a>}</li>
      <li><strong>Come back here</strong><p className="help" role="status">{asked.late ? 'Wiblet stopped checking after an hour. Check again once the key is there.' : 'Wiblet checks every few seconds, and carries on by itself.'}</p></li>
    </ol>
    <div className="actions">
      {asked.late && <button type="button" className="button main" disabled={busy} onClick={again}>Check again</button>}
      <button type="button" className="button" disabled={busy} onClick={cancel}>Use another address</button>
    </div>
  </>
}
/** What they'll see there, so they know that they're in the right place. */
const OnGitHub = ({ keyText = '' }: { keyText: string | undefined }) => <><p className="help">What it looks like on GitHub</p><div className="on-github" aria-hidden="true"><strong>Deploy keys / Add new</strong><p>Title</p><span>Wiblet</span><p>Key</p><span className="path">{keyText.slice(0, 90)}…</span><p className="off"><i /> Allow write access</p></div></>

/** One thing at a time on the left, and the website on the right as soon as there is one. */
const Connecting = ({ children, beside }: { children: ReactNode; beside: ReactNode }) => <div className="connecting"><div>{children}</div>{beside && <div>{beside}</div>}</div>
const Waits = ({ children, still }: { children: ReactNode; still?: boolean }) => <div className="waits">{!still && <Art name="compositor" />}<p className="help">{children}</p></div>

function Connect({ busy, connect }: { busy: boolean; connect: (given: { address: string; branch?: string; folder?: string }) => void }) {
  const [address, setAddress] = useState('')
  const [branch, setBranch] = useState('')
  const [folder, setFolder] = useState('')
  const send = (event: FormEvent) => { event.preventDefault(); connect({ address, ...(branch.trim() && { branch }), ...(folder.trim() && { folder }) }) }
  return <>
    <form className="account" onSubmit={send}>
      <div className="field"><label htmlFor="repository">Repository</label><p className="help" id="repository-help">The address you clone it with, such as https://github.com/you/website.</p><input id="repository" value={address} required autoComplete="off" spellCheck={false} aria-describedby="repository-help" onChange={({ target }) => setAddress(target.value)} /></div>
      <details><summary>It isn’t on the main branch, or at the top of the repository</summary>
      <div className="field"><label htmlFor="branch">Branch</label><p className="help" id="branch-help">Its main branch, unless you say.</p><input id="branch" value={branch} autoComplete="off" spellCheck={false} aria-describedby="branch-help" onChange={({ target }) => setBranch(target.value)} /></div>
      <div className="field"><label htmlFor="folder">Folder</label><p className="help" id="folder-help">Only if the website isn’t at the top of the repository.</p><input id="folder" value={folder} autoComplete="off" spellCheck={false} aria-describedby="folder-help" onChange={({ target }) => setFolder(target.value)} /></div>
      </details>
      <div className="actions"><button type="submit" className="button main" disabled={busy || !address.trim()}>{busy ? 'Connecting…' : 'Connect'}</button></div>
    </form>
    <p className="help">Building it runs the repository’s code on this server, so only connect one whose authors you trust.</p>
  </>
}
