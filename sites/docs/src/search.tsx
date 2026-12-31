// Searches the guides on the server, so it needs no script in the browser and nothing from anyone else.
import { definePage, field, useAddress, useEntries, useShared, useVisit, type RichContent } from 'wiblet'
import { saidIn, wordsOf } from 'wiblet/rich'
import { guides, type Guide } from './guides.tsx'
import { shared } from './shared.tsx'

const MOST = 20
interface Section { guide: Guide; title: string; at: string; words: string; inTitle: string; all: string }

/** Each part of a guide with the words under it, worked out once for as long as the guide says the same. */
const known = new WeakMap<RichContent, { guide: Guide; sections: Section[] }>()
function sectionsOf(guide: Guide): Section[] {
  const kept = known.get(guide.content.body)
  if (kept) return kept.sections
  const parts: { title: string; at: string; blocks: RichContent['blocks'] }[] = [{ title: guide.content.title, at: '', blocks: [] }]
  for (const one of guide.content.body.blocks) if (one.kind === 'heading' && one.level < 4) parts.push({ title: saidIn(one.words), at: `#${one.id}`, blocks: [] }); else parts.at(-1)!.blocks.push(one)
  const sections = parts.map(({ title, at, blocks }) => { const words = [at ? '' : guide.content.summary, wordsOf(blocks)].filter(Boolean).join(' '); return { guide, title, at, words, inTitle: `${title} ${guide.content.title}`.toLowerCase(), all: `${title} ${guide.content.title} ${words}`.toLowerCase().replaceAll('’', "'") } })
  known.set(guide.content.body, { guide, sections })
  return sections
}

/** The sections that have every word in them, or the start of it. Those with it in their title come first. */
function find(all: Section[], asked: string) {
  const words = [...new Set(asked.toLowerCase().replaceAll('’', "'").split(/[^\p{L}\p{N}_'-]+/u).filter(Boolean))].slice(0, 8)
  if (!words.length) return { words, found: [] }
  const score = ({ inTitle, title, all }: Section) => words.reduce((sum, word) => sum + (title.toLowerCase().includes(word) ? 20 : inTitle.includes(word) ? 5 : 0) + Math.min(all.split(word).length - 1, 5), 0)
  return { words, found: all.filter(({ all }) => words.every((word) => all.includes(word))).sort((a, b) => score(b) - score(a)) }
}

/** The words around the first one that was asked for. */
function around(text: string, words: string[]) {
  const at = Math.min(...words.map((word) => text.toLowerCase().indexOf(word)).filter((one) => one >= 0), text.length)
  const from = at > 60 ? text.indexOf(' ', at - 60) + 1 : 0
  return `${from ? '… ' : ''}${text.slice(from, from + 200).replace(/\s\S*$/, '')}${text.length > from + 200 ? ' …' : ''}`
}

function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return text
  const parts = text.split(new RegExp(`(${words.map((word) => word.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'))
  return parts.map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part))
}

export function SearchBox({ value = '', large }: { value?: string; large?: boolean }) {
  const { search: words } = useShared(shared)
  return (
    <form className="search" role="search" action={useAddress(search)} data-large={large || undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20" /></svg>
      <input type="search" name="q" defaultValue={value} aria-label={words} placeholder={words} maxLength={100} required autoFocus={large && !value} />
      {large ? <button type="submit" className="button">Search</button> : <kbd aria-hidden="true">/</kbd>}
    </form>
  )
}

export const search = definePage({
  title: 'Search',
  path: '/search',
  source: 'sites/docs/src/search.tsx',
  seo: { hidden: true },
  options: {
    heading: field.text({ label: 'Heading, before anyone searches' }),
    nothing: field.longText({ label: 'When nothing has all of the words' }),
  },
  start: { heading: 'Search the guides', nothing: 'Nothing in the guides has all of those words. Try fewer, or another word for it.' },
  component: function Search({ options }) {
    const asked = (useVisit('search').query.get('q') ?? '').trim().slice(0, 100)
    const all = useEntries(guides)
    const { words, found } = find(all.flatMap(sectionsOf), asked)
    return (
      <div className="results">
        <h1>{asked ? <>Results for “{asked}”</> : options.heading}</h1>
        <SearchBox value={asked} large />
        {asked && !found.length && <p><span>{options.nothing}</span> {all[0] && <><a href="/#guides">Look through the guides</a> instead.</>}</p>}
        <ol>
          {found.slice(0, MOST).map((one) => (
            <li key={one.guide.id + one.at}>
              <h2><a href={one.guide.path + one.at}><Marked text={one.title} words={words} /></a></h2>
              {one.at && <span>{one.guide.content.title}</span>}
              <p><Marked text={around(one.words, words)} words={words} /></p>
            </li>
          ))}
        </ol>
        {found.length > MOST && <p>There are {found.length - MOST} more. Add a word to narrow it down.</p>}
      </div>
    )
  },
})
