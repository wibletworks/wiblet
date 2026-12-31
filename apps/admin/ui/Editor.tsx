import { useEffect, useMemo, useReducer, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { Content, Fields } from 'wiblet'
import { isContent, isMany, isSeo, itemFields, sameContent } from 'wiblet/content'
import { isNest } from 'wiblet/nest'
import { isAbout, isSetting, SITE } from 'wiblet/settings'
import type { Me } from '../src/people.ts'
import { call, type Answer, type ApiError } from './api.ts'
import { Address, Form, OneField } from './Fields.tsx'
import { join, say } from './live.ts'
import { Preview, type OnPage, type Spot } from './Preview.tsx'
import { ago, exactly, Icon, initials, Notice, State, useRepeating, websiteTrouble } from './parts.tsx'
import { pagePath } from './PagesTable.tsx'
import { PluginPart } from './Plugin.tsx'
import { Search } from './Search.tsx'
import { SharedDraft, type Other } from './shared-draft.ts'

function useDraft(id: string, me: Me) {
  const [, changed] = useReducer((count: number) => count + 1, 0)
  const draft = useMemo(() => new SharedDraft(id, { call, say }, changed, me), [id, me.id])
  useRepeating(() => void draft.refresh(), 4)
  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => { if (draft.busy) event.preventDefault() }
    addEventListener('beforeunload', leaving)
    const stop = draft.start(join)
    return () => { removeEventListener('beforeunload', leaving); stop() }
  }, [draft])
  return draft
}

type Panel = 'content' | 'search' | 'settings' | 'history'
/** The part of the panel that a field is in. */
const panelOf = (fields: Fields, path: string): Panel => { const [name = ''] = path.split('.'); return isSeo(name) || name.startsWith('site_') && !['site_name', 'site_icon'].includes(name) ? 'search' : isAbout(name) || isSetting(fields[name]) ? 'settings' : 'content' }
const only = (fields: Fields, panel: Panel) => Object.fromEntries(Object.entries(fields).filter(([name]) => !isNest(name) && panelOf(fields, name) === panel))

const SMALL = '(max-width: 760px)'
/** Whether the page and its panel take turns, as admin.css has it. */
function useNarrow() {
  const [query] = useState(() => matchMedia('(max-width: 1080px)'))
  const [now, set] = useState(query.matches)
  useEffect(() => { const heard = () => set(query.matches); query.addEventListener?.('change', heard); return () => query.removeEventListener?.('change', heard) }, [query])
  return now
}

