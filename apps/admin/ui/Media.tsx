// The media library: every picture, what each says on the pages that use it, and choosing one on a form.
import { useEffect, useId, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { isDrawing, mediaFiles, mediaSize, type MediaChoice } from 'wiblet/content'
import { call, type Answer, type ApiError } from './api.ts'
import { pagePath } from './PagesTable.tsx'
import { ago, Art, Copy, exactly, Fact, Icon, Notice, OutOfDate, Panel, useLook } from './parts.tsx'

type Library = Answer<'list_media'>
const TAKES = '.jpg,.jpeg,.png,.webp,.gif,.avif,.svg'
const LARGEST = 20_000_000

const weight = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)
const shape = (id: string) => { const { width, height } = mediaSize(id); return `${width} × ${height}` }

/** The narrowest copy, which is plenty for a small square. */
const small = (id: string) => `/media/${mediaFiles(id)[1] ?? id}`

export async function add(file: File) {
  if (file.size > LARGEST) throw new Error(`That file is ${Math.ceil(file.size / 1_000_000)} MB. The most is ${LARGEST / 1_000_000} MB.`)
  const data = await new Promise<string>((done, failed) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => failed(new Error('Your browser couldn’t read that file.'))
    reader.readAsDataURL(file)
  })
  return call('add_media', { name: file.name, data })
}

/** Adds files one after another, and says which ones didn't work. */
function useAdding(added: (id: string) => void) {
  const [left, setLeft] = useState(0)
  const [failures, setFailures] = useState<string[]>([])
  const start = async (files: File[]) => {
    setFailures([])
    setLeft(files.length)
    for (const file of files) {
      try { added((await add(file)).id) } catch (error) { setFailures((all) => [...all, `${file.name}: ${(error as Error).message}`]) }
      setLeft((count) => count - 1)
    }
  }
  return { left, failures, start }
}

function FileButton({ label, main, many, left, start }: { label: string; main?: boolean; many?: boolean; left: number; start: (files: File[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={input} type="file" accept={TAKES} multiple={many} hidden aria-label={label} onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void start(files) }} />
      <button type="button" className={main ? 'button main' : 'button'} disabled={left > 0} onClick={() => input.current?.click()}><Icon name="add" /> {left > 1 ? `Adding ${left}…` : left ? 'Adding…' : label}</button>
    </>
  )
}

type Picture = Library['media'][number]
type Use = Picture['usedOn'][number]
type CodePicture = Library['inCode'][number]
const VIEWS = [['', 'All'], ['no-description', 'No description'], ['not-used', 'Not used'], ['in-code', 'In the code'], ['deleted', 'Deleted']] as const
type View = typeof VIEWS[number][0]
const NONE: Record<View, [string, string]> = {
  '': ['No pictures yet', 'Drop some anywhere on this screen. You can also add one while you edit a page that takes a picture.'],
  'no-description': ['Every picture has a description', 'Search engines and people who can’t see them know what each one shows.'],
  'not-used': ['Every picture is used somewhere', 'Pictures that no page shows are listed here, so you can clear them out.'],
  'in-code': ['No pictures in the code', 'The ones in the website’s own code are listed here. They’re files in its src and public folders.'],
  deleted: ['Nothing has been deleted', 'A deleted picture waits here, and you can bring it back.'],
}
const ASK = 'Write the missing picture descriptions on our Wiblet website, and leave them in the drafts.'
/** Without how the file ends, because that address is the picture itself. */
const nameIn = (id: string) => id.replace(/\.\w+$/, '')
const pathOf = (id: string) => `/media/${nameIn(id)}`
const codePathOf = ({ file }: CodePicture) => `/media/in-code?file=${encodeURIComponent(file)}`
const fileName = ({ file }: CodePicture) => file.split('/').at(-1)!
/** Its size isn't known until it's here, so it takes its own shape then. */
function InWall({ one }: { one: CodePicture }) {
  const [shape, setShape] = useState(1)
  return <li style={{ '--shape': shape } as CSSProperties}>
    <a href={codePathOf(one)} data-drawing={/\.svg$/i.test(one.file) || undefined} aria-label={`Open ${one.file}`}><img src={one.address} alt="" loading="lazy" onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => { if (naturalWidth && naturalHeight) setShape(Math.min(4, Math.max(0.4, naturalWidth / naturalHeight))) }} /></a>
    <strong title={one.file}>{fileName(one)}</strong>
    <span>In the code</span>
  </li>
}
/** One that's in the website's code. It's changed there, so this says where, and how to make it one that's changed here. */
function InCode({ one }: { one: CodePicture }) {
  const [size, setSize] = useState<string>()
  const ask = `On our Wiblet website, ${one.file} is a picture in the code. Make it a media field that starts with that file, so we can change it in Wiblet.`
  return <>
    <p className="crumb"><a href="/media">Media</a> <span aria-hidden="true">/</span> <a href="/media/in-code">In the code</a> <span aria-hidden="true">/</span> <span>{fileName(one)}</span></p>
    <header><h1>{fileName(one)}</h1><div className="actions"><a className="button" href={one.address} download={fileName(one)}>Download</a></div></header>
    <div className="columns" data-under>
      <div>
        <div className="stage" data-drawing={/\.svg$/i.test(one.file) || undefined}><img src={one.address} alt={fileName(one)} onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => { if (naturalWidth) setSize(`${naturalWidth} × ${naturalHeight}`) }} /></div>
        <h2>It’s in the website’s code</h2>
        <p>To change it, change the file in the code. It can’t be renamed or deleted here.</p>
        <p>If you’d rather change it here, have the code use it as the start of a media field. Then you swap it on its page, like any other picture.</p>
        <div className="join"><Icon name="agent" /><div><strong>Ask an agent that can change the code</strong><p className="help">{ask}</p></div><Copy text={ask} label="Copy what to ask" /></div>
      </div>
      <div className="about"><dl className="facts">
        <Fact name="File"><span className="path">{one.file}</span></Fact>
        {size && <Fact name="Size"><span className="path">{size}</span></Fact>}
        <Fact name="Weight">{weight(one.bytes)}</Fact>
      </dl></div>
    </div>
  </>
}

