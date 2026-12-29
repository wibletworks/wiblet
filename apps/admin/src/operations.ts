// Everything that can be done in Wiblet, once. The admin's screens and the MCP server both run these, so an agent can do whatever a person can.
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Content, PageDescription, Release } from 'wiblet'
import { publishProblems, sameContent, shapeProblems, tidy, type ContentProblem } from 'wiblet/content'
import { z } from 'zod'
import { Problem } from './problem.ts'
import type { Store } from './store.ts'
import type { Website } from './website.ts'

export interface Context { store: Store; website: Website; guides: string; by: string }

export type PageState = 'not_published' | 'changed' | 'live' | 'code'
export interface PageSummary { id: string; title: string; path: string; url: string; state: PageState; editedBy?: string; editedAt?: string; publishedBy?: string; publishedAt?: string }
export interface PageDetails extends PageSummary { fields: PageDescription['fields']; revision: number; draft: Content; canDiscard: boolean; mustFixToPublish: ContentProblem[]; website: WebsiteStatus }
export interface WebsiteStatus { url: string; on: boolean; message?: string }
export interface VersionSummary { version: string; publishedAt: string; by: string; live: boolean }

/** Asks the website what it has. If it's off, carries on with what it said last time. */
async function look({ store, website }: Context) {
  let status: WebsiteStatus = { url: website.url, on: true }
  try {
    const { site, live } = await website.describe()
    store.saveWebsite(site)
    store.matchWebsite(live)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    status = { url: website.url, on: false, message: error.message }
  }
  return { status, site: store.website() }
}

function describe({ store, website }: Context, page: PageDescription) {
  const saved = store.draft(page.id)
  const live = store.live(page.id)
  const liveContent = live && tidy(page.fields, live.content, page.start)
  const draft = saved ? tidy(page.fields, saved.content, page.start) : liveContent ?? tidy(page.fields, page.start)
  const state: PageState = !Object.keys(page.fields).length ? 'code' : !live ? 'not_published' : sameContent(draft, liveContent) ? 'live' : 'changed'
  const summary: PageSummary = {
    id: page.id, title: page.title, path: page.path, url: website.url + page.path, state,
    ...(saved && { editedBy: saved.editedBy, editedAt: saved.editedAt }),
    ...(live && { publishedBy: live.by, publishedAt: live.publishedAt }),
  }
  return { summary, draft, revision: saved?.revision ?? 0, before: liveContent ?? tidy(page.fields, page.start) }
}

async function open(context: Context, id: string, needsWebsite = false) {
  const { status, site } = await look(context)
  if (needsWebsite && !status.on) throw new Problem('website_off', status.message!)
  if (!site) throw new Problem('website_off', status.message!)
  const page = site.pages.find((one) => one.id === id)
  if (!page) throw new Problem('not_found', `There is no page with the id "${id}". The pages are: ${site.pages.map((one) => one.id).join(', ')}.`)
  return { page, status, ...describe(context, page) }
}

const editable = (page: PageDescription) => {
  if (!Object.keys(page.fields).length) throw new Problem('invalid', `"${page.title}" is written in code, so its content changes in the website’s repository.`)
}
const sameRevision = (mine: number, theirs: number) => {
  if (mine !== theirs) throw new Problem('changed_since', `Someone changed the draft since you last read it (revision ${mine} is now ${theirs}). Look at what’s there now, then try again.`)
}

async function details(context: Context, id: string): Promise<PageDetails> {
  const { page, status, summary, draft, revision, before } = await open(context, id)
  return { ...summary, revision, fields: page.fields, draft, canDiscard: !sameContent(draft, before), mustFixToPublish: publishProblems(page.fields, draft), website: status }
}

/** Saves a whole new draft. The check and the save happen together, with nothing able to come between them. */
function write({ store, by }: Context, page: string, revision: number, content: Content) {
  store.saveDraft(page, { content, revision: revision + 1, editedBy: by, editedAt: new Date().toISOString() })
}

function operation<Shape extends z.ZodRawShape, Result>(parts: {
  title: string
  description: string
  input: Shape
  /** Changes nothing. */
  reads?: true
  /** Changes what visitors see. */
  goesLive?: true
  run: (context: Context, input: z.output<z.ZodObject<Shape>>) => Promise<Result>
}) { return parts }

const page = z.string().describe('The id of a page, from list_pages')
const revision = z.number().int().describe('The revision you last read. If the draft has changed since, nothing happens and you are told to read it again')

