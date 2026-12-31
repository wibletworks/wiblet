// Pages that are written in code, one for each guide in the docs folder.
import { definePage } from 'wiblet'
import { Feedback } from './feedback.tsx'

const files = import.meta.glob<string>('../../../docs/*.md', { query: '?raw', import: 'default', eager: true })
/** The first few are in this order, and the rest by name. */
const first = ['building-a-website', 'using-the-admin', 'connecting-an-agent', 'moving-a-website', 'using-the-api', 'plugins', 'writing-a-plugin']
const place = (name: string) => (first.indexOf(name) + 1 || Infinity)
export const ALL = Object.entries(files).map(([file, words]) => ({ name: file.slice(file.lastIndexOf('/') + 1, -3), title: /^# (.+)/.exec(words)![1]!, words: words.replace(/^# .+\n+/, '') })).sort((a, b) => (place(a.name) === place(b.name) ? a.name.localeCompare(b.name) : place(a.name) - place(b.name))).map((one) => ({ ...one, path: `/guides/${one.name}` }))

export const GUIDES = Object.fromEntries(ALL.map(({ name, title, path, words }) => [name, definePage({
  title, path, source: `docs/${name}.md`, seo: { description: words.split('\n')[0]!.slice(0, 150) },
  component: () => <><article><h1>{title}</h1>{words.split('\n\n').map((one, index) => <p key={index}>{one}</p>)}</article><nav>{ALL.map((one) => <a key={one.name} href={one.path}>{one.title}</a>)}</nav><Feedback /></>,
})]))
