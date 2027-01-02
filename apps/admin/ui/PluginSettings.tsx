// What a plugin needs set, as rows on its own page. A key goes in here once, and never comes back. Anything else shows what it says.
import { useState, type FormEvent } from 'react'
import type { SecretRow } from '../src/operations.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Icon, Notice, useLook } from './parts.tsx'
import { cannotSet, type Where } from './Secrets.tsx'

type List = Answer<'list_plugin_settings'>
/** What a plugin still waits for, for its state beside its name. */
export const needsWord = (missing: number) => (missing === 1 ? 'Needs a key' : `Needs ${missing} keys`)

/** The plugin's settings, kept up to date, for its page and for what's said beside them. */
export function usePluginSettings(plugin: string, none: boolean) {
  const [list, setList] = useState<List>()
  const { off } = useLook(() => (none ? Promise.resolve(undefined) : call('list_plugin_settings', { plugin })), (now) => { if (now) setList(now) }, 10)
  return { list, setList, off, settings: list?.plugins[0]?.settings }
}

export function PluginSettings({ plugin, title, known: { list, setList, off, settings }, owner, onServer, first, on = 'live' }: { plugin: string; title: string; known: ReturnType<typeof usePluginSettings>; owner: boolean; onServer: boolean; /** The one that someone came here to set. */ first?: string | undefined; /** And for which website. */ on?: 'live' | 'draft' }) {
  const [done, setDone] = useState<{ said: string; problems: { path: string; message: string }[] }>()
  if (!settings) return off ? <Notice tone="stop" title="The website isn’t answering"><p>{off.message} Nothing you set before is lost.</p></Notice> : <div aria-busy="true"><div className="waiting" /></div>
  const cannot = cannotSet(list!, onServer)
  const here = !!list!.folder
  const row = (one: SecretRow, where: Where) => (
    <Setting key={`${one.name} ${where} ${one.says?.[where] ?? ''} ${one[where]?.at ?? ''}`} plugin={plugin} own={list!.plugins[0]!.title} title={title} one={one} where={where} here={here} focus={first === one.name && where === (on === 'draft' && list!.hasTest ? 'test' : 'live')}
      may={(owner || !!one.plain) && one[where]?.from !== 'server' && (where === 'test' || !cannot)} done={(now, said) => { setList(now); setDone({ said, problems: now.problems }) }} />
  )
  return (
    <section className="needs-set" aria-label="Settings">
      <h2>Settings</h2>
      {done && (done.problems.length ? <Notice title={done.said}><p>The website still doesn’t work everywhere. It may need another one too.</p>{done.problems.slice(0, 3).map((one) => <p key={one.path} className="said-by">{one.path && <><code>{one.path}</code> </>}{one.message}</p>)}</Notice> : <p role="status">{done.said}</p>)}
      {cannot && <p>{cannot}</p>}
      {/* The draft website has its own, for a plugin that does something there. */}
      {settings.map((one) => [row(one, 'live'), list!.hasTest && (!one.onlyLive || one.test?.from) && row(one, 'test')])}
      {settings.some((one) => !one.plain) && <p className="help last">Nobody can read a key here once it’s saved, and no agent can read or set one.</p>}
    </section>
  )
}

