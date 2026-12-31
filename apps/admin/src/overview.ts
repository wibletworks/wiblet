// One page on its own: what it says, what waits, how search engines see it and what it links to. All in words, for whoever looks before they change anything.
import type { Content, Field } from 'wiblet'
import { isContent, isMany, isOwn, itemFields, sameContent, shorten } from 'wiblet/content'
import { isAbout, isSetting } from 'wiblet/settings'
import { allOf, inside, livePath, open, overIn, siblings, titleIn, toFix, type Context, type PageSummary, type WebsiteStatus } from './operations.ts'
import { changesIn, inWords, type FieldChange } from './publishing.ts'
import type { LinkIdea, SeoPage, SeoProblem } from './seo.ts'

export interface LinkedPage { id: string; title: string; path: string }
export interface PageOverview extends PageSummary {
  website: WebsiteStatus
  /** The words in each field of the draft, cut short. Pictures and other pages are named. */
  says: { field: string; label: string; words: string }[]
  /** Its name, its address and its options. changed marks the ones that someone set. The others say what the code starts them with. */
  settings: { field: string; label: string; words: string; changed?: true }[]
  /** What visitors would see that's different, field by field. It's empty if the page isn't live, because then all of it is new. */
  waiting: FieldChange[]
  /** What to fix before it can go live. */
  toFix: { field: string; label: string; message: string }[]
  /** How search engines see it, from the last check of the live website. */
  search?: Pick<SeoPage, 'written' | 'live' | 'words'> & { problems: Pick<SeoProblem, 'key' | 'message' | 'field' | 'ignored'>[]; ideas: Pick<LinkIdea, 'to' | 'toTitle' | 'words'>[] }
  /** The pages that link to it in their own part, and the ones that it links to. It's missing until it has been live for a check. */
  links?: { from: LinkedPage[]; to: LinkedPage[] }
  /** In a nested collection, what it's under, from the top down, and the ones right under it. */
  over?: { id: string; title: string }[]
  under?: { id: string; title: string }[]
  /** The ones beside it in its list. */
  beside: { at: number; of: number; before?: string; after?: string }
}

/** A list says what its first few items are called, and everything else says itself. */
function saying(field: Field, value: unknown, titleOf: (id: string) => string) {
  if (!isMany(field)) return inWords(field, value, titleOf)
  const items = value as Content[]
  const names = items.map((item) => {
    const of = field.kind === 'sections' ? field.of[item.section as string]?.title : undefined
    const [first] = Object.entries(itemFields(field, item) ?? {}).map(([name, one]) => (isMany(one) ? '' : inWords(one, item[name], titleOf))).filter(Boolean)
    return shorten([of, first].filter(Boolean).join(': '), 60)
  }).filter(Boolean)
  return names.length ? `${names.slice(0, 4).join(', ')}${items.length > 4 ? ` and ${items.length - 4} more` : ''}` : inWords(field, value, titleOf)
}

export async function overview(context: Context, id: string): Promise<PageOverview> {
  const { page, site, status, summary, draft, liveContent } = await open(context, id)
  const report = await context.seo.report(allOf(context, site))
  const known = new Map(report.pages.map((one) => [one.id, one]))
  const titleOf = (one: string) => known.get(one)?.title ?? one
  const list = siblings(context, site, page)
  const at = list.indexOf(id)
  const seen = known.get(id)
  const linked = (pages: SeoPage[]) => pages.map(({ id, title, path }) => ({ id, title, path }))
  const links = summary.state !== 'not_published' ? context.seo.links(livePath(context.store, page), id) : undefined
  const nested = page.collection?.nested ? page.collection : undefined
  const named = (id: string) => ({ id, title: titleIn(context.store, nested!, id) })
  return {
    ...summary, website: status,
    says: Object.entries(page.fields).filter(([name, one]) => isContent(name, one)).map(([field, about]) => ({ field, label: about.label, words: shorten(saying(about, draft[field], titleOf), 320) })),
    settings: Object.entries(page.fields).flatMap(([field, about]) => (isSetting(about) && (page.part || isOwn(field) || isAbout(field)) ? [{ field, label: about.label, words: shorten(saying(about, draft[field], titleOf), 320), ...(!sameContent(draft[field], about.start) && { changed: true as const }) }] : [])),
    waiting: liveContent ? changesIn(page.fields, liveContent, draft, titleOf) : [],
    toFix: toFix(context, page, draft).map(({ field, message }) => ({ field, message, label: page.fields[field.split('.')[0]!]?.label ?? field })),
    ...(report.checkedAt && seen && { search: {
      ...(seen.written && { written: seen.written }), ...(seen.live && { live: seen.live }), ...(seen.words !== undefined && { words: seen.words }),
      problems: report.problems.filter((one) => one.page === id).map(({ key, message, field, ignored }) => ({ key, message, ...(field && { field }), ignored })),
      ideas: report.ideas.filter((one) => one.page === id).map(({ to, toTitle, words }) => ({ to, toTitle, words })),
    } }),
    ...(links && { links: { from: linked(report.pages.filter((one) => links.from.includes(one.id))), to: linked(report.pages.filter((one) => one.id !== id && links.to.includes(one.path))) } }),
    ...(nested && { over: overIn(context.store, id).map(named), under: inside(context.store, nested, id).map(named) }),
    beside: { at: at + 1, of: list.length, ...(at > 0 && { before: list[at - 1]! }), ...(list[at + 1] && { after: list[at + 1]! }) },
  }
}
