// The website's pages, or the entries of a collection, in the one table. What a check of the live website found is beside them once there has been one.
import { useEffect, useState, type ReactNode } from 'react'
import { call, type Answer } from './api.ts'
import { Copy, State, Who } from './parts.tsx'
import { Table, type Column, type Facet, type View } from './Table.tsx'
import { SITE } from 'wiblet/settings'

export type Listed = Answer<'list_pages'>['pages'][number] & { deleted?: true }
const list = (all: string[]) => (all.length < 3 ? all.join(' and ') : `${all[0]} and ${all.length - 1} more`)

/** What visitors don't see yet of one page. */
const waits = (page: Listed) => (page.deleted || page.takenDown || page.state === 'live' ? '' : page.state === 'changed' ? page.changed?.length ? `${list(page.changed)} changed` : 'Changed' : page.inCode ? 'New, with the code' : 'New')
const changedAt = (page: Listed) => (page.state !== 'live' && page.editedAt ? { by: page.editedBy!, at: page.editedAt } : page.publishedAt ? { by: page.publishedBy!, at: page.publishedAt } : page.editedAt ? { by: page.editedBy!, at: page.editedAt } : undefined)
/** What's set about the website is in Settings, what's set about a collection is with it, and what a plugin's part says is with the plugin. */
function settingsPath(id: string) {
  const [plugin, part] = id.slice(1).split('.')
  return !id.startsWith('_') ? undefined : id === SITE ? '/settings/website' : part ? `/plugins/${plugin}/words/${part}` : `/collections/${plugin}/settings`
}
export const pagePath = (id: string) => settingsPath(id) ?? `/pages/${encodeURIComponent(id)}`
/** Its editor, at a field if there's one to fix. */
export const editPath = (id: string, field?: string | false) => `${settingsPath(id) ?? `${pagePath(id)}/edit`}${field ? `?field=${encodeURIComponent(field)}` : ''}`

