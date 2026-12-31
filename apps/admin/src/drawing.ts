// Draws drafts, and tries out what's about to be published, on the admin's side. It runs the code that's live in a process of its own, so a page that never finishes or eats memory is stopped there, and the live website never meets it.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { BRIDGE_VERSION, type Content } from 'wiblet'
import type { ContentProblem } from 'wiblet/content'
import { startBuild, type Running } from 'wiblet/host'
import { writePublished } from 'wiblet/published'
import { Problem } from './problem.ts'
import type { Website } from './website.ts'

export interface DrawingOptions {
  /** The live website. */
  website: Website
  /** Everything that's live there, by its version. */
  live: () => Record<string, string>
  /** The file with a build, which may not be here any more. */
  packed: (id: string) => string
  /** A folder of its own, for the live code and content. */
  data: string
  key: string
  /** What the website's code finds in its environment. */
  env: NodeJS.ProcessEnv
  /** The test values that an owner set in the admin. */
  secrets?: () => Record<string, string>
  /** How long one page may take and all of them together, how much memory it gets, and how long it stays ready. */
  limits: { page: number; everything: number; memory: number; quiet: number }
}

/** The website's code answered, and it can't draw this. */
class Refusal extends Problem {
  status: number
  constructor(message: string, status: number, problems?: ContentProblem[], unset?: string[]) { super('invalid', message + advice(unset), problems); this.status = status }
}
const advice = (unset: string[] = []) => (unset.length ? `\n\nDrafts are drawn with test values, and its code looked for ${unset.join(', ')}, which ${unset.length > 1 ? 'have' : 'has'} none. You can still publish this, because the live website tries it with its own first. To see drafts of it, give ${unset[0]} a test value in Settings, on its plugin’s page or under Secrets. It’s there once the website’s code lists it in its settings.` : '')

/** What a page looks like: its styles, fonts and pictures. Scripts and pages of the website's never come from the admin's address. */
const LOOKS: Record<string, string> = { '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon' }
/** Where the admin has those files of a build that isn't live. */
export const DRAFT_FILES = '/draft-files/'

/** What the admin's settings for this start with. */
const STAND_IN = 'WIBLET_STAND_IN_'
/** What the website's code finds where drafts are drawn, and on the draft website, in place of the live website's settings. Whoever runs the admin gives them on purpose, and nothing else of the admin's gets there. */
export const standIns = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith(STAND_IN) && !/^(WIBLET_|NODE_|PATH$|PORT$|HOST$|LD_)/.test(name.slice(STAND_IN.length))).map(([name, value]) => [name.slice(STAND_IN.length), value]))

