// Dashboards: a few numbers, charts and lists on a page of the admin. An agent or a person picks what's on one, and nobody writes code for it. A dashboard only says where each thing comes from, so what it shows is always from now.
import { randomBytes } from 'node:crypto'
import { periodOf, type DataDescription, type Gives } from 'wiblet'
import { slugFrom } from 'wiblet/content'
import { z } from 'zod'
import { everything, knownSite, inWiblet, runs, runsOn, toolInput, type Context } from './operations.ts'
import { Problem } from './problem.ts'

const SHOWS = { number: ['number'], days: ['chart'], rows: ['table', 'bars'] } as const
type Show = typeof SHOWS[keyof typeof SHOWS][number] | 'text'
type Value = string | number | boolean
type Input = Record<string, Value | { filter: string }>
export interface DashboardBlock { id?: string; show: Show; title?: string; text?: string; data?: string; input?: Input; /** The number that this one is a percentage of. */ of?: { data: string; input?: Input }; compare?: boolean; wide?: boolean }
/** What people can pick at the top. value null is all of them. */
export interface DashboardFilter { name: string; title: string; options: { value: Value | null; title: string }[]; /** The value it opens on. */ start: Value | null }
export interface ShownBlock extends DashboardBlock { id: string; /** What it says now. With of, the value is a percentage. */ gives?: Gives[keyof Gives]; /** What it said for as many days before those, with compare. */ was?: Gives[keyof Gives]; /** Why there's nothing from before to compare with. */ alone?: string; /** Why it can't say anything. */ trouble?: string }
interface Version { title: string; blocks: DashboardBlock[]; filters?: DashboardFilter[]; by: string; at: string }
interface Dashboard extends Version { revision: number; /** Only this person sees it. */ onlyFor?: string; /** Whoever made it, if people sign in. */ maker?: string; deletedAt?: string; /** What it was before, newest first. */ past: Version[] }
export interface DashboardSummary { id: string; title: string; private: boolean; by: string; at: string }
export interface DashboardDetails extends DashboardSummary { revision: number; filters: DashboardFilter[]; blocks: ShownBlock[]; /** Whether whoever asks may make it private, or show it to everyone. */ canHide: boolean; past: { number: number; title: string; by: string; at: string; blocks: number }[] }
export interface DataRow extends DataDescription { /** What goes in a block's data. */ data: string; /** Who it's from, by title. */ from: string; /** How a block can show it. */ show: readonly Show[] }

const MOST = 24
const PAST = 30
const MOST_FILTERS = 4
const aValue = z.union([z.string(), z.number(), z.boolean()])
const partId = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Use only small letters, digits and hyphens, 40 at most')
const input = z.record(z.string(), z.union([aValue, z.object({ filter: z.string() }).strict()]))
const block = z.object({
  id: partId.optional().describe('A short name to change it by later, such as visitors. Left out, it gets one'),
  show: z.enum(['number', 'chart', 'table', 'bars', 'text']).describe('How it looks. list_data says which ones each piece of data can have, and text is only words'),
  title: z.string().max(100).optional().describe('What’s above it. Left out, it’s the data’s own title. Leave the period out of it if a filter sets that'),
  text: z.string().max(2000).optional().describe('The words, for text'),
  data: z.string().optional().describe('Where it comes from, such as posthog/visitors. It’s data in list_data'),
  input: input.optional().describe('What that data takes, such as {"days": 7}. {"form": {"filter": "form"}} takes what’s picked in the filter called form. Data that takes days follows a filter called days by itself, unless days is here'),
  of: z.object({ data: z.string(), input: input.optional() }).strict().optional().describe('Shows a number as a percentage of this one: the forms sent from a page, of the people who visited it, is {"data": "forms/answers", "input": {"form": "hire", "page": "/hire"}, "of": {"data": "posthog/visitors", "input": {"path": "/hire"}}}. It counts the same days, so they go in input'),
  compare: z.boolean().optional().describe('Puts the same number of days before beside it: a change on a number, a dashed line on a chart, and a change on each row of bars or a table. Only for data that takes days and before. If there’s nothing that old, it still shows, and alone says why there’s nothing to compare with'),
  wide: z.boolean().optional().describe('Takes the whole width. Numbers sit side by side, and the rest are half as wide, two to a row'),
}).strict()
export const blocksInput = z.array(block).max(MOST).describe('Everything on it, in order. It replaces what’s there, so send all of it')
export const filtersInput = z.array(z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Use only small letters, digits and _').describe('days for the period, or a name of your own, such as form'),
  title: z.string().min(1).max(40).describe('What people read beside it, such as Period or Form'),
  options: z.array(z.object({ value: aValue.nullable().describe('What the data gets. null leaves it out, for all of them'), title: z.string().min(1).max(60) }).strict()).min(2).max(20),
  start: aValue.nullable().describe('The value it opens on'),
}).strict()).max(MOST_FILTERS).describe('What people can pick at the top, such as the last 7, 30 or 90 days, or one form. It replaces the filters there are. Each has to change something, so give the parts what follows it in the same call')
const before = partId.optional().describe('The id of the part that it goes in front of. Left out, it goes last')
export const changesInput = z.array(z.union([
  z.object({ add: block, before }).strict(),
  z.object({ change: partId.describe('The id of the part'), to: block.extend({ show: block.shape.show.optional(), title: block.shape.title.nullable(), input: block.shape.input.nullable(), of: block.shape.of.nullable(), compare: block.shape.compare.nullable(), wide: block.shape.wide.nullable() }).describe('Only what’s different. null takes something away') }).strict(),
  z.object({ move: partId.describe('The id of the part'), before }).strict(),
  z.object({ remove: partId.describe('The id of the part') }).strict(),
  z.object({ filters: filtersInput }).strict(),
])).min(1).max(2 * MOST).describe('What to do, in order. All of it happens, or none of it')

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

