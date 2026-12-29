import { useId, type ReactNode } from 'react'
import type { Content, Field, Fields, Link, ListField } from 'wiblet'
import { tidy, type ContentProblem, type MediaChoice } from 'wiblet/content'
import type { Choice } from '../src/operations.ts'
import { PictureBox } from './Media.tsx'
import { Icon } from './parts.tsx'

interface FormProps { fields: Fields; content: Content; problems: ContentProblem[]; choices: Record<string, Choice[]>; at?: string; onChange: (name: string, value: unknown) => void }

/** The form for a page, made from the fields in its code. */
export function Form({ fields, content, problems, choices, at = '', onChange }: FormProps) {
  return <>{Object.entries(fields).map(([name, field]) => <OneField key={name} field={field} value={content[name]} problems={problems} choices={choices} at={at + name} onChange={(value) => onChange(name, value)} />)}</>
}

interface OneProps<F, V> { field: F; value: V; problems: ContentProblem[]; choices: Record<string, Choice[]>; at: string; /** Shows the media library at once. */ shelf?: boolean; onChange: (value: V) => void }

export function OneField({ field, value, problems, choices, at, shelf, onChange }: OneProps<Field, unknown>) {
  const id = useId()
  if (field.kind === 'list') return <ListBox field={field} value={value as Content[]} problems={problems} choices={choices} at={at} onChange={onChange} />
  const problem = problems.find((one) => one.field === at)?.message
  const about = { 'aria-invalid': problem ? true : undefined, 'aria-describedby': `${id}-help ${id}-problem` }
  if (field.kind === 'link') {
    const link = value as Link
    return (
      <fieldset className="field" data-field={at}>
        <legend><Label field={field} /></legend>
        {field.help && <p className="help" id={`${id}-help`}>{field.help}</p>}
        <div className="link">
          <label htmlFor={`${id}-words`}>Words</label>
          <input id={`${id}-words`} value={link.label} {...about} onChange={(event) => onChange({ ...link, label: event.target.value })} />
          <label htmlFor={`${id}-to`}>Goes to</label>
          <input id={`${id}-to`} value={link.href} {...about} placeholder="https:// or /a-page" spellCheck={false} autoCapitalize="none" onChange={(event) => onChange({ ...link, href: event.target.value })} />
        </div>
        <Trouble id={`${id}-problem`}>{problem}</Trouble>
      </fieldset>
    )
  }
  if (field.kind === 'media') return (
    <fieldset className="field" data-field={at}>
      <legend><Label field={field} /></legend>
      {field.help && <p className="help" id={`${id}-help`}>{field.help}</p>}
      <PictureBox id={id} field={field} value={value as MediaChoice} about={about} shelf={shelf} onChange={onChange} />
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </fieldset>
  )
  const text = value as string
  return (
    <div className="field" data-field={at}>
      <label htmlFor={id}><Label field={field} /></label>
      {field.help && <p className="help" id={`${id}-help`}>{field.help}</p>}
      {field.kind === 'text'
        ? <input id={id} value={text} {...about} onChange={(event) => onChange(event.target.value)} />
        : field.kind === 'entry' ? <Picker id={id} value={text} about={about} choices={choices[field.collection] ?? []} onChange={onChange} />
        : <textarea id={id} value={text} {...about} rows={3} onChange={(event) => onChange(event.target.value)} />}
      <div className="under">
        <Trouble id={`${id}-problem`}>{problem}</Trouble>
        {'max' in field && field.max && <span className="count" data-over={text.length > field.max || undefined}>{text.length} of {field.max}</span>}
      </div>
    </div>
  )
}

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

const Label = ({ field }: { field: Field }) => <>{field.label}{field.optional && <span className="optional"> (optional)</span>}</>
/** Where a link goes, on its own, for when its words are typed on the page. */
export function Address({ value, problem, onChange }: { value: Link; problem: string | undefined; onChange: (value: Link) => void }) {
  const id = useId()
  return (
    <div className="field">
      <div className="link">
        <label htmlFor={id}>Goes to</label>
        <input id={id} value={value.href} aria-invalid={problem ? true : undefined} aria-describedby={`${id}-problem`} placeholder="https:// or /a-page" spellCheck={false} autoCapitalize="none" onChange={(event) => onChange({ ...value, href: event.target.value })} />
      </div>
      <Trouble id={`${id}-problem`}>{problem}</Trouble>
    </div>
  )
}

const Trouble = ({ id, children }: { id: string; children: ReactNode }) => <p className="trouble" id={id}>{children}</p>

/** What to call an item: the first text it has, or its place in the list. */
const nameOf = (field: ListField, item: Content, index: number) => {
  const first = Object.entries(field.fields).find(([, one]) => one.kind === 'text')?.[0]
  return (first && String(item[first]).trim()) || `${field.item[0]?.toUpperCase()}${field.item.slice(1)} ${index + 1}`
}

function ListBox({ field, value, problems, choices, at, onChange }: OneProps<ListField, Content[]>) {
  const problem = problems.find((one) => one.field === at)?.message
  const move = (from: number, to: number) => {
    const next = [...value]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  return (
    <fieldset className="field list" data-field={at}>
      <legend><Label field={field} /></legend>
      {field.help && <p className="help">{field.help}</p>}
      {value.length === 0 && <p className="none">No {field.item}s yet.</p>}
      <ol>
        {value.map((item, index) => {
          const name = nameOf(field, item, index)
          return (
            <li key={index}>
              <header>
                <strong>{name}</strong>
                <button type="button" className="tool" aria-label={`Move ${name} up`} title="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}><Icon name="up" /></button>
                <button type="button" className="tool" aria-label={`Move ${name} down`} title="Move down" disabled={index === value.length - 1} onClick={() => move(index, index + 1)}><Icon name="down" /></button>
                <button type="button" className="tool" aria-label={`Remove ${name}`} title="Remove" onClick={() => onChange(value.filter((_, one) => one !== index))}><Icon name="remove" /></button>
              </header>
              <Form fields={field.fields} content={item} problems={problems} choices={choices} at={`${at}.${index}.`} onChange={(part, next) => onChange(value.map((one, place) => (place === index ? { ...one, [part]: next } : one)))} />
            </li>
          )
        })}
      </ol>
      <Trouble id="">{problem}</Trouble>
      <button type="button" className="button" disabled={!!field.max && value.length >= field.max} onClick={() => onChange([...value, tidy(field.fields, {})])}><Icon name="add" /> Add {field.item}</button>
    </fieldset>
  )
}
