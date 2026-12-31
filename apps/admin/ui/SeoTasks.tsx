// What's worth doing about search, put together by what it is. Each one opens in place, with its fix.
import { useState, type ReactNode } from 'react'
import type { LinkIdea, SeoPage, SeoProblem, SeoReport } from '../src/seo.ts'
import { editPath, pagePath } from './PagesTable.tsx'
import { ago, Copy, count, Icon } from './parts.tsx'
import { WriteWords, type Writing } from './SeoWords.tsx'

export type Sort = 'broken' | 'words' | 'ideas'
interface Task { key: string; sort: Sort; title: string; about: string[]; problems?: SeoProblem[]; ideas?: LinkIdea[]; old?: SeoPage[] }
/** What someone can do from here. */
export interface Fixes { busy: boolean; ignore: (key: string, on: boolean) => void; link: (ideas: LinkIdea[]) => void; writing: Writing }

const some = (many: number, one: string, more: string) => (many === 1 ? one : `${many} ${more}`)
/** Each kind of trouble: where it goes, what it's called, and what it's called when there's none of it. */
const KINDS: Record<SeoProblem['kind'], [Sort, (many: number) => string, string]> = {
  failing: ['broken', (many) => some(many, 'A page doesn’t open', 'pages don’t open'), 'Every page opens'],
  broken_link: ['broken', (many) => some(many, 'A link leads nowhere', 'links lead nowhere'), 'No links are broken'],
  no_title: ['words', (many) => some(many, 'A page has no title', 'pages have no title'), 'Every page has a title'],
  same_title: ['words', (many) => some(many, 'A page has the same title as another one', 'pages share a title with another one'), 'No two pages have the same title'],
  no_description: ['words', (many) => some(many, 'A page has no description', 'pages have no description'), 'Every page has a description'],
  same_description: ['words', (many) => some(many, 'A page has the same description as another one', 'pages share a description with another one'), 'No two pages have the same description'],
  redirected_link: ['broken', (many) => some(many, 'A link goes to an old address', 'links go to old addresses'), 'Links go straight to their pages'],
  undescribed_picture: ['words', (many) => some(many, 'A picture has no description', 'pictures have no description'), 'Every picture has a description'],
  no_heading: ['words', (many) => some(many, 'A page has no main heading', 'pages have no main heading'), 'Every page has a main heading'],
  almost_the_same: ['ideas', (many) => some(many, 'A page says almost the same as another one', 'pages say almost the same as another one'), 'No two pages say the same'],
  no_links_to: ['ideas', (many) => some(many, 'No other page links to one of your pages', 'pages have no links to them'), 'Other pages link to every page'],
}
/** One picture or link in the frame of every page is one thing to fix, not twenty. */
const things = (kind: string, problems: SeoProblem[]) => ['broken_link', 'redirected_link', 'undescribed_picture'].includes(kind) ? new Set(problems.map((one) => one.key.slice(`${kind} ${one.page} `.length))).size : problems.length
const YEAR = 365 * 24 * 60 * 60_000

export function tasksIn(report: SeoReport): Task[] {
  const open = report.problems.filter((one) => !one.ignored)
  const old = report.pages.filter((one) => one.publishedAt && one.live && !one.live.hidden && Date.now() - Date.parse(one.publishedAt) > YEAR).sort((a, b) => a.publishedAt!.localeCompare(b.publishedAt!))
  const tasks = Object.entries(KINDS).flatMap(([kind, [sort, title]]): Task[] => { const problems = open.filter((one) => one.kind === kind); return problems.length ? [{ key: kind, sort, title: title(things(kind, problems)), about: [...new Set(problems.map((one) => one.title))], problems }] : [] })
  if (report.ideas.length) tasks.push({ key: 'links', sort: 'ideas', title: some(report.ideas.length, 'A link worth adding', 'links worth adding'), about: [...new Set(report.ideas.map((one) => one.title))], ideas: report.ideas })
  if (old.length) tasks.push({ key: 'old', sort: 'ideas', title: some(old.length, 'A page hasn’t changed for a year', 'pages haven’t changed for a year'), about: old.map((one) => one.title), old })
  const order: Sort[] = ['broken', 'words', 'ideas']
  return tasks.sort((a, b) => order.indexOf(a.sort) - order.indexOf(b.sort))
}
/** What the last check looked for and didn't find. One that someone ignores is still there, and a page that didn't open wasn't looked at. */
export const fineIn = (report: SeoReport) => !report.pages.some((one) => one.live) || report.problems.some((one) => one.kind === 'failing') ? [] : Object.entries(KINDS).filter(([kind]) => !report.problems.some((one) => one.kind === kind)).map(([, [, , fine]]) => fine)
export const NOTHING = 'Nothing needs doing. Wiblet read every live page and found nothing worth your time.'

export function Tasks({ tasks, report, fixes }: { tasks: Task[]; report: SeoReport; fixes: Fixes }) {
  const [open, setOpen] = useState<string>()
  return <ul className="tasks">{tasks.map((one) => {
    const on = open === one.key
    return (
      <li key={one.key}>
        <button type="button" className="opens" aria-expanded={on} onClick={() => setOpen(on ? undefined : one.key)}>
          <Icon name={one.sort === 'ideas' ? 'add' : 'warning'} /><span><strong>{one.title}{one.problems?.some(({ isNew }) => isNew) && <span className="new-one">New</span>}</strong><span>{one.about.length > 3 ? `${one.about.slice(0, 2).join(', ')} and ${one.about.length - 2} more` : one.about.join(', ')}</span></span><Icon name={on ? 'up' : 'down'} />
        </button>
        {on && <div className="in">{one.problems ? <Problems problems={one.problems} report={report} fixes={fixes} /> : one.ideas ? <Links ideas={one.ideas} report={report} fixes={fixes} /> : <Old pages={one.old!} />}</div>}
      </li>
    )
  })}</ul>
}