export async function listData(context: Context, on: 'draft' | 'live' = 'live'): Promise<DataRow[]> {
  const { site } = await knownSite(context)
  const row = (data: string, from: string, { title, description, input, gives, goesBack, onlyTable }: DataDescription & { onlyTable?: true }): DataRow => ({ data, from, title, description, gives, show: onlyTable ? ['table'] : SHOWS[gives], ...(input && { input }), ...(goesBack && { goesBack }) })
  return [
    ...Object.entries(OWN).map(([name, one]) => row(`wiblet/${name}`, 'Wiblet', one)),
    ...(on === 'draft' ? inWiblet(site.plugins) : runs(site.plugins)).flatMap((plugin) => Object.entries(plugin.data ?? {}).map(([name, one]) => row(`${plugin.name}/${name}`, plugin.title, one))),
  ]
}

/** Finds what's wrong with what someone wants from some data, before anything asks for it. */
function checkData(all: DataRow[], wanted: string | undefined, input: Record<string, Value> = {}) {
  const found = all.find(({ data }) => data === wanted)
  if (!found) throw new Problem('invalid', `There’s no data called "${wanted ?? ''}". list_data lists the ones there are.`)
  const parsed = z.object(toolInput(found)).strict().safeParse(input)
  if (!parsed.success) throw new Problem('invalid', `${found.data}: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('. ')}`)
  return found
}
export async function getData(context: Context, wanted: string, input: Record<string, Value> = {}, all?: DataRow[], on: 'draft' | 'live' = 'live'): Promise<Gives[keyof Gives]> {
  const { data } = checkData(all ?? await listData(context, on), wanted, input)
  const [from = '', name = ''] = data.split('/')
  return from === 'wiblet' ? OWN[name]!.run(context) : runsOn(context, on).pluginData(from, name, input)
}