export function Editor({ id, field, go, me, find, plugins = [] }: { id: string; /** The one they came to fix. */ field?: string | null; go: (path: string) => void; me: Me; /** Opens the list of other pages. */ find: () => void; /** The ones that have something to say about a page. */ plugins?: string[] }) {
  const draft = useDraft(id, me)
  const [panel, setPanel] = useState<Panel>()
  /** On a small screen, the page has a tab of its own. */
  const [onlyPage, setOnlyPage] = useState(false)
  const small = useNarrow()
  const [phone, setPhone] = useState(() => matchMedia(SMALL).matches)
  const [checked, setChecked] = useState(!!field)
  const [publishing, setPublishing] = useState(false)
  const [published, setPublished] = useState(-1)
  /** Publish was pressed while the admin couldn't reach its database. */
  const [held, setHeld] = useState(false)
  useEffect(() => { if (draft.failure?.code !== 'database_off') setHeld(false) }, [draft.failure?.code])
  const form = useRef<HTMLFormElement>(null)
  const [current, setCurrent] = useState<Spot>()
  const [hint, setHint] = useState('')
  const [seo, setSeo] = useState<Answer<'preview_page'>['seo']>()
  const { page, failure, undone, others } = draft

  const show = (path: string) => { setOnlyPage(false); setPanel(panelOf(page!.fields, path)); requestAnimationFrame(() => {
    const place = form.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(path)}"]`)
    // A picture or rich text starts with buttons, so the first box that takes words comes before them.
    for (const what of ['[aria-invalid]', 'input:not([type=file]), textarea, select, [contenteditable=true]', 'button']) { const one = place?.querySelector<HTMLElement>(what); if (one) return one.focus() }
  }) }
  const ready = !!page && draft.ready
  useEffect(() => { if (ready && field) show(field) }, [ready, field])

  if (!page) return (
    <div className="screen" aria-busy={!failure}>
      {failure ? <Notice tone="stop" title="This page didn’t open"><p>{failure.message}</p><button type="button" className="button" onClick={() => void draft.refresh()}>Try again</button></Notice> : <><div className="waiting" /><div className="waiting" /></>}
    </div>
  )
  // An older Wiblet has nothing to change on a page like that.
  if (!Object.keys(page.fields).length) return <CodePage page={page} />
  if (!draft.ready) return <div className="screen" aria-busy="true"><div className="waiting" /><div className="waiting" /></div>

  const problems = page.mustFixToPublish.filter((problem) => checked || !problem.blank)
  const upToDate = page.state === 'live' && !draft.busy && sameContent(page.draft, draft.view.content)
  const saving = !draft.connected ? 'The admin isn’t answering' : draft.busy ? 'Saving…' : 'Draft saved'
  const publish = async () => {
    setPublishing(true)
    const done = await draft.publish()
    setPublishing(false)
    setPublished(done ? draft.revision : -1)
    setHeld(!done && draft.failure?.code === 'database_off')
    setChecked(!done)
    const first = !done && draft.failure?.code === 'invalid' && draft.page?.mustFixToPublish[0]?.field
    if (first) show(first)
  }
  const label = (path: string) => {
    const names: string[] = []
    let [fields, content, at]: [Fields, Content, string[]] = [page.fields, draft.view.content, path.split('.')]
    for (;;) {
      const [name = '', index, ...rest] = at
      const field = fields[name]
      if (!isMany(field) || !rest.length) return [...names, field?.label ?? name].join(', ')
      const item = (content[name] as Content[] | undefined)?.[Number(index)] ?? {}
      const called = field.kind === 'sections' ? field.of[item.section as string]?.title ?? 'section' : field.item
      names.push(field.kind === 'sections' ? called : `${called[0]?.toUpperCase()}${called.slice(1)} ${Number(index) + 1}`)
      ;[fields, content, at] = [itemFields(field, item) ?? {}, item, rest]
    }
  }
  const content = draft.view.content
  const words = (path: string) => draft.view.texts.get(path)?.toString() ?? ''
  const fieldAt = (path: string) => draft.view.slots.get(path)?.field
  const went = (path: string | undefined) => {
    draft.step()
    if (!path) return draft.at(undefined)
    setHint('')
    setCurrent({ path, label: label(path) })
    setPanel(panelOf(page.fields, path))
    // The form keeps up with the page, but the cursor stays on the page.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(path)}"]`)?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
  }
  const focused = (event: FocusEvent) => {
    const path = (event.target as Element).closest<HTMLElement>('[data-field]')?.dataset.field
    if (path) { setHint(''); setCurrent({ path, label: label(path) }) }
  }
  const inForm = {
    onFocus: focused,
    // Someone looking at another tab or window still has the cursor in the box, so it stays.
    onBlur: ({ target }: FocusEvent) => { draft.step(); if (document.activeElement !== target) draft.at(undefined) },
    // Undo works across the form and the page, and leaves what others did alone.
    onKeyDown: (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      // Rich text has its own way of asking for it.
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || (key !== 'z' && key !== 'y')) return
      event.preventDefault()
      draft.back(event.shiftKey || key === 'y')
    },
  }
  const editing = { draft, view: draft.view, others, problems, choices: page.choices }
  const limit = current && fieldAt(current.path)
  const max = limit && 'max' in limit && !isMany(limit) && limit.kind !== 'number' ? limit.max : undefined
  const length = current && max ? words(current.path).length : 0
  const onPage: OnPage = {
    draft,
    // How long it is only matters near the end.
    current: current && (max && length > max * 0.75 ? { ...current, label: `${current.label}, ${length} of ${max}`, over: length > max } : current),
    label,
    went,
    say: setHint,
    seo: setSeo,
    long: (path) => fieldAt(path)?.kind === 'longText',
    parts: (paths, onlyAddress) => {
      if (onlyAddress) return fieldAt(paths[0]!)?.kind === 'link' ? <div {...inForm}><Address at={paths[0]!} editing={editing} /></div> : null
      return <div className="parts" {...inForm}>{paths.map((path) => { const slot = draft.view.slots.get(path); return slot && <OneField key={path} field={slot.field} value={valueAt(content, path)} at={path} editing={editing} shelf /> })}</div>
    },
  }

  const toFix = (panel: Panel) => problems.filter((one) => !isNest(one.field) && panelOf(page.fields, one.field) === panel).length
  const tabs: [Panel, string, number][] = [...(page.inCode || page.part ? [] : [['content', 'Content', toFix('content')] satisfies [Panel, string, number]]), ['settings', page.plugin ? 'Words' : 'Settings', toFix('settings')], ...(page.plugin ? [] : [['search', 'Search', toFix('search') + (page.part ? 0 : seo?.advice.length ?? 0)] satisfies [Panel, string, number]]), ['history', 'History', 0]]
  const open = panel ?? tabs[0]![0]
  /** Where it is in its collection isn't in the form. */
  const place = problems.find((one) => isNest(one.field))
  const pick = (name: Panel) => { setOnlyPage(false); setPanel(name) }
  return (
    <div className="editor" data-only={onlyPage ? 'page' : 'panel'}>
      <header>
        <div className="title">
          <Back page={page} />
          {page.part ? <h1>{page.title}</h1> : <h1><button type="button" className="switch" title="Open another page" aria-haspopup="dialog" onClick={find}>{page.title}<Icon name="down" /></button></h1>}
          <State state={page.state === 'live' && !upToDate ? 'changed' : page.state} />
          <span className="saving" role="status" data-failed={!draft.connected || undefined}>
            {published === draft.revision && upToDate ? <>Published. <a href={page.url} target="_blank" rel="noreferrer">See it live</a></> : upToDate && draft.connected ? '' : saving}
          </span>
        </div>
        <div className="actions">
          <Who others={others} />
          {page.website.on && <div className="seg widths" role="group" aria-label="Show the page as on">{([[false, 'A computer', 'desktop'], [true, 'A phone', 'phone']] as const).map(([on, label, icon]) => <button key={label} type="button" aria-pressed={phone === on} aria-label={label} title={label} onClick={() => { setPhone(on); setOnlyPage(true) }}><Icon name={icon} /></button>)}</div>}
          {page.canDiscard && <button type="button" className="button" onClick={() => void draft.discard()}>Discard changes</button>}
          <button type="button" className="button main" disabled={upToDate || publishing || page.needsCode === 'all'} onClick={() => void publish()}>{publishing ? 'Publishing…' : upToDate ? 'Published' : 'Publish'}</button>
        </div>
      </header>

      <div className="messages">
        {!page.website.on && <Notice title={websiteTrouble(page.website)}><p>{page.website.message} You can keep editing, and your draft is saved.</p></Notice>}
        {page.needsCode && !upToDate && <p className="note" role="status">{page.needsCode === 'some' ? 'Some of what’s new here needs code that isn’t live yet. The rest can be published now.' : page.publishedAt ? 'What’s new here needs code that isn’t live yet.' : 'This page’s code isn’t live yet.'} <a href="/publish">Publish them together</a>.</p>}
        {place && <Notice title="This can’t go live where it is yet"><p>{place.message} <a href={`/collections/${page.collection}`}>Open the list to move it</a>.</p></Notice>}
        {!draft.connected && <Notice tone={draft.busy ? 'stop' : 'warning'} title="The admin isn’t answering"><p>Check that it’s still running, and that you’re online. {draft.busy ? 'What you just typed is only in this tab, so keep it open. It’s sent as soon as the admin is back.' : 'You can keep typing here, and it’s sent as soon as the admin is back.'}</p></Notice>}
        {failure?.code === 'database_off' && draft.connected && <Notice tone={draft.busy ? 'stop' : 'warning'} title="The admin can’t reach its database"><p>{draft.busy ? 'What you just typed isn’t saved yet. Keep this tab open and the admin running, and it’s saved as soon as the database is back.' : 'You can keep typing here, and it’s saved as soon as the database is back.'} Visitors don’t notice any of this.</p>{held && <p>Nothing was published. Press Publish again once the database is back.</p>}</Notice>}
        {failure && failure.code !== 'website_off' && failure.code !== 'database_off' && draft.connected && <Notice tone="stop" title={failure.code === 'invalid' ? 'Not published' : 'That didn’t work'}><p>{failure.message}</p></Notice>}
        {failure?.code === 'website_off' && page.website.on && <Notice tone="stop" title="That needs the website"><p>{failure.message}</p></Notice>}
        {undone && <div className="undo" role="status">{undone.said} <button type="button" className="plain" onClick={() => draft.undoLast()}>Undo</button></div>}
      </div>

      <div className="work">
        <section className="side" aria-label="Page">
          {page.website.on && (!page.inCode || hint) && <p className="hint" role="status">{hint || 'Click any words on the page to type there'}</p>}
          <Preview id={id} stamp={`${draft.revision} ${page.state} ${page.publishedAt} ${page.website.codeVersion}`} website={page.website} phone={phone} editing={onPage} />
        </section>
        <div className="panel">
          <div className="views" role="group" aria-label="Panel">
            {tabs.map(([name, label, many]) => <button key={name} type="button" aria-pressed={open === name && !(onlyPage && small)} aria-label={many ? `${label}, ${many} to look at` : undefined} onClick={() => pick(name)}>{label}{many > 0 && <span className="many" data-bad>{many}</span>}</button>)}
            <button type="button" className="to-page" aria-pressed={onlyPage} onClick={() => setOnlyPage(true)}>Page</button>
          </div>
          <form ref={form} aria-label={`Content of ${page.title}`} hidden={open === 'history'} onSubmit={(event) => event.preventDefault()} {...inForm}>
            {!page.inCode && !page.part && <div className="in" hidden={open !== 'content'}>
              <Form fields={only(page.fields, 'content')} content={content} editing={editing} />
              {page.state !== 'not_published' && plugins.map((one) => <PluginPart key={one} plugin={one} place="page" params={{ page: id, path: page.path }} quiet />)}
            </div>}
            <div className="in" hidden={open !== 'settings'}>
              <Form fields={only(page.fields, 'settings')} content={content} editing={editing} />
              {page.inCode && <p className="where">The words on this page are in the website’s code, in {page.source ? <code>{page.source}</code> : 'its repository'}.</p>}
              {!page.part && <Visibility page={page} draft={draft} remove={() => void call('delete_entry', { entry: id, ...(page.under && { everything_under: true }) }).then(() => go(`/collections/${page.collection}`), draft.fail)} />}
            </div>
            <div className="in" hidden={open !== 'search'}><Search page={page} fields={only(page.fields, 'search')} seo={seo} content={content} editing={editing} /></div>
          </form>
          {open === 'history' && <section className="in" aria-label="History"><History id={id} stamp={page.publishedAt} restore={(version) => void draft.restore(version).then((done) => { if (done) pick(tabs[0]![0]) })} /></section>}
        </div>
      </div>
    </div>
  )
}

