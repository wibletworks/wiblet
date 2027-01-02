// Everything that's waiting to go live, code and content together, and putting it live in one go.
import type { Content, Field, Fields, SiteDescription } from 'wiblet'
import { isMany, isOwn, itemFields, itemName, sameContent, shorten, tidy, type ContentProblem } from 'wiblet/content'
import { ORDER } from 'wiblet/nest'
import { asSaved, changedIn, isOnlyCode, isPart, isSetting, withWords } from 'wiblet/settings'
import { richOf, wordsOf } from 'wiblet/rich'
import { whyNot } from './by-itself.ts'
import type { CodeWaiting } from './deploys.ts'
import { asVisitorsHave, backTo, describe, hereIs, holdWords, itemsOf, knownSite, look, openAddresses, partsOf, publish, publishEarly, startMarks, takeDown, toFix, type Context, type Item, type Plugged, type WebsiteStatus } from './operations.ts'
import { Problem } from './problem.ts'
import type { Store } from './store.ts'

/** One field that visitors would see something else in, in a few words. */
export interface FieldChange { field: string; label: string; live: string; draft: string }
export interface ChangeWaiting {
  id: string
  title: string
  path: string
  collection?: string
  /** new has never been live, back was taken down before, and changed is live now with other words. */
  kind: 'new' | 'back' | 'changed'
  revision: number
  editedBy?: string
  editedAt?: string
  fields: FieldChange[]
  /** What has to be fixed first. */
  problems: (ContentProblem & { label: string })[]
  /** It can only go live together with the code in Wiblet: all of it, or some of the fields. */
  needsCode?: 'all' | 'some'
  /** Entries that this shows, by id. They aren't live, so they have to go too, or first. */
  needs: { id: string; title: string }[]
}
interface Place { id: string; title: string; path: string }
/** What putting the code in Wiblet live does to the pages. */
export interface CodeChanges {
  adds: Place[]
  /** Visitors get "not found" there. What it says is kept. */
  takesAway: Place[]
  /** Words that visitors see now and that this code has no place for, by page. They're kept too. */
  hides: (Place & { fields: string[] })[]
  /** Fields that this code has and the other doesn't, by page. */
  gains: (Place & { fields: string[] })[]
  /** Fields that say what the code says, where this code says something else, by page. */
  says: (Place & { fields: string[] })[]
  /** Plugins that this code has and the other doesn't, and the other way round. What one kept stays in the website's database. */
  plugins: { adds: PluginNamed[]; takesAway: PluginNamed[] }
}
interface PluginNamed { name: string; title: string }
/** Somewhere that Wiblet keeps someone's own words, while the code has new ones since they wrote them. */
export interface WordsAsked { id: string; title: string; path: string; revision: number; field: string; label: string; kind: Field['kind']; ours: string; code: string }
/** One time that someone pressed Publish, or that new code went live by itself. */
export interface Publishing {
  id: string
  by: string
  /** Whose commit it is, if Wiblet put it live by itself. */
  from?: string
  at: string
  /** It isn't finished. */
  running?: true
  code?: { build: string; commit: string; message: string; /** What was live before. */ before?: string }
  pages: { id: string; title: string; version: string; before?: string }[]
  /** What didn't go live, and why. */
  left: { id: string; title: string; message: string }[]
  /** How many there were to do. */
  of: number
  /** Why nothing went live. */
  failed?: string
  undone?: { by: string; at: string; /** The versions that putting things back made. */ versions?: string[] }
}

const KEPT = 20
export const records = (store: Store) => store.kept<Publishing[]>('publishes') ?? []