/** A wall of pictures in their own shapes, the ones that say nothing as a list to type in, and a page for each one. */
export function MediaScreen({ at, file, go }: { /** One in the website's code. */ file: string | null; /** A view, or a picture by its address. */ at: string | undefined; go: (path: string) => void }) {
  const [library, setLibrary] = useState<Library>()
  const [failure, setFailure] = useState<ApiError>()
  const [over, setOver] = useState(false)
  const [find, setFind] = useState('')
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  // What someone described here stays in the list until they leave it, so nothing moves away while they type.
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const { off, look } = useLook(() => call('list_media', {}), setLibrary, 5, busy)
  const adding = useAdding(() => void look())
  const act = (work: () => Promise<unknown>, then?: () => void) => { setBusy(true); setFailure(undefined); void work().then(then, setFailure).finally(() => { setBusy(false); void look() }) }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    if (!adding.left && event.dataTransfer.files.length) void adding.start([...event.dataTransfer.files])
  }
  const takes = { 'data-over': over || undefined, onDragOver: (event: DragEvent) => { event.preventDefault(); setOver(true) }, onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false) }, onDrop: drop }
  const view = VIEWS.find(([key]) => key === (at ?? ''))?.[0]
  const inCode = library?.inCode ?? []
  useEffect(() => { setTicked(new Set()); setKept(new Set()); setFailure(undefined) }, [at])
  if (file !== null) {
    const one = inCode.find((each) => each.file === file)
    if (library && !one) return <div className="empty"><strong>That picture isn’t here</strong><p>The code that’s in Wiblet doesn’t have it.</p><a className="button main" href="/media">Media</a></div>
    return <div className="details media-screen">{one ? <InCode key={one.file} one={one} /> : <><p className="crumb"><a href="/media">Media</a></p>{off ? <OutOfDate off={off} /> : <div className="columns"><div className="waiting" /></div>}</>}</div>
  }
  if (view === undefined) {
    const one = library?.media.find(({ id }) => nameIn(id) === at)
    if (library && !one) return <div className="empty"><strong>That picture isn’t here</strong><p>{library.deleted.some(({ id }) => nameIn(id) === at) ? 'It’s under Deleted, where you can bring it back.' : 'It may have been deleted since.'}</p><a className="button main" href={library.deleted.some(({ id }) => nameIn(id) === at) ? '/media/deleted' : '/media'}>Media</a></div>
    return <div className="details media-screen" {...takes}>
      {one ? <One key={one.id} one={one} all={library!.media} failure={failure} adding={adding.left} failures={adding.failures} busy={busy} remove={() => act(() => call('delete_media', { media: one.id }), () => go('/media'))} look={look} off={<OutOfDate off={off} />} /> : <><p className="crumb"><a href="/media">Media</a></p>{off ? <OutOfDate off={off} /> : <div className="columns"><div className="waiting" /></div>}</>}
    </div>
  }
  const all = library?.media ?? []
  const unused = all.filter(({ usedOn }) => !usedOn.length)
  const uses = all.flatMap((one) => one.usedOn.filter(({ shows }) => shows !== undefined).map((use) => ({ one, use, key: `${one.id} ${use.id}` })))
  const blank = uses.filter(({ use, key }) => use.undescribed || kept.has(key))
  const many = { '': all.length + inCode.length, 'in-code': inCode.length, 'no-description': uses.filter(({ use }) => use.undescribed).length, 'not-used': unused.length, deleted: library?.deleted.length ?? 0 }
  const words = find.trim().toLowerCase()
  const shown = (view === 'not-used' ? unused : view === 'in-code' ? [] : all).filter((one) => !words || `${one.name} ${one.usedOn.map(({ title, shows }) => `${title} ${shows ?? ''}`).join(' ')}`.toLowerCase().includes(words))
  const codeShown = view === '' || view === 'in-code' ? inCode.filter((one) => !words || one.file.toLowerCase().includes(words)) : []
  const none = !!library && (view === '' ? !all.length && !inCode.length : view === 'in-code' ? !inCode.length : view === 'no-description' ? !blank.length : view === 'not-used' ? !unused.length : !library.deleted.length)
  const tick = (id: string) => setTicked((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next })
  return (
    <div className="list-screen media-screen" aria-busy={!library && !off} {...takes}>
      <header><h1>Media</h1><div className="actions">{view === 'no-description' && kept.size > 0 && <a className="button" href="/publish">Review and publish</a>}<FileButton label="Add pictures" main many {...adding} /></div></header>
      <nav className="views" aria-label="Media">{VIEWS.map(([key, label]) => <a key={key} href={key ? `/media/${key}` : '/media'} aria-current={view === key ? 'page' : undefined}>{label}{library && <span className="many" data-bad={key === 'no-description' && many[key] > 0 || undefined}>{many[key]}</span>}</a>)}</nav>
      <div className="over-table">
        {adding.failures.length > 0 && <Notice tone="stop" title={adding.failures.length === 1 ? 'One picture wasn’t added' : `${adding.failures.length} pictures weren’t added`}>{adding.failures.map((one) => <p key={one}>{one}</p>)}</Notice>}
        {library ? <OutOfDate off={off} /> : off && <Notice tone="stop" title="The pictures didn’t load"><p>{off.message} The ones on the website are fine.</p></Notice>}
        {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      </div>
      {!library ? !off && <div className="wall-of" aria-busy="true"><ul className="wall">{[1.75, 2, 1.15, 1.1, 1.2, 1].map((shape, index) => <li key={index} style={{ '--shape': shape } as CSSProperties}><div className="waiting" /></li>)}</ul></div>
        : none ? <div className="empty">{view === '' && <Art name="tray" />}<strong>{NONE[view][0]}</strong><p>{NONE[view][1]}</p></div>
        : view === 'no-description' ? (
          <div className="wall-of">
            <p>{many[view] === 0 ? 'All of them say what they show now. They go live with their pages.' : `${many[view] === 1 ? 'One picture is' : `These ${many[view]} are`} on a page without saying what it shows. People who can’t see it get nothing, and image search skips it.`}</p>
            <div className="descriptions">{blank.map(({ one, use, key }) => <Description key={key} one={one} use={use} big look={look} typed={() => setKept((now) => (now.has(key) ? now : new Set([...now, key])))} />)}</div>
            <div className="join"><Icon name="agent" /><div><strong>Or have an agent write them</strong><p className="help">It looks at each picture and the words around it. You read them before they go live.</p></div><Copy text={ASK} label="Copy what to ask" /></div>
          </div>
        ) : view === 'deleted' ? (
          <div className="wall-of"><ul className="settings deleted-ones">{library.deleted.map((one) => <li key={one.id}><img src={small(one.id)} alt="" loading="lazy" /><div><strong>{one.name}</strong><span>{shape(one.id)}, {weight(one.bytes)}</span></div><button type="button" className="button" disabled={busy} aria-label={`Bring back ${one.name}`} onClick={() => act(() => call('undelete_media', { media: one.id }))}>Bring it back</button></li>)}</ul></div>
        ) : <>
          <div className="table-tools"><label className="find"><Icon name="search" /><input type="search" value={find} placeholder="Find a picture" aria-label="Find a picture" onChange={({ target }) => setFind(target.value)} /></label><span className="when only-wide">{view === 'not-used' ? 'No page shows these. Tick some to clear them out.' : view === 'in-code' ? 'These change in the website’s code, not here' : 'Drop pictures anywhere here to add them'}</span></div>
          <div className="wall-of">
            <ul className="wall">{shown.map((one) => <li key={one.id} style={{ '--shape': one.width / one.height } as CSSProperties} data-on={ticked.has(one.id) || undefined}>
              <a href={pathOf(one.id)} data-drawing={isDrawing(one.id) || undefined} aria-label={`Open ${one.name}`}><img src={small(one.id)} alt="" loading="lazy" /></a>
              {view === 'not-used' && <input type="checkbox" aria-label={`Tick ${one.name}`} checked={ticked.has(one.id)} onChange={() => tick(one.id)} />}
              <strong title={one.name}>{one.name}</strong>
              <span>{one.usedOn.some(({ undescribed }) => undescribed) ? <em>No description</em> : one.usedOn.length ? <>On {one.usedOn[0]!.title}{one.usedOn.length > 1 && ` and ${one.usedOn.length - 1} more`}</> : 'Not used'}</span>
            </li>)}{codeShown.map((one) => <InWall key={one.file} one={one} />)}</ul>
            {!!library.moreInCode && !words && view !== 'not-used' && <p className="help">The code has {library.moreInCode} more, and only the first {inCode.length} show here.</p>}
            {!shown.length && !codeShown.length && <p className="help">No picture has that in its name, its pages or its description.</p>}
          </div>
          {ticked.size > 0 && <div className="with-ticked" role="toolbar" aria-label="With what’s ticked"><span>{ticked.size} ticked</span><button type="button" className="button" disabled={busy} onClick={() => act(async () => { for (const id of ticked) { await call('delete_media', { media: id }); setTicked((now) => new Set([...now].filter((each) => each !== id))) } })}>Delete {ticked.size}</button><button type="button" className="button" aria-label="Untick all" onClick={() => setTicked(new Set())}><Icon name="close" /></button></div>}
        </>}
    </div>
  )
}

