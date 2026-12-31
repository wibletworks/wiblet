// Dashboards: a few numbers, charts and lists on a page of the admin. An agent or a person picks what's on one, and nobody writes code for it. A dashboard only says where each thing comes from, so what it shows is always from now.
import { randomBytes } from 'node:crypto'
import type { DataDescription, Gives } from 'wiblet'
import { slugFrom } from 'wiblet/content'
import { z } from 'zod'
import { everything, knownSite, toolInput, type Context } from './operations.ts'
import { Problem } from './problem.ts'

const SHOWS = { number: ['number'], days: ['chart'], rows: ['table', 'bars'] } as const
type Show = typeof SHOWS[keyof typeof SHOWS][number] | 'text'
export interface DashboardBlock { show: Show; title?: string; text?: string; data?: string; input?: Record<string, string | number | boolean>; wide?: boolean }
export interface ShownBlock extends DashboardBlock { /** What it says now. */ gives?: Gives[keyof Gives]; /** Why it can't say anything. */ trouble?: string }
interface Version { title: string; blocks: DashboardBlock[]; by: string; at: string }
interface Dashboard extends Version { revision: number; /** Only this person sees it. */ onlyFor?: string; /** Whoever made it, if people sign in. */ maker?: string; deletedAt?: string; /** What it was before, newest first. */ past: Version[] }
export interface DashboardSummary { id: string; title: string; private: boolean; by: string; at: string }
export interface DashboardDetails extends DashboardSummary { revision: number; blocks: ShownBlock[]; /** Whether whoever asks may make it private, or show it to everyone. */ canHide: boolean; past: { number: number; title: string; by: string; at: string; blocks: number }[] }
export interface DataRow extends DataDescription { /** What goes in a block's data. */ data: string; /** Who it's from, by title. */ from: string; /** How a block can show it. */ show: readonly Show[] }

const MOST = 24
const PAST = 30
const block = z.object({
  show: z.enum(['number', 'chart', 'table', 'bars', 'text']).describe('How it looks. list_data says which ones each piece of data can have, and text is only words'),
  title: z.string().max(100).optional().describe('What’s above it. Left out, it’s the data’s own title'),
  text: z.string().max(2000).optional().describe('The words, for text'),
  data: z.string().optional().describe('Where it comes from, such as posthog/visitors. It’s data in list_data'),
  input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe('What that data takes, such as {"days": 7}'),
  wide: z.boolean().optional().describe('Takes the whole width. Numbers sit side by side, and the rest are half as wide, two to a row'),
}).strict()
export const blocksInput = z.array(block).max(MOST).describe('Everything on it, in order. It replaces what’s there, so send all of it')

/** What Wiblet knows itself, for a website with no plugins too. */
const OWN: Record<string, DataDescription & { /** It has no numbers to draw. */ onlyTable?: true; run: (context: Context) => Promise<Gives[keyof Gives]> }> = {
  live: { title: 'Pages that visitors can see', description: 'How many pages and entries are live.', gives: 'number', run: async (context) => { const live = (await everything(context)).filter(({ state }) => state !== 'not_published'); return { value: live.length } } },
  waiting: { title: 'Not published yet', description: 'Drafts that visitors can’t see yet, newest change first, with who made it.', gives: 'rows', onlyTable: true, run: async (context) => ({
    columns: ['Page', 'Edited by', 'When'],
    rows: (await everything(context)).flatMap(({ id, title, state }) => { const draft = context.store.draft(id); return draft && (state === 'changed' || state === 'not_published') ? [[title, draft.editedBy, draft.editedAt]] : [] }).sort((a, b) => b[2]!.localeCompare(a[2]!)).slice(0, 20),
  }) },
  published: { title: 'Published lately', description: 'The last 20 pages and entries that went live, with who published them.', gives: 'rows', onlyTable: true, run: async (context) => ({
    columns: ['Page', 'Published by', 'When'],
    rows: (await everything(context)).flatMap(({ id, title }) => { const live = context.store.live(id); return live ? [[title, live.by, live.publishedAt]] : [] }).sort((a, b) => b[2]!.localeCompare(a[2]!)).slice(0, 20),
  }) },
  not_found: { title: 'Pages that visitors didn’t find', description: 'Addresses that visitors asked for and the website doesn’t have, with how often.', gives: 'rows', run: async (context) => ({ columns: ['Address', 'Times'], rows: (await context.website.addresses()).missing.slice(0, 20).map(({ path, count }) => [path, count]) }) },
}