/** A value in a few words. */
export function inWords(field: Field, value: unknown, titleOf: (id: string) => string): string {
  if (isMany(field)) { const { length } = value as unknown[]; return length ? `${length} ${itemName(field)}${length === 1 ? '' : 's'}` : '' }
  if (field.kind === 'toggle') return value ? 'On' : 'Off'
  if (field.kind === 'choice') { const option = (field.options as Record<string, unknown>)[value as string]; return typeof option === 'string' ? option : String(value ?? '') }
  if (field.kind === 'entry') return value ? titleOf(value as string) : ''
  if (field.kind === 'link') { const { label, href } = value as { label: string; href: string }; return [label, href && `(${href})`].filter(Boolean).join(' ') }
  if (field.kind === 'media') { const { id, alt } = value as { id: string; alt: string }; return id ? alt || 'A picture' : '' }
  return field.kind === 'richText' ? wordsOf(richOf(value as string).blocks) : String(value ?? '')
}
/** Two texts cut to where they start to differ. */
function aroundChange(before: string, after: string): [string, string] {
  let same = 0
  while (same < Math.min(before.length, after.length) && before[same] === after[same]) same++
  const from = same > 60 ? Math.max(0, before.lastIndexOf(' ', same - 30) + 1) : 0
  return [before, after].map((one) => `${from && one ? '…' : ''}${shorten(one.slice(from), 140)}`) as [string, string]
}
/** What's different inside a list, when it's as long as it was. */
export function changesIn(fields: Fields, live: Content, draft: Content, titleOf: (id: string) => string, at = '', names = ''): FieldChange[] {
  return Object.entries(fields).flatMap(([name, field]): FieldChange[] => {
    if (sameContent(live[name], draft[name])) return []
    const [a, b] = [live[name], draft[name]]
    const label = names + field.label
    // The number means nothing to anyone. That it moved does.
    if (name === ORDER) return [{ field: name, label, live: '', draft: 'Moved in the list' }]
    if (isMany(field) && Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((one: Content, index) => one.section === (b[index] as Content).section)) {
      return a.flatMap((one: Content, index) => changesIn(itemFields(field, one) ?? {}, one, b[index] as Content, titleOf, `${at}${name}.${index}.`, `${label} ${index + 1}, `))
    }
    const [before, after] = aroundChange(inWords(field, a, titleOf), inWords(field, b, titleOf))
    return [{ field: at + name, label, live: before, draft: before === after ? `${after}${after ? ', changed' : 'Changed'}` : after }]
  })
}

