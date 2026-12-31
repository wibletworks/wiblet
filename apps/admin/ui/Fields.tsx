import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Content, Field, Fields, ListField, NumberField, SectionsField } from 'wiblet'
import { isDay, isMany, itemFields, numberIn, sameContent, type ContentProblem, type MediaChoice } from 'wiblet/content'
import { isSetting } from 'wiblet/settings'
import type { Choice } from '../src/operations.ts'
import { movedEnds, typed, type View } from '../src/shared.ts'
import { PictureBox } from './Media.tsx'
import { Icon } from './parts.tsx'
import { RichBox } from './Rich.tsx'
import type { Other, SharedDraft } from './shared-draft.ts'

/** What every part of a form needs. The view is what this drawing of the form shows, so a change always goes to what the person saw. */
export interface Editing {
  draft: SharedDraft
  view: View
  others: Other[]
  problems: ContentProblem[]
  choices: Record<string, Choice[]>
}

/** The form for a page, made from the fields in its code. */
export function Form({ fields, content, at = '', editing }: { fields: Fields; content: Content; at?: string; editing: Editing }) {
  return <>{Object.entries(fields).map(([name, field]) => <OneField key={name} field={field} value={content[name]} at={at + name} editing={editing} />)}</>
}

interface OneProps<F, V> { field: F; value: V; at: string; editing: Editing }

export function OneField(props: OneProps<Field, unknown> & { /** Shows the media library at once. */ shelf?: boolean }) {
  const { field, value, at, editing: { draft } } = props
  // Only a field of the page itself has words in the code.
  if (at.includes('.')) return <Box {...props} />
  const one = draft.newWords(at)
  const settle = (from: Element, take: boolean) => { draft.settleWords(at, take); from.closest('.whole')?.querySelector<HTMLElement>('input, textarea, select, [contenteditable], button')?.focus() }
  // The box stays the same one whatever's under it, so nobody loses the cursor while they type.
  return (
    <div className="whole">
      <Box {...props} />
      {one ? <NewWords said={one.said} label={field.label} kind={field.kind} choose={settle} />
        : isSetting(field) && !sameContent(value, field.start) && <button type="button" className="plain" aria-label={`${field.label}: go back to ${startIn(field)}`} onClick={() => draft.reset(at)}>Go back to {startIn(field)}</button>}
    </div>
  )
}
/** Says that the code has other words now for a field that someone changed here. Nothing changes until someone chooses, and nothing waits for it. */
function NewWords({ said, label, kind, choose }: { said: string; label: string; kind: Field['kind']; choose: (from: Element, take: boolean) => void }) {
  return (
    <div className="says-now" role="group" aria-label={`${label}: the code says something new`}>
      <p>The code says something new here. Yours stays until you choose.</p>
      <p className="said">{said || <span className="when">Nothing</span>}</p>
      <div className="actions"><button type="button" className="button small" onClick={({ currentTarget }) => choose(currentTarget, false)}>Keep ours</button><button type="button" className="button small" onClick={({ currentTarget }) => choose(currentTarget, true)}>{takeIt(kind)}</button></div>
    </div>
  )
}
export const takeIt = (kind: Field['kind']) => (/ext$/.test(kind) || kind === 'link' ? 'Take the new words' : 'Take the new one')
/** What a setting started with, in a few words. */
function startIn(field: Field & { start: unknown }): string {
  const { start } = field
  if (field.kind === 'toggle') return start ? 'on' : 'off'
  const words = field.kind === 'choice' ? (field.options as Record<string, string>)[start as string] : typeof start === 'string' || typeof start === 'number' ? String(start) : undefined
  return !words ? words === undefined && start && !sameContent(start, { id: '', alt: '' }) ? 'what it started with' : 'nothing' : words.length > 60 ? 'the first words' : `“${words}”`
}