/** Each part with a name to change it by. One that was made without gets the same name each time, until someone saves it. */
function named(blocks: DashboardBlock[]) {
  const taken = new Set(blocks.map(({ id }) => id))
  return blocks.map((one): DashboardBlock & { id: string } => {
    const base = slugFrom(one.data?.split('/')[1] ?? 'text').slice(0, 36) || 'part'
    let id = one.id ?? base
    for (let next = 2; !one.id && taken.has(id); next++) id = `${base}-${next}`
    taken.add(id)
    return { ...one, id }
  })
}
type Picked = Record<string, Value | null>
const startsAt = (filters: DashboardFilter[]): Picked => Object.fromEntries(filters.map(({ name, start }) => [name, start]))
/** The names of the filters that a part goes by. */
const follows = ({ input = {} }: Pick<DashboardBlock, 'input'>, { input: takes }: DataDescription) => [...Object.values<Value | { filter: string }>(input).flatMap((value) => (typeof value === 'object' ? value.filter : [])), ...(takes?.days && input.days === undefined ? ['days'] : [])]
/** What a part asks its data for, with what's picked at the top. */
function inputOf({ input = {} }: Pick<DashboardBlock, 'input'>, { input: takes }: DataDescription, picked: Picked) {
  const all = Object.entries<Value | null | undefined | { filter: string }>({ ...(takes?.days && { days: picked.days }), ...input }).map(([name, value]) => [name, value && typeof value === 'object' ? picked[value.filter] : value] as const)
  return Object.fromEntries(all.flatMap(([name, value]) => (value === null || value === undefined ? [] : [[name, value] as const])))
}
/** The days that a part looks at, and the ones before them. Only data that takes both can look back. */
function bothPeriods({ data, input: takes }: DataRow, input: Record<string, Value>) {
  if (!takes?.days || !takes.before) throw new Problem('invalid', `${data} can’t look at an earlier period, so there’s nothing to compare it with.`)
  const days = Number(input.days ?? takes.days.otherwise ?? 0)
  if (!days) throw new Problem('invalid', `Give ${data} a number of days, to compare them with the ones before.`)
  const before = Number(input.before ?? 0)
  return { now: { ...input, days }, was: { ...input, days, before: before + days }, needs: before + 2 * days, days }
}
/** What the other number of a percentage is asked for. It's about the same days, or it would say nothing. */
function otherInput(of: NonNullable<DashboardBlock['of']>, other: DataRow, { input: takes }: DataRow, input: Record<string, Value>, picked: Picked) {
  const own = inputOf(of, other, picked)
  if (!takes?.days || !other.input?.days || of.input?.days !== undefined) return own
  const days = input.days ?? takes.days.otherwise
  return { ...own, ...(days !== undefined && { days }), ...(input.before !== undefined && { before: input.before }) }
}
/** Finds what's wrong with a dashboard before it's saved, for everything that someone could pick on it. */
function check(all: DataRow[], blocks: DashboardBlock[], filters: DashboardFilter[]) {
  const wrong = (says: string) => new Problem('invalid', says)
  for (const [index, { name, title, options, start }] of filters.entries()) {
    if (filters.findIndex((one) => one.name === name) !== index) throw wrong(`There are two filters called ${name}.`)
    if (options.some(({ value }, at) => options.findIndex((one) => String(one.value) === String(value)) !== at)) throw wrong(`${title} has the same option twice.`)
    if (!options.some(({ value }) => value === start)) throw wrong(`${title} opens on ${JSON.stringify(start)}, and that isn’t one of its options.`)
  }
  const used = new Set<string>()
  for (const [index, block] of blocks.entries()) {
    const at = `Number ${index + 1} on the dashboard`
    if (block.id && blocks.findIndex(({ id }) => id === block.id) !== index) throw wrong(`There are two parts with the id ${block.id}.`)
    if (block.show === 'text') { if (!block.text?.trim() || block.data) throw wrong(`${at} is text, so it needs text and no data.`); continue }
    if (block.text) throw wrong(`${at} has text, which is only for show: "text". Use title for what’s above it.`)
    const row = all.find(({ data }) => data === block.data)
    if (block.of && block.show !== 'number') throw wrong(`${at} is a ${block.show}, and only a number can be a percentage of another.`)
    const other = block.of && all.find(({ data }) => data === block.of!.data)
    const by = [...(row ? follows(block, row) : []), ...(block.of && other ? follows(block.of, other).filter((name) => name !== 'days' || !row?.input?.days || block.of!.input?.days) : [])]
    const gone = by.find((name) => name !== 'days' && !filters.some((one) => one.name === name))
    if (gone) throw wrong(`${at} goes by a filter called ${gone}, and there isn’t one.`)
    for (const name of by) used.add(name)
    for (const { name, value, title } of [undefined, ...filters.filter(({ name }) => by.includes(name)).flatMap(({ name, title, options }) => options.map((one) => ({ name, value: one.value, title: `${title}: ${one.title}` })))].map((one) => one ?? { name: undefined, value: null, title: '' })) {
      const picked = { ...startsAt(filters), ...(name && { [name]: value }) }
      const input = row ? inputOf(block, row, picked) : {}
      const { show, gives } = checkData(all, block.data, input)
      if (!show.includes(block.show)) throw wrong(`${at} is a ${block.show}, and ${block.data} gives ${{ number: 'one number', days: 'a number for each day', rows: 'a list' }[gives]}. It can be: ${show.join(', ')}.`)
      const both = (one: DataRow, input: Record<string, Value>) => {
        if (one.input?.days && one.input.before) try { periodOf(input, one.goesBack === undefined ? {} : { goesBack: one.goesBack }) } catch (error) { throw wrong(`${at}${title && `, with ${title}`}: ${(error as Error).message}`) }
        if (block.compare) bothPeriods(one, input)
      }
      both(row!, input)
      if (!block.of) continue
      const otherwise = other ? otherInput(block.of, other, row!, input, picked) : {}
      if (checkData(all, block.of.data, otherwise).gives !== 'number') throw wrong(`${at} can’t be a percentage of ${block.of.data}, because that isn’t one number.`)
      both(other!, otherwise)
    }
  }
  return used
}
function idleFilter({ name, title }: DashboardFilter) {
  return new Problem('invalid', name === 'days' ? `Nothing goes by the filter ${title}, because no part takes days, or each one has its own.` : `Nothing goes by the filter ${title}. Give a part {"filter": "${name}"} in its input, for what should follow it.`)
}
/** What someone picked. A web address only has words, so 7 can be "7", and all of them can be "". */
function pickedOn(filters: DashboardFilter[], picks: Picked = {}): Picked {
  const chosen = Object.entries(picks).map(([name, value]) => {
    const filter = filters.find((one) => one.name === name)
    if (!filter) throw new Problem('invalid', `This dashboard has no filter called "${name}". ${filters.length ? `It has: ${filters.map((one) => one.name).join(', ')}.` : 'It has none.'}`)
    const option = filter.options.find((one) => String(one.value ?? '') === String(value ?? ''))
    if (!option) throw new Problem('invalid', `${filter.title} can’t be ${JSON.stringify(value)}. It can be: ${filter.options.map((one) => JSON.stringify(one.value)).join(', ')}.`)
    return [name, option.value] as const
  })
  return { ...startsAt(filters), ...Object.fromEntries(chosen) }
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

/** One number as a percentage of another, with what it was made of. */
function shareOf({ value, note }: Gives['number'], { value: of }: Gives['number'], { title }: DataRow): Gives['number'] {
  if (!of) throw new Problem('invalid', `${title} is 0, so nothing can be a percentage of it.`)
  return { value: Math.round(value / of * 1000) / 10, note: `${value.toLocaleString('en-AU')} of ${of.toLocaleString('en-AU')}${note ? `, ${note}` : ''}` }
}

export async function showDashboard(context: Context, id: string, picks?: Picked): Promise<DashboardDetails> {
  const one = find(context, id)
  const { filters = [] } = one
  const picked = pickedOn(filters, picks)
  // With the website off, each part says so and the page still opens.
  const all = await listData(context).catch((error: unknown) => { if (error instanceof Problem) return error; throw error })
  // The same data twice, such as a list and its bars, is one question.
  const asked = new Map<string, Promise<Gives[keyof Gives]>>()
  const ask = (rows: DataRow[], data: string, input: Record<string, Value>) => { const name = JSON.stringify([data, input]); if (!asked.has(name)) asked.set(name, getData(context, data, input, rows)); return asked.get(name)! }
  const blocks = await Promise.all(named(one.blocks).map(async (block): Promise<ShownBlock> => {
    if (block.show === 'text') return block
    const row = Array.isArray(all) ? all.find(({ data }) => data === block.data) : undefined
    const title = block.title ?? (row && block.of && Array.isArray(all) ? `${row.title} out of ${all.find(({ data }) => data === block.of!.data)?.title ?? block.of.data}` : row?.title)
    try {
      if (!Array.isArray(all)) throw all
      const input = row ? inputOf(block, row, picked) : {}
      if (!row) return { ...block, gives: await ask(all, block.data!, input) }
      const other = block.of && all.find(({ data }) => data === block.of!.data)
      if (block.of && !other) checkData(all, block.of.data)
      const second = other && block.of ? otherInput(block.of, other, row, input, picked) : {}
      const share = async (input: Record<string, Value>, second: Record<string, Value>) => (other ? shareOf(await ask(all, row.data, input) as Gives['number'], await ask(all, other.data, second) as Gives['number'], other) : ask(all, row.data, input))
      if (!block.compare) return { ...block, ...(title && { title }), gives: await share(input, second) }
      const { now, was, needs, days } = bothPeriods(row, input)
      const both = other && bothPeriods(other, second)
      const gives = await share(now, both?.now ?? {})
      const goesBack = Math.min(row.goesBack ?? Infinity, other?.goesBack ?? Infinity)
      const earlier = Math.max(needs, both?.needs ?? 0) > goesBack ? { alone: `This only goes back ${goesBack} days, so there’s nothing to compare the last ${days === 1 ? 'day' : `${days} days`} with.` } : await share(was, both?.was ?? {}).then((was) => ({ was }), (error: unknown) => { if (error instanceof Problem) return { alone: `There’s nothing from before to compare with. ${error.message}` }; throw error })
      return { ...block, ...(title && { title }), gives, ...earlier }
    } catch (error) { if (!(error instanceof Problem)) throw error; return { ...block, ...(title && { title }), trouble: error.message } }
  }))
  return { ...summary(id, one), revision: one.revision, filters, blocks, canHide: !!who(context) && one.maker === who(context), past: one.past.map(({ title, by, at, blocks }, number) => ({ number, title, by, at, blocks: blocks.length })) }
}

function sameRevision(one: Dashboard, revision: number | undefined) {
  if (revision !== one.revision) throw new Problem('changed_since', `Someone changed this dashboard since you last read it (revision ${revision ?? 'left out'} is now ${one.revision}). Look at what’s there now, then try again.`)
}

const asItWas = ({ title, blocks, filters = [], by, at }: Dashboard): Version => ({ title, blocks, filters, by, at })

export interface DashboardChange { dashboard?: string | undefined; revision?: number | undefined; title?: string | undefined; blocks?: DashboardBlock[] | undefined; filters?: DashboardFilter[] | undefined; private?: boolean | undefined }
export async function saveDashboard(context: Context, { dashboard: given, revision, title, blocks, filters, private: hide }: DashboardChange) {
  const all = blocks || filters ? await listData(context) : []
  const me = who(context)
  // From here on nothing waits, so nobody else's change gets in between.
  const old = given === undefined ? undefined : find(context, given)
  if (old) sameRevision(old, revision)
  const next = { blocks: named(blocks ?? old?.blocks ?? []), filters: filters ?? old?.filters ?? [] }
  if (blocks || filters) {
    const used = check(all, next.blocks, next.filters)
    const idle = next.filters.find(({ name }) => !used.has(name))
    if (idle && filters) throw idleFilter(idle)
    // The last part that went by one is gone, so there's nothing to pick any more.
    next.filters = next.filters.filter(({ name }) => used.has(name))
  }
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
  context.store.keep(key(id), {
    ...(before.maker || me ? { maker: before.maker ?? me! } : {}), ...(isPrivate && { onlyFor: onlyFor ?? me! }),
    title: called, ...next, by: context.by, at: new Date().toISOString(), revision: (old?.revision ?? 0) + 1,
    // What was private stays so when the rest is shown to everyone.
    past: onlyFor && !isPrivate ? [] : old && (title !== undefined || blocks || filters) ? [asItWas(old), ...past].slice(0, PAST) : past,
  } satisfies Dashboard)
  return showDashboard(context, id)
}
/** Only some of its parts. Everything else stays as it is. */
export async function changeDashboard(context: Context, id: string, revision: number, changes: z.infer<typeof changesInput>) {
  const old = find(context, id)
  sameRevision(old, revision)
  let blocks = named(old.blocks)
  let filters: DashboardFilter[] | undefined
  const at = (part: string) => { const index = blocks.findIndex((one) => one.id === part); if (index < 0) throw new Problem('invalid', `There’s no part with the id ${part}. ${blocks.length ? `There’s: ${blocks.map((one) => one.id).join(', ')}.` : 'It has none.'}`); return index }
  const put = (part: DashboardBlock, before: string | undefined) => { const place = before === undefined ? blocks.length : at(before); blocks = named(blocks.toSpliced(place, 0, part as typeof blocks[number])) }
  for (const one of changes) {
    if ('add' in one) put(one.add, one.before)
    else if ('move' in one) { const part = blocks[at(one.move)]!; if (one.before !== one.move) { blocks = blocks.filter((each) => each !== part); put(part, one.before) } }
    else if ('remove' in one) blocks = blocks.toSpliced(at(one.remove), 1)
    else if ('change' in one) blocks = blocks.with(at(one.change), Object.fromEntries(Object.entries({ ...blocks[at(one.change)], ...one.to }).filter(([, value]) => value !== null && value !== undefined)) as unknown as typeof blocks[number])
    else filters = one.filters
  }
  if (blocks.length > MOST) throw new Problem('invalid', `A dashboard has ${MOST} parts at most, and this would be ${blocks.length}.`)
  // Someone else may have changed it by the time this is checked, and then it says so.
  return saveDashboard(context, { dashboard: id, revision, blocks, filters })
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
  context.store.keep(key(id), { ...one, title: was.title, blocks: was.blocks, filters: was.filters ?? [], by: context.by, at: new Date().toISOString(), revision: one.revision + 1, past: [asItWas(one), ...one.past].slice(0, PAST) })
  return showDashboard(context, id)
}