/** What going from one version of the code to another does to what visitors see. */
export function compareCode(store: Store, before: SiteDescription | undefined, after: SiteDescription, /** Goes by what people see in the admin, and not by what visitors see. */ here = false): CodeChanges {
  const [from, to] = [before && (here ? hereIs(store, before) : asVisitorsHave(store, before)), hereIs(store, after)!]
  const place = ({ id, title, path }: Place): Place => ({ id, title, path })
  const all = (site: SiteDescription | undefined) => [...site?.pages ?? [], ...site?.collections ?? []]
  const seen = (id: string) => [id, ...store.entries(id).map((one) => one.id)].flatMap((one): Content[] => { const its = here ? store.draft(one) ?? store.live(one) : store.live(one); return its ? [asSaved(its.content)] : [] })
  const now = all(to)
  const named = ({ id, fields }: { id: string; fields: Fields }) => Object.keys(fields).filter((name) => isOwn(name) && !(isPart(id) && name.startsWith('site_')))
  const shared = [...all(from), ...from?.parts ?? []].flatMap((one) => { const next = [...now, ...to.parts ?? []].find(({ id }) => id === one.id); return next && !sameContent(next.fields, one.fields) ? [[one, next] as const] : [] })
  const pluginsIn = (site: SiteDescription | undefined) => (site?.plugins as Plugged[] | undefined)?.filter(({ leaves }) => !leaves).map(({ name, title }) => ({ name, title })) ?? []
  const without = (those: PluginNamed[], others: PluginNamed[]) => those.filter(({ name }) => !others.some((one) => one.name === name))
  return {
    plugins: { adds: before ? without(pluginsIn(after), pluginsIn(before)) : [], takesAway: without(pluginsIn(before), pluginsIn(after)) },
    adds: from ? now.filter((one) => !all(from).some(({ id }) => id === one.id)).map(place) : [],
    // A page that's only code is always there, and the others once they're published.
    takesAway: all(from).filter((one) => !now.some(({ id }) => id === one.id) && (here || seen(one.id).length || 'item' in one === false && isOnlyCode(one.fields))).map(place),
    hides: shared.flatMap(([one, next]) => {
      const lost = new Set(here ? named(one).filter((name) => !Object.hasOwn(next.fields, name)) : [])
      for (const content of seen(one.id)) {
        const was = tidy(one.fields, content)
        // What comes back unchanged from the other fields has a place there.
        const back = tidy(one.fields, tidy(next.fields, was))
        for (const name of named(one)) if (!sameContent(back[name], was[name])) lost.add(name)
      }
      return lost.size ? [{ ...place(next), fields: [...lost].map((name) => one.fields[name]!.label) }] : []
    }),
    gains: shared.flatMap(([one, next]) => { const fields = named(next).filter((name) => !Object.hasOwn(one.fields, name)).map((name) => next.fields[name]!.label); return fields.length ? [{ ...place(next), fields }] : [] }),
    says: withWords(before).flatMap((one) => {
      const next = withWords(after).find(({ id }) => id === one.id)
      const saved = here ? store.draft(one.id) ?? store.live(one.id) : store.live(one.id)
      if (!next || !saved && !here && !isOnlyCode(one.fields)) return []
      const [was, now, isTheirs, isWritten] = [startMarks(one), startMarks(next), changedIn(asSaved(saved?.content ?? {})), changedIn(asSaved(store.draft(one.id)?.content ?? {}))]
      const fields = Object.keys(now).filter((name) => was[name] !== undefined && was[name] !== now[name] && !isTheirs(name) && !isWritten(name)).map((name) => next.fields[name]!.label)
      const its = withWords(to).find(({ id }) => id === one.id)!
      return fields.length ? [{ ...place(its), fields }] : []
    }),
  }
}

/** An address that visitors can open now, and that the code has nothing at. */
export interface TakenOff extends Place { /** The change that's waiting and has this address. It's only gone if that doesn't go along. */ back?: string; /** Where the same page is with this code. The old address doesn't lead there. */ now?: string }
export async function takesOff(context: Context, to: SiteDescription, /** The code that the drafts are for. */ here = to): Promise<TakenOff[]> {
  const { store, website } = context
  const from = store.liveSite()
  if (!from) return []
  const after = openAddresses(store, to)
  const there = new Set(after.map(({ path }) => path))
  const gone = openAddresses(store, from).filter(({ path }) => !there.has(path))
  if (!gone.length) return []
  const { redirects } = await website.addresses().catch(() => ({ redirects: [] }))
  const waits = new Map(itemsWaiting(context, here).map(({ summary }) => [summary.path, summary.id]))
  return gone.filter(({ path }) => !redirects.some((one) => one.from === path)).map((one) => { const [back, now] = [waits.get(one.path), after.find(({ id }) => id === one.id)?.path]; return { ...one, ...(back && { back }), ...(now && { now }) } })
}
/** Nothing that visitors can open goes away unless whoever publishes says that they know. */
export function sayTakesOff(gone: TakenOff[], said = 0) {
  if (!gone.length || gone.length === said) return
  const some = gone.slice(0, 20).map(({ path }) => path).join(', ')
  throw new Problem('invalid', `This takes ${gone.length === 1 ? '1 page' : `${gone.length} pages`} off the live website, and visitors would get “not found” there: ${some}${gone.length > 20 ? ` and ${gone.length - 20} more` : ''}. Nothing has gone live. If that’s right, publish again with takes_off set to ${gone.length}.${gone.some(({ back }) => back) ? ' Some of them are waiting here, so publishing those along with it keeps them.' : ''}`)
}

