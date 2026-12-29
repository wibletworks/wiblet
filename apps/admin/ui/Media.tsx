import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { MediaField } from 'wiblet'
import { mediaFiles, mediaSize, type MediaChoice } from 'wiblet/content'
import { call, type Answer, type ApiError } from './api.ts'
import { Icon, Notice, useRepeating } from './parts.tsx'

type Library = Answer<'list_media'>
const TAKES = '.jpg,.jpeg,.png,.webp,.gif,.avif'
const LARGEST = 20_000_000

const weight = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)
const shape = (id: string) => { const { width, height } = mediaSize(id); return `${width} × ${height}` }

/** The narrowest copy, which is plenty for a small square. */
const small = (id: string) => `/media/${mediaFiles(id)[1] ?? id}`

async function add(file: File) {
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

export function MediaScreen() {
  const [library, setLibrary] = useState<Library>()
  const [failure, setFailure] = useState<ApiError>()
  const [over, setOver] = useState(false)
  const refresh = () => call('list_media', {}).then((answer) => { setLibrary(answer); setFailure(undefined) }, setFailure)
  useRepeating(() => void refresh(), 5)
  const adding = useAdding(() => void refresh())
  const act = (name: 'delete_media' | 'undelete_media', media: string) => void call(name, { media }).then(refresh, setFailure)
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    if (!adding.left && event.dataTransfer.files.length) void adding.start([...event.dataTransfer.files])
  }

  return (
    <div className="screen media-screen" data-over={over || undefined} aria-busy={!library && !failure} onDragOver={(event) => { event.preventDefault(); setOver(true) }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false) }} onDrop={drop}>
      <div className="top"><h1>Media</h1><FileButton label="Add pictures" main many {...adding} /></div>
      {adding.failures.length > 0 && <Notice tone="stop" title={adding.failures.length === 1 ? 'One picture wasn’t added' : `${adding.failures.length} pictures weren’t added`}>{adding.failures.map((one) => <p key={one}>{one}</p>)}</Notice>}
      {failure && <Notice tone="stop" title="That didn’t work"><p>{failure.message}</p></Notice>}
      {!library ? !failure && <div className="waiting" /> : library.media.length ? (
        <ul className="media">
          {library.media.map((one) => (
            <li key={one.id}>
              <img src={small(one.id)} alt="" loading="lazy" />
              <strong title={one.name}>{one.name}</strong>
              <span>{shape(one.id)}, {weight(one.bytes)}</span>
              {one.usedOn.length
                ? <span>On {one.usedOn.map((use, index) => <span key={use.id}>{index > 0 && ', '}<a href={`/pages/${encodeURIComponent(use.id)}`}>{use.title}</a></span>)}</span>
                : <span className="unused">Not used <button type="button" className="tool" aria-label={`Delete ${one.name}`} title="Delete" onClick={() => act('delete_media', one.id)}><Icon name="remove" /></button></span>}
            </li>
          ))}
        </ul>
      ) : <div className="empty"><strong>No pictures yet</strong><p>Add some here, or drop them anywhere on this screen. You can also add one while you edit a page that takes a picture.</p></div>}
      {!!library?.deleted.length && (
        <details className="deleted">
          <summary>Deleted ({library.deleted.length})</summary>
          <ul>{library.deleted.map((one) => <li key={one.id}><span>{one.name}</span><button type="button" className="button" onClick={() => act('undelete_media', one.id)}>Bring this back</button></li>)}</ul>
        </details>
      )}
    </div>
  )
}

/** The part of a form that holds one picture. */
export function PictureBox({ id, field, value, about, shelf, onChange }: { id: string; field: MediaField; value: MediaChoice; about: object; shelf?: boolean | undefined; onChange: (value: MediaChoice) => void }) {
  const [library, setLibrary] = useState<Library>()
  const [failure, setFailure] = useState<ApiError>()
  const choose = (chosen: string) => { setLibrary(undefined); onChange({ id: chosen, alt: chosen === value.id ? value.alt : '' }) }
  const adding = useAdding(choose)
  const show = () => { if (library) return setLibrary(undefined); setFailure(undefined); call('list_media', {}).then(setLibrary, setFailure) }
  useEffect(() => { if (shelf) show() }, [])
  return (
    <div className="picture">
      {value.id && <img src={`/media/${value.id}`} alt={value.alt} />}
      <div className="actions">
        <button type="button" className="button" aria-expanded={!!library} onClick={show}>{value.id ? 'Change' : 'Choose from media'}</button>
        <FileButton label="Add a picture" {...adding} />
        {value.id && <button type="button" className="tool" aria-label="Remove the picture" title="Remove the picture" onClick={() => onChange({ id: '', alt: '' })}><Icon name="remove" /></button>}
      </div>
      {[...adding.failures, ...(failure ? [failure.message] : [])].map((one) => <p key={one} className="trouble" role="alert">{one}</p>)}
      {library && (library.media.length
        ? <ul className="shelf">{library.media.map((one) => <li key={one.id}><button type="button" aria-label={one.name} title={one.name} aria-pressed={one.id === value.id} onClick={() => choose(one.id)}><img src={small(one.id)} alt="" loading="lazy" /></button></li>)}</ul>
        : <p className="none">There are no pictures yet. Add one from this computer.</p>)}
      {value.id && !field.decorative && (
        <div>
          <label htmlFor={id}>What it shows</label>
          <p className="help" id={`${id}-alt-help`}>For people who can’t see it, and for search engines.</p>
          <input id={id} value={value.alt} {...about} aria-describedby={`${id}-alt-help ${id}-problem`} onChange={(event) => onChange({ ...value, alt: event.target.value })} />
        </div>
      )}
    </div>
  )
}
