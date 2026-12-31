// The repository that the website's code comes from: connecting it, the first build, and letting go of it.
import { useState, type FormEvent } from 'react'
import type { Build, Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { DOING } from './Commits.tsx'
import { Copy, count, Icon, Notice, OutOfDate, useLook } from './parts.tsx'

export function Repository({ owner, site }: { owner: boolean; site: Answer<'list_pages'> | undefined }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const [asking, setAsking] = useState(false)
  const { off } = useLook(() => call('deploys', {}), setNow, 3, !!busy)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => { setBusy(undefined); setAsking(false) }) }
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
      </> : <>
        <p>Wiblet is setting up <code>{repository.address}</code>. You can leave this page. Your pages show up in the menu when it’s done.</p>
        <Steps doing={newest?.doing} started={!!newest} />
        {owner && !newest && <div className="actions after"><button type="button" className="button" disabled={!!busy} onClick={disconnect}>Use another repository</button></div>}
      </>}
    </div>
  )
  return (
    <div className="screen reading">
      <h1>Repository</h1>
      <OutOfDate off={off} />
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble} New commits don’t show up until it can. The website isn’t affected.</p></Notice>}
      {here && !isLive && <div className="ready">
        <p><strong>The website is ready to look at.</strong> {site && <>It has {count(site.pages.length, 'page')}{site.collections.length > 0 && <> and {count(site.collections.length, 'collection')}</>}, and all of it is in this admin now.</>} Visitors see nothing yet.</p>
        <div className="actions"><a className="button main" href="/publish">Put the website live</a>{test && <a className="button" href={test.link} target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}</div>
      </div>}
      <ul className="settings">
        <li><div><strong><code>{repository.address}</code></strong><span>Wiblet looks for new commits every minute. A push changes nothing in here by itself</span></div><a className="button" href="/publish/commits">See the commits</a></li>
        <li><div><strong>Branch</strong><span>The one whose commits are listed</span></div><code>{repository.branch}</code></li>
        <li><div><strong>Folder</strong><span>Where the website is in the repository</span></div>{repository.folder ? <code>{repository.folder}</code> : <span>At the top</span>}</li>
        {live.url && <li><div><strong>Live</strong><span>What visitors open</span></div><code>{live.url.replace('https://', '')}</code></li>}
        {test && <li><div><strong>Draft</strong><span>Exactly what’s in this admin. Only for people who are signed in here</span></div><code>{test.url.replace('https://', '')}</code></li>}
        <li><div><strong>Build the newest commit again</strong><span>For when something outside the website’s folder changed, or a build failed for a reason that’s gone</span></div><button type="button" className="button" disabled={!!busy || building} onClick={() => act('build', call('build_now', {}))}>{building ? 'Building…' : 'Build it again'}</button></li>
        {owner && <li><div><strong>Disconnect</strong><span>The draft website goes off, and new commits don’t show up here. The live website carries on as it is</span></div><div className="actions">{asking
          ? <><button type="button" className="button stop" autoFocus disabled={!!busy} onClick={disconnect}>Disconnect it</button><button type="button" className="button" onClick={() => setAsking(false)}>Cancel</button></>
          : <button type="button" className="button" onClick={() => setAsking(true)}>Disconnect</button>}</div></li>}
      </ul>
    </div>
  )
}

function Steps({ doing, started }: { doing: Build['doing']; started: boolean }) {
  const at = DOING.findIndex(([name]) => name === doing)
  return (
    <ol className="steps" aria-live="polite">
      <li data-state={started ? 'done' : 'now'}>Find the newest commit</li>
      {DOING.map(([name, words], index) => <li key={name} data-state={!started || index > at ? undefined : index < at ? 'done' : 'now'}>{words}</li>)}
    </ol>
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
