import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { call, type Answer, type ApiError } from './api.ts'
import { DraftSession } from './draft-session.ts'
import { Form } from './Fields.tsx'
import { ago, exactly, Icon, Notice, State, useRepeating, websiteTrouble } from './parts.tsx'

function useDraft(id: string) {
  const [, changed] = useReducer((count: number) => count + 1, 0)
  const session = useMemo(() => new DraftSession(id, call, changed), [id])
  useRepeating(() => void session.refresh(), 4)
  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => { if (session.busy) event.preventDefault() }
    addEventListener('beforeunload', leaving)
    return () => { removeEventListener('beforeunload', leaving); void session.save() }
  }, [session])
  return session
}

const SAVING = { saved: 'Draft saved', unsaved: 'Saving…', saving: 'Saving…', failed: 'Draft not saved' }

export function Editor({ id, go }: { id: string; go: (path: string) => void }) {
  const session = useDraft(id)
  const [view, setView] = useState<'edit' | 'preview' | 'history'>('edit')
  const [checked, setChecked] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [published, setPublished] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const { page, failure, clash, undo } = session

  if (!page) return (
    <div className="screen" aria-busy={!failure}>
      {failure ? <Notice tone="stop" title="This page didn’t open"><p>{failure.message}</p><button type="button" className="button" onClick={() => void session.refresh()}>Try again</button></Notice> : <><div className="waiting" /><div className="waiting" /></>}
    </div>
  )
  if (page.state === 'code') return <CodePage page={page} />

  const problems = page.mustFixToPublish.filter((problem) => checked || !problem.blank)
  const upToDate = page.state === 'live' && session.phase === 'saved'
  const showFirstProblem = () => requestAnimationFrame(() => {
    const first = session.page?.mustFixToPublish[0]?.field
    const place = first && form.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(first)}"]`)
    if (place) (place.querySelector<HTMLElement>('[aria-invalid]') ?? place.querySelector<HTMLElement>('button') ?? place).focus()
  })
  const publish = async () => {
    setPublishing(true)
    setPublished(false)
    const done = await session.publish()
    setPublishing(false)
    setPublished(done)
    setChecked(!done)
    if (!done && session.failure?.code === 'invalid') { setView('edit'); showFirstProblem() }
  }
  const labels = clash?.names.map((name) => page.fields[name]?.label ?? name).join(' and ')

  return (
    <div className="editor" data-view={view}>
      <header>
        <div className="title">
          {page.collection && <a className="tool" href={`/collections/${page.collection}`} aria-label="Back to the list" title="Back to the list"><Icon name="back" /></a>}
          <h1>{page.title}</h1>
          <State state={session.phase === 'saved' ? page.state : page.state === 'live' ? 'changed' : page.state} />
          <span className="saving" role="status" data-failed={session.phase === 'failed' || undefined}>
            {published && upToDate ? <>Published. <a href={page.url} target="_blank" rel="noreferrer">See it live</a></> : session.phase === 'saved' && page.state === 'live' ? '' : SAVING[session.phase]}
          </span>
        </div>
        <div className="actions">
          {page.canDiscard && <button type="button" className="button" onClick={() => void session.discard()}>Discard changes</button>}
          <button type="button" className="button main" disabled={upToDate || publishing} onClick={() => void publish()}>{publishing ? 'Publishing…' : upToDate ? 'Published' : 'Publish'}</button>
        </div>
      </header>

      <div className="messages">
        {!page.website.on && <Notice title={websiteTrouble(page.website)}><p>{page.website.message} You can keep editing, and your draft is saved.</p></Notice>}
        {clash && (
          <Notice title={`${clash.theirs.editedBy === 'You' ? 'Another tab' : clash.theirs.editedBy} changed ${labels} while you were editing`}>
            <p>Which should the draft keep?</p>
            <button type="button" className="button" onClick={() => void session.settle('mine')}>Keep what I wrote</button>
            <button type="button" className="button" onClick={() => void session.settle('theirs')}>Use theirs</button>
          </Notice>
        )}
        {failure && failure.code !== 'website_off' && <Notice tone="stop" title={session.phase === 'failed' ? 'Your last changes aren’t saved yet' : failure.code === 'invalid' ? 'Not published' : failure.code === 'changed_since' ? 'The draft changed just now' : 'That didn’t work'}><p>{failure.message}{session.phase === 'failed' && ' Keep this page open. It keeps trying.'}</p></Notice>}
        {failure?.code === 'website_off' && page.website.on && <Notice tone="stop" title="That needs the website"><p>{failure.message}</p></Notice>}
        {undo && <div className="undo" role="status">{undo.said} <button type="button" className="plain" onClick={() => void session.undoLast()}>Undo</button></div>}
      </div>

      <div className="work">
        <form ref={form} aria-label={`Content of ${page.title}`} onSubmit={(event) => event.preventDefault()}>
          <Form fields={page.fields} content={session.content} problems={problems} choices={page.choices} onChange={(name, value) => { setPublished(false); session.edit(name, value) }} />
          <Visibility page={page} takeDown={() => void session.takeDown()} remove={() => void call('delete_entry', { entry: id }).then(() => go(`/collections/${page.collection}`), session.fail)} />
        </form>
        <div className="beside">
          <div className="tabs" role="group" aria-label="Show">
            {(['edit', 'preview', 'history'] as const).map((one) => (
              <button key={one} type="button" aria-pressed={view === one || (one === 'preview' && view === 'edit' ? 'mixed' : false)} data-tab={one} onClick={() => setView(one)}>{{ edit: 'Edit', preview: 'Preview', history: 'History' }[one]}</button>
            ))}
          </div>
          <section className="side" aria-label={view === 'history' ? 'History' : 'Preview'}>
            {view === 'history' ? <History id={id} stamp={page.publishedAt} restore={(version) => void session.restore(version).then((done) => { if (done) setView('edit') })} /> : <Preview id={id} stamp={`${page.revision} ${page.state} ${page.publishedAt} ${page.website.codeVersion}`} website={page.website} />}
          </section>
        </div>
      </div>
    </div>
  )
}

