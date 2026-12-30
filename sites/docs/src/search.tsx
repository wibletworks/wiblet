// Searches the guides on the server, so it needs no script in the browser and nothing from anyone else.
import { definePage, useVisit } from 'wiblet'
import { ALL } from './guides.tsx'

const MOST = 20
const sections = ALL.flatMap((guide) => guide.sections.map((one) => ({ ...one, guide, inTitle: `${one.title} ${guide.title}`.toLowerCase(), all: `${one.title} ${guide.title} ${one.words}`.toLowerCase() })))

/** The sections that have every word in them, or the start of it. Those with it in their title come first. */
export function find(asked: string) {
  const words = [...new Set(asked.toLowerCase().replaceAll('’', "'").split(/[^\p{L}\p{N}_'-]+/u).filter(Boolean))].slice(0, 8)
  if (!words.length) return { words, found: [] }
  const score = ({ inTitle, title, all }: typeof sections[number]) => words.reduce((sum, word) => sum + (title.toLowerCase().includes(word) ? 20 : inTitle.includes(word) ? 5 : 0) + Math.min(all.split(word).length - 1, 5), 0)
  const found = sections.filter(({ all }) => { const plain = all.replaceAll('’', "'"); return words.every((word) => plain.includes(word)) })
  return { words, found: found.sort((a, b) => score(b) - score(a)) }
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
  return (
    <form className="search" role="search" action="/search" data-large={large || undefined}>
      <input type="search" name="q" defaultValue={value} aria-label="Search the guides" placeholder="Search the guides" maxLength={100} required autoFocus={large && !value} />
      <button type="submit">Search</button>
    </form>
  )
}

export const search = definePage({
  title: 'Search',
  path: '/search',
  source: 'sites/docs/src/search.tsx',
  seo: { hidden: true },
  component: function Search() {
    const asked = (useVisit('search').query.get('q') ?? '').trim().slice(0, 100)
    const { words, found } = find(asked)
    return (
      <div className="results">
        <h1>{asked ? <>Results for “{asked}”</> : 'Search the guides'}</h1>
        <SearchBox value={asked} large />
        {asked && !found.length && <p>Nothing in the guides has all of those words. Try fewer, or another word for it. <a href={ALL[0]!.path}>Look through the guides</a> instead.</p>}
        <ol>
          {found.slice(0, MOST).map((one) => (
            <li key={`${one.guide.name}#${one.slug}`}>
              <h2><a href={one.guide.path + (one.slug && `#${one.slug}`)}><Marked text={one.title} words={words} /></a></h2>
              {one.slug && <span>{one.guide.title}</span>}
              <p><Marked text={around(one.words, words)} words={words} /></p>
            </li>
          ))}
        </ol>
        {found.length > MOST && <p>There are {found.length - MOST} more. Add a word to narrow it down.</p>}
      </div>
    )
  },
})