/** What a picture shows on one page. It goes in that page's draft a moment after someone stops typing. */
function Description({ one, use, big, look, typed: told }: { one: Picture; use: Use; /** With the picture beside it. */ big?: boolean; look: () => Promise<void>; typed?: () => void }) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const [typed, setTyped] = useState<string>()
  const [state, setState] = useState<'saving' | 'saved' | ApiError>()
  const now = useRef<{ /** What isn't saved yet. */ next?: string | undefined; sending?: boolean; timer?: ReturnType<typeof setTimeout>; gone?: boolean; tries: number }>({ tries: 0 })
  /** One at a time, so the last words always win. What didn't save is tried again, also after someone left the screen. */
  const save = () => {
    const at = now.current
    clearTimeout(at.timer)
    if (at.next === undefined || at.sending) return
    const shows = at.next
    at.next = undefined
    at.sending = true
    setState('saving')
    call('describe_media', { media: one.id, page: use.id, shows }).then(() => { at.tries = 0; void look(); if (at.next === undefined) setState('saved') }, (error: ApiError) => {
      at.next ??= shows
      setState(error)
      if (++at.tries < (at.gone ? 5 : 100)) at.timer = setTimeout(save, 5000)
    }).finally(() => { at.sending = false; if (at.next !== undefined && !at.tries) save() })
  }
  const latest = useRef(save)
  latest.current = save
  useEffect(() => {
    const at = now.current
    at.gone = false
    const leaving = (event: BeforeUnloadEvent) => { if (at.next !== undefined || at.sending) event.preventDefault() }
    addEventListener('beforeunload', leaving)
    return () => { removeEventListener('beforeunload', leaving); at.gone = true; latest.current() }
  }, [])
  const type = (words: string) => { told?.(); setTyped(words); now.current.next = words; now.current.tries = 0; setState(undefined); clearTimeout(now.current.timer); now.current.timer = setTimeout(() => latest.current(), 800) }
  /** The box goes back to what the draft says once that has what was typed, but never while the cursor is in it. */
  const settle = () => { if (typed !== undefined && now.current.next === undefined && !now.current.sending && document.activeElement !== box.current && typed.replaceAll(/\s+/g, ' ').trim() === (use.shows ?? '')) setTyped(undefined) }
  useEffect(settle)
  const page = <a href={pagePath(use.id)}>{use.title}</a>
  return (
    <div className="description" data-big={big || undefined}>
      {big && <a className="its-picture" href={pathOf(one.id)} aria-label={`Open ${one.name}`}><img src={small(one.id)} alt="" loading="lazy" /></a>}
      <div className="field">
        <label htmlFor={id}>On {page}</label>
        <textarea ref={box} id={id} rows={2} value={typed ?? use.shows ?? ''} aria-label={`What ${one.name} shows on ${use.title}`} placeholder="Describe the job it does on the page, in a sentence" onChange={({ target }) => type(target.value)} onBlur={() => { save(); requestAnimationFrame(settle) }} />
        <p className="help" role="status">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved to the draft' : state ? <span className="trouble">{state.message} {state.code === 'invalid' ? '' : 'Your words are still here, and Wiblet tries again.'}</span> : use.undescribed && !typed ? <em>{use.shows ? 'It’s there more than once, and not every one says it' : 'No description yet'}</em> : ''}</p>
      </div>
    </div>
  )
}