export function PagesTable({ id, one, many, pages, go, empty, bringBack, more }: { id: string; one: string; /** What several are called. */ many: string; pages: Listed[] | undefined; go: (path: string) => void; empty: ReactNode; /** For entries that someone deleted. */ bringBack?: (entry: string) => void; /** What else someone can do with the ones they ticked. */ more?: (picked: Listed[]) => ReactNode }) {
  const [report, setReport] = useState<Answer<'seo_report'>>()
  // The list works without it.
  useEffect(() => { const look = () => void call('seo_report', {}).then(setReport, () => {}); look(); const timer = setInterval(look, 30_000); return () => clearInterval(timer) }, [])
  const checked = report?.checkedAt ? new Map(report.pages.map((page) => [page.id, page])) : undefined
  const problems = (page: Listed) => report?.problems.filter((problem) => problem.page === page.id && !problem.ignored).length ?? 0
  const ideas = (page: Listed) => report?.ideas.filter((idea) => idea.page === page.id).length ?? 0
  const read = (page: Listed) => { const found = checked?.get(page.id); return found?.live && found }

  const columns: Column<Listed>[] = [
    { key: 'title', label: one[0]!.toUpperCase() + one.slice(1), by: (page) => page.title, show: (page, asTheyCame) => <div className="names" style={asTheyCame && page.depth ? { paddingInlineStart: `calc(var(--in) * ${page.depth})` } : undefined}>{!page.deleted && <State state={page.state} down={page.takenDown} />}<div>{page.deleted ? <strong>{page.title}</strong> : <a href={pagePath(page.id)} tabIndex={-1}>{page.title}</a>}<small>{waits(page) || page.path}</small></div>{page.deleted && <button type="button" className="button" onClick={() => bringBack!(page.id)}>Bring this back</button>}</div> },
    { key: 'path', label: 'Address', leaves: 'early', by: (page) => page.path, show: (page) => <span className="path">{page.path}</span> },
    { key: 'waiting', label: 'Waiting to go live', leaves: 'phone', by: (page) => waits(page) || '\uffff', show: (page) => page.takenDown ? <span className="by-who">Taken down</span> : waits(page) && <span className="waits" title={page.changed?.join(', ')}>{waits(page)}{page.needsCode === 'all' && !page.inCode && ', needs the code'}</span> },
    ...(checked ? [
      { key: 'seo', label: 'SEO', leaves: 'phone', by: (page) => -problems(page) * 1000 - ideas(page), show: (page) => problems(page) ? <a className="waits" href="/seo" tabIndex={-1}>{problems(page)} to fix</a> : ideas(page) > 0 && <a className="calm" href="/seo" tabIndex={-1}>{ideas(page)} {ideas(page) === 1 ? 'idea' : 'ideas'}</a> },
      { key: 'links', label: 'Links in', leaves: 'early', by: (page) => read(page)?.linksIn ?? -1, show: (page) => read(page)?.linksIn },
      { key: 'words', label: 'Words', leaves: 'early', by: (page) => read(page)?.words ?? -1, show: (page) => read(page)?.words?.toLocaleString() },
    ] satisfies Column<Listed>[] : []),
    ...(pages?.some((page) => page.inCode) ? [{ key: 'source', label: 'Written in', leaves: 'early', off: true, by: (page) => page.source ?? '', show: (page) => page.inCode ? <span className="path">{page.source ?? 'The code'}</span> : 'Wiblet' } satisfies Column<Listed>] : []),
    { key: 'at', label: 'Last change', leaves: 'phone', by: (page) => changedAt(page)?.at ?? '', show: (page) => { const last = changedAt(page); return last && <Who name={last.by} at={last.at} /> } },
  ]
  const views: View<Listed>[] = [
    { key: 'all', label: 'All', has: (page) => !page.deleted },
    { key: 'waiting', label: 'Waiting to go live', has: (page) => !!waits(page) },
    ...(pages?.some((page) => page.inCode) ? [{ key: 'here', label: 'Words in Wiblet', has: (page) => !page.inCode }, { key: 'code', label: 'Words in the code', has: (page) => !!page.inCode }] satisfies View<Listed>[] : []),
    ...(bringBack ? [{ key: 'live', label: 'Live', has: (page) => !page.deleted && page.state !== 'not_published' }] satisfies View<Listed>[] : []),
    ...(pages?.some((page) => page.deleted) ? [{ key: 'deleted', label: 'Deleted', has: (page) => !!page.deleted }] satisfies View<Listed>[] : []),
  ]
  const part = (page: Listed) => page.path.split('/')[1] ?? ''
  const facets: Facet<Listed>[] = [
    // A part of the website is an address that more than one page starts with.
    ...(bringBack ? [] : [{ key: 'part', label: 'Part of the website', of: (page) => (pages!.filter((other) => part(other) === part(page)).length > 1 ? `/${part(page)}` : 'Everything else') }] satisfies Facet<Listed>[]),
    { key: 'by', label: 'Last changed by', of: (page) => changedAt(page)?.by ?? '' },
  ]
  return <Table id={id} one={one} many={many} rows={pages} columns={columns} views={views} facets={facets} go={go} empty={empty}
    name={(page) => page.title} words={(page) => `${page.title} ${page.path} ${page.source ?? ''}`} open={(page) => (page.deleted ? undefined : pagePath(page.id))} edit={(page) => (page.deleted ? undefined : { path: editPath(page.id), label: 'Edit' })}
    chosen={(picked) => {
      const ready = picked.filter((page) => !page.deleted && page.state !== 'live' && !(page.inCode && page.state === 'not_published'))
      return <>
        <button type="button" className="button" disabled={!ready.length} title={ready.length ? undefined : 'Nothing here waits to go live'} onClick={() => go(`/publish?only=${ready.map((page) => encodeURIComponent(page.id)).join(',')}`)}>{ready.length && ready.length < picked.length ? `Publish ${ready.length} of ${picked.length}` : 'Publish'}</button>
        {more?.(picked)}
        <Copy text={picked.map((page) => page.url).join('\n')} label={picked.length === 1 ? 'Copy address' : 'Copy addresses'} />
      </>
    }} />
}