function Setting({ plugin, own, title, one, where, here, may, focus, done }: { plugin: string; /** What the website calls it. */ own: string; title: string; one: SecretRow; where: Where; /** The website runs from its code on this computer. */ here: boolean; may: boolean; focus: boolean; done: (now: Answer<'change_plugin_setting'>, said: string) => void }) {
  const now = one[where] ?? {}
  const says = one.says?.[where] ?? ''
  const draft = where === 'test'
  const [value, setValue] = useState(one.plain ? says : '')
  const [open, setOpen] = useState<'change' | 'take'>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const called = one.title ?? one.name
  const id = `set-${one.name}${draft ? '-draft' : ''}`
  const others = one.for.filter((whose) => whose !== own)
  const optional = one.optional || draft
  const typing = may && (!now.from || now.lost || open === 'change')
  const shut = () => { setOpen(undefined); setFailure(undefined); setValue(one.plain ? says : '') }
  const send = (next: string | null) => { setBusy(true); setFailure(undefined); call('change_plugin_setting', { plugin, name: one.name, where, value: next }).then((answer) => done(answer, `${called} is ${next === null ? 'taken out' : 'saved'}${draft ? ' for the draft website' : ''}.`), setFailure).finally(() => setBusy(false)) }
  const ready = !!value.trim() && value.trim() !== says
  const submit = (event: FormEvent) => { event.preventDefault(); if (ready) send(value) }
  const box = { id, value, required: true, autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false, autoFocus: focus || open === 'change', 'aria-describedby': `${id}-help`, ...(failure && { 'aria-invalid': true }), onChange: ({ target }: { target: { value: string } }) => setValue(target.value) }
  const name = draft ? 'On draft' : called
  return (
    <form className="field setting" data-draft={draft || undefined} onSubmit={submit}>
      <div>
        {typing ? <label htmlFor={id}>{name}{optional && <span> (optional)</span>}</label> : <strong>{name}</strong>}
        <p className="help" id={`${id}-help`}>{draft ? 'A test key is best. Code that nobody has looked at yet runs there.' : one.find ?? `It’s ${one.label}.`} {!draft && one.link && typing && <a href={one.link} target="_blank" rel="noreferrer">Open that page <Icon name="external" /></a>}</p>
      </div>
      <div>
        {typing ? <div className="line">
          {one.plain ? <input {...box} /> : <textarea {...box} className="hidden-words" rows={1} placeholder="Paste it here" data-gramm="false" data-1p-ignore data-lpignore="true" />}
          <button type="submit" className={ready ? 'button main' : 'button'} disabled={busy || !ready}>{busy ? 'Trying it…' : 'Save'}</button>
          {open === 'change' && <button type="button" className="button" disabled={busy} onClick={shut}>Cancel</button>}
        </div> : now.from === 'server' ? <><p><span className="state" data-state="live">{now.in === '.env' ? 'Set in .env' : now.in ? 'Set in the terminal' : 'Set on the server'}</span>{says && <> <code>{says}</code></>}</p>
          <p className="help">It’s <code>{one.name}</code> {now.in === '.env' ? 'in the website’s .env, and that one wins. To set it here, take it out of there.' : now.in ? 'in the terminal that the website runs in, and that one wins.' : 'in the server’s own settings, and that one wins. Change it there.'}</p></>
          : !may ? <><p><span className="state" data-state={now.from ? 'live' : optional ? 'off' : 'changed'}>{now.from ? 'Set' : 'Not set'}</span></p><p className="help">Only an owner can change it.</p></>
            : open === 'take' ? <div className="asking" role="alert"><p><strong>Take it out?</strong> {title} stops having it at once. Wiblet keeps no copy, so you’d need it again.</p><div className="actions"><button type="button" className="button stop" autoFocus disabled={busy} onClick={() => send(null)}>{busy ? 'Taking it out…' : 'Yes, take it out'}</button><button type="button" className="button" disabled={busy} onClick={shut}>Keep it</button></div></div>
              : <div className="line"><span className="held" {...(!says && { 'aria-label': 'Set, and hidden' })}>{says || '••••••••••••••••'}</span><button type="button" className="button" aria-label={`${one.plain ? 'Change' : 'Replace'} ${called}`} onClick={() => setOpen('change')}>{one.plain ? 'Change' : 'Replace'}</button><button type="button" className="button" aria-label={`Take out ${called}`} onClick={() => setOpen('take')}>Take it out</button></div>}
        {failure && <div className="wrong" role="alert"><strong>It wasn’t saved.</strong> {now.from && !now.lost && 'The one from before still works. '}<span className="said-by">{failure.message}</span></div>}
        <p className="help">{now.lost ? 'The server got a new key of its own, so it can’t read the one from before. Paste it once more. ' : open === 'change' ? 'The one that’s there works until this one is saved. ' : now.from === 'admin' && now.at && now.by ? <span title={exactly(now.at)}>Saved {ago(now.at)} by {now.by}. </span> : typing && !optional ? `${title} can’t work without it. ` : ''}{others.length > 0 && !draft && `${others.join(' and ')} ${others.length > 1 ? 'use' : 'uses'} it too. `}{!draft && now.from !== 'server' && (here || typing) && <code>{one.name}</code>}</p>
      </div>
    </form>
  )
}