function Box({ field, value, at, shelf, editing }: OneProps<Field, unknown> & { shelf?: boolean }) {
  const id = useId()
  const { draft, view, others, problems, choices } = editing
  /** Someone pressed what's worth thinking about first. */
  const [asking, setAsking] = useState(false)
  if (isMany(field)) return <ListBox field={field} value={value as Content[]} at={at} editing={editing} />
  const problem = problems.find((one) => one.field === at)?.message
  const about = { 'aria-invalid': problem ? true : undefined, 'aria-describedby': `${id}-help ${id}-problem` }
  const label = <Label field={field} here={others.filter(({ cursor }) => cursor && (cursor.path === at || cursor.path === `${at}.href` || cursor.path === `${at}.alt`))} />
  const help = field.help && <p className="help" id={`${id}-help`}>{field.help}</p>
  if (field.kind === 'link') return (
    <fieldset className="field" data-field={at}>
      <legend>{label}</legend>
      {help}
      <div className="link">
        <label htmlFor={`${id}-words`}>Words</label>
        <Words id={`${id}-words`} {...about} path={at} editing={editing} />
        <label htmlFor={`${id}-to`}>Goes to</label>
        <Words id={`${id}-to`} {...about} path={`${at}.href`} editing={editing} address />
      </div>
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </fieldset>
  )
  if (field.kind === 'media') return (
    <fieldset className="field" data-field={at}>
      <legend>{label}</legend>
      {help}
      <PictureBox value={value as MediaChoice} shelf={shelf} choose={(next) => draft.set(view, at, next)}>
        {!field.decorative && (
          <div>
            <label htmlFor={id}>What it shows</label>
            <p className="help" id={`${id}-alt-help`}>For people who can’t see it, and for search engines.</p>
            <Words id={id} {...about} aria-describedby={`${id}-alt-help ${id}-problem`} path={`${at}.alt`} editing={editing} />
          </div>
        )}
      </PictureBox>
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </fieldset>
  )
  if (field.kind === 'toggle') return (
    <div className="field toggle" data-field={at}>
      <input id={id} type="checkbox" checked={value === true} {...about} onChange={({ target }) => (target.checked && field.sure ? setAsking(true) : (setAsking(false), draft.set(view, at, target.checked)))} />
      <label htmlFor={id}>{label}</label>
      {help}
      {asking && value !== true && <div className="sure" role="alertdialog" aria-label={field.label}><p>{field.sure}</p><button type="button" className="button stop" onClick={() => { setAsking(false); draft.set(view, at, true) }}>Yes, turn it on</button><button type="button" className="button" autoFocus onClick={() => setAsking(false)}>Cancel</button></div>}
    </div>
  )
  if (field.kind === 'richText') return (
    <fieldset className="field" data-field={at}>
      <legend>{label}</legend>
      {help}
      <RichBox {...about} at={at} label={field.label} editing={editing} />
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </fieldset>
  )
  if (field.kind === 'date' || field.kind === 'number' || field.kind === 'choice') return (
    <div className="field short" data-field={at}>
      <label htmlFor={id}>{label}</label>
      {help}
      {field.kind === 'date' ? <DayBox key={at} id={id} value={value as string} about={about} problem={problem} onChange={(next) => draft.set(view, at, next)} />
        : field.kind === 'number' ? <NumberBox key={at} id={id} field={field} value={value as number | ''} about={about} problem={problem} onChange={(next) => draft.set(view, at, next)} />
          : (
            <div className={field.colours && 'colour'}>
              {field.colours && <i style={{ background: (field.colours as Record<string, string>)[value as string] }} />}
              <select id={id} value={value as string} {...about} onChange={(event) => draft.set(view, at, event.target.value)}>
                {field.optional && <option value="">None</option>}
                {Object.entries(field.options).map(([name, words]) => <option key={name} value={name}>{words}</option>)}
              </select>
            </div>
          )}
      {field.kind === 'choice' && <Trouble id={`${id}-problem`}>{problem}</Trouble>}
    </div>
  )
  const text = value as string
  return (
    <div className="field" data-field={at}>
      <label htmlFor={id}>{label}</label>
      {help}
      {field.kind === 'entry' ? <Picker id={id} value={text} about={about} choices={choices[field.collection] ?? []} onChange={(next) => draft.set(view, at, next)} />
        : <Words id={id} {...about} path={at} editing={editing} long={field.kind === 'longText'} />}
      <div className="under">
        <Trouble id={`${id}-problem`}>{problem}</Trouble>
        {'max' in field && field.max && <span className="count" data-over={text.length > field.max || undefined}>{text.length} of {field.max}</span>}
      </div>
    </div>
  )
}

