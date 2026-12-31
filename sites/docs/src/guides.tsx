// The guides are entries in Wiblet. A section is one that has others under it, and people put them in order in the admin.
import type { ReactElement, ReactNode } from 'react'
import { defineCollection, field, RichText, useEntries, useParents, useTree, type Branch, type ContentOf, type Entry, type EntryInfo, type RichParts } from 'wiblet'
import type { Block } from 'wiblet/rich'
import { saidIn } from 'wiblet/rich'
import { Code } from './code.tsx'
import { Feedback } from './feedback.tsx'
import { Art, DRAWINGS } from './look.tsx'

const fields = {
  title: field.text({ label: 'Title', max: 80 }),
  summary: field.longText({ label: 'What it helps with', help: 'One sentence. It’s in the lists of guides, and search engines show it.', max: 160 }),
  body: field.richText({ label: 'Guide', help: 'The first paragraph is shown larger. A quote that starts with bold words becomes a note that stands out.', optional: true }),
  drawing: field.choice({ label: 'Drawing', help: 'For a section. It’s beside its name on the home page.', options: DRAWINGS, optional: true }),
}

type Words = ContentOf<typeof fields>
export type Guide = Entry<Words>
type Tree = Branch<Words>[]

export const guides = defineCollection({
  title: 'Guides',
  item: 'guide',
  path: '/guides',
  // Side by side, so a guide keeps its address when it goes to another section.
  nested: 'flat',
  fields,
  titledBy: 'title',
  options: { ask: field.text({ label: 'Question at the end', help: 'It opens the feedback form. Leave it empty to have no form.', optional: true }) },
  start: { ask: 'Did this guide leave something out?' },
  seo: ({ summary }) => ({ description: summary }),
  component: GuidePage,
})

/** The whole of a guide's words, or only its headings for the list beside it. */
const headingsOf = (blocks: Block<unknown>[]) => blocks.flatMap((one) => (one.kind === 'heading' && one.level === 2 ? [{ id: one.id, words: saidIn(one.words) }] : []))

/** Each section, with the guides under it. What's at the top without any is a guide by itself. */
function Sections({ tree, now }: { tree: Tree; now?: string }) {
  const link = ({ id, path, content }: Tree[number]) => <a href={path} aria-current={id === now ? 'page' : undefined}>{content.title}</a>
  const list = (all: Tree): ReactNode => <ul>{all.map((one) => <li key={one.id}>{link(one)}{one.children.length > 0 && list(one.children)}</li>)}</ul>
  return tree.map((one) => <section key={one.id}><h2>{link(one)}</h2>{one.children.length > 0 && list(one.children)}</section>)
}

const strong: RichParts['strong'] = ({ children }) => <strong>{children}</strong>
/** Whether the first thing in it is bold, such as **Good to know.** */
const startsBold = (children: ReactNode): boolean => {
  const first = (Array.isArray(children) ? children.flat() : [children])[0] as ReactElement<{ children?: ReactNode }> | undefined
  return !!first && typeof first === 'object' && (first.type === strong || startsBold(first.props?.children))
}
const heading = (Level: 'h2' | 'h3' | 'h4'): RichParts['h2'] => ({ id, children }) => <Level id={id}>{children} <a className="here" href={`#${id}`} aria-label="Link to this part">#</a></Level>
const PARTS: Partial<RichParts> = {
  strong, h2: heading('h2'), h3: heading('h3'), h4: heading('h4'),
  pre: Code,
  blockquote: ({ children }) => (startsBold(children) ? <aside className="callout">{children}</aside> : <blockquote>{children}</blockquote>),
  // A wide one scrolls by itself, and not the whole page with it.
  table: ({ children }) => <div className="table" tabIndex={0}><table>{children}</table></div>,
}

function GuidePage({ content, options, entry }: { content: Words; options: { ask: string }; entry: EntryInfo }) {
  const all = useEntries(guides)
  const tree = useTree(guides)
  const over = useParents(guides, entry)
  const under = all.filter((one) => one.parent === entry.id)
  const at = all.findIndex((one) => one.id === entry.id)
  // One that isn't published yet has no neighbours.
  const [before, after] = at < 0 ? [] : [all[at - 1], all[at + 1]]
  const headings = headingsOf(content.body.blocks)
  return (
    <div className="guide">
      <nav className="guides" aria-label="Guides"><Sections tree={tree} now={entry.id} /></nav>
      <details className="guides"><summary>{over[0] ? `${over[0].content.title}: ${content.title}` : 'All guides'}</summary><nav aria-label="All guides"><Sections tree={tree} now={entry.id} /></nav></details>
      <div className="sheet">
        <div className="reading">
          <article>
            {over.length > 0 && <p className="over">{over.map((one) => <a key={one.id} href={one.path}>{one.content.title}</a>)}</p>}
            <h1>{content.title}</h1>
            {under.length > 0 && <p className="lead">{content.summary}</p>}
            {headings.length > 1 && <details className="contents"><summary>On this page</summary><Contents headings={headings} /></details>}
            <RichText content={content.body} components={PARTS} className="prose" />
            {under.length > 0 && <ul className="under">{under.map((one) => <li key={one.id}><a href={one.path}>{one.content.title}</a><p>{one.content.summary}</p></li>)}</ul>}
          </article>
          {(before || after) && (
            <nav className="onwards" aria-label="Next and previous guide">
              {before && <a href={before.path} rel="prev"><span>Before this</span> {before.content.title}</a>}
              {after && <a href={after.path} rel="next"><span>Next</span> {after.content.title}</a>}
            </nav>
          )}
          {!under.length && options.ask && <Feedback ask={options.ask} />}
        </div>
        {headings.length > 1 && <nav className="contents" aria-labelledby="contents"><h2 id="contents">On this page</h2><Contents headings={headings} /></nav>}
      </div>
    </div>
  )
}
const Contents = ({ headings }: { headings: { id: string; words: string }[] }) => <ul>{headings.map(({ id, words }) => <li key={id}><a href={`#${id}`}>{words}</a></li>)}</ul>

/** Every guide with what it helps with, section by section, for the home page. */
export function AllGuides() {
  return (
    <div className="map">{useTree(guides).map((one) => (
      <section key={one.id}>
        <header>{one.content.drawing && <Art name={one.content.drawing} size={88} late />}<h2><a href={one.path}>{one.content.title}</a></h2><p>{one.content.summary}</p></header>
        {one.children.length > 0 && <ul>{one.children.map((guide) => <li key={guide.id}><a href={guide.path}>{guide.content.title}</a><p>{guide.content.summary}</p></li>)}</ul>}
      </section>
    ))}</div>
  )
}