export async function listData(context: Context): Promise<DataRow[]> {
  const { site } = await knownSite(context)
  const row = (data: string, from: string, { title, description, input, gives, goesBack, onlyTable }: DataDescription & { onlyTable?: true }): DataRow => ({ data, from, title, description, gives, show: onlyTable ? ['table'] : SHOWS[gives], ...(input && { input }), ...(goesBack && { goesBack }) })
  return [
    ...Object.entries(OWN).map(([name, one]) => row(`wiblet/${name}`, 'Wiblet', one)),
    ...(site.plugins ?? []).flatMap((plugin) => Object.entries(plugin.data ?? {}).map(([name, one]) => row(`${plugin.name}/${name}`, plugin.title, one))),
  ]
}

/** Finds what's wrong with what someone wants from some data, before anything asks for it. */
function checkData(all: DataRow[], wanted: string | undefined, input: DashboardBlock['input'] = {}) {
  const found = all.find(({ data }) => data === wanted)
  if (!found) throw new Problem('invalid', `There’s no data called "${wanted ?? ''}". list_data lists the ones there are.`)
  const parsed = z.object(toolInput(found)).strict().safeParse(input)
  if (!parsed.success) throw new Problem('invalid', `${found.data}: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('. ')}`)
  return found
}
export async function getData(context: Context, wanted: string, input: DashboardBlock['input'] = {}, all?: DataRow[]): Promise<Gives[keyof Gives]> {
  const { data } = checkData(all ?? await listData(context), wanted, input)
  const [from = '', name = ''] = data.split('/')
  return from === 'wiblet' ? OWN[name]!.run(context) : context.website.pluginData(from, name, input)
}

const key = (id: string) => `dashboard ${id}`
const who = ({ self, worksFor }: Context) => self ?? worksFor
const summary = (id: string, { title, onlyFor, by, at }: Dashboard): DashboardSummary => ({ id, title, private: !!onlyFor, by, at })
/** One that's private isn't there for anyone else, not even by name. */
const seen = (context: Context, one: Dashboard | undefined) => (one && (!one.onlyFor || one.onlyFor === who(context)) ? one : undefined)
function find(context: Context, id: string, deletedToo = false) {
  const one = seen(context, context.store.kept<Dashboard>(key(id)))
  if (!one || one.deletedAt && !deletedToo) throw new Problem('not_found', `There is no dashboard with the id "${id}". ${one ? 'It was deleted, and restore_dashboard brings it back.' : 'list_dashboards lists the ones there are.'}`)
  return one
}

export function listDashboards(context: Context) {
  const all = context.store.keptNames('dashboard ').flatMap((name) => { const one = seen(context, context.store.kept<Dashboard>(name)); return one ? [{ id: name.slice('dashboard '.length), one }] : [] }).sort((a, b) => a.one.title.localeCompare(b.one.title))
  const which = (deleted: boolean) => all.filter(({ one }) => !!one.deletedAt === deleted).map(({ id, one }) => summary(id, one))
  return { dashboards: which(false), deleted: which(true) }
}

export async function showDashboard(context: Context, id: string): Promise<DashboardDetails> {
  const one = find(context, id)
  const asked = new Map<string, Promise<Gives[keyof Gives]>>()
  // With the website off, each part says so and the page still opens.
  const all = await listData(context).catch((error: unknown) => { if (error instanceof Problem) return error; throw error })
  const blocks = await Promise.all(one.blocks.map(async (block): Promise<ShownBlock> => {
    if (block.show === 'text') return block
    // The same data twice, such as a list and its bars, is one question.
    const name = JSON.stringify([block.data, block.input])
    const title = block.title ?? (Array.isArray(all) ? all.find(({ data }) => data === block.data)?.title : undefined)
    try {
      if (!Array.isArray(all)) throw all
      if (!asked.has(name)) asked.set(name, getData(context, block.data!, block.input, all))
      return { ...block, ...(title && { title }), gives: await asked.get(name)! }
    } catch (error) { if (!(error instanceof Problem)) throw error; return { ...block, ...(title && { title }), trouble: error.message } }
  }))
  return { ...summary(id, one), revision: one.revision, blocks, canHide: !!who(context) && one.maker === who(context), past: one.past.map(({ title, by, at, blocks }, number) => ({ number, title, by, at, blocks: blocks.length })) }
}