const Back = ({ page }: { page: Answer<'get_page'> }) => page.id === SITE ? null : page.plugin ? <a className="tool" href={`/plugins/${page.plugin.name}${page.plugin.page?.to ? `/${page.plugin.page.to}` : ''}?${new URLSearchParams(page.plugin.page?.open)}`} aria-label={`Back to the ${page.plugin.what}`} title={`Back to the ${page.plugin.what}`}><Icon name="back" /></a> : page.part ? <a className="tool" href={`/collections/${page.id.slice(1)}`} aria-label="Back to the list" title="Back to the list"><Icon name="back" /></a> : <a className="tool" href={pagePath(page.id)} aria-label={`Back to ${page.title}`} title={`Back to ${page.title}`}><Icon name="back" /></a>

/** Who else has the page open. */
function Who({ others }: { others: Other[] }) {
  const more = others.length - 4
  const badge = (key: string | number, who: string | number, label: string, inside: ReactNode) => <span key={key} className="badge" data-who={who} role="img" aria-label={label} title={label}>{inside}</span>
  return (
    <div className="who">
      {others.slice(0, 4).map(({ id, name, colour }) => badge(id, colour ?? name, `${name} is on this page`, colour === 'Agent' || name === 'Another tab' ? <Icon name={colour === 'Agent' ? 'agent' : 'tab'} /> : initials(name)))}
      {more > 0 && badge('more', 'more', `${more} more on this page`, `+${more}`)}
    </div>
  )
}