export interface Waiting {
  /** The code in Wiblet, if it isn't live yet. */
  code?: CodeWaiting & CodeChanges & { takesOff: TakenOff[] }
  /** A commit that's being brought in, so it isn't in here yet. */
  building?: { commit: string; message: string }
  changes: ChangeWaiting[]
  /** Where the code has new words, and Wiblet keeps the ones that someone wrote here. It's in the way of nothing. */
  asks: WordsAsked[]
  /** Someone's publishing now. */
  publishing?: Publishing
  /** The last time. */
  last?: Publishing & { canUndo: boolean }
  /** One page that someone published by itself since then, from its editor. */
  since?: { id: string; title: string; by: string; at: string }
  website: WebsiteStatus
}

/** Every page and entry that has something visitors don't see yet. */
function itemsWaiting(context: Context, site: SiteDescription) {
  const { store } = context
  return itemsOf(store, site).map((item) => ({ item, ...describe(context, item) })).filter(({ waits }) => waits)
}
/** Whether visitors saw it once and someone took it down since. Undoing the publish that brought it doesn't count. */
export const wasTakenDown = (store: Store, id: string) => { const [last] = records(store); return store.everLive(id) && !(last?.undone && last.pages.some((one) => one.id === id && !one.before)) }
/** How much is waiting, for the menu. What someone took down on purpose doesn't count. */
export const pagesWaiting = (context: Context, site: SiteDescription) => itemsWaiting(context, site).filter(({ summary }) => summary.state === 'changed' || !summary.takenDown).length
/** How much there is to do on the Publish page: changes that aren't live, and words to choose between. */
export const countWaiting = (context: Context, site: SiteDescription, /** There's code that isn't live. */ code: boolean) => pagesWaiting(context, site) + [...site.pages, ...partsOf(site)].reduce((sum, one) => sum + describe(context, one).asks.length, 0) + (code ? 1 : 0)

