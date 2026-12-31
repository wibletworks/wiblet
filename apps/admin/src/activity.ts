// Who changed what lately: what went live, code and pages, the commits that came in, the drafts that wait, and dashboards. It goes by the name that each change was made under.
import { listDashboards } from './dashboards.ts'
import { allBroughtIn } from './deploys.ts'
import { records, wasTakenDown } from './publishing.ts'
import { everything, knownSite, type Context } from './operations.ts'

export interface Change { by: string; at: string; did: 'published' | 'edited' | 'changed' | 'brought_in'; /** A page's or an entry's id, a dashboard's, or a commit. */ id: string; title: string; /** What it is, such as page, post, dashboard or commit. */ what: string; /** Visitors don't have it yet. */ waits?: true; /** The labels of the fields that aren't as they are live. Without it, all of what waits is new. */ fields?: string[]; /** It isn't in the website any more. */ gone?: true }
const newestFirst = (a: Change, b: Change) => b.at.localeCompare(a.at)

export async function listChanges(context: Context, by: string | undefined, most: number) {
  const { store } = context
  // Before the first build there are no pages, so nobody has changed one yet.
  const site = await knownSite(context).then((known) => known.site, () => undefined)
  const [rows, releases, last] = [new Map((site ? await everything(context) : []).map((one) => [one.id, one])), await store.releases(most, by), await store.lastReleases()]
  const what = (id: string) => (id.includes('/') ? site?.collections?.find((one) => one.id === id.split('/')[0])?.item ?? 'entry' : 'page')
  const published = (one: typeof releases[number]): Change => ({ by: one.by, at: one.at, did: 'published', id: one.page, title: rows.get(one.page)?.title ?? one.page, what: what(one.page), ...(site && !rows.has(one.page) && { gone: true as const }) })
  // Only the newest change to a draft is known, and once it's live that's there as what was published.
  const drafts = [...rows.values()].flatMap(({ id, title, state, changed }): Change[] => { const draft = store.draft(id); return draft && (state === 'changed' || state === 'not_published') ? [{ by: draft.editedBy, at: draft.editedAt, did: 'edited', id, title, what: what(id), ...(changed?.length && { fields: changed }), ...(!(state === 'not_published' && wasTakenDown(store, id)) && { waits: true as const }) }] : [] })
  const dashboards = listDashboards(context).dashboards.map((one): Change => ({ by: one.by, at: one.at, did: 'changed', id: one.id, title: one.title, what: 'dashboard' }))
  // Several commits can go live at once, and it's the newest of them that's named.
  const commit = ({ commit, message }: { commit: string; message?: string }) => ({ id: commit, title: message || 'A new commit', what: 'commit' })
  const code = [...allBroughtIn(store).map((one): Change => ({ by: one.by, at: one.at, did: 'brought_in', ...commit(one) })), ...records(store).flatMap((one): Change[] => (one.code && !one.failed ? [{ by: one.by, at: one.at, did: 'published', ...commit(one.code) }] : []))]
  const others = [...code, ...drafts, ...dashboards]
  const latest = new Map<string, Change>()
  for (const one of [...last.map(published), ...others].sort(newestFirst)) if (!latest.has(one.by)) latest.set(one.by, one)
  return { changes: [...releases.map(published), ...others.filter((one) => by === undefined || one.by === by)].sort(newestFirst).slice(0, most), latest: [...latest.values()] }
}