/** A box for words that others may be typing in too. When they do, the cursor in it stays with the words around it. Their cursors and highlights show over it. */
function Words({ path, editing: { draft, view, others }, long, address, ...about }: { path: string; editing: Editing; long?: boolean; address?: boolean; id: string; 'aria-invalid'?: boolean | undefined; 'aria-describedby'?: string }) {
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const saw = useRef('')
  const text = view.texts.get(path)
  const words = text?.toString() ?? ''
  const theirs = others.filter(({ cursor }) => cursor?.path === path)
  const layers = useRef<HTMLDivElement>(null)
  const show = () => {
    const { current } = box
    if (!current || composing.current || current.value === words) { if (!composing.current) saw.current = words; return }
    const change = typed(current.value, words)
    const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = current
    const inIt = document.activeElement === current
    saw.current = current.value = words
    if (inIt) current.setSelectionRange(...movedEnds(start ?? 0, end ?? 0, change), direction ?? undefined)
  }
  useLayoutEffect(show)
  // The same words lie over the box, unseen, so the browser itself finds where each letter is.
  const line = () => {
    const [{ current }, over] = [box, layers.current?.children]
    if (!current || !over) return
    const { font } = getComputedStyle(current)
    // Part of a pixel is enough to break a line somewhere else.
    const width = current.getBoundingClientRect().width - (current.offsetWidth - current.clientWidth)
    for (const one of over as HTMLCollectionOf<HTMLElement>) {
      Object.assign(one.style, { font, left: `${current.offsetLeft + current.clientLeft}px`, top: `${current.offsetTop + current.clientTop}px`, width: `${width}px`, height: `${current.clientHeight}px` })
      one.scrollTop = current.scrollTop
      one.scrollLeft = current.scrollLeft
    }
  }
  useLayoutEffect(line)
  const share = () => {
    const { value, selectionEnd } = box.current!
    draft.type(text, saw.current, value, selectionEnd ?? undefined)
    saw.current = value
  }
  const all = {
    ...about,
    ref: box,
    defaultValue: words,
    onChange: () => { if (!composing.current) share() },
    onCompositionStart: () => { composing.current = true },
    onCompositionEnd: () => { composing.current = false; share(); show() },
    onScroll: line,
    onSelect: () => {
      const { selectionStart: start, selectionEnd: end, selectionDirection } = box.current!
      if (document.activeElement !== box.current) return
      if (selectionDirection === 'backward') draft.at(text, start ?? 0, end ?? 0); else draft.at(text, end ?? 0, start ?? 0)
    },
  }
  const typing = long ? <textarea rows={3} {...all} /> : <input {...all} {...(address && { placeholder: 'https:// or /a-page', spellCheck: false, autoCapitalize: 'none' })} />
  return <div className="words">{typing}{theirs.length > 0 && <div ref={layers} aria-hidden="true">{theirs.map(({ id, name, colour, cursor }) => <Theirs key={id} who={colour ?? name} words={words} long={long} {...cursor!} />)}</div>}</div>
}
/** Someone else's cursor in a box, and what they've highlighted. */
function Theirs({ who, words, long, index, from }: { who: string | number; words: string; long: boolean | undefined; index: number; from: number }) {
  const [start, end] = [Math.min(index, from), Math.max(index, from)]
  const cursor = <i />
  return <div className="theirs" data-who={who} data-long={long}>{words.slice(0, start)}{index === start && cursor}{end > start && <mark>{words.slice(start, end)}</mark>}{index > start && cursor}{words.slice(end)}{'\u200b'}</div>
}

interface PickedProps<Value> { id: string; value: Value; about: { 'aria-invalid'?: boolean | undefined; 'aria-describedby': string }; onChange: (value: Value) => void }

/** Keeps a box's own words while someone is part of the way through typing, and shows what anyone else changes. */
function useBox(shows: string) {
  const box = useRef<HTMLInputElement>(null)
  const last = useRef(shows)
  useLayoutEffect(() => {
    if (last.current === shows) return
    last.current = shows
    if (box.current!.value !== shows) box.current!.value = shows
  })
  return { box, last }
}