export async function waiting(context: Context): Promise<Waiting> {
  const { store, deploys } = context
  const [old] = records(store)
  // The admin was stopped in the middle of it.
  if (old?.running && !busy.has(store)) {
    const { running: _, code: its, ...rest } = old
    const one = { ...rest, ...(its && await deploys?.onLive().catch(() => undefined) === its.build && { code: its }) }
    const words = 'The admin stopped before it got there. Publish again for the rest.'
    store.keep('publishes', [{ ...one, ...(one.code || one.pages.length ? { left: [...one.left, { id: '', title: 'The rest', message: words }] } : { failed: words }) }, ...records(store).slice(1)])
  }
  const { status, site } = await look(context)
  const building = deploys?.building()
  if (!site) return { ...(building && { building }), changes: [], asks: [], website: status }
  const code = await deploys?.waiting()
  const all = itemsWaiting(context, site)
  const byId = new Map(all.map((one) => [one.summary.id, one.summary]))
  const titleOf = (id: string) => byId.get(id)?.title ?? id
  const changes = all.map(({ item, summary, draft, revision, liveContent }): ChangeWaiting => {
    const needs = new Set<string>()
    const problems = toFix(context, item, draft, (id) => byId.has(id) && !!needs.add(id))
    const { id, title, path, collection, editedBy, editedAt, needsCode } = summary
    return {
      id, title, path, ...(collection && { collection }), kind: liveContent ? 'changed' : summary.takenDown ? 'back' : 'new', revision,
      ...(editedBy && { editedBy }), ...(editedAt && { editedAt }), ...(needsCode && { needsCode }), problems: problems.map((one) => ({ ...one, label: item.fields[one.field.split('.')[0]!]?.label ?? one.field })),
      fields: liveContent ? changesIn(item.fields, liveContent, draft, titleOf) : [],
      needs: [...needs].map((id) => ({ id, title: titleOf(id) })),
    }
  })
  const asks = [...site.pages, ...partsOf(site)].flatMap((page): WordsAsked[] => {
    const { summary: { id, title, path }, draft, revision, asks } = describe(context, page)
    return asks.map(({ field, label, words }) => { const [ours, code] = aroundChange(inWords(page.fields[field]!, draft[field], titleOf), inWords(page.fields[field]!, words, titleOf)); return { id, title, path, revision, field, label, kind: page.fields[field]!.kind, ours, code: ours === code ? `${code}${code ? ', changed' : 'Changed'}` : code } })
  })
  const [last] = records(store)
  const [newest] = await store.releases(1)
  const alone = newest && !last?.running && newest.at > (last?.undone?.at ?? last?.at ?? '') && !records(store).some((one) => [...one.pages.map(({ version }) => version), ...one.undone?.versions ?? []].includes(newest.version))
  const itsPage = alone ? itemsOf(store, site).find(({ id }) => id === newest.page) : undefined
  return {
    ...(alone && { since: { id: newest.page, title: itsPage ? describe(context, itsPage).summary.title : newest.page, by: newest.by, at: newest.at } }),
    ...(code && { code: { ...code, ...compareCode(store, store.liveSite(), site), takesOff: code.first ? [] : await takesOff(context, site) } }), ...(building && { building }), changes, asks, website: status,
    ...(last && (last.running ? { publishing: last } : { last: { ...last, canUndo: canUndo(last) } })),
  }
}
/** Something that went live: several changes at once, or one page that someone published by itself. */
export interface WentLive extends Pick<Publishing, 'id' | 'by' | 'from' | 'at' | 'code' | 'left' | 'failed' | 'undone'> { pages: { id: string; title: string; /** Nobody could see it before. */ first?: true; /** It was deleted since, or the code in Wiblet hasn't got it. */ gone?: true }[]; /** Only the newest one can be taken back. */ canUndo?: true }
/** What went live before, newest first. */
export async function wentLive(context: Context): Promise<{ publishes: WentLive[] }> {
  const { store } = context
  const { site } = await look(context)
  const titles = new Map<string, string>()
  const items = itemsOf(store, site)
  for (const item of items) {
    const { summary, liveContent } = describe(context, item)
    // What went live, and not what someone has typed since.
    titles.set(item.id, item.collection && liveContent ? String(liveContent[item.collection.titledBy] ?? '').trim() || summary.title : summary.title)
  }
  const releases = await store.releases(200)
  const first = new Set(releases.filter((one) => one.first).map(({ version }) => version))
  const kept = records(store)
  const together = kept.filter((one) => !one.running)
  /** Its page can't be opened here any more. */
  const gone = (id: string) => (site && !titles.has(id) || store.entry(id)?.deletedAt ? { gone: true as const } : {})
  const known = new Set(kept.flatMap((one) => [...one.pages.map(({ version }) => version), ...one.undone?.versions ?? []]))
  const several = together.map(({ id, by, from, at, code, pages, left, failed, undone }): WentLive => ({
    id, by, ...(from !== undefined && { from }), at, left, ...(code && { code }), ...(failed && { failed }), ...(undone && { undone: { by: undone.by, at: undone.at } }), ...(id === kept[0]?.id && canUndo(kept[0]) && { canUndo: true as const }),
    pages: pages.map(({ id, title, version }) => ({ id, title, ...(first.has(version) && { first: true as const }), ...gone(id) })),
  }))
  // Older ones that were published together are only known by their pages.
  const single = releases.filter(({ version }) => !known.has(version)).map((one): WentLive => ({ id: one.version, by: one.by, at: one.at, left: [], pages: [{ id: one.page, title: titles.get(one.page) ?? one.page, ...(one.first && { first: true as const }), ...gone(one.page) }] }))
  return { publishes: [...several, ...single].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100) }
}
const canUndo = (one: Publishing) => !one.undone && !one.running && (one.pages.length > 0 || !!one.code?.before)

/** Only one at a time, because each has to find things as the one before left them. */
const busy = new WeakSet<Store>()
/** Longer than this, and what's in front of the admin may stop waiting. It carries on by itself. */
const ANSWERS = 45_000

