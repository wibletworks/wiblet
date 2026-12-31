// The words that people see in search results and when a page is shared, and the boxes that change them.
import { useState } from 'react'
import type { SeoPage } from '../src/seo.ts'
import { editPath, pagePath } from './PagesTable.tsx'
import { Icon, State } from './parts.tsx'

export interface Words { title: string; description: string }
/** How much of each shows in most results. */
export const FITS = { title: 60, description: 160 } as const
/** What search engines would get with what's written. A box that's empty comes from the page itself, and that's known only while nobody has written over it. */
export const wordsOf = ({ title, written, live }: SeoPage, now: Words | undefined = written): Words => {
  const own = (name: keyof Words) => (live && !live.wrote.includes(name) ? live[name] : '')
  return { title: now?.title || own('title') || title, description: now?.description || own('description') }
}
/** What someone has typed and nobody has saved yet, by page. */
export type Typed = Record<string, Partial<Words>>
export interface Writing { typed: Typed; type: (page: string, words: Partial<Words>) => void; /** Puts what's typed for a page in its draft. */ save: (page: string) => void; saving: boolean }
const nowOf = (page: SeoPage, { typed }: Writing): Words => ({ title: page.written!.title, description: page.written!.description, ...typed[page.id] })
/** Whether a page has search words in its draft that visitors don't get yet. */
const waits = ({ written, live }: SeoPage) => !!written && !!live && (['title', 'description'] as const).some((name) => (written[name] ? written[name] !== live[name] : live.wrote.includes(name)))

/** How long something is, beside how much of it shows. */
export const Fill = ({ of, most }: { of: number; most: number }) => <span className="fill" data-over={of > most || undefined}><i aria-hidden="true"><b style={{ width: `${Math.min(of / most * 100, 100)}%` }} /></i>{of} of {most}</span>

/** The page in a result, or as people see it when someone shares it. */
export function Look({ page, now }: { page: SeoPage; now?: Words | undefined }) {
  const [shared, setShared] = useState(false)
  const { title, description } = wordsOf(page, now)
  const picture = page.live?.picture
  return (
    <div className="looks">
      <div className="seg" role="group" aria-label="Where it shows">{([[false, 'In results'], [true, 'When shared']] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={shared === on} onClick={() => setShared(on)}>{label}</button>)}</div>
      {shared ? <div className="when-shared">{picture && <img src={picture} alt="" />}<div><strong>{title}</strong><p>{description}</p></div></div>
        : <div className="serp"><span>{page.path}</span><strong>{title}</strong><p>{description ? description.slice(0, FITS.description) + (description.length > FITS.description ? '…' : '') : page.live && !page.live.wrote.includes('description') ? 'No description, so search engines choose their own words.' : 'It comes from the page’s first words.'}</p></div>}
    </div>
  )
}

/** The two boxes. Someone sees what they'd get as they type. */
function WordBoxes({ page, writing, leave, focus }: { page: SeoPage; writing: Writing; /** When they go to something else. */ leave?: () => void; /** They pressed something to get here. */ focus: boolean }) {
  const now = nowOf(page, writing)
  const own = wordsOf(page, { title: '', description: '' })
  const box = (name: keyof Words) => {
    const about = { id: `${name}-${page.id}`, 'aria-label': `${name === 'title' ? 'Title' : 'Description'} of ${page.title}`, value: now[name], placeholder: own[name] || 'From the page’s first words', onChange: ({ target }: { target: { value: string } }) => writing.type(page.id, { [name]: target.value }), ...(leave && { onBlur: leave }) }
    return (
      <div className="field">
        <label htmlFor={about.id}>{name === 'title' ? 'Title' : 'Description'}</label>
        {name === 'title' ? <input {...about} autoFocus={focus} /> : <textarea rows={3} {...about} />}
        <Fill of={wordsOf(page, now)[name].length} most={FITS[name]} />
      </div>
    )
  }
  return <>{box('title')}{box('description')}</>
}

/** Both of them for one page, with one button that puts them in its draft. */
export function WriteWords({ page, writing, focus }: { page: SeoPage; writing: Writing; focus: boolean }) {
  const now = nowOf(page, writing)
  const same = now.title === page.written!.title && now.description === page.written!.description
  return (
    <div className="write">
      <div>
        <WordBoxes page={page} writing={writing} focus={focus} />
        <div className="actions"><button type="button" className="button main" disabled={writing.saving || same} onClick={() => writing.save(page.id)}>Save to the draft</button><a className="button" href={editPath(page.id)}>Open the page</a></div>
        {same && waits(page) && <p className="help" role="status">It’s in the draft. <a href="/publish">Publish</a> puts it live, and this goes away after that.</p>}
      </div>
      <Look page={page} now={now} />
    </div>
  )
}

/** Every title and description in one place, to write several at once. They're saved as someone goes on to the next. */
export function Titles({ pages, writing, publish, publishing }: { pages: SeoPage[]; writing: Writing; publish: () => void; publishing: boolean }) {
  const list = [...pages.filter((one) => one.written), ...pages.filter((one) => !one.written)]
  const [chosen, choose] = useState(list[0]?.id)
  const [pressed, setPressed] = useState(false)
  const page = list.find((one) => one.id === chosen) ?? list[0]
  if (!page) return <div className="empty"><strong>There are no pages yet</strong><p>Their titles and descriptions are here once the website has some.</p></div>
  const ready = pages.filter((one) => one.state === 'changed' && one.onlySeo)
  // On a phone it's under the boxes, and otherwise beside the list.
  const beside = (where: string) => (
    <div className={`beside-words ${where}`}>
      <Look page={page} now={page.written ? nowOf(page, writing) : undefined} />
      <p className="help">{page.written ? 'Leave a box empty and it comes from the page itself.' : 'Its title and description come from the website’s code.'}</p>
      {page.written?.hidden && <p className="help"><Icon name="warning" /> This page is kept out of search engines.</p>}
      {page.state === 'changed' && !page.onlySeo && <p className="help">This page has other changes too, so publish it from its own page or from <a href="/publish">Publish</a>.</p>}
      {ready.length > 0 && <button type="button" className="button main" disabled={publishing} onClick={publish}>{publishing ? 'Publishing…' : `Publish ${ready.length === 1 ? 'the change' : `${ready.length} changes`}`}</button>}
    </div>
  )
  return (
    <div className="writing">
      <ul>{list.map((one) => {
        const open = one.id === page.id
        const { title, description } = wordsOf(one, one.written && nowOf(one, writing))
        return (
          <li key={one.id} data-on={open || undefined}>
            {open && one.written ? <><p className="names"><State state={one.state} /><a href={pagePath(one.id)}><strong>{one.title}</strong></a> <span className="path">{one.path}</span></p><WordBoxes key={one.id} page={one} writing={writing} leave={() => writing.save(one.id)} focus={pressed} /></>
              : <button type="button" aria-pressed={open} onClick={() => { setPressed(true); choose(one.id) }}><span className="names"><State state={one.state} /><strong>{one.title}</strong></span><span>{title}</span><span className={description ? undefined : 'waits'}>{description || 'No description'}</span></button>}
            {open && beside('on-phone')}
          </li>
        )
      })}</ul>
      {beside('on-the-side')}
    </div>
  )
}
