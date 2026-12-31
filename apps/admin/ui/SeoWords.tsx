// The words that people see in search results and when a page is shared, and the boxes that change them.
import { useState } from 'react'
import type { SeoPage } from '../src/seo.ts'
import { editPath, pagePath } from './PagesTable.tsx'
import { Icon } from './parts.tsx'

export interface Words { title: string; description: string }
/** How much of each shows in most results. */
export const FITS = { title: 60, description: 160 } as const
/** What search engines would get with what's written, going by the live page for anything that's empty. */
export const wordsOf = ({ title, written, live }: SeoPage, now?: Words): Words => ({ title: (now ?? written)?.title || live?.title || title, description: (now ?? written)?.description || live?.description || '' })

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
      {shared ? <div className="share">{picture && <img src={picture} alt="" />}<div><strong>{title}</strong><p>{description || 'No description'}</p></div></div>
        : <div className="serp"><span>{page.path}</span><strong>{title}</strong><p>{description ? description.slice(0, FITS.description) + (description.length > FITS.description ? '…' : '') : 'No description, so search engines choose their own words.'}</p></div>}
    </div>
  )
}

/** The two boxes. Someone sees what they'd get as they type. */
export function WordBoxes({ page, now, change, leave }: { page: SeoPage; now: Words; change: (now: Words) => void; /** When they go to something else. */ leave?: () => void }) {
  const box = (name: keyof Words) => {
    const about = { id: `${name}-${page.id}`, 'aria-label': `${name === 'title' ? 'Title' : 'Description'} of ${page.title}`, value: now[name], placeholder: page.live?.[name] || (name === 'title' ? page.title : 'From the page’s first words'), onChange: ({ target }: { target: { value: string } }) => change({ ...now, [name]: target.value }), ...(leave && { onBlur: leave }) }
    return (
      <div className="field">
        <label htmlFor={about.id}>{name === 'title' ? 'Title' : 'Description'}</label>
        {name === 'title' ? <input {...about} /> : <textarea rows={3} {...about} />}
        <Fill of={wordsOf(page, now)[name].length} most={FITS[name]} />
      </div>
    )
  }
  return <>{box('title')}{box('description')}</>
}

/** Both of them for one page, with one button that puts them in its draft. */
export function WriteWords({ page, busy, save }: { page: SeoPage; busy: boolean; save: (given: Words) => void }) {
  const [now, setNow] = useState<Words>({ title: page.written!.title, description: page.written!.description })
  const same = now.title === page.written!.title && now.description === page.written!.description
  return (
    <div className="write">
      <div><WordBoxes page={page} now={now} change={setNow} /><div className="actions"><button type="button" className="button main" disabled={busy || same} onClick={() => save(now)}>Save to the draft</button><a className="button" href={editPath(page.id)}>Open the page</a></div></div>
      <Look page={page} now={now} />
    </div>
  )
}

/** Every title and description in one place, to write several at once. They're saved as someone goes on to the next. */
export function Titles({ pages, save, publish, busy }: { pages: SeoPage[]; save: (page: string, given: Partial<Words>) => void; publish: () => void; busy: boolean }) {
  const list = [...pages.filter((one) => one.written), ...pages.filter((one) => !one.written)]
  const [chosen, choose] = useState(list[0]?.id)
  const [typed, setTyped] = useState<Record<string, Words>>({})
  const page = list.find((one) => one.id === chosen) ?? list[0]
  if (!page) return <div className="empty"><strong>There are no pages yet</strong><p>Their titles and descriptions are here once the website has some.</p></div>
  const nowOf = (one: SeoPage): Words => typed[one.id] ?? { title: one.written!.title, description: one.written!.description }
  const ready = pages.filter((one) => one.state === 'changed' && one.onlySeo)
  const leave = () => {
    const [was, now] = [page.written!, nowOf(page)]
    const changed = { ...(now.title !== was.title && { title: now.title }), ...(now.description !== was.description && { description: now.description }) }
    if (Object.keys(changed).length) save(page.id, changed)
  }
  return (
    <div className="writing">
      <ul>{list.map((one) => {
        const open = one.id === page.id
        const { title, description } = one.written ? wordsOf(one, nowOf(one)) : wordsOf(one)
        return (
          <li key={one.id} data-on={open || undefined}>
            {open && one.written ? <><p className="names"><a href={pagePath(one.id)}><strong>{one.title}</strong></a> <span className="path">{one.path}</span></p><WordBoxes page={one} now={nowOf(one)} change={(now) => setTyped({ ...typed, [one.id]: now })} leave={leave} /></>
              : <button type="button" aria-pressed={open} onClick={() => choose(one.id)}><strong>{one.title}</strong><span>{title}</span><span className={description ? undefined : 'waits'}>{description || 'No description'}</span></button>}
          </li>
        )
      })}</ul>
      <div className="beside-words">
        <Look page={page} now={page.written ? nowOf(page) : undefined} />
        <p className="help">{page.written ? 'Leave a box empty and it comes from the page itself.' : 'Its title and description come from the website’s code.'}</p>
        {page.written?.hidden && <p className="help"><Icon name="warning" /> This page is kept out of search engines.</p>}
        {page.state === 'changed' && !page.onlySeo && <p className="help">This page has other changes too, so publish it from its own page or from <a href="/publish">Publish</a>.</p>}
        {ready.length > 0 && <button type="button" className="button main" disabled={busy} onClick={publish}>{busy ? 'Publishing…' : `Publish ${ready.length === 1 ? 'the change' : `${ready.length} changes`}`}</button>}
      </div>
    </div>
  )
}
