// Runs a website from the builds that it's sent. Each new one starts beside the one that's running, and only takes its place once it has drawn every page. This needs Node, tar and http.ts, and nothing else, so it hardly ever has to change.
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { Agent, createServer, request as ask, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { listen, sameKey, send } from './http.ts'

export interface HostOptions {
  /** The key that the admin publishes and deploys with. */
  key: string
  /** Where the content and the builds are kept. */
  data: string
  port: number
  host?: string | undefined
  /** This is a test website, opened at this address. Only people the admin sends can see it. */
  test?: string | undefined
  /** What the website's code finds in its environment, if that isn't what this was started with. */
  env?: NodeJS.ProcessEnv
}
/** What a build says about itself, in its package.json. */
export interface BuildAbout { builtAt?: string; commit?: string; message?: string; author?: string }
export interface HostedBuild extends BuildAbout { id: string }
export interface HostState { now?: string; builds: HostedBuild[] }

/** How many builds stay, to go back to. */
const KEPT = 5
const MINUTE = 60_000
/** A new build has this long to start and draw its pages. */
const START = MINUTE
const LARGEST = 1_000_000_000
/** Previews run in their own process. It's capped here, given this long to answer, and dropped after this much quiet. */
const PREVIEW_MEMORY_MB = 512
// Below the admin's own wait, so a stuck preview is stopped here first and the admin gets a clean answer.
const PREVIEW_TIMEOUT = 8_000
const PREVIEW_IDLE = 60_000
const isBuild = (id: string) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(id)
/** These are about one connection, so they aren't passed on. Node also fails on some of them. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade', 'expect'])
const wait = (time: number) => new Promise<undefined>((done) => setTimeout(done, time, undefined).unref())

const seal = (key: string, what: string, until: number) => `${until}.${createHmac('sha256', key).update(`${what} ${until}`).digest('base64url')}`
const opens = (key: string, what: string, given = '') => { const until = Number(given.split('.')[0]); return until > Date.now() && sameKey(`Bearer ${given}`, seal(key, what, until)) }
/** The address that lets someone into a test website. It works for five minutes, and then their browser stays let in for a week. */
export const testLink = (address: string, key: string) => `${address}/_wiblet/open?pass=${seal(key, 'open', Date.now() + 5 * MINUTE)}`
const COOKIE = 'wiblet_test'

interface Running { id: string; port: number; child: ChildProcess; /** What it last said, for when it goes wrong. */ said: () => string; stop: () => Promise<void> }
class Refused extends Error {}

export async function startHost({ key, data: place, port, host, test, env = process.env }: HostOptions) {
  mkdirSync(place, { recursive: true })
  // Node's limits on files go by where a folder really is.
  const data = realpathSync(place)
  // How long a preview may take, how much memory it gets and how long it stays warm. Overridable for tuning and tests.
  const previewTimeout = Number(env.WIBLET_PREVIEW_TIMEOUT) || PREVIEW_TIMEOUT
  const previewPause = Number(env.WIBLET_PREVIEW_IDLE) || PREVIEW_IDLE
  const previewMemoryMb = Number(env.WIBLET_PREVIEW_MEMORY) || PREVIEW_MEMORY_MB
  const builds = join(data, 'builds')
  const pointer = join(builds, 'now')
  const agent = new Agent({ keepAlive: true })
  mkdirSync(builds, { recursive: true })
  let running: Running | undefined
  let stopped = false
  /** One change at a time. Publishing waits for it too, so nothing lands in a website that's on its way out. */
  let changing: Promise<unknown> = Promise.resolve()
  /** What the admin has asked the website, and hasn't heard back on. */
  const asked = new Set<Promise<void>>()

  const about = (id: string): HostedBuild => { try { return { id, ...(JSON.parse(readFileSync(join(builds, id, 'package.json'), 'utf8')) as { wiblet?: BuildAbout }).wiblet } } catch { return { id } } }
  /** Newest first, by when each arrived. */
  const list = () => readdirSync(builds, { withFileTypes: true }).filter((one) => one.isDirectory() && isBuild(one.name)).map((one) => about(one.name)).sort((a, b) => (b.builtAt ?? '').localeCompare(a.builtAt ?? ''))
  const now = () => { try { const id = readFileSync(pointer, 'utf8').trim(); return isBuild(id) && existsSync(join(builds, id, 'server.js')) ? id : undefined } catch { return undefined } }

  async function start(id: string, role?: 'preview'): Promise<Running> {
    const folder = join(builds, id)
    // The test website's code hasn't been looked at by anyone yet, so it can only open its own files.
    const limits = test ? ['--permission', `--allow-fs-read=${folder}`, `--allow-fs-read=${data}`, `--allow-fs-write=${data}`] : []
    // A preview process is memory-capped, so a draft that eats memory crashes only it, never the one serving visitors.
    const memory = role === 'preview' ? [`--max-old-space-size=${previewMemoryMb}`] : []
    const child = spawn(process.execPath, [...limits, ...memory, join(folder, 'server.js')], { env: { ...env, PORT: '0', HOST: '127.0.0.1', WIBLET_SITE_KEY: key, WIBLET_DATA: data, WIBLET_HOSTED: '1', WIBLET_TEST: test ? '1' : '', ...(role === 'preview' ? { WIBLET_PREVIEW: '1' } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    const gone = new Promise<undefined>((done) => child.once('exit', () => done(undefined)))
    const found = new Promise<number>((done) => {
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (words: Buffer) => {
        // Where it is inside is nobody's business but this file's.
        process[stream === child.stdout ? 'stdout' : 'stderr'].write(words.toString().replace(/^Website +http:\/\/localhost:\d+\n/m, ''))
        said = (said + words).slice(-4000)
        const at = /http:\/\/localhost:(\d+)/.exec(said)
        if (at) done(Number(at[1]))
      })
    })
    const stop = async () => { child.kill('SIGTERM'); await Promise.race([gone, wait(6000)]); child.kill('SIGKILL') }
    const inside = await Promise.race([found, gone, wait(START)])
    if (!inside) { await stop(); throw new Refused(`The new build didn’t start.\n\n${said.trim()}`) }
    return { id, port: inside, child, said: () => said, stop }
  }

  /** Every page has to be drawn with what's published before anyone sees it. */
  async function check({ port, said }: Running) {
    const response = await fetch(`http://127.0.0.1:${port}/_wiblet/check`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(START) }).catch(() => undefined)
    // A build from before there was a check can't be asked.
    if (response?.status === 404) return []
    const answer = await response?.json().catch(() => undefined) as { problems?: { path: string; message: string }[] } | undefined
    if (!answer?.problems) throw new Refused(`The new build started, but it doesn’t answer.\n\n${said().trim()}`)
    return answer.problems
  }

  async function use(id: string) {
    await Promise.all(asked)
    const next = await start(id)
    const problems = await check(next).catch(async (error) => { await next.stop(); throw error })
    // On a test website you may want to see what's wrong.
    if (problems.length && !test) {
      await next.stop()
      throw new Refused(`The new build can’t draw ${problems.length === 1 ? 'a page' : `${problems.length} pages`} with what’s published there, so it isn’t live:\n\n${problems.map(({ path, message }) => `${path}: ${message}`).join('\n')}`)
    }
    const last = running
    running = next
    writeFileSync(`${pointer}.next`, id)
    renameSync(`${pointer}.next`, pointer)
    watch(next)
    // The previews process draws the old build's code, so drop it; the next preview starts one on the new build.
    stopPreview()
    // Whoever is still being answered by the last one gets their answer.
    if (last) void last.stop()
    for (const { id: old } of list().filter((one) => one.id !== id && one.id !== last?.id).slice(KEPT - 2)) rmSync(join(builds, old), { recursive: true, force: true })
    return problems
  }

  /** Starts it again if it stops by itself. */
  function watch(one: Running) {
    one.child.once('exit', () => {
      if (stopped || running !== one) return
      running = undefined
      console.error('The website stopped by itself. Starting it again.')
      void again(1000)
    })
  }
  async function again(pause: number) {
    const id = now()
    if (stopped || running || !id) return
    try {
      const one = await start(id)
      // A new build may have taken over meanwhile.
      if (stopped || running) return void one.stop()
      watch(running = one)
    } catch (error) {
      console.error((error as Error).message)
      // Nobody waits for this, because the way out may be a new build.
      void wait(pause).then(() => again(Math.min(pause * 2, MINUTE)))
    }
  }
  const change = <Result>(what: () => Promise<Result>) => { const next = changing.catch(() => undefined).then(what); changing = next.catch(() => undefined); return next }

  // Previews run in their own process, never the one serving visitors, so a draft that loops or runs out of memory can't hold up a visit. The process is kept warm between previews, and dropped when it goes quiet, crashes, or a new build goes live.
  let preview: Running | undefined
  let previewId: string | undefined
  let previewStarting: Promise<Running | undefined> | undefined
  let previewIdle: ReturnType<typeof setTimeout> | undefined
  function stopPreview() {
    if (previewIdle) { clearTimeout(previewIdle); previewIdle = undefined }
    const one = preview; preview = undefined; previewId = undefined
    // A stuck preview won't answer SIGTERM (its event loop is busy), so end it at once rather than leave it spinning or orphan it when the host stops.
    if (one) one.child.kill('SIGKILL')
  }
  async function previewFor(id: string): Promise<Running | undefined> {
    if (preview && previewId === id) return preview
    if (preview) stopPreview()
    if (previewStarting) return previewStarting
    previewStarting = (async () => {
      try {
        const one = await start(id, 'preview')
        if (stopped) { void one.stop(); return undefined }
        preview = one; previewId = id
        one.child.once('exit', () => { if (preview === one) { preview = undefined; previewId = undefined } })
        return one
      } catch (error) {
        console.error(`A preview process didn’t start: ${(error as Error).message}`)
        return undefined
      } finally { previewStarting = undefined }
    })()
    return previewStarting
  }
  async function answerPreview(request: IncomingMessage, response: ServerResponse) {
    const id = running?.id ?? now()
    const child = id ? await previewFor(id) : undefined
    if (!child) return send(response, 503, { message: now() ? 'The preview is starting. Try again in a moment.' : 'No code is live here yet.' })
    if (previewIdle) clearTimeout(previewIdle)
    previewIdle = setTimeout(stopPreview, previewPause); previewIdle.unref()
    let done = false
    // Once a preview is abandoned or stuck, its process can't be reused, so stop it and let the next preview start a fresh one. This doesn't depend on who gives up first, the admin or the host, and never touches the process serving visitors.
    const end = (kill: boolean) => { if (done) return; done = true; clearTimeout(timer); if (kill) stopPreview(); inside.destroy() }
    const inside = ask({ host: '127.0.0.1', port: child.port, agent, method: 'POST', path: request.url, headers: Object.fromEntries(Object.entries(request.headers).filter(([name]) => !HOP.has(name))) }, (answer) => {
      if (done) return
      done = true; clearTimeout(timer)
      response.writeHead(answer.statusCode!, answer.headers)
      answer.pipe(response)
      answer.on('error', () => response.destroy())
    })
    // No answer in time means the draft is looping: stop the process and tell the admin.
    const timer = setTimeout(() => { if (done) return; end(true); if (!response.headersSent) send(response, 504, { message: 'The preview took too long and was stopped.' }) }, previewTimeout)
    // The process crashed or ran out of memory (its own exit clears it); or we ended it ourselves, in which case done is already set.
    inside.on('error', () => { if (done) return; done = true; clearTimeout(timer); if (!response.headersSent) send(response, 502, { message: 'The preview process stopped. Try again.' }) })
    // The admin gave up, or the connection dropped, before any answer: the process may be stuck mid-draw, so stop it rather than leave it running and hand it to the next preview.
    response.on('close', () => { if (!done && !response.writableFinished) end(true) })
    request.pipe(inside)
  }

  /** Takes in a build: a gzipped tar of the folder that wiblet build made. */
  async function take(request: IncomingMessage, id: string) {
    const place = mkdtempSync(join(builds, '.new-'))
    try {
      const tar = spawn('tar', ['-xzf', '-', '-C', place, '--no-same-owner'], { stdio: ['pipe', 'ignore', 'pipe'] })
      let trouble = ''
      tar.stderr.on('data', (words) => { trouble += words })
      const ended = new Promise<number | null>((done, failed) => { tar.once('exit', done); tar.once('error', failed) })
      let size = 0
      await pipeline(request, async function* (chunks) { for await (const chunk of chunks) { size += (chunk as Buffer).length; if (size > LARGEST) throw new Refused('That build is over 1 GB.'); yield chunk } }, tar.stdin).catch((error) => { if (error instanceof Refused) throw error })
      if (await ended || !existsSync(join(place, 'server.js'))) throw new Refused(`That isn’t a website’s build, or it didn’t arrive whole.${trouble ? `\n\n${trouble.trim()}` : ''}`)
      rmSync(join(builds, id), { recursive: true, force: true })
      renameSync(place, join(builds, id))
    } finally {
      rmSync(place, { recursive: true, force: true })
    }
  }

  async function answerBuild(request: IncomingMessage, response: ServerResponse, id: string | undefined) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    const state = (): HostState => { const id = running?.id ?? now(); return { ...(id && { now: id }), builds: list() } }
    if (!id && request.method === 'GET') return send(response, 200, state())
    if (!id || !isBuild(id) || !['PUT', 'POST'].includes(request.method!)) return send(response, 404, { message: 'This website doesn’t know that request.' })
    try {
      const isNew = request.method === 'PUT' && running?.id !== id
      if (isNew) await take(request, id)
      const problems = await change(async () => {
        if (running?.id === id) return []
        if (!existsSync(join(builds, id, 'server.js'))) throw new Refused('That build isn’t here any more.')
        try { return await use(id) } catch (error) { if (isNew) rmSync(join(builds, id), { recursive: true, force: true }); throw error }
      })
      send(response, 200, { ...state(), problems })
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error)
      send(response, error instanceof Refused ? 422 : 500, { message: error instanceof Refused ? error.message : 'The website hit a fault of its own. Its log shows more.' })
    }
  }

  const page = (response: ServerResponse, status: number, title: string, words: string) => { response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...(status === 503 && { 'retry-after': '5' }) }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>:root{color-scheme:light dark}body{max-width:32em;margin:15vh auto;padding:0 24px;font:16px/1.5 system-ui}</style><h1>${title}</h1><p>${words}</p>`) }
  /** Lets in whoever came from the admin. */
  function admit(request: IncomingMessage, response: ServerResponse, url: URL) {
    if (url.pathname === '/_wiblet/open') {
      if (!opens(key, 'open', url.searchParams.get('pass') ?? '')) { page(response, 403, 'This link has run out', 'Open the test website from Wiblet’s admin again.'); return false }
      response.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${seal(key, 'seen', Date.now() + 7 * 24 * 60 * MINUTE)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${test!.startsWith('https:') ? '; Secure' : ''}` }).end()
      return false
    }
    if (opens(key, 'seen', request.headers.cookie?.split('; ').find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1))) return true
    page(response, 403, 'This is a test website', 'Open it from Wiblet’s admin, on the Deploy screen.')
    return false
  }

  const server = createServer(async (request, response) => {
    const url = URL.parse(request.url ?? '/', 'http://website')
    if (!url) return void response.writeHead(400).end()
    const [, isBridge, id] = /^\/_wiblet\/(build)(?:\/([^/]+))?$/.exec(url.pathname) ?? []
    if (isBridge) return answerBuild(request, response, id)
    const bridge = url.pathname.startsWith('/_wiblet/') && url.pathname !== '/_wiblet/open'
    if (test && !bridge && !admit(request, response, url)) return
    if (bridge && !sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    // Previews go to their own process, not the one serving visitors.
    if (bridge && request.method === 'POST' && url.pathname === '/_wiblet/preview') return void answerPreview(request, response)
    if (bridge) {
      await changing
      // The admin may have stopped waiting.
      if (response.destroyed) return
      const done = new Promise<void>((heard) => response.once('close', heard)); asked.add(done); void done.then(() => asked.delete(done))
    }
    if (!running) return bridge ? send(response, 503, { message: now() ? 'The website is starting. Try again in a moment.' : 'No code has been put live here yet.' }) : page(response, 503, 'Nothing here yet', 'This website is on its way.')
    const inside = ask({ host: '127.0.0.1', port: running.port, agent, method: request.method, path: request.url, headers: Object.fromEntries(Object.entries(request.headers).filter(([name]) => !HOP.has(name))) }, (answer) => {
      response.writeHead(answer.statusCode!, { ...answer.headers, ...(test && { 'x-robots-tag': 'noindex' }) })
      answer.pipe(response)
      answer.on('error', () => response.destroy())
    })
    inside.on('error', () => { if (response.headersSent) response.destroy(); else page(response, 503, 'One moment', 'This page is on its way back. Try again in a few seconds.') })
    response.on('close', () => { if (!response.writableFinished) inside.destroy() })
    request.pipe(inside)
  })
  const url = await listen(server, port, host)
  for (const name of readdirSync(builds)) if (name.startsWith('.new-')) rmSync(join(builds, name), { recursive: true, force: true })
  await change(() => again(1000))
  return { url, stop: async () => { stopped = true; stopPreview(); agent.destroy(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await running?.stop() } }
}

/** From a terminal, or in a container, everything comes from the environment. */
if (import.meta.main) {
  const { WIBLET_SITE_KEY: key, WIBLET_DATA: data, PORT = '4800', HOST, WIBLET_TEST_ADDRESS: test } = process.env
  const missing = [!key && 'WIBLET_SITE_KEY, the key that the admin publishes with', !data && 'WIBLET_DATA, a folder to keep the content and the builds in'].filter(Boolean)
  if (missing.length || key!.length < 24) { console.error(missing.length ? `The website needs ${missing.join(', and ')}.` : 'WIBLET_SITE_KEY is too short to be safe. Use at least 24 characters that nobody could guess.'); process.exit(1) }
  const { url, stop } = await startHost({ key: key!, data: data!, port: Number(PORT), host: HOST, test })
  console.log(`Ready    ${url}`)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { setTimeout(() => process.exit(0), 7000).unref(); void stop().finally(() => process.exit(0)) })
}