/** A page with nothing to fill in. It shows the page, and where to change it. */
function CodePage({ page }: { page: Answer<'get_page'> }) {
  return (
    <div className="editor">
      <header>
        <div className="title"><h1>{page.title}</h1><State state="code" /></div>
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

function Visibility({ page, takeDown, remove }: { page: Answer<'get_page'>; takeDown: () => void; remove: () => void }) {
  const live = page.state !== 'not_published'
  return (
    <section className="visibility">
      <h2>Who can see it</h2>
      <p>{live ? <>Everyone, at <a href={page.url} target="_blank" rel="noreferrer">{page.path}</a>.</> : <>Only people using this admin. Once it’s published, it’s at <span className="path">{page.path}</span>.</>}</p>
      {live ? <button type="button" className="button" onClick={takeDown}>Take it down</button> : page.collection && <button type="button" className="button" onClick={remove}><Icon name="remove" /> Delete</button>}
    </section>
  )
}

const WIDE = 1200

/** The website draws the draft and the admin shows it, so the preview is the real page. */
function Preview({ id, stamp, website }: { id: string; stamp: string; website: Answer<'get_page'>['website'] }) {
  const [html, setHtml] = useState('')
  const [failure, setFailure] = useState<ApiError>()
  const [size, setSize] = useState({ width: WIDE, height: 800 })
  const frame = useRef<HTMLIFrameElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const scrolled = useRef(0)

  useEffect(() => {
    if (!website.on) return
    let current = true
    call('preview_page', { page: id }).then((answer) => {
      if (!current) return
      scrolled.current = frame.current?.contentWindow?.scrollY ?? 0
      setFailure(undefined)
      // A draft's pictures aren't on the website yet, so they come from here.
      setHtml(answer.html.replaceAll(/(["'(;]|, )\/media\//g, `$1${location.origin}/media/`).replace('<head>', `<head><base href="${website.url}/"><style>a,button{pointer-events:none}</style>`))
    }, (error) => { if (current) setFailure(error) })
    return () => { current = false }
  }, [id, stamp, website.on, website.url])

  useLayoutEffect(() => {
    if (!pane.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => { if (entry?.contentRect.width) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }) })
    observer.observe(pane.current)
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(1, size.width / WIDE)

  return (
    <div className="preview" ref={pane}>
      {failure ? <Notice tone="stop" title="The preview didn’t load"><p>{failure.message}</p></Notice>
        : !html ? <p className="quiet">{website.on ? 'Drawing the preview…' : 'The preview shows here once the website is on.'}</p>
        : <iframe ref={frame} title="Preview" sandbox="allow-same-origin" srcDoc={html} onLoad={() => frame.current?.contentWindow?.scrollTo(0, scrolled.current)}
            style={{ width: Math.max(WIDE, size.width), height: size.height / scale, transform: `scale(${scale})` }} />}
    </div>
  )
}

function History({ id, stamp, restore }: { id: string; stamp: string | undefined; restore: (version: string) => void }) {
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