/** The browser's own calendar. A day only counts once all of it is there, and what isn't one yet stays in the box to be put right. */
function DayBox({ id, value, about, problem, onChange }: PickedProps<string> & { problem: string | undefined }) {
  const { box, last } = useBox(value)
  const [wrong, setWrong] = useState(false)
  const isOne = () => { const { value: day, validity } = box.current!; return day ? isDay(day) : !validity.badInput }
  useEffect(() => { if (isOne()) setWrong(false) }, [value])
  const change = () => {
    if (!isOne()) return
    setWrong(false)
    last.current = box.current!.value
    onChange(last.current)
  }
  const says = wrong ? `Fill in the whole day, with all four numbers of the year, such as 2026. ${value ? `What’s saved is ${new Date(`${value}T00:00`).toLocaleDateString(undefined, { dateStyle: 'long' })}.` : 'Nothing is saved yet.'}` : problem
  return <>
    <input ref={box} id={id} type="date" max="9999-12-31" defaultValue={value} {...about} aria-invalid={says ? true : undefined} onChange={change} onBlur={() => setWrong(!isOne())} />
    <Trouble id={`${id}-problem`}>{says}</Trouble>
  </>
}

/** Something that isn't a number stays in the box to be put right, and isn't saved. */
function NumberBox({ id, field, value, about, problem, onChange }: PickedProps<number | ''> & { field: NumberField; problem: string | undefined }) {
  const { box, last } = useBox(String(value))
  const [wrong, setWrong] = useState(false)
  useEffect(() => { if (numberOf(box.current!.value) !== undefined) setWrong(false) }, [value])
  const change = () => {
    const next = numberOf(box.current!.value)
    if (next === undefined) return
    setWrong(false)
    last.current = String(next)
    onChange(next)
  }
  const leave = () => {
    const next = numberOf(box.current!.value)
    setWrong(next === undefined)
    if (next !== undefined) box.current!.value = String(next)
  }
  const says = wrong ? `Type a number such as 12 or 4.5. ${value === '' ? 'Nothing is saved yet.' : `What’s saved is ${value}.`}` : problem
  return <>
    <input ref={box} id={id} inputMode={field.min !== undefined && field.min >= 0 ? field.whole ? 'numeric' : 'decimal' : 'text'} autoComplete="off" defaultValue={value} {...about} aria-invalid={says ? true : undefined} onChange={change} onBlur={leave} />
    <Trouble id={`${id}-problem`}>{says}</Trouble>
  </>
}
const numberOf = (text: string) => (text.trim() ? numberIn(text) : '')

/** Choosing nothing is its own choice, so a missing post is never a surprise. */
function Picker({ id, value, about, choices, onChange }: { id: string; value: string; about: object; choices: Choice[]; onChange: (value: string) => void }) {
  return (
    <select id={id} value={value} {...about} onChange={(event) => onChange(event.target.value)}>
      <option value="">None</option>
      {value && !choices.some((one) => one.id === value) && <option value={value}>Deleted ({value})</option>}
      {choices.map((one) => <option key={one.id} value={one.id}>{one.title}{one.published ? '' : ' (not published)'}</option>)}
    </select>
  )
}

const Label = ({ field, here = [] }: { field: Field; here?: Other[] }) => (
  <>{field.label}{field.optional && field.kind !== 'toggle' && <span className="optional"> (optional)</span>}{here.map(({ id, name, colour }) => <span key={id} className="here" data-who={colour ?? name}>{name}</span>)}</>
)

/** Where a link goes, on its own, for when its words are typed on the page. */
export function Address({ at, editing }: { at: string; editing: Editing }) {
  const id = useId()
  const problem = editing.problems.find((one) => one.field === at)?.message
  return (
    <div className="field">
      <div className="link">
        <label htmlFor={id}>Goes to</label>
        <Words id={id} aria-invalid={problem ? true : undefined} aria-describedby={`${id}-problem`} path={`${at}.href`} editing={editing} address />
      </div>
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </div>
  )
}

