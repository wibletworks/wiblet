// What a plugin needs set, as fields on its own page. A key goes in here once, and never comes back. Anything else shows what it says.
import { useState, type FormEvent } from 'react'
import type { SecretRow } from '../src/operations.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { ago, exactly, Icon, Notice, useLook } from './parts.tsx'
import { cannotSet, State, type Where } from './Secrets.tsx'

type List = Answer<'list_plugin_settings'>

/** The plugin's settings, kept up to date, for its page and for what's said beside them. */
export function usePluginSettings(plugin: string, none = false) {
  const [list, setList] = useState<List>()
  const { off } = useLook(() => (none ? Promise.resolve(undefined) : call('list_plugin_settings', { plugin })), (now) => { if (now) setList(now) }, 10)
  return { list, setList, off, settings: list?.plugins[0]?.settings }
}
type Known = ReturnType<typeof usePluginSettings>

export function PluginSettings({ plugin, title, known: { list, setList, off, settings }, owner, onServer, before }: { plugin: string; title: string; known: Known; owner: boolean; onServer: boolean; /** The website's code doesn't have it yet. */ before?: boolean }) {
  const [where, setWhere] = useState<Where>('live')
  const [done, setDone] = useState<{ said: string; problems: { path: string; message: string }[] }>()
  if (!settings) return off ? <Notice tone="stop" title="The website isn’t answering"><p>{off.message} Nothing you set before is lost.</p></Notice> : <div aria-busy="true"><div className="waiting" /></div>
  const cannot = cannotSet(list!, onServer)
  const here = !!list!.folder
  return (
    <section className="needs-set" aria-label={`What ${title} needs`}>
      {list!.hasTest && <div className="seg" role="group" aria-label="For which website">{(['live', 'test'] as const).map((one) => <button key={one} type="button" aria-pressed={where === one} onClick={() => { setWhere(one); setDone(undefined) }}>{one === 'live' ? 'Live website' : 'Draft website'}</button>)}</div>}
      {where === 'test' && <p className="help">Use a test key or a made-up value here, because code that nobody has looked at yet runs on the draft website. Leave it empty if you don’t need it there.</p>}
      {done && (done.problems.length ? <Notice title={done.said}><p>The website still doesn’t work everywhere. It may need another one too.</p>{done.problems.slice(0, 3).map((one) => <p key={one.path} className="said-by">{one.path && <><code>{one.path}</code> </>}{one.message}</p>)}</Notice> : <p role="status">{done.said}</p>)}
      {cannot && where === 'live' && <p>{cannot}</p>}
      {settings.map((one) => <Setting key={`${one.name} ${where} ${one.says?.[where] ?? ''} ${one[where]?.at ?? ''}`} plugin={plugin} own={list!.plugins[0]!.title} title={title} one={one} where={where} here={here} onServer={onServer} before={!!before} may={(owner || !!one.plain) && one[where]?.from !== 'server' && (where === 'test' || !cannot)} done={(now, said) => { setList(now); setDone({ said, problems: now.problems }) }} />)}
      {!owner && settings.some((one) => !one.plain) && <p className="help">Only an owner can set a key.</p>}
    </section>
  )
}

function Setting({ plugin, own, title, one, where, here, onServer, before, may, done }: { plugin: string; /** What the website calls it. */ own: string; title: string; one: SecretRow; where: Where; /** The website runs from its code on this computer. */ here: boolean; onServer: boolean; before: boolean; may: boolean; done: (now: Answer<'change_plugin_setting'>, said: string) => void }) {
  const now = one[where] ?? {}
  const says = one.says?.[where] ?? ''
  const [value, setValue] = useState(one.plain ? says : '')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ApiError>()
  const called = one.title ?? one.name
  const id = `set-${one.name}`
  const others = one.for.filter((whose) => whose !== own)
  const send = (next: string | null) => { setBusy(true); setFailure(undefined); call('change_plugin_setting', { plugin, name: one.name, where, value: next }).then((answer) => done(answer, `${called} is ${next === null ? 'taken out' : 'saved'}${here ? '' : where === 'test' ? ' for the draft website' : ' for the live website'}.`), setFailure).finally(() => setBusy(false)) }
  const submit = (event: FormEvent) => { event.preventDefault(); if (value.trim() && value.trim() !== says) send(value) }
  const box = { id, value, required: true, autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false, 'aria-describedby': `${id}-help`, onChange: ({ target }: { target: { value: string } }) => setValue(target.value) }
  return (
    <form className="field setting" onSubmit={submit}>
      <div className="heading">{may ? <label htmlFor={id}>{called}</label> : <strong>{called}</strong>}<State one={before ? { ...one, optional: true } : one} where={where} onServer={onServer} /></div>
      <p className="help" id={`${id}-help`}>{one.find ?? `It’s ${one.label}.`}{one.optional && !before && ` ${title} works without it.`} {one.link && <a href={one.link} target="_blank" rel="noreferrer">Open that page <Icon name="external" /></a>}</p>
      {may && (one.plain ? <input {...box} /> : <textarea {...box} className="hidden-words" rows={1} placeholder={now.from ? 'Paste a new one to replace it' : 'Paste it here'} data-gramm="false" data-1p-ignore data-lpignore="true" />)}
      {!may && says && <p><code>{says}</code></p>}
      <p className="help kept">{now.lost ? 'The website’s key changed, so this can’t be read. Put it in again. ' : now.from === 'server' ? `${now.in === '.env' ? 'It’s in the website’s .env, which wins. To set it here, take it out of there. ' : now.in ? 'It’s set in the terminal, which wins. ' : 'It’s in the settings of the website’s server, and can only be changed there. '}` : now.at ? <span title={exactly(now.at)}>Set by {now.by}, {ago(now.at)}. </span> : ''}{others.length > 0 && `${others.join(' and ')} ${others.length > 1 ? 'use' : 'uses'} it too. `}<code>{one.name}</code>{may && now.from && !asking && <button type="button" disabled={busy} aria-label={`Take out ${called}`} onClick={() => setAsking(true)}>Take it out</button>}</p>
      {may && asking ? <div className="actions"><span className="help">{before ? 'Wiblet keeps no copy.' : `${title} stops having it at once, and Wiblet keeps no copy.`}</span><button type="button" className="button stop" autoFocus disabled={busy} onClick={() => send(null)}>{busy ? 'Taking it out…' : 'Yes, take it out'}</button><button type="button" className="button" disabled={busy} onClick={() => setAsking(false)}>Cancel</button></div>
        : may && value.trim() && value.trim() !== says && <div className="actions"><button type="submit" className="button main" disabled={busy}>{busy ? 'Trying it…' : 'Save'}</button></div>}
      {failure && <Notice tone="stop" title="That wasn’t changed"><p className="said-by">{failure.message}</p></Notice>}
    </form>
  )
}