export async function publishChanges(context: Context, { build, pages, takes_off }: { build?: string | undefined; pages: { page: string; revision: number }[]; takes_off?: number | undefined }, /** Whose commit it is, when nobody pressed anything. Then this waits until all of it is done. */ from?: string) {
  const { store, deploys } = context
  if (busy.has(store)) throw new Problem('invalid', 'Someone is publishing now. Look again in a moment.')
  if (!build && !pages.length) throw new Problem('invalid', 'There’s nothing to publish in that. Give the code’s build, or at least one page.')
  busy.add(store)
  const keep = (more: Partial<Publishing>) => { Object.assign(one, more); store.keep('publishes', [one, ...records(store).filter(({ id }) => id !== one.id)].slice(0, KEPT)); context.changed?.() }
  const at = new Date().toISOString()
  const one: Publishing = { id: at.replaceAll(/\D/g, ''), by: context.by, ...(from !== undefined && { from }), at, running: true, pages: [], left: [], of: pages.length + (build ? 1 : 0) }
  let code: CodeWaiting | undefined
  try {
    const { site } = await knownSite(context)
    code = await deploys?.waiting()
    if (build && code?.build !== build) throw new Problem('changed_since', 'The code in Wiblet is another commit now, or it’s live already. Look at what’s waiting, then try again.')
    if (build && !code?.first && site) sayTakesOff((await takesOff(context, site)).filter(({ back }) => !pages.some(({ page }) => page === back)), takes_off)
    const titles = new Map(itemsWaiting(context, site).map(({ summary }) => [summary.id, summary.title]))
    keep({})
    const work = run(titles, site).catch((error: unknown) => { if (!(error instanceof Problem)) console.error(error); keep({ failed: error instanceof Problem ? error.message : 'Wiblet hit a fault of its own. The admin’s log shows more.' }) }).finally(() => { keep({ running: undefined }); busy.delete(store) })
    await (from === undefined ? Promise.race([work, new Promise((done) => setTimeout(done, ANSWERS).unref())]) : work)
  } catch (error) { busy.delete(store); throw error }
  return waiting(context)

  async function run(titles: Map<string, string>, site: SiteDescription | undefined) {
    if (build && code) {
      const before = await deploys!.onLive()
      // What's new with this code goes ahead of it, and shows once the code does. So there's never a moment with one and not the other.
      const early = new Map<string, NonNullable<Awaited<ReturnType<typeof publishEarly>>>>()
      const takeBack = () => Promise.allSettled([...early.values()].map((one) => one.takeBack()))
      // It's noted first, so it can be undone even if the admin stops right after.
      keep({ code: { build, commit: code.commit, message: code.message, ...(before && { before }) } })
      try {
        for (let went = !!before; went;) {
          went = false
          for (const { page, revision } of pages) {
            if (early.has(page)) continue
            // One that can't go yet gets its turn after the code, and says why if it still can't. A website with an older Wiblet takes none of them early.
            const sent = await publishEarly(context, page, revision, (id) => early.has(id)).catch((error: unknown) => { if (!(error instanceof Problem) || error.code === 'website_off') throw error })
            if (sent) { early.set(page, sent); went = true }
          }
        }
        const letGo = site && await holdWords(context, site)
        try { await deploys!.putLive(build, context.by, from) } catch (error) { await letGo?.(); throw error }
      } catch (error) { await takeBack(); keep({ code: undefined }); throw error }
      for (const [id, { arrived }] of early) { arrived(); one.pages.push({ id, title: titles.get(id) ?? id, version: store.live(id)!.version }) }
      await store.saved()
      pages = pages.filter(({ page }) => !early.has(page))
      // The same pages may link and look differently with other code.
      context.seo.soon()
    }
    // One that shows another can only go once that one is live, so this goes round until nothing more can.
    let rest = pages
    for (let went = true; went && rest.length;) {
      went = false
      const next: typeof pages = []
      const left: Publishing['left'] = []
      for (const each of rest) {
        const title = titles.get(each.page) ?? each.page
        const before = store.live(each.page)?.version
        try {
          await publish(context, each.page, each.revision)
          const version = store.live(each.page)?.version
          if (version && version !== before) one.pages.push({ id: each.page, title, version, ...(before && { before }) })
          went = true
        } catch (error) {
          if (!(error instanceof Problem)) throw error
          next.push(each)
          left.push({ id: each.page, title, message: [error.message, ...error.problems?.map(({ field, message }) => `${field}: ${message}`) ?? []].join(' ') })
          // With the website away, the others would only wait for it one by one.
          if (['website_off', 'website_refused'].includes(error.code)) { for (const { page } of rest.slice(rest.indexOf(each) + 1)) left.push({ id: page, title: titles.get(page) ?? page, message: error.message }); keep({ left }); return }
        }
        keep({})
      }
      rest = next
      keep({ left })
    }
  }
}