const Trouble = ({ id, children }: { id: string; children: ReactNode }) => <p className="trouble" id={id}>{children}</p>

/** What to call an item: the first text it has, or its place in the list. */
const nameOf = (field: ListField | SectionsField, item: Content, index: number) => {
  const first = Object.entries(itemFields(field, item) ?? {}).find(([, one]) => one.kind === 'text')?.[0]
  const says = first && String(item[first]).trim()
  if (field.kind === 'sections') { const kind = field.of[item.section as string]?.title ?? 'Section'; return says ? `${kind}: ${says}` : kind }
  return says || `${field.item[0]?.toUpperCase()}${field.item.slice(1)} ${index + 1}`
}

function ListBox({ field, value, at, editing }: OneProps<ListField | SectionsField, Content[]>) {
  const { draft, view, problems } = editing
  const ids = view.lists.get(at)?.ids ?? []
  const [choosing, setChoosing] = useState(false)
  const full = !!field.max && value.length >= field.max
  const box = useRef<HTMLFieldSetElement>(null)
  // The button that was pressed can go away, and whoever uses the keyboard goes on from somewhere close to it.
  const goTo = useRef<{ was: string; item?: number; bin?: boolean }>(undefined)
  const now = ids.join()
  useEffect(() => {
    if (!goTo.current || choosing || goTo.current.was === now) return
    const { item = -1, bin } = goTo.current
    goTo.current = undefined
    const one = box.current?.querySelector('ol')?.children[Math.min(item, ids.length - 1)]
    const [header, ...its] = one?.children ?? []
    const place = bin ? header?.lastElementChild : ['input, textarea, select, [contenteditable=true]', 'button:not(:disabled)'].flatMap((kinds) => its.map((part) => part.querySelector(kinds))).find(Boolean)
    ;((place ?? box.current?.lastElementChild) as HTMLElement | undefined)?.focus()
  })
  return (
    <fieldset ref={box} className="field list" data-field={at}>
      <legend><Label field={field} /></legend>
      {field.help && <p className="help">{field.help}</p>}
      {value.length === 0 && <p className="none">No {field.kind === 'list' ? field.item : 'section'}s yet.</p>}
      <ol>
        {value.map((item, index) => {
          const name = nameOf(field, item, index)
          return (
            <li key={ids[index]}>
              <header>
                <strong>{name}</strong>
                <button type="button" className="tool" aria-label={`Move ${name} up`} title="Move up" disabled={index === 0} onClick={() => draft.move(view, at, index, index - 1)}><Icon name="up" /></button>
                <button type="button" className="tool" aria-label={`Move ${name} down`} title="Move down" disabled={index === value.length - 1} onClick={() => draft.move(view, at, index, index + 1)}><Icon name="down" /></button>
                <button type="button" className="tool" aria-label={`Remove ${name}`} title="Remove" onClick={() => { goTo.current = { was: now, item: index, bin: true }; draft.remove(view, at, index) }}><Icon name="remove" /></button>
              </header>
              <Form fields={itemFields(field, item) ?? {}} content={item} at={`${at}.${index}.`} editing={editing} />
            </li>
          )
        })}
      </ol>
      <Trouble id="">{problems.find((one) => one.field === at)?.message}</Trouble>
      {field.kind === 'list' ? <button type="button" className="button" disabled={full} onClick={() => draft.add(view, at)}><Icon name="add" /> Add {field.item}</button>
        : choosing ? (
          <div className="kinds" role="group" aria-label="Which section">
            {Object.entries(field.of).map(([name, { title, help }], index) => <button key={name} type="button" className="button" autoFocus={!index} onClick={() => { goTo.current = { was: now, item: value.length }; setChoosing(false); draft.add(view, at, name) }}><strong>{title}</strong>{help && <span>{help}</span>}</button>)}
            <button type="button" className="button" onClick={() => { goTo.current = { was: '' }; setChoosing(false) }}>Cancel</button>
          </div>
        ) : <button type="button" className="button" disabled={full} onClick={() => setChoosing(true)}><Icon name="add" /> Add a section</button>}
    </fieldset>
  )
}