const valueAt = (content: Content, path: string) => path.split('.').reduce<any>((value, part) => value?.[part], content)

/** A page with nothing to fill in. It shows the page, and where to change it. */
function CodePage({ page }: { page: Answer<'get_page'> }) {
  return (
    <div className="editor">
      <header>
        <div className="title"><Back page={page} /><h1>{page.title}</h1><State state={page.state} /></div>
        <a className="button" href={page.url} target="_blank" rel="noreferrer">Open it <Icon name="external" /></a>
      </header>
      <div className="messages">
        {!page.website.on && <Notice title={websiteTrouble(page.website)}><p>{page.website.message}</p></Notice>}
        <p className="where">This page is written in code, so there’s nothing to fill in here. Change it in {page.source ? <code>{page.source}</code> : 'the website’s repository'}.</p>
      </div>
      <section className="side" aria-label="Preview"><Preview id={page.id} stamp={String(page.website.codeVersion)} website={page.website} /></section>
    </div>
  )
}

function Visibility({ page, draft, remove }: { page: Answer<'get_page'>; draft: SharedDraft; remove: () => void }) {
  const [asking, setAsking] = useState<'down' | 'move' | 'delete'>()
  const live = page.state !== 'not_published'
  const done = () => setAsking(undefined)
  return (
    <section className="visibility">
      <h2>Who can see it</h2>
      <p>{live ? <>Everyone, at <a href={page.url} target="_blank" rel="noreferrer">{new URL(page.url).pathname}</a>.</> : <>Only people using this admin. Once it’s published, it’s at <span className="path">{page.path}</span>.</>}</p>
      {asking === 'down' ? <TakeDown page={page} draft={draft} done={done} /> : asking === 'move' ? <Move page={page} draft={draft} done={done} /> : asking === 'delete' ? <>
        <p>{page.under!.all === 1 ? 'The one under it is' : `The ${page.under!.all} under it are`} deleted too. To keep {page.under!.all === 1 ? 'it' : 'some'}, move {page.under!.all === 1 ? 'it' : 'them'} somewhere else first.</p>
        <div className="actions"><button type="button" className="button stop" onClick={remove}>Delete {page.under!.all === 1 ? 'both' : `all ${page.under!.all + 1}`}</button><button type="button" className="button" onClick={done}>Cancel</button></div>
      </> : (
        <div className="actions">
          {page.collection && <button type="button" className="button" onClick={() => setAsking('move')}>Change its address</button>}
          {live ? !page.inCode && <button type="button" className="button" onClick={() => setAsking('down')}>Take it down</button> : page.collection && <button type="button" className="button" onClick={page.under ? () => setAsking('delete') : remove}><Icon name="remove" /> Delete</button>}
        </div>
      )}
    </section>
  )
}