function sameRevision(one: Dashboard, revision: number | undefined) {
  if (revision !== one.revision) throw new Problem('changed_since', `Someone changed this dashboard since you last read it (revision ${revision ?? 'left out'} is now ${one.revision}). Look at what’s there now, then try again.`)
}

export interface DashboardChange { dashboard?: string | undefined; revision?: number | undefined; title?: string | undefined; blocks?: DashboardBlock[] | undefined; private?: boolean | undefined }
export async function saveDashboard(context: Context, { dashboard: given, revision, title, blocks, private: hide }: DashboardChange) {
  if (blocks) {
    const all = await listData(context)
    for (const [index, block] of blocks.entries()) {
      const at = `Number ${index + 1} on the dashboard`
      if (block.show === 'text') { if (!block.text?.trim() || block.data) throw new Problem('invalid', `${at} is text, so it needs text and no data.`); continue }
      if (block.text) throw new Problem('invalid', `${at} has text, which is only for show: "text". Use title for what’s above it.`)
      const { show, gives } = checkData(all, block.data, block.input)
      if (!show.includes(block.show)) throw new Problem('invalid', `${at} is a ${block.show}, and ${block.data} gives ${{ number: 'one number', days: 'a number for each day', rows: 'a list' }[gives]}. It can be: ${show.join(', ')}.`)
    }
  }
  const me = who(context)
  // From here on nothing waits, so nobody else's change gets in between.
  const old = given === undefined ? undefined : find(context, given)
  if (old) sameRevision(old, revision)
  const called = (title ?? old?.title ?? '').trim()
  if (!called) throw new Problem('invalid', 'Give the dashboard a title.')
  if (hide !== undefined && hide !== !!old?.onlyFor) {
    if (hide && !me) throw new Problem('invalid', 'A private dashboard has to be someone’s, and nobody signs in to this admin yet.')
    if (old && old.maker !== me) throw new Problem('not_allowed', 'Only whoever made this dashboard can make it private, or show it to everyone.')
  }
  // It ends in something random, so an id never says that someone has a private one by that name.
  const id = given ?? `${slugFrom(called) || 'dashboard'}-${randomBytes(3).toString('hex')}`
  const { onlyFor, past = [], ...before } = old ?? {} as Partial<Dashboard>
  const isPrivate = hide ?? !!onlyFor
  const next: Dashboard = {
    ...(before.maker || me ? { maker: before.maker ?? me! } : {}), ...(isPrivate && { onlyFor: onlyFor ?? me! }),
    title: called, blocks: blocks ?? old?.blocks ?? [], by: context.by, at: new Date().toISOString(), revision: (old?.revision ?? 0) + 1,
    // What was private stays so when the rest is shown to everyone.
    past: onlyFor && !isPrivate ? [] : old && (title !== undefined || blocks) ? [{ title: old.title, blocks: old.blocks, by: old.by, at: old.at }, ...past].slice(0, PAST) : past,
  }
  context.store.keep(key(id), next)
  return showDashboard(context, id)
}
export function deleteDashboard(context: Context, id: string) {
  const one = find(context, id)
  context.store.keep(key(id), { ...one, deletedAt: new Date().toISOString() })
  return { deleted: id, title: one.title }
}

/** Brings back one that was deleted, or what one was before. What it is now goes with the older ones, so this can be undone the same way. */
export async function restoreDashboard(context: Context, id: string, number?: number, revision?: number) {
  const { deletedAt, ...one } = find(context, id, true)
  if (number === undefined) { if (!deletedAt) throw new Problem('invalid', 'This dashboard isn’t deleted. To go back to what it was, say which number in past.'); context.store.keep(key(id), one); return showDashboard(context, id) }
  if (deletedAt) throw new Problem('invalid', 'This dashboard is deleted. Bring it back first, without a number.')
  // The numbers move with each change.
  sameRevision(one, revision)
  const was = one.past[number]
  if (!was) throw new Problem('not_found', 'That one isn’t there any more. past in get_dashboard lists the ones there are.')
  context.store.keep(key(id), { ...one, title: was.title, blocks: was.blocks, by: context.by, at: new Date().toISOString(), revision: one.revision + 1, past: [{ title: one.title, blocks: one.blocks, by: one.by, at: one.at }, ...one.past].slice(0, PAST) })
  return showDashboard(context, id)
}