export const operations = {
  list_pages: operation({
    title: 'List pages',
    description: 'Lists every page of the website, with where each one stands: not_published, changed (the draft differs from what is live), live, or code (nothing to edit here). Also says whether the website is on.',
    input: {},
    reads: true,
    run: async (context) => {
      const { status, site } = await look(context)
      return { website: { ...status, name: site?.name }, pages: site?.pages.map((one) => describe(context, one).summary) ?? [] }
    },
  }),
  get_page: operation({
    title: 'Read a page',
    description: 'Gives a page’s fields, its draft content, the draft’s revision, and anything to fix before it can be published.',
    input: { page },
    reads: true,
    run: (context, input) => details(context, input.page),
  }),
  save_draft: operation({
    title: 'Save a draft',
    description: 'Changes some fields of a page’s draft. Visitors see nothing until publish_page. Send only the fields you want to change. A list is replaced whole, so send all of its items. A link is {"label", "href"}.',
    input: { page, revision, changes: z.record(z.string(), z.unknown()).describe('The new value of each field to change, by field name') },
    run: async (context, input) => {
      const now = await open(context, input.page)
      editable(now.page)
      sameRevision(input.revision, now.revision)
      const problems = shapeProblems(now.page.fields, input.changes)
      if (problems.length) throw new Problem('invalid', 'The changes don’t fit the page’s fields, so nothing was saved.', problems)
      const content = tidy(now.page.fields, { ...now.draft, ...input.changes })
      if (!sameContent(content, now.draft)) write(context, input.page, now.revision, content)
      return details(context, input.page)
    },
  }),
  discard_draft: operation({
    title: 'Discard the draft’s changes',
    description: 'Puts the draft back to what is live, or to the page’s starting content if it was never published. Gives back what was discarded, so save_draft can undo it.',
    input: { page, revision },
    run: async (context, input) => {
      const now = await open(context, input.page)
      editable(now.page)
      sameRevision(input.revision, now.revision)
      if (!sameContent(now.before, now.draft)) write(context, input.page, now.revision, now.before)
      return { ...await details(context, input.page), discarded: now.draft }
    },
  }),
  preview_page: operation({
    title: 'Preview the draft',
    description: 'Has the website render a page with its draft content, and gives the HTML. Nothing is published.',
    input: { page },
    reads: true,
    run: async (context, input) => {
      const now = await open(context, input.page, true)
      return { revision: now.revision, ...await context.website.preview(input.page, now.draft) }
    },
  }),
  publish_page: operation({
    title: 'Publish a page',
    description: 'Sends a page’s draft to the website, where visitors see it at once. The version before it stays in page_history.',
    input: { page, revision },
    goesLive: true,
    run: async (context, input) => {
      const now = await open(context, input.page, true)
      editable(now.page)
      sameRevision(input.revision, now.revision)
      const problems = publishProblems(now.page.fields, now.draft)
      if (problems.length) throw new Problem('invalid', 'Some fields need fixing before this can be published.', problems)
      if (now.summary.state !== 'live') {
        const release: Release = { version: randomUUID(), publishedAt: new Date().toISOString(), by: context.by, content: now.draft }
        context.store.addVersion(input.page, release)
        await context.website.publish(input.page, release)
        context.store.setLive(input.page, release.version)
      }
      return details(context, input.page)
    },
  }),
  page_history: operation({
    title: 'List published versions',
    description: 'Lists the versions of a page that have been live, newest first, with who published each one.',
    input: { page },
    reads: true,
    run: async (context, input) => {
      await open(context, input.page)
      const live = context.store.live(input.page)?.version
      return { versions: context.store.versions(input.page).map(({ version, publishedAt, by }): VersionSummary => ({ version, publishedAt, by, live: version === live })) }
    },
  }),
  restore_version: operation({
    title: 'Bring back a version',
    description: 'Puts the content of an earlier version into the draft. Visitors see nothing until publish_page. Gives back the draft it replaced, so save_draft can undo it.',
    input: { page, revision, version: z.string().describe('The version, from page_history') },
    run: async (context, input) => {
      const now = await open(context, input.page)
      editable(now.page)
      sameRevision(input.revision, now.revision)
      const old = context.store.version(input.page, input.version)
      if (!old) throw new Problem('not_found', 'That version of the page doesn’t exist. page_history lists the ones that do.')
      const content = tidy(now.page.fields, old.content, now.page.start)
      if (!sameContent(content, now.draft)) write(context, input.page, now.revision, content)
      return { ...await details(context, input.page), discarded: now.draft }
    },
  }),
  read_guide: operation({
    title: 'Read Wiblet’s guides',
    description: 'Gives one of Wiblet’s own guides, in Markdown. Leave out the name to list them.',
    input: { name: z.string().optional().describe('The name of a guide') },
    reads: true,
    run: async ({ guides }, input) => {
      const names = readdirSync(guides).filter((file) => file.endsWith('.md')).map((file) => file.slice(0, -3)).sort()
      if (!input.name) return { guides: names }
      if (!names.includes(input.name)) throw new Problem('not_found', `There is no guide called "${input.name}". The guides are: ${names.join(', ')}.`)
      return { name: input.name, markdown: readFileSync(join(guides, `${input.name}.md`), 'utf8') }
    },
  }),
}
export type Operations = typeof operations
export type OperationName = keyof Operations

export async function run(context: Context, name: string, input: unknown): Promise<unknown> {
  if (!Object.hasOwn(operations, name)) throw new Problem('not_found', `There is no operation called "${name}".`)
  const chosen = operations[name as OperationName]
  const parsed = z.object(chosen.input as z.ZodRawShape).strict().safeParse(input ?? {})
  if (!parsed.success) throw new Problem('invalid', parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('. '))
  return (chosen.run as (context: Context, input: unknown) => Promise<unknown>)(context, parsed.data)
}