const Line = ({ page, title, children, actions }: { page: string; title: string; children: ReactNode; actions?: ReactNode }) => <li><div><a href={pagePath(page)}><strong>{title}</strong></a><span>{children}</span></div>{actions && <div className="actions">{actions}</div>}</li>

function Problems({ problems, report, fixes }: { problems: SeoProblem[]; report: SeoReport; fixes: Fixes }) {
  const page = (id: string) => report.pages.find((one) => one.id === id)
  const isWords = ['no_title', 'same_title', 'no_description', 'same_description'].includes(problems[0]!.kind)
  const canWrite = (one: SeoProblem) => isWords && !!page(one.page)?.written
  const [writing, setWriting] = useState(() => problems.find(canWrite)?.key)
  const [pressed, setPressed] = useState(false)
  // Nobody can fix these in here, because they're in the code.
  const inCode = problems.filter((one) => !one.field && !canWrite(one) && !['failing', 'almost_the_same', 'no_links_to'].includes(one.kind))
  return <>
    <ul className="inner">{problems.map((one) => (
      <Line key={one.key} page={one.page} title={one.title} actions={<>
        {canWrite(one) && writing !== one.key && <button type="button" className="button" onClick={() => { setWriting(one.key); setPressed(true) }}>Write it</button>}
        {one.field && <a className="button" href={editPath(one.page, one.field)} aria-label={`Fix it on ${one.title}`}>Fix it</a>}
        <button type="button" className="button calm" disabled={fixes.busy} aria-label={`Ignore: ${one.title}. ${one.message}`} onClick={() => fixes.ignore(one.key, true)}>Ignore</button>
      </>}>{one.message}{canWrite(one) && writing === one.key && <WriteWords key={one.key} page={page(one.page)!} writing={fixes.writing} focus={pressed} />}</Line>
    ))}</ul>
    {inCode.length > 0 && <div className="for-agent"><p>{inCode.length === problems.length ? 'This' : 'Some of this'} is in the website’s code, so a developer or an agent changes it.</p><Copy label="Copy words for an agent" text={`Please fix this on our website, in its code:\n${inCode.map((one) => `- ${one.title}, at ${one.path}: ${one.message}`).join('\n')}`} /></div>}
  </>
}

function Links({ ideas, report, fixes }: { ideas: LinkIdea[]; report: SeoReport; fixes: Fixes }) {
  const here = ideas.filter((one) => one.field)
  const editable = (one: LinkIdea) => report.pages.some((page) => page.id === one.page && page.written)
  const inCode = ideas.filter((one) => !one.field && !editable(one))
  return <>
    <p>These pages name another page and don’t link to it. Links help people and search engines find a page.</p>
    <ul className="inner">{ideas.map((one) => (
      <Line key={`${one.page} ${one.to}`} page={one.page} title={one.title} actions={!one.field ? editable(one) && <a className="button" href={editPath(one.page)} aria-label={`Open ${one.title}`}>Open the page</a> : <button type="button" className="button" disabled={fixes.busy} aria-label={`Link “${one.words}” on ${one.title} to ${one.toPath}`} onClick={() => fixes.link([one])}>Link it in the draft</button>}>says “{one.words}”, which could link to <span className="path">{one.toPath}</span></Line>
    ))}</ul>
    {here.length > 1 && <div className="actions"><button type="button" className="button main" disabled={fixes.busy} onClick={() => fixes.link(here)}>Link all {here.length} in the draft</button></div>}
    {inCode.length > 0 && <div className="for-agent"><p>{count(inCode.length, 'page')} here {inCode.length === 1 ? 'is' : 'are'} written in the website’s code.</p><Copy label="Copy words for an agent" text={`Please add these links on our website, in its code:\n${inCode.map((one) => `- On ${one.title}, link “${one.words}” to ${one.toPath}`).join('\n')}`} /></div>}
  </>
}

const Old = ({ pages }: { pages: SeoPage[] }) => <>
  <p>Read these again, in case something in them is no longer true.</p>
  <ul className="inner">{pages.map((one) => <Line key={one.id} page={one.id} title={one.title}>Last published {ago(one.publishedAt!)}</Line>)}</ul>
</>

/** Everything there is to do, one sort at a time if someone wants. */
export function ToDo({ report, fixes }: { report: SeoReport; fixes: Fixes }) {
  const [sort, setSort] = useState<Sort>()
  const tasks = tasksIn(report)
  const ignored = report.problems.filter((one) => one.ignored)
  const chips: [Sort | undefined, string][] = [[undefined, 'All'], ['broken', 'Broken'], ['words', 'Words'], ['ideas', 'Ideas']]
  const shown = tasks.filter((one) => !sort || one.sort === sort)
  return <>
    <div className="chips" role="group" aria-label="Show">{chips.map(([key, label]) => <button key={label} type="button" aria-pressed={sort === key} onClick={() => setSort(key)}>{label} <span className="many">{tasks.filter((one) => !key || one.sort === key).length}</span></button>)}</div>
    {shown.length ? <Tasks tasks={shown} report={report} fixes={fixes} /> : <p className="help">{tasks.length ? 'Nothing here.' : NOTHING}</p>}
    {ignored.length > 0 && <details className="deleted"><summary>Ignored ({ignored.length})</summary><ul className="inner">{ignored.map((one) => <Line key={one.key} page={one.page} title={one.title} actions={<button type="button" className="button" disabled={fixes.busy} aria-label={`Bring back: ${one.title}. ${one.message}`} onClick={() => fixes.ignore(one.key, false)}>Bring it back</button>}>{one.message}</Line>)}</ul></details>}
  </>
}