function Move({ page, draft, done }: { page: Answer<'get_page'>; draft: SharedDraft; done: () => void }) {
  const cut = page.path.lastIndexOf('/') + 1
  const [slug, setSlug] = useState(page.path.slice(cut))
  const [failure, setFailure] = useState<ApiError>()
  const move = () => void call('move_entry', { entry: page.id, slug }).then(() => draft.refresh()).then(done, setFailure)
  return <>
    <div className="field">
      <label htmlFor="move">New address</label>
      <p className="help" id="move-help">{page.state === 'not_published' ? 'Nobody has seen the old one yet.' : 'It moves at once, and the old address leads to the new one.'}</p>
      <div className="address"><span className="path">{page.path.slice(0, cut)}</span><input id="move" value={slug} autoFocus aria-describedby="move-help" spellCheck={false} autoCapitalize="none" onChange={({ target }) => setSlug(target.value)} onKeyDown={(event) => { if (event.key === 'Enter') move() }} /></div>
      {failure && <p className="trouble" role="alert">{failure.message}</p>}
    </div>
    <div className="actions"><button type="button" className="button main" disabled={!slug || slug === page.path.slice(cut)} onClick={move}>Move it</button><button type="button" className="button" onClick={done}>Cancel</button></div>
  </>
}

function TakeDown({ page, draft, done }: { page: Answer<'get_page'>; draft: SharedDraft; done: () => void }) {
  const [to, setTo] = useState('')
  const [places, setPlaces] = useState<{ path: string; title: string }[]>([])
  useEffect(() => { call('list_pages', {}).then(({ pages }) => setPlaces(pages.filter((one) => one.id !== page.id && one.state !== 'not_published')), () => {}) }, [])
  return <>
    <div className="field">
      <label htmlFor="send-to">People who open its address</label>
      <select id="send-to" value={to} autoFocus onChange={({ target }) => setTo(target.value)}>
        <option value="">See “not found”</option>
        {page.path !== '/' && <option value="gone">Are told it’s gone for good</option>}
        {page.path !== '/' && places.map(({ path, title }) => <option key={path} value={path}>Go to {title}</option>)}
      </select>
    </div>
    {!!page.under?.live && <p>{page.under.live === 1 ? 'The one under it goes' : `The ${page.under.live} under it go`} down too. To keep {page.under.live === 1 ? 'it' : 'some'}, move {page.under.live === 1 ? 'it' : 'them'} somewhere else and publish that first.</p>}
    <div className="actions"><button type="button" className="button stop" onClick={() => void draft.takeDown(to || undefined, !!page.under?.live).then(done)}>Take it down</button><button type="button" className="button" onClick={done}>Cancel</button></div>
  </>
}

export function History({ id, stamp, restore }: { id: string; stamp: string | undefined; restore: (version: string) => void }) {
  const [answer, setAnswer] = useState<Answer<'page_history'>>()
  const [failure, setFailure] = useState<ApiError>()
  useEffect(() => { call('page_history', { page: id }).then(setAnswer, setFailure) }, [id, stamp])
  if (failure) return <Notice tone="stop" title="The history didn’t load"><p>{failure.message}</p></Notice>
  if (!answer) return <p className="quiet">Loading…</p>
  if (!answer.versions.length) return <p className="quiet">Nothing has been published yet. Each time you publish, that version is kept here so you can bring it back.</p>
  return (
    <ol className="history">
      {answer.versions.map((one) => (
        <li key={one.version}>
          <div><strong title={ago(one.publishedAt)}>{exactly(one.publishedAt)}</strong><span>Published by {one.by}</span></div>
          {one.live ? <State state="live" /> : <button type="button" className="button" onClick={() => restore(one.version)}><Icon name="history" /> Bring this back</button>}
        </li>
      ))}
    </ol>
  )
}
