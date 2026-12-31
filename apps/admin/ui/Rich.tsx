// Rich text's own parts of the screen: the bar that formats words, what a picture in it shows, and the box for it in the form.
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { isSafeHref } from 'wiblet/content'
import { call } from './api.ts'
import type { Editing } from './Fields.tsx'
import { add, PictureBox } from './Media.tsx'
import { Icon } from './parts.tsx'
import { RichEditor, type Look, type TableChange, type Turn } from './rich-editor.ts'

const COMMAND = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
const LOOKS: [Look, string, string, ReactNode][] = [['strong', 'Bold', 'B', <b key="b">B</b>], ['em', 'Italic', 'I', <i key="i">I</i>], ['code', 'Code', 'E', <Icon key="code" name="code" />]]
const TURNS: [Turn, string, ReactNode][] = [
  ['h2', 'Heading', <b key="h2">H2</b>], ['h3', 'Smaller heading', <b key="h3">H3</b>], ['bullets', 'List', <Icon key="bullets" name="bullets" />], ['numbers', 'Numbered list', <Icon key="numbers" name="numbers" />], ['quote', 'Quote', <Icon key="quote" name="quote" />],
]
const LINE: typeof TURNS = [['code_block', 'Block of code', <Icon key="code_block" name="code_block" />], ['table', 'Table', <Icon key="table" name="table" />], ['rule', 'Line across the page', <Icon key="rule" name="rule" />]]

const IN_TABLE: [TableChange, string, ReactNode][] = [
  ['row', 'Add a row under this one', <Icon key="row" name="add_row" />], ['column', 'Add a column after this one', <Icon key="column" name="add_column" />],
  ['no_row', 'Delete this row', <Icon key="no_row" name="no_row" />], ['no_column', 'Delete this column', <Icon key="no_column" name="no_column" />], ['no_table', 'Delete the table', <Icon key="no_table" name="remove" />],
]

/** Adds a picture to the library for an editor, and says so if that didn't work. */
export const pictureFor = (say: (message: string) => void) => async (file: File) => { try { return (await add(file)).id } catch (error) { say((error as Error).message); return undefined } }

/** What can be done to the words that are selected, or on an empty line. */
export function FormatBar({ editor, on, asking, ask, addPicture }: { editor: RichEditor; on: 'words' | 'line' | 'table' | 'all'; asking: boolean; ask: (asking: boolean) => void; addPicture: () => void }) {
  if (asking) return <LinkTo editor={editor} done={() => ask(false)} />
  // The cursor stays where it is, so a button never takes it.
  const button = (key: string, label: string, inside: ReactNode, pressed: boolean | undefined, able: boolean, act: () => void) => <button key={key} type="button" className="tool" aria-label={label} title={label} aria-pressed={pressed} disabled={!able} onMouseDown={(event) => event.preventDefault()} onClick={act}>{inside}</button>
  const table = IN_TABLE.map(([what, label, inside]) => button(what, label, inside, undefined, true, () => editor.table(what)))
  const inTable = editor.is('table')
  const turns = (some: typeof TURNS) => some.map(([turn, label, inside]) => button(turn, label, inside, turn === 'rule' ? undefined : editor.is(turn), editor.can(turn) && !inTable, () => editor.turn(turn)))
  const inCode = editor.is('code_block')
  const groups = [
    ...(on === 'line' ? [] : [[...LOOKS.map(([look, label, letter, inside]) => button(look, `${label} (${COMMAND}${letter})`, inside, editor.has(look), !inCode, () => editor.look(look))), button('link', `Link (${COMMAND}K)`, <Icon name="link" />, editor.link !== undefined, editor.canLink, () => ask(true))]]),
    ...(inTable ? [table] : []),
    ...(on === 'table' || on === 'words' && inTable ? [] : [turns(TURNS)]),
    ...(on === 'words' || on === 'table' ? [] : [[...turns(LINE), button('picture', 'Picture', <Icon name="media" />, undefined, !inCode && !inTable, addPicture)]]),
  ]
  return <div className="format" role="toolbar" aria-label="Formatting">{groups.map((group, index) => <span key={index}>{group}</span>)}</div>
}

