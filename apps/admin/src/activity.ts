// Who changed what lately: what went live, the drafts that wait, and dashboards. It goes by the name that each change was made under.
import { listDashboards } from './dashboards.ts'
import { wasTakenDown } from './publishing.ts'
import { everything, knownSite, type Context } from './operations.ts'

export interface Change { by: string; at: string; did: 'published' | 'edited' | 'changed'; /** A page's or an entry's id, or a dashboard's. */ id: string; title: string; /** What it is, such as page, post or dashboard. */ what: string; /** Visitors don't have it yet. */ waits?: true; /** It isn't in the website any more. */ gone?: true }
const newestFirst = (a: Change, b: Change) => b.at.localeCompare(a.at)

export async function listChanges(context: Context, by: string | undefined, most: number) {
  const { store } = context
  // Before the first build there are no pages, so nobody has changed one yet.
  const site = await knownSite(context).then((known) => known.site, () => undefined)
  const [rows, releases, last] = [new Map((site ? await everything(context) : []).map((one) => [one.id, one])), await store.releases(most, by), await store.lastReleases()]
  const what = (id: string) => (id.includes('/') ? site?.collections?.find((one) => one.id === id.split('/')[0])?.item ?? 'entry' : 'page')
  const published = (one: typeof releases[number]): Change => ({ by: one.by, at: one.at, did: 'published', id: one.page, title: rows.get(one.page)?.title ?? one.page, what: what(one.page), ...(site && !rows.has(one.page) && { gone: true as const }) })
  // Only the newest change to a draft is known, and once it's live that's there as what was published.
  const drafts = [...rows.values()].flatMap(({ id, title, state }): Change[] => { const draft = store.draft(id); return draft && (state === 'changed' || state === 'not_published') ? [{ by: draft.editedBy, at: draft.editedAt, did: 'edited', id, title, what: what(id), ...(!(state === 'not_published' && wasTakenDown(store, id)) && { waits: true as const }) }] : [] })
  const dashboards = listDashboards(context).dashboards.map((one): Change => ({ by: one.by, at: one.at, did: 'changed', id: one.id, title: one.title, what: 'dashboard' }))
  const others = [...drafts, ...dashboards]
  const latest = new Map<string, Change>()
  for (const one of [...last.map(published), ...others].sort(newestFirst)) if (!latest.has(one.by)) latest.set(one.by, one)
  return { changes: [...releases.map(published), ...others.filter((one) => by === undefined || one.by === by)].sort(newestFirst).slice(0, most), latest: [...latest.values()] }
}