function Rename({ one, shut, done }: { one: Picture; shut: () => void; done: () => void }) {
  const [name, setName] = useState(one.name)
  const [failure, setFailure] = useState<ApiError>()
  return (
    <Panel title="Rename this picture" shut={shut}>
      <form onSubmit={(event) => { event.preventDefault(); call('rename_media', { media: one.id, name }).then(done, setFailure) }}>
        <div>
          <div className="field"><label htmlFor="picture-name">Name</label><p className="help" id="picture-name-help">For finding it here. Its address stays as it is, so no page changes.</p><input id="picture-name" value={name} autoComplete="off" maxLength={100} aria-describedby="picture-name-help" onChange={({ target }) => setName(target.value)} /></div>
          {failure && <p className="trouble" role="alert">{failure.message}</p>}
        </div>
        <div className="actions"><button type="submit" className="button main" disabled={!name.trim() || name.trim() === one.name}>Save</button><button type="button" className="button" onClick={shut}>Cancel</button></div>
      </form>
    </Panel>
  )
}

function One({ one, all, failure, adding, failures, busy, remove, look, off }: { one: Picture; all: Picture[]; failure: ApiError | undefined; /** Pictures that were dropped here, and what went wrong with them. */ adding: number; failures: string[]; busy: boolean; remove: () => void; look: () => Promise<void>; off: ReactNode }) {
  const [naming, setNaming] = useState(false)
  const at = all.indexOf(one)
  const copies = mediaFiles(one.id).slice(1).map((name) => /\.(\d+)\.\w+$/.exec(name)?.[1]).filter(Boolean)
  const beside = (to: Picture | undefined, label: string, icon: 'up' | 'down') => (to ? <a className="button calm small" href={pathOf(to.id)} aria-label={label} title={label}><Icon name={icon} /></a> : <span className="button calm small" aria-disabled="true"><Icon name={icon} /></span>)
  const described = one.usedOn.filter(({ shows }) => shows !== undefined)
  const before = one.usedOn.filter(({ onlyLive }) => onlyLive)
  const others = one.usedOn.filter(({ shows, onlyLive }) => shows === undefined && !onlyLive)
  return <>
    <p className="crumb"><a href="/media">Media</a> <span aria-hidden="true">/</span> <span>{one.name}</span><span className="neighbours">{at + 1} of {all.length} {beside(all[at - 1], 'The one before', 'up')}{beside(all[at + 1], 'The next one', 'down')}</span></p>
    <header><h1>{one.name}</h1><div className="actions"><button type="button" className="button" onClick={() => setNaming(true)}>Rename</button><a className="button" href={`/media/${one.id}`} download={one.id}>Download</a></div></header>
    {naming && <Rename one={one} shut={() => setNaming(false)} done={() => { void look().then(() => setNaming(false)) }} />}
    {off}
    {adding > 0 && <p className="when only-adding" role="status">Adding {adding} to the library…</p>}
    {failures.length > 0 && <Notice tone="stop" title="Not every picture was added">{failures.map((one) => <p key={one}>{one}</p>)}</Notice>}
    {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
    <div className="columns" data-under>
      <div>
        <div className="stage" data-drawing={isDrawing(one.id) || undefined}><img src={`/media/${one.id}`} alt={described[0]?.shows || one.name} style={{ aspectRatio: `${one.width} / ${one.height}` }} /></div>
        <h2>Where it’s used</h2>
        {one.usedOn.length ? <>
          {described.length > 0 && <div className="descriptions">{described.map((use) => <Description key={use.id} one={one} use={use} look={look} />)}</div>}
          {others.length > 0 && <p className="after">{described.length ? 'It’s also on' : 'It’s on'} {others.map((use, index) => <span key={use.id}>{index > 0 && ', '}<a href={pagePath(use.id)}>{use.title}</a></span>)}, where it’s only decoration or comes from the website’s code.</p>}
          {before.length > 0 && <p className="after">Visitors still see it on {before.map((use, index) => <span key={use.id}>{index > 0 && ', '}<a href={pagePath(use.id)}>{use.title}</a></span>)}, until the draft without it goes live.</p>}
          {described.length > 0 && <p className="help after">What it shows is kept on each page, so it can say something different on each. It saves to that page’s draft.</p>}
        </> : <><p className="help">No page shows it. You can delete it, and bring it back later.</p><button type="button" className="button after" disabled={busy} onClick={remove}>Delete it</button></>}
      </div>
      <div className="about">
        <dl className="facts">
          <Fact name="Kind">{(/\.(\w+)$/.exec(one.id)?.[1] ?? '').replace('jpg', 'jpeg').toUpperCase().replace('WEBP', 'WebP')}</Fact>
          <Fact name="Size"><span className="path">{shape(one.id)}</span></Fact>
          <Fact name="Weight">{weight(one.bytes)}</Fact>
          <Fact name="Copies">{isDrawing(one.id) ? 'None. It’s sharp at any size' : copies.length ? <><span className="path">{copies.join(', ')}</span> wide, made by Wiblet for smaller screens</> : 'None. It’s small enough'}</Fact>
          <Fact name="Added"><span title={exactly(one.addedAt)}>{ago(one.addedAt)}</span>, by {one.addedBy}</Fact>
        </dl>
        {one.usedOn.length > 0 && <p className="help after">It can’t be deleted while a page shows it.</p>}
      </div>
    </div>
  </>
}

/** The part of a form that holds one picture. What's inside it only shows once there is one. */
export function PictureBox({ value, shelf, choose, children }: { value: MediaChoice; shelf?: boolean | undefined; choose: (value: MediaChoice) => void; children: ReactNode }) {
  const [library, setLibrary] = useState<Library>()
  const [failure, setFailure] = useState<ApiError>()
  const pick = (id: string) => { setLibrary(undefined); choose({ id, alt: id === value.id ? value.alt : '' }) }
  const adding = useAdding(pick)
  const show = () => { if (library) return setLibrary(undefined); setFailure(undefined); call('list_media', {}).then(setLibrary, setFailure) }
  useEffect(() => { if (shelf) show() }, [])
  return (
    <div className="picture">
      {value.id && <img src={`/media/${value.id}`} alt={value.alt} />}
      <div className="actions">
        <button type="button" className="button" aria-expanded={!!library} onClick={show}>{value.id ? 'Change' : 'Choose from media'}</button>
        <FileButton label="Add a picture" {...adding} />
        {value.id && <button type="button" className="tool" aria-label="Remove the picture" title="Remove the picture" onClick={() => choose({ id: '', alt: '' })}><Icon name="remove" /></button>}
      </div>
      {[...adding.failures, ...(failure ? [failure.message] : [])].map((one) => <p key={one} className="trouble" role="alert">{one}</p>)}
      {library && (library.media.length
        ? <ul className="shelf">{library.media.map((one) => <li key={one.id}><button type="button" aria-label={one.name} title={one.name} aria-pressed={one.id === value.id} onClick={() => pick(one.id)}><img src={small(one.id)} alt="" loading="lazy" /></button></li>)}</ul>
        : <p className="none">There are no pictures yet. Add one from this computer.</p>)}
      {value.id && children}
    </div>
  )
}
