// Draws drafts, and tries out what's about to be published, on the admin's side. It runs the code that's live in a process of its own, so a page that never finishes or eats memory is stopped there, and the live website never meets it.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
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
  /** How long one page may take and all of them together, how much memory it gets, and how long it stays ready. */
  limits: { page: number; everything: number; memory: number; quiet: number }
}

export function openDrawing({ website, live, packed, data: place, key, env, limits }: DrawingOptions) {
  mkdirSync(place, { recursive: true, mode: 0o700 })
  // Node's limits on files go by where a folder really is.
  const data = realpathSync(place)
  const [code, content] = [join(data, 'code'), join(data, 'content')]
  mkdirSync(code, { recursive: true })
  mkdirSync(content, { recursive: true })
  let running: Running & { id: string } | undefined
  let filled: string | undefined
  let quiet: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  /** One drawing at a time, so one that's stuck takes nobody else's with it. They wait for it to be stopped instead. */
  let last: Promise<unknown> = Promise.resolve()

  // Something stuck in a loop hears nothing, so this doesn't ask.
  const end = () => { clearTimeout(quiet); running?.child.kill('SIGKILL'); running = undefined }

  async function unpack(id: string) {
    const folder = join(code, id)
    if (existsSync(join(folder, 'server.js'))) return folder
    if (!existsSync(packed(id))) throw new Problem('invalid', 'Wiblet has no copy of the code that’s live, so it can’t draw this or try it out before it’s published. Open Deploy and put a build live. What visitors see stays as it is.')
    const next = mkdtempSync(join(code, '.new-'))
    const tar = spawn('tar', ['-xzf', '-', '-C', next, '--no-same-owner'], { stdio: ['pipe', 'ignore', 'ignore'] })
    const ended = new Promise<number | null>((done, failed) => { tar.once('exit', done); tar.once('error', failed) })
    await pipeline(createReadStream(packed(id)), tar.stdin).catch(() => undefined)
    if (await ended || !existsSync(join(next, 'server.js'))) { rmSync(next, { recursive: true, force: true }); throw new Problem('invalid', 'Wiblet’s copy of the code that’s live is broken. Open Deploy and build it again.') }
    renameSync(next, folder)
    for (const name of readdirSync(code)) if (name !== id) rmSync(join(code, name), { recursive: true, force: true })
    return folder
  }

  /** The live code, running here with what's live. */
  async function ready(id: string) {
    const versions = JSON.stringify(live())
    if (versions !== filled) { writePublished(content, await website.everything(Object.keys(live()))); filled = versions }
    if (running?.id !== id) end()
    if (running) return running
    const folder = await unpack(id)
    const one = await startBuild({ folder, data: content, key, env: { ...env, WIBLET_SITE_ADDRESS: website.url }, test: true, drafts: limits.memory }).catch((error: Error) => { throw new Problem('invalid', `The code that’s live didn’t start here, so it can’t draw this. ${error.message}`) })
    if (stopped) { one.child.kill('SIGKILL'); throw new Problem('invalid', 'Wiblet is stopping.') }
    running = { ...one, id }
    one.child.once('exit', () => { if (running?.child === one.child) running = undefined })
    return running
  }

  async function ask<Answer>(id: string, action: 'preview' | 'try', body: object, lasts: number, late: string): Promise<Answer> {
    const { port, child } = await ready(id)
    clearTimeout(quiet)
    let response: Response
    let answer: (Answer & { message?: string; problems?: ContentProblem[] }) | undefined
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
    // Code from before it could be tried out like this can still draw the page.
    if (response.status === 404 && action === 'try') return ('everywhere' in body ? { broken: [] } : await ask(id, 'preview', body, lasts, late)) as Answer
    if (!response.ok) throw new Problem('invalid', answer?.message ?? 'The website’s code gave no answer.', answer?.problems)
    return answer!
  }

  /** Runs this after everything that's waiting. It's undefined for a website whose code was put there by hand, because nothing here has that. */
  function next<Answer>(work: (id: string) => Promise<Answer>): Promise<Answer | undefined> {
    const mine = last.then(async () => {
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
    preview(page: string, draft: Content) {
      const what = JSON.stringify([page, draft, live()])
      const known = asked.get(what)
      if (known) return known
      const drawn = next((id) => ask<{ html: string }>(id, 'preview', { page, content: draft }, limits.page, 'The page didn’t finish drawing.'))
      asked.set(what, drawn)
      void drawn.catch(() => undefined).finally(() => asked.delete(what))
      return drawn
    },
    /** Draws the page the way visitors would get it, and then every other page, because they may show it too. It throws if any would break. */
    tryOut: (page: string, content: Content, slug?: string) => next(async (id) => {
      const body = { page, content, ...(slug && { slug }) }
      const kept = 'Nothing was published, and visitors see what they saw before.'
      await ask(id, 'try', body, limits.page, `With this, the page never finishes drawing. ${kept}`)
      const { broken } = await ask<{ broken: { path: string; message: string }[] }>(id, 'try', { ...body, everywhere: true }, limits.everything, `With this, another page of the website never finishes drawing. ${kept}`)
      if (broken.length) throw new Problem('invalid', `This would break ${broken.length === 1 ? 'another page' : `${broken.length} other pages`} of the website. ${kept}\n\n${broken.slice(0, 10).map(({ path, message }) => `${path}: ${message}`).join('\n')}`)
    }),
    stop() { stopped = true; end() },
  }
}
