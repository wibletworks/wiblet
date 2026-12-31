// Who changed what lately: what went live, code and pages, the commits that came in, the drafts that wait, and dashboards. It goes by the name that each change was made under, and by what whoever that was is called now.
import { listDashboards } from './dashboards.ts'
import { codeMoves } from './deploys.ts'
import type { Store } from './store.ts'
import { records, wasTakenDown } from './publishing.ts'
import { describe, everything, knownSite, partsOf, type Context } from './operations.ts'

export interface Change { by: string; /** Whose commit it is, if Wiblet did it by itself. */ from?: string; at: string; did: 'published' | 'edited' | 'changed' | 'brought_in'; /** A page's or an entry's id, a dashboard's, or a commit. */ id: string; title: string; /** What it is, such as page, post, dashboard or commit. */ what: string; /** Visitors don't have it yet. */ waits?: true; /** The labels of its fields that aren't as they are live, whoever changed them. */ fields?: string[]; /** It isn't in the website any more. */ gone?: true }
const newestFirst = (a: Change, b: Change) => b.at.localeCompare(a.at)

/** Who had another name before. A change keeps the name that it was made under, and only here is it told whose that is now. */
interface Renamed { from: string; to: string; at: string }
const renames = (store: Store) => store.kept<Renamed[]>('renamed') ?? []
export const renamed = (store: Store, from: string, to: string) => { if (from !== to) store.keep('renamed', [...renames(store), { from, to, at: new Date().toISOString() }].slice(-200)) }
/** An agent's name ends in whose it is, so that goes along. */
const swap = (name: string, from: string, to: string) => (name === from ? to : name.endsWith(` for ${from}`) ? name.slice(0, -from.length) + to : name)
/** Someone else may have the old name since, and what they do is theirs. */
const calledNow = (store: Store) => { const all = renames(store); return (by: string, at: string) => all.reduce((name, one) => (at <= one.at ? swap(name, one.from, one.to) : name), by) }
const everCalled = (store: Store, name: string) => renames(store).reduceRight((all, one) => [...new Set([...all, ...all.map((each) => swap(each, one.to, one.from))])], [name])

export async function listChanges(context: Context, by: string | undefined, most: number) {
  const { store } = context
  // Before the first build there are no pages, so nobody has changed one yet.
  const site = await knownSite(context).then((known) => known.site, () => undefined)
  const [rows, releases, last] = [new Map([...(site ? await everything(context) : []), ...partsOf(site).map((one) => { const { id, title, state, changed } = describe(context, one).summary; return { id, title, state, changed } })].map((one) => [one.id, one])), await store.releases(most, by === undefined ? undefined : everCalled(store, by)), await store.lastReleases()]
  const what = (id: string) => (id.includes('/') ? site?.collections?.find((one) => one.id === id.split('/')[0])?.item ?? 'entry' : id.startsWith('_') ? 'settings' : 'page')
  const published = (one: typeof releases[number]): Change => ({ by: one.by, at: one.at, did: 'published', id: one.page, title: rows.get(one.page)?.title ?? one.page, what: what(one.page), ...(site && !rows.has(one.page) && { gone: true as const }) })
  // Only the newest change to a draft is known, and once it's live that's there as what was published.
  const drafts = [...rows.values()].flatMap(({ id, title, state, changed }): Change[] => { const draft = store.draft(id); return draft && (state === 'changed' || state === 'not_published') ? [{ by: draft.editedBy, at: draft.editedAt, did: 'edited', id, title, what: what(id), ...(changed?.length && { fields: changed }), ...(!(state === 'not_published' && wasTakenDown(store, id)) && { waits: true as const }) }] : [] })
  const dashboards = listDashboards(context).dashboards.map((one): Change => ({ by: one.by, at: one.at, did: 'changed', id: one.id, title: one.title, what: 'dashboard' }))
  // Several commits can go live at once, and it's the newest of them that's named. What went live before there was a list of these is only in what was published.
  const moves = codeMoves(store)
  const before = records(store).flatMap((one) => (one.code && !one.failed && !one.running && !moves.some(({ did, commit, at }) => did === 'published' && commit === one.code!.commit && at >= one.at) ? [{ did: 'published' as const, by: one.by, ...(one.from !== undefined && { from: one.from }), at: one.at, ...one.code }] : []))
  const code = [...moves, ...before].map(({ by, from, at, did, commit, message }): Change => ({ by, ...(from !== undefined && { from }), at, did, id: commit, title: message || 'A new commit', what: 'commit' }))
  const called = calledNow(store)
  const named = (one: Change) => ({ ...one, by: called(one.by, one.at) })
  const others = [...code, ...drafts, ...dashboards].map(named)
  const live = releases.map(published).map(named)
  const latest = new Map<string, Change>()
  for (const one of [...last.map(published).map(named), ...others].sort(newestFirst)) if (!latest.has(one.by)) latest.set(one.by, one)
  return { changes: [...live, ...others].filter((one) => by === undefined || one.by === by).sort(newestFirst).slice(0, most), latest: [...latest.values()] }
}
