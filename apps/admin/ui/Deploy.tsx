// How the website's code gets to visitors: each new commit goes to the draft website, and someone puts it live.
import { useState, type FormEvent } from 'react'
import type { Build, Deploys } from '../src/deploys.ts'
import { call, type ApiError } from './api.ts'
import { ago, Copy, exactly, Icon, Notice, useRepeating } from './parts.tsx'

const STATES = { building: ['changed', 'Building'], failed: ['failed', 'Didn’t build'], ready: ['off', 'Built'] } as const
const words = (one: Build) => one.message || 'A new commit'
const by = (one: Build) => <span title={one.committedAt && exactly(one.committedAt)}>{[one.commit.slice(0, 7), one.author, one.committedAt && ago(one.committedAt)].filter(Boolean).join(', ')}</span>

export function Deploy({ owner }: { owner: boolean }) {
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
  if (!repository) return (
    <div className="screen reading">
      <h1>Deploy</h1>
      <p>Connect the git repository that has the website’s code. Wiblet then builds each new commit and runs it on a draft website, with a copy of what’s live and every draft. You put it live when you’re happy with it.</p>
      {failure && <Notice tone="stop" title="Not connected"><p>{failure.message}</p></Notice>}
      {owner ? <Connect busy={!!busy} keyText={now.key} connect={(given) => act('connect', call('connect_repository', given))} /> : <p className="after">Only an owner can connect it.</p>}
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
          {test?.trouble ? <p>{test.trouble}</p> : tested ? <><strong>{words(tested)}</strong>{by(tested)}</> : <p>{newest?.state === 'building' ? 'The first build is on its way.' : 'Nothing has been built yet.'}</p>}
          {tested?.problems && <><p className="trouble">On the draft website, {tested.problems.map(({ path }) => path).join(', ')} {tested.problems.length === 1 ? 'fails' : 'fail'}. {tested.problems[0]!.message}</p><p>If it needs a key or another setting, give it a test value under <a href="/secrets">Secrets</a>.</p></>}
          <div className="actions">
            {tested && test && <a className="button" href={test.link} target="_blank" rel="noreferrer">Open the draft website <Icon name="external" /></a>}
            {tested && tested.id !== live.now && <button type="button" className="button main" disabled={!!busy || !!tested.problems} onClick={() => putLive(tested.id)}>{busy === tested.id ? 'Putting it live…' : 'Put this live'}</button>}
          </div>
        </section>
        <section aria-labelledby="on-live">
          <h2 id="on-live">Live</h2>
          {shown ? <><strong>{words(shown)}</strong>{by(shown)}</> : <p>{live.trouble ?? 'No code is live yet. Put a build live, and then publish the pages.'}</p>}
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
                <span className="state" data-state={colour}>{said}</span>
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
          ? <><button type="button" className="button stop" autoFocus disabled={!!busy} onClick={() => act('disconnect', call('disconnect_repository', {}))}>Disconnect it</button><button type="button" className="button" onClick={() => setAsking(undefined)}>Cancel</button></>
          : <button type="button" className="button" onClick={() => setAsking('disconnect')}>Disconnect</button>)}
      </div>
      {asking === 'disconnect' && <p className="help after">The draft website goes off, and new commits aren’t built. The live website carries on as it is.</p>}
    </div>
  )
}

function Connect({ busy, keyText, connect }: { busy: boolean; keyText: string | undefined; connect: (given: { address: string; branch?: string; folder?: string }) => void }) {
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
    <h2>If the repository is private</h2>
    {keyText
      ? <><p>Give it this key first, so Wiblet can read it. On GitHub, that’s <strong>Settings</strong>, <strong>Deploy keys</strong>, <strong>Add deploy key</strong> in the repository. Leave <strong>Allow write access</strong> off.</p><div className="command"><code>{keyText}</code><Copy text={keyText} label="Copy the key" /></div></>
      : <p>This server has no SSH, which Wiblet needs to read a private repository. Wiblet’s own image has it.</p>}
    <h2>Before you connect it</h2>
    <p>Building the website runs the repository’s code on this server. Only connect one whose authors you trust.</p>
  </>
}