/** Puts code live that came in by itself. Nobody's looking, so it only goes if visitors lose nothing by it, and every draft stays a draft. */
export async function publishByItself(context: Context, build: string, from: string): Promise<{ live: true } | { stays: string } | 'later'> {
  const { store } = context
  if (busy.has(store)) return 'later'
  const { code, website } = await waiting(context)
  if (!website.on || busy.has(store)) return 'later'
  // It's the same as what's live, or someone put it live already.
  if (!code) return { live: true }
  const site = store.website()
  if (code.build !== build || !site) return 'later'
  const why = whyNot(store, code, site)
  if (why) return { stays: why }
  try { await publishChanges(context, { build, pages: [] }, from) } catch (error) { if (!(error instanceof Problem)) throw error; return error.code === 'website_off' || busy.has(store) ? 'later' : { stays: error.message } }
  const [last] = records(store)
  if (!last?.failed) return { live: true }
  // Nothing went live, so the time before can still be undone.
  store.keep('publishes', records(store).slice(1))
  context.changed?.()
  return { stays: last.failed }
}

/** Puts back what visitors saw before the last time that someone published. What people wrote stays in the drafts. */
export async function undoPublish(context: Context, id: string) {
  const { store, deploys } = context
  const [last] = records(store)
  if (!last || last.id !== id) throw new Problem('not_found', last ? 'Only the last time can be undone, and someone has published since.' : 'Nothing has been published from here yet.')
  if (!canUndo(last)) throw new Problem('invalid', last.undone ? 'That was undone already.' : 'There’s nothing in that to undo.')
  if (busy.has(store)) throw new Problem('invalid', 'Someone is publishing now. Look again in a moment.')
  busy.add(store)
  try {
    // The older code knows nothing of the newer pages, and that's fine. The other way round it might not be.
    if (last.code?.before && await deploys?.onLive() === last.code.build) { await deploys!.putLive(last.code.before, context.by); deploys!.itself.pause('undone', context.by); context.seo.soon(); await knownSite(context) }
    const left: Publishing['left'] = []
    const versions: string[] = []
    for (const { id: page, title, version, before } of [...last.pages].reverse()) {
      // Whatever someone published since then stays.
      if (store.live(page)?.version !== version) { left.push({ id: page, title, message: 'Someone has published this since, so it stays as it is.' }); continue }
      const old = before === undefined ? undefined : await store.version(page, before)
      try { if (old) { await backTo(context, page, old.content); const now = store.live(page)?.version; if (now) versions.push(now) } else await takeDown(context, page) } catch (error) { if (!(error instanceof Problem)) throw error; left.push({ id: page, title, message: error.message }) }
    }
    store.keep('publishes', records(store).map((one) => (one.id === id ? { ...one, left, undone: { by: context.by, at: new Date().toISOString(), versions } } : one)))
    context.changed?.()
  } finally { busy.delete(store) }
  return waiting(context)
}