export function openDrawing({ website, live, packed, data: place, key, env, secrets = () => ({}), limits }: DrawingOptions) {
  mkdirSync(place, { recursive: true, mode: 0o700 })
  // Node's limits on files go by where a folder really is.
  const data = realpathSync(place)
  const [code, content] = [join(data, 'code'), join(data, 'content')]
  mkdirSync(code, { recursive: true })
  mkdirSync(content, { recursive: true })
  let running: Running & { id: string; with: string } | undefined
  let filled: string | undefined
  let before: string | undefined
  let quiet: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  /** One drawing at a time, so one that's stuck takes nobody else's with it. They wait for it to be stopped instead. */
  let last: Promise<unknown> = Promise.resolve()

  // Something stuck in a loop hears nothing, so this doesn't ask.
  const end = () => { clearTimeout(quiet); running?.child.kill('SIGKILL'); running = undefined }

  async function unpack(id: string) {
    const folder = join(code, id)
    if (existsSync(join(folder, 'server.js'))) return folder
    if (!existsSync(packed(id))) throw new Problem('invalid', 'Wiblet has no copy of the website’s code here any more, so it can’t draw this or try it out before it’s published. Open Publish, bring a commit in under Commits, and publish it. What visitors see stays as it is.')
    const next = mkdtempSync(join(code, '.new-'))
    const tar = spawn('tar', ['-xzf', '-', '-C', next, '--no-same-owner'], { stdio: ['pipe', 'ignore', 'ignore'] })
    const ended = new Promise<number | null>((done, failed) => { tar.once('exit', done); tar.once('error', failed) })
    await pipeline(createReadStream(packed(id)), tar.stdin).catch(() => undefined)
    if (await ended || !existsSync(join(next, 'server.js'))) { rmSync(next, { recursive: true, force: true }); throw new Problem('invalid', 'Wiblet’s copy of the website’s code is broken. Open Publish, and bring a commit in under Commits.') }
    renameSync(next, folder)
    // It goes back and forth between the code in Wiblet and the live one.
    for (const name of readdirSync(code)) if (name !== id && name !== before) rmSync(join(code, name), { recursive: true, force: true })
    return folder
  }

  /** A file from the public folder of a build that's been unpacked here, if it's part of how a page looks. */
  function lookOf(id: string, path: string) {
    const type = LOOKS[extname(path).toLowerCase()]
    if (!type || !/^[\w-]+$/.test(id)) return
    const top = join(code, id, 'public')
    const full = normalize(join(top, path))
    if (!full.startsWith(top + sep) || !statSync(full, { throwIfNoEntry: false })?.isFile() || !realpathSync(full).startsWith(top + sep)) return
    return { full, type }
  }
  const fromHere = (id: string, words: string) => words.replaceAll(/(["'(]|, )(\/[^"'()\s,?#<>&]+\.\w+)/g, (all, before: string, path: string) => (lookOf(id, path) ? `${before}${DRAFT_FILES}${id}${path}` : all))

  /** The live code, running here with what's live. */
  async function ready(id: string) {
    const versions = JSON.stringify(live())
    if (versions !== filled) { const ids = Object.keys(live()); writePublished(content, ids.length ? await website.everything(ids) : {}); filled = versions }
    const values = secrets()
    if (running && running.id !== id) before = running.id
    if (running?.id !== id || running.with !== JSON.stringify(values)) end()
    if (running) return running
    const folder = await unpack(id)
    const one = await startBuild({ folder, data: content, key, env: { ...env, WIBLET_SITE_ADDRESS: website.url }, secrets: values, test: true, drafts: limits.memory }).catch((error: Error) => { throw new Problem('invalid', `The website’s code didn’t start here, so it can’t draw this. ${error.message}`) })
    if (stopped) { one.child.kill('SIGKILL'); throw new Problem('invalid', 'Wiblet is stopping.') }
    running = { ...one, id, with: JSON.stringify(values) }
    one.child.once('exit', () => { if (running?.child === one.child) running = undefined })
    return running
  }

  async function ask<Answer>(id: string, action: 'preview' | 'try', body: object, lasts: number, late: string): Promise<Answer> {
    const { port, child } = await ready(id)
    clearTimeout(quiet)
    let response: Response
    let answer: (Answer & { message?: string; problems?: ContentProblem[]; unset?: string[] }) | undefined
    try {
      response = await fetch(`http://127.0.0.1:${port}/_wiblet/${action}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, ...body }), signal: AbortSignal.timeout(lasts) })
      answer = await response.json() as typeof answer
    } catch (error) {
      const isLate = (error as Error).name === 'TimeoutError'
      if (child === running?.child) end(); else child.kill('SIGKILL')
      throw new Problem('invalid', isLate ? `${late} That took more than ${lasts / 1000} seconds, so it was stopped. The website’s code may be going round in circles.` : 'The website’s code stopped while it was drawing this. It may have run out of memory.')
    }
    quiet = setTimeout(end, limits.quiet)
    quiet.unref()
    if (!response.ok) throw new Refusal(answer?.message ?? 'The website’s code gave no answer.', response.status, answer?.problems, answer?.unset)
    return answer!
  }

  /** Runs this after everything that's waiting. It's undefined for a website whose code was put there by hand, because nothing here has that. */
  function next<Answer>(work: (id: string) => Promise<Answer>, build?: string): Promise<Answer | undefined> {
    const mine = last.then(async () => {
      if (build) return work(build)
      const now = await website.running()
      if (!now) return
      if (!now.build) throw new Problem('website_refused', 'No code has been put live there yet.')
      return work(now.build)
    })
    last = mine.catch(() => undefined)
    return mine
  }
  /** The same draft in two windows is only drawn once. */
  const asked = new Map<string, Promise<{ html: string } | undefined>>()

  return {
    /** Draws a draft with the code of this build, or else with what's live. */
    preview(page: string, draft: Content, build?: string) {
      const what = JSON.stringify([page, draft, build, live(), secrets()])
      const known = asked.get(what)
      if (known) return known
      const drawn = next((id) => ask<{ html: string }>(id, 'preview', { page, content: draft }, limits.page, 'The page didn’t finish drawing.').then(({ html }) => (
        // The live website doesn't have the styles of a build that isn't live. Links stay as they are.
        { html: build ? html.replaceAll(/<style[^>]*>[^]*?<\/style>|<(?!a\s)[a-z][^>]*>/gi, (tag) => fromHere(id, tag)) : html })), build)
      asked.set(what, drawn)
      void drawn.catch(() => undefined).finally(() => asked.delete(what))
      return drawn
    },
    /** A style, font or picture of a build that isn't live, for its previews. */
    look(id: string, path: string) {
      const found = lookOf(id, path)
      if (!found) return
      const body = readFileSync(found.full)
      return { type: found.type, body: found.type.startsWith('text/css') ? Buffer.from(fromHere(id, body.toString('utf8'))) : body }
    },
    /** Draws the page the way visitors would get it, and then every other page, because they may show it too. It throws if any would break. */
    tryOut: (page: string, content: Content, slug?: string) => next(async (id) => {
      type Broken = { broken: { id: string; path: string; message: string }[] }
      const body = { page, content, ...(slug && { slug }) }
      const kept = 'Nothing was published, and visitors see what they saw before.'
      const failed = new Set<string>()
      try {
        for (const one of (await ask<Broken>(id, 'try', body, limits.page, `With this, the page never finishes drawing. ${kept}`)).broken) failed.add(one.id)
        for (const one of (await ask<Broken>(id, 'try', { ...body, everywhere: true }, limits.everything, `With this, another page of the website never finishes drawing. ${kept}`)).broken) failed.add(one.id)
      } catch (error) {
        if (!(error instanceof Refusal && error.status === 404)) throw error
        // Code from before it could be tried out like this can still draw the page. The website looks for itself whether that fails.
        await ask(id, 'preview', { page, content }, limits.page, `With this, the page never finishes drawing. ${kept}`).catch((error) => { if (!(error instanceof Refusal)) throw error })
        return
      }
      if (!failed.size) return
      // It may only be missing the website's own settings here. The website has them, so it draws just these, and says which would break there.
      const { broken } = await website.tryOut({ ...body, only: [...failed] })
      const mine = broken.find((one) => one.id === page)
      if (mine) throw new Problem('invalid', `The page’s code failed with this content: ${mine.message}`)
      if (broken.length) throw new Problem('invalid', `This would break ${broken.length === 1 ? 'another page' : `${broken.length} other pages`} of the website. ${kept}\n\n${broken.slice(0, 10).map(({ path, message }) => `${path}: ${message}`).join('\n')}`)
    }),
    stop() { stopped = true; end() },
  }
}
