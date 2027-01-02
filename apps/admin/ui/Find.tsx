// Find anything: every page, entry, screen and setting by its name, and what can be added. ⌘K opens it from anywhere.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { agents, call, type Answer, type Session } from './api.ts'
import { settingsOf } from './Menu.tsx'
import { Icon } from './parts.tsx'
import { pagePath } from './PagesTable.tsx'
import { asOn, DRAFT, versionFor } from './versions.ts'

type Site = Answer<'list_pages'>
/** What it's called, what kind of thing it is, and where it leads. */
type Found = readonly [name: string, kind: string, to: string]
const MOST = 9

/** What can be found right away. The entries, dashboards, people and agents come a moment later. */
function knownIn(site: Site | undefined, session: Session & { me: NonNullable<Session['me']> }): Found[] {
  return [
    ...site?.pages.map((one): Found => [one.title, 'Page', pagePath(one.id)]) ?? [],
    ['Pages', 'Go to', '/'],
    ...site?.collections.map((one): Found => [one.title, 'Collection', `/collections/${one.id}`]) ?? [],
    ['Media', 'Go to', '/media'], ['Pictures with no description', 'Media', '/media/no-description'], ['Pictures that aren’t used', 'Media', '/media/not-used'],
    ['Publish', 'Go to', '/publish'], ['Went live before', 'Publish', '/publish/before'], ...(session.onServer ? [['Commits', 'Publish', '/publish/commits'] as const] : []),
    ...site?.parts.map((one): Found => [one.title, one.plugin ? 'Words' : 'Settings', pagePath(one.id)]) ?? [],
    ['SEO', 'Go to', '/seo'], ['What to do', 'SEO', '/seo/to-do'], ['Titles and descriptions', 'SEO', '/seo/titles'], ['Redirects', 'SEO', '/seo/redirects'],
    ...site?.plugins.flatMap((one): Found[] => { const its = versionFor(one, 'menu'); return [...(its ? [[one.title, its.on === 'draft' ? 'On draft' : 'Go to', `/plugins/${one.name}`] as const, ...asOn(one, its.on).pages.filter(({ inside }) => !inside).map(({ name, title }) => [title, one.title, `${its.on === 'draft' ? DRAFT : ''}/plugins/${one.name}/${name}`] as const)] : []), [`${one.title} plugin`, 'Plugins', `/settings/plugins/${one.name}`]] }) ?? [],
    ['Dashboards', 'Go to', '/dashboards'],
    ...settingsOf(session, site).flatMap(([, places]) => places.map(([name, words]): Found => [words, 'Settings', `/settings/${name}`])),
    ...(session.signIn ? [['Your account', 'Settings', '/settings/account'] as const] : []),
    ...site?.collections.map((one): Found => [`New ${one.item}`, 'Add', `/collections/${one.id}?new`]) ?? [],
    ...(session.signIn && session.me.owner ? [['Invite someone', 'Add', '/settings/people/invite'] as const] : []),
    ['Connect an agent', 'Add', '/settings/agents/new'],
  ]
}
/** The start of a name counts for most, then the start of any word in it. */
const fits = (name: string, words: string) => { const at = name.toLowerCase().indexOf(words); return at === 0 ? 0 : at > 0 && !/[\p{L}\p{N}]/u.test(name[at - 1]!) ? 1 : at > 0 ? 2 : -1 }

export function Find({ site, session, go, shut }: { site: Site | undefined; session: Session & { me: NonNullable<Session['me']> }; go: (path: string) => void; shut: () => void }) {
  const [typed, setTyped] = useState('')
  /** The one that Enter opens, by where it leads and its name. The first, until someone picks another. */
  const [on, setOn] = useState<string>()
  const [before] = useState(() => document.activeElement as HTMLElement | null)
  const [more, setMore] = useState<Found[]>([])
  const box = useRef<HTMLDivElement>(null)
  const known = !!site
  useEffect(() => () => before?.focus?.(), [])
  useEffect(() => {
    let here = true
    setMore([])
    const add = (found: Found[]) => { if (here) setMore((now) => [...now, ...found]) }
    const quietly = <T,>(work: Promise<T>, then: (answer: T) => Found[]) => void work.then((answer) => add(then(answer)), () => undefined)
    for (const one of site?.collections ?? []) quietly(call('list_entries', { collection: one.id }), ({ entries }) => entries.map(({ id, title }) => [title, one.title, pagePath(id)]))
    quietly(call('list_dashboards', {}), ({ dashboards }) => dashboards.map(({ id, title }) => [title, 'Dashboard', `/dashboards/${id}`]))
    quietly(call('list_people', {}), ({ signIn, people, guests = [] }) => (signIn ? [...people.map(({ id, name }): Found => [name, 'Person', `/settings/people/${id}`]), ...guests.map(({ id, name }): Found => [name, 'Guest', `/settings/people/guest-${id}`])] : []))
    quietly(agents(), (list) => list.agents.map(({ id, name, person }) => [name, person ? `Agent, for ${person.name}` : 'Agent', `/settings/agents/${id}`]))
    return () => { here = false }
  }, [known])
  const all = useMemo(() => [...knownIn(site, session), ...more], [site, session, more])
  const words = typed.trim().toLowerCase()
  const found = words ? all.map((one) => ({ one, fit: fits(one[0], words) })).filter(({ fit }) => fit >= 0).sort((a, b) => a.fit - b.fit).slice(0, MOST).map(({ one }) => one) : all.filter(([, kind]) => kind === 'Go to').slice(0, MOST)
  const keyOf = (one: Found) => `${one[2]} ${one[0]}`
  const at = Math.max(0, found.findIndex((one) => keyOf(one) === on))
  const open = (one: Found | undefined) => { if (one) { shut(); go(one[2]) } }
  const press = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.stopPropagation(); shut() } else if (event.key === 'Enter') { event.preventDefault(); open(found[at]) } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (found.length) setOn(keyOf(found[(at + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length]!))
    } else if (event.key === 'Tab') event.preventDefault()
  }
  return (
    <div className="finding" onMouseDown={(event) => { if (!box.current?.contains(event.target as Node)) shut() }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="Find anything" onKeyDown={press}>
        <label><Icon name="search" /><input value={typed} autoFocus autoComplete="off" spellCheck={false} role="combobox" aria-expanded="true" aria-controls="found" aria-activedescendant={found[at] && `found-${at}`} aria-label="A page, a post or a setting" placeholder="A page, a post or a setting" onChange={({ target }) => { setTyped(target.value); setOn(undefined) }} /></label>
        {found.length ? <ul id="found" role="listbox" aria-label="What was found">{found.map((one, index) => <li key={keyOf(one)} id={`found-${index}`} role="option" aria-selected={index === at} onMouseMove={() => setOn(keyOf(one))} onClick={() => open(one)}><span>{one[1] === 'Add' && <Icon name="add" />}{one[0]}</span><small>{one[1]}</small></li>)}</ul> : <p className="help">Nothing by that name.</p>}
      </div>
    </div>
  )
}
