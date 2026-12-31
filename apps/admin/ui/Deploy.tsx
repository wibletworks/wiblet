// How the website's code gets to visitors: each new commit goes to the draft website, and someone puts it live.
import { useState, type FormEvent } from 'react'
import type { Build, Deploys } from '../src/deploys.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, Copy, exactly, Icon, Notice, useRepeating } from './parts.tsx'

/** What it's busy with, in the order it does them. */
const DOING = [['code', 'Get the code'], ['packages', 'Install its packages'], ['build', 'Build the website'], ['draft', 'Start the draft website']] as const
const STATES = { building: ['changed', 'Building'], failed: ['failed', 'Didn’t build'], ready: ['off', 'Built'] } as const
const words = (one: Build) => one.message || 'A new commit'
const by = (one: Build) => <span title={one.committedAt && exactly(one.committedAt)}>{[one.commit.slice(0, 7), one.author, one.committedAt && ago(one.committedAt)].filter(Boolean).join(', ')}</span>

export function Deploy({ owner, site }: { owner: boolean; site: Answer<'list_pages'> | undefined }) {
  const [now, setNow] = useState<Deploys>()
  const [failure, setFailure] = useState<ApiError>()
  const [busy, setBusy] = useState<string>()
  const [asking, setAsking] = useState<string>()
  useRepeating(() => { if (!busy) call('deploys', {}).then(setNow, setFailure) }, 3)
  const act = (what: string, work: Promise<Deploys>) => { setBusy(what); setFailure(undefined); work.then(setNow, setFailure).finally(() => { setBusy(undefined); setAsking(undefined) }) }
  if (!now) return <div className="screen reading" aria-busy={!failure}><h1>Deploy</h1>{failure ? <Notice tone="stop" title="This didn’t load"><p>{failure.message}</p></Notice> : <div className="waiting" />}</div>

  const { repository, test, live, builds } = now
  const find = (id: string | undefined) => builds.find((one) => one.id === id)
  const [tested, shown] = [find(test?.now), find(live.now)]
  const newest = builds[0]
  const putLive = (id: string) => act(id, call('put_live', { build: id }))
  const disconnect = () => act('disconnect', call('disconnect_repository', {}))
  if (!repository) return (
    <div className="screen reading">
      <h1>Deploy</h1>
      {failure && <Notice tone="stop" title="Not connected"><p>{failure.message}</p></Notice>}
      {!failure && now.trouble && <Notice tone="stop" title="Not connected"><p>{now.trouble}</p></Notice>}
      {now.asked ? <LetIn asked={now.asked} owner={owner} keyText={now.key} busy={!!busy} again={() => act('connect', call('connect_repository', { address: now.asked!.address, folder: now.asked!.folder, ...(now.asked!.branch && { branch: now.asked!.branch }) }))} cancel={disconnect} /> : <>
        <p>Connect the git repository that has the website’s code. Wiblet builds it, starts a draft website, and fills this admin with its pages, collections and starting words. Visitors see nothing until you say so.</p>
        {owner ? <Connect busy={!!busy} connect={(given) => act('connect', call('connect_repository', given))} /> : <p className="after">Only an owner can connect it.</p>}
      </>}
    </div>
  )
  // Until there has been one that worked, there's nothing else to see here.
  if (!tested && !shown) return (
    <div className="screen reading">
      <h1>Deploy</h1>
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
      </>}
    </div>
  )
  return (
    <div className="screen">
      <h1>Deploy</h1>
      {failure && <Notice tone="stop" title="That didn’t work"><p className="said-by">{failure.message}</p></Notice>}
      {now.trouble && <Notice title="The repository can’t be read"><p>{now.trouble}</p></Notice>}
      {live.faults && <Notice title={`${live.faults.length === 1 ? 'A page has' : 'Some pages have'} failed for visitors`}>{live.faults.slice(0, 3).map((one) => <p key={one.path}><code>{one.path}</code> {one.message}. {one.count > 1 && `${one.count} times, last `}{ago(one.at)}</p>)}</Notice>}

      <div className="places">
        <section aria-labelledby="on-test">
          <h2 id="on-test">Draft</h2>
          {test?.trouble ? <p>{test.trouble}</p> : tested ? <><strong>{words(tested)}</strong>{by(tested)}{!shown && site && <p className="help">It has {count(site.pages.length, 'page')}{site.collections.length > 0 && <> and {count(site.collections.length, 'collection')}</>}, and all of it is in this admin now.</p>}</> : <p>{newest?.state === 'building' ? 'The first build is on its way.' : 'Nothing has been built yet.'}</p>}
          {tested?.problems && <><p className="trouble">On the draft website, {tested.problems.map(({ path }) => path).join(', ')} {tested.problems.length === 1 ? 'fails' : 'fail'}. {tested.problems[0]!.message}</p><p>If it needs a key or another setting, give it a test value under <a href="/secrets">Secrets</a>.</p></>}
          <div className="actions">
            {tested && test && <a className="button" href={test.link} target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}
            {tested && tested.id !== live.now && <button type="button" className="button main" disabled={!!busy || !!tested.problems} onClick={() => putLive(tested.id)}>{busy === tested.id ? 'Putting it live…' : 'Put this live'}</button>}
          </div>
        </section>
        <section aria-labelledby="on-live">
          <h2 id="on-live">Live</h2>
          {shown ? <><strong>{words(shown)}</strong>{by(shown)}</> : <p>{live.trouble ?? 'Nothing is live yet. Put this code live, and then publish the pages.'}</p>}
          {shown && live.trouble && <p className="trouble">{live.trouble}</p>}
          <div className="actions">{shown && <a className="button" href={live.url} target="_blank" rel="noreferrer">Open the website <Icon name="external" /></a>}</div>
        </section>
      </div>

      <h2>Builds</h2>
      {builds.length === 0 ? <p>Wiblet is looking for the newest commit.</p> : (
        <ul className="builds">
          {builds.map((one) => {
            const [colour, said] = one.id === live.now ? ['live', 'Live'] : one.id === test?.now ? ['changed', 'On draft'] : STATES[one.state]
            return (
              <li key={one.id}>
                <div><strong>{words(one)}</strong>{by(one)}</div>
                <span className="state" data-state={colour}>{one.doing ? DOING.find(([name]) => name === one.doing)![1] : said}</span>
                <div className="actions">
                  {one.state === 'ready' && one.id !== live.now && one.id !== test?.now && (asking === one.id
                    ? <><button type="button" className="button main" autoFocus disabled={!!busy} onClick={() => putLive(one.id)}>{busy === one.id ? 'Putting it live…' : 'Put it live'}</button><button type="button" className="button" disabled={!!busy} onClick={() => setAsking(undefined)}>Cancel</button></>
                    : <button type="button" className="button" disabled={!!busy} aria-label={`Put “${words(one)}” live`} onClick={() => setAsking(one.id)}>Put this live</button>)}
                </div>
                {asking === one.id && <p className="help">Visitors get the website’s code as it is in this build. What’s published stays as it is.</p>}
                {one.log && <details open={one === newest}><summary>What it said</summary><pre tabIndex={0}>{one.log}</pre></details>}
              </li>
            )
          })}
        </ul>
      )}

      <h2>Repository</h2>
      <p><code>{repository.address}</code></p>
      <p>Wiblet builds the branch <strong>{repository.branch}</strong>{repository.folder && <>, in the folder <strong>{repository.folder}</strong></>}. It looks for a new commit every minute.</p>
      <div className="actions after">
        <button type="button" className="button" disabled={!!busy || newest?.state === 'building'} onClick={() => act('build', call('build_now', {}))}>Build the newest commit</button>
        {owner && (asking === 'disconnect'
          ? <><button type="button" className="button stop" autoFocus disabled={!!busy} onClick={disconnect}>Disconnect it</button><button type="button" className="button" onClick={() => setAsking(undefined)}>Cancel</button></>
          : <button type="button" className="button" onClick={() => setAsking('disconnect')}>Disconnect</button>)}
      </div>
      {asking === 'disconnect' && <p className="help after">The draft website goes off, and new commits aren’t built. The live website carries on as it is.</p>}
    </div>
  )
}

const count = (many: number, what: string) => `${many} ${what}${many === 1 ? '' : 's'}`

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