/** Where the selected words lead. */
function LinkTo({ editor, done }: { editor: RichEditor; done: () => void }) {
  const [href, setHref] = useState(editor.link ?? '')
  const [places, setPlaces] = useState<{ path: string; title: string }[]>([])
  const [wrong, setWrong] = useState(false)
  const id = useId()
  useEffect(() => { call('list_pages', {}).then(({ pages }) => setPlaces(pages), () => {}) }, [])
  const put = (to: string | undefined) => { editor.setLink(to); done() }
  const save = () => {
    const given = href.trim()
    // People leave out the https:// all the time.
    const to = /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(given) ? `https://${given}` : /^[^\s@/:]+@[^\s@/]+\.\w+$/.test(given) ? `mailto:${given}` : given
    if (!to) return put(undefined)
    if (isSafeHref(to)) put(to); else setWrong(true)
  }
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') save(); else { done(); editor.view.focus() }
  }
  return (
    <div className="format link-to" role="group" aria-label="Link" onKeyDown={key}>
      <input autoFocus aria-label="Goes to" aria-invalid={wrong || undefined} aria-describedby={wrong ? `${id}-wrong` : undefined} placeholder="https:// or /a-page" list={id} value={href} spellCheck={false} autoCapitalize="none" onChange={({ target }) => { setHref(target.value); setWrong(false) }} />
      <datalist id={id}>{places.map(({ path, title }) => <option key={path} value={path}>{title}</option>)}</datalist>
      <button type="button" className="button" onClick={save}>Link</button>
      {editor.link !== undefined && <button type="button" className="tool" aria-label="Take the link off" title="Take the link off" onClick={() => put(undefined)}><Icon name="remove" /></button>}
      {wrong && <p className="trouble" role="alert" id={`${id}-wrong`}>Start with https://, or with / for a page on this website.</p>}
    </div>
  )
}

/** A picture in some rich text: which one, what it shows and the words under it. */
export function PictureParts({ editor }: { editor: RichEditor }) {
  const id = useId()
  const now = editor.picture
  if (!now) return null
  const words = (name: 'alt' | 'caption') => <OwnWords id={`${id}-${name}`} value={now[name]} give={(next) => editor.setPicture({ ...now, [name]: next })} />
  return (
    <PictureBox value={now} choose={({ id, alt }) => editor.setPicture({ ...now, id, alt })}>
      <div>
        <label htmlFor={`${id}-alt`}>What it shows</label>
        <p className="help">For people who can’t see it, and for search engines.</p>
        {words('alt')}
        <label htmlFor={`${id}-caption`}>Words under it <span className="optional">(optional)</span></label>
        {words('caption')}
      </div>
    </PictureBox>
  )
}
/** Shows what was typed at once. The editor's own word on it comes a moment later. */
function OwnWords({ id, value, give }: { id: string; value: string; give: (value: string) => void }) {
  const [mine, setMine] = useState(value)
  useEffect(() => setMine(value), [value])
  return <input id={id} value={mine} onChange={({ target }) => { setMine(target.value); give(target.value) }} />
}
/** Choosing a picture to put in. */
export const AddPicture = ({ editor, done }: { editor: RichEditor; done: () => void }) => <PictureBox value={{ id: '', alt: '' }} shelf choose={({ id }) => { if (id) editor.addPicture(id); done() }}>{null}</PictureBox>

/** The same rich text in the form, where it looks plain. */
export function RichBox({ at, label, editing: { draft, view, others }, ...about }: { at: string; label: string; editing: Editing; 'aria-invalid'?: boolean | undefined; 'aria-describedby'?: string }) {
  const place = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<RichEditor>()
  const [, draw] = useReducer((count: number) => count + 1, 0)
  const [asking, ask] = useState(false)
  const [adding, setAdding] = useState(false)
  const [said, say] = useState('')
  const [used, setUsed] = useState(false)
  const shared = view.rich.get(at)
  const people = others.flatMap(({ id, name, colour, cursor, at, from }) => (cursor?.rich === shared && shared ? [{ id, name, who: colour ?? name, at, from }] : []))
  const latest = useRef(people)
  latest.current = people
  useLayoutEffect(() => {
    if (!shared) return
    const holder = place.current!.appendChild(document.createElement('div'))
    let soon: ReturnType<typeof setTimeout> | undefined
    const made = new RichEditor(holder, shared, {
      went: (inside) => { if (inside) setUsed(true) }, at: (where, from) => draft.atRich(where, from), back: (again) => draft.back(again), askLink: () => { if (made.canLink) ask(true) }, say, addPicture: pictureFor(say),
      changed: () => { soon ??= setTimeout(() => { soon = undefined; draw() }) },
    }, { people: () => latest.current, label })
    setEditor(made)
    return () => { clearTimeout(soon); made.stop(); holder.remove(); setEditor(undefined) }
  }, [shared])
  useLayoutEffect(() => { for (const [name, value] of Object.entries(about)) if (value === undefined) editor?.view.dom.removeAttribute(name); else editor?.view.dom.setAttribute(name, String(value)) })
  const where = JSON.stringify(people)
  useEffect(() => { editor?.drawCursors() }, [where, editor])
  return (
    <div className="rich">
      {editor && <FormatBar editor={editor} on="all" asking={asking} ask={ask} addPicture={() => setAdding(!adding)} />}
      <div ref={place} />
      {editor && adding && <AddPicture editor={editor} done={() => { setAdding(false); editor.view.focus() }} />}
      {editor?.picture && used && !adding && <PictureParts editor={editor} />}
      {said && <p className="help" role="status">{said}</p>}
    </div>
  )
}
