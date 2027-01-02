// Runs a website from the builds that it's sent. Each new one starts beside the one that's running, and only takes its place once it has drawn every page. This needs Node, tar, fresh.ts, http.ts and secrets.ts, and nothing else, so it hardly ever has to change.
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { Agent, createServer, request as ask, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { FRESH, openFresh } from './fresh.ts'
import { listen, readJson, sameKey, send } from './http.ts'
import { hide, openSecrets, sayLost, takeSecret, type SecretState } from './secrets.ts'

export interface HostOptions {
  /** The key that the admin publishes and deploys with. */
  key: string
  /** Where the content and the builds are kept. */
  data: string
  port: number
  host?: string | undefined
  /** This is a draft website, opened at this address. Only people the admin sends can see it. */
  test?: string | undefined
  /** Who may see it. Without this, a link from testLink is the only way in. */
  door?: {
    /** Where people show who they are. They get there with the page they wanted, as ?to=, and come back with a link from testLink. */
    address: string
    /** Whether the one that a link was made for may still come in. It's asked with every request. */
    knows: (who: string) => boolean | Promise<boolean>
  } | undefined
  /** What the website's code finds in its environment, if that isn't what this was started with. */
  env?: NodeJS.ProcessEnv
}
/** What a build says about itself, in its package.json. */
export interface BuildAbout { builtAt?: string; commit?: string; message?: string; author?: string; /** Which repository and folder it's from, so that nobody looks for its code in another. */ from?: string }
export interface HostedBuild extends BuildAbout { id: string }
export interface HostState { now?: string; builds: HostedBuild[] }

/** How many builds stay, to go back to. */
const KEPT = 5
const MINUTE = 60_000
/** A new build has this long to start. */
const START = MINUTE
/** And this long to draw its pages, and to change its plugins' tables, which may have a lot in them. */
const CHECK = 9 * MINUTE
/** Drawing a page takes a moment, so after this long something may be wrong. */
const SLOW = 5000
const LARGEST = 1_000_000_000
const isBuild = (id: string) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(id)
/** These are about one connection, so they aren't passed on. Node also fails on some of them. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade', 'expect'])
const wait = (time: number) => new Promise<undefined>((done) => setTimeout(done, time, undefined).unref())

const seal = (key: string, what: string, who: string, until: number) => `${until}.${createHmac('sha256', key).update(`${what} ${until} ${who}`).digest('base64url')}.${who}`
/** Who it was made for, if it's one of ours and still works. */
const opens = (key: string, what: string, given = '') => { const [until, , who = ''] = given.split('.'); return Number(until) > Date.now() && sameKey(`Bearer ${given}`, seal(key, what, who, Number(until))) ? who : undefined }
/** A page of this website, from whatever an address asks for. It never leads anywhere else. */
const pageIn = (to: string | null) => { const url = URL.parse(to ?? '/', 'http://website'); return url?.origin === 'http://website' ? (url.pathname + url.search).replace(/^\/+/, '/') : '/' }
/** The address that lets someone into a draft website, at the page they wanted. It works for five minutes, and then their browser stays let in for as long as the door knows them. who is letters, digits and dashes. */
export const testLink = (address: string, key: string, who = '', to = '/') => `${address}/_wiblet/open?pass=${seal(key, 'open', who, Date.now() + 5 * MINUTE)}${to === '/' ? '' : `&to=${encodeURIComponent(to)}`}`
const COOKIE = 'wiblet_test'
/** In days. */
const LET_IN = 30
/** Someone who opens a page, and not a picture in one, a form or a program. */
const opensPage = ({ method, headers: { accept, 'sec-fetch-dest': into } }: IncomingMessage) => (method === 'GET' || method === 'HEAD') && (into ? into === 'document' : !!accept?.includes('text/html'))
const STOPPED = 'The website is stopping, so nothing new goes live there.'

export interface Running { port: number; child: ChildProcess; /** What it last said, for when it goes wrong. */ said: () => string; stop: () => Promise<void> }
class Refused extends Error {
  /** A page would show visitors a secret. */
  shows?: boolean
}
interface Problem { path: string; message: string; shows?: true }

/** Starts a build as its own process, and says where it is once it answers. */
export async function startBuild({ folder, data, key, env, secrets = {}, test, drafts, ending }: { folder: string; /** Where its content is. */ data: string; key: string; env: NodeJS.ProcessEnv; /** What an owner set in the admin. It never gets into the log. */ secrets?: Record<string, string>; test?: boolean; /** It only draws drafts, with this much memory in MB, so one that eats memory stops nothing else. */ drafts?: number | undefined; /** When nobody wants it any more, even while it's still starting. */ ending?: AbortSignal }): Promise<Running> {
  // Nobody has looked at this code yet, or at this draft, so it can only open its own files.
  const limits = test ? ['--permission', `--allow-fs-read=${folder}`, `--allow-fs-read=${data}`, `--allow-fs-write=${data}`] : []
  const child = spawn(process.execPath, [...limits, ...(drafts ? [`--max-old-space-size=${drafts}`] : []), join(folder, 'server.js')], { env: { ...env, ...secrets, PORT: '0', HOST: '127.0.0.1', WIBLET_SITE_KEY: key, WIBLET_DATA: data, WIBLET_HOSTED: '1', WIBLET_TEST: test ? '1' : '', WIBLET_PREVIEW: drafts ? '1' : '' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  const gone = new Promise<undefined>((done) => child.once('exit', () => done(undefined)))
  const closed = new Promise<undefined>((done) => child.once('close', () => done(undefined)))
  const found = new Promise<number>((done) => {
    for (const stream of [child.stdout, child.stderr]) {
      const say = (given: string) => {
        const words = hide(given, secrets)
        // Where it is inside is nobody's business but this file's. What's unpublished is said by the website itself.
        if (!drafts || stream === child.stderr) process[stream === child.stdout ? 'stdout' : 'stderr'].write(words.replace(/^Website +http:\/\/localhost:\d+\n/m, ''))
        said = (said + words).slice(-4000)
        const at = /http:\/\/localhost:(\d+)/.exec(said)
        if (at) done(Number(at[1]))
      }
      // Whole lines at a time, so a secret can't slip through in two halves.
      let rest = ''
      stream.setEncoding('utf8').on('data', (words: string) => {
        rest += words
        const end = rest.length > 100_000 ? rest.length : rest.lastIndexOf('\n') + 1
        if (end) say(rest.slice(0, end))
        rest = rest.slice(end)
      }).on('end', () => { if (rest) say(rest) })
    }
  })
  const stop = async () => { child.kill('SIGTERM'); await Promise.race([gone, wait(6000)]); child.kill('SIGKILL') }
  if (ending) {
    const end = () => void stop()
    if (ending.aborted) end(); else ending.addEventListener('abort', end, { once: true })
    void gone.then(() => ending.removeEventListener('abort', end))
  }
  const port = await Promise.race([found, gone, wait(START)])
  // Its last words may still be on their way.
  if (!port) { await stop(); await Promise.race([closed, wait(500)]); throw new Refused(`The new build didn’t start.\n\n${said.trim()}`) }
  return { port, child, said: () => said, stop }
}

export async function startHost({ key, data: place, port, host, test, door, env = process.env }: HostOptions) {
  mkdirSync(place, { recursive: true })
  // Node's limits on files go by where a folder really is.
  const data = realpathSync(place)
  const builds = join(data, 'builds')
  const pointer = join(builds, 'now')
  const agent = new Agent({ keepAlive: true })
  mkdirSync(builds, { recursive: true })
  type Named = Running & { id: string }
  let running: Named | undefined
  const fresh = test ? openFresh() : undefined
  let stopped = false
  /** Ends every build that it has started, the ones that are still being tried too. */
  const ending = new AbortController()
  /** One change at a time. Publishing waits for it too, so nothing lands in a website that's on its way out. */
  let changing: Promise<unknown> = Promise.resolve()
  /** What the admin has asked the website, and hasn't heard back on. */
  const asked = new Set<Promise<void>>()

  const about = (id: string): HostedBuild => { try { return { id, ...(JSON.parse(readFileSync(join(builds, id, 'package.json'), 'utf8')) as { wiblet?: BuildAbout }).wiblet } } catch { return { id } } }
  /** Newest first, by when each arrived. */
  const list = () => readdirSync(builds, { withFileTypes: true }).filter((one) => one.isDirectory() && isBuild(one.name)).map((one) => about(one.name)).sort((a, b) => (b.builtAt ?? '').localeCompare(a.builtAt ?? ''))
  const now = () => { try { const id = readFileSync(pointer, 'utf8').trim(); return isBuild(id) && existsSync(join(builds, id, 'server.js')) ? id : undefined } catch { return undefined } }

  const secrets = openSecrets({ data, key, env })
  sayLost(secrets)
  const start = async (id: string, values = secrets.values()) => ({ id, ...await startBuild({ folder: join(builds, id), data, key, env, secrets: values, test: !!test, ending: ending.signal }) })

  /** Every page has to be drawn with what's published before anyone sees it. */
  async function check({ port, said }: Running, ignoreDatabase = false) {
    const response = await fetch(`http://127.0.0.1:${port}/_wiblet/check`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(CHECK) }).catch(() => undefined)
    // A build from before there was a check can't be asked.
    if (response?.status === 404) return []
    const answer = await response?.json().catch(() => undefined) as { problems?: Problem[]; trouble?: string } | undefined
    if (!answer?.problems) throw new Refused(`The new build started, but it doesn’t answer.\n\n${said().trim()}`)
    // Visitors can do without what its plugins keep, but it's better to hear of that before they do.
    if (answer.trouble && !ignoreDatabase) throw new Refused(`The new build started, but its plugins can’t use the website’s database, so it isn’t live. ${answer.trouble}`)
    return answer.problems
  }

  /** With values, it's the same code with a secret changed, and keep makes that count. */
  async function use(id: string, values?: Record<string, string>, keep = () => {}) {
    await Promise.all(asked)
    if (stopped) throw new Refused(STOPPED)
    const next = await start(id, values)
    const problems = await check(next, !!values).catch(async (error) => { await next.stop(); throw error })
    // On a draft website you may want to see what's wrong. A page that was broken before a secret changed can stay so, because it may need another one too.
    const before = values && running && problems.length ? new Set((await check(running, true).catch(() => [])).map(({ path }) => path)) : undefined
    if (problems.some(({ path, shows }) => shows || !before?.has(path)) && !test) {
      await next.stop()
      throw Object.assign(new Refused(`The new build can’t draw ${problems.length === 1 ? 'a page' : `${problems.length} pages`} with what’s published there, so it isn’t live:\n\n${problems.map(({ path, message }) => `${path}: ${message}`).join('\n')}`), { shows: problems.some((one) => one.shows) })
    }
    if (stopped) { await next.stop(); throw new Refused(STOPPED) }
    // If the disk is full, nothing changes.
    try {
      if (now() !== id) { writeFileSync(`${pointer}.next`, id); renameSync(`${pointer}.next`, pointer) }
      keep()
    } catch (error) { await next.stop(); throw error }
    const last = running
    running = next
    watch(next)
    fresh?.changed()
    // Whoever is still being answered by the last one gets their answer.
    if (last) void last.stop()
    if (last?.id !== id) for (const { id: old } of list().filter((one) => one.id !== id && one.id !== last?.id).slice(KEPT - 2)) rmSync(join(builds, old), { recursive: true, force: true })
    return problems
  }

  /** Starts it again if it stops by itself. */
  function watch(one: Named) {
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
      if (stopped) return
      console.error((error as Error).message)
      // Nobody waits for this, because the way out may be a new build.
      void wait(pause).then(() => again(Math.min(pause * 2, MINUTE)))
    }
  }
  const change = <Result>(what: () => Promise<Result>) => { const next = changing.catch(() => undefined).then(what); changing = next.catch(() => undefined); return next }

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

  /** Says which secrets are set, and takes in a new one. It never gives one back. */
  async function answerSecrets(request: IncomingMessage, response: ServerResponse, url: URL, name: string | undefined) {
    if (!sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    if (!name && request.method === 'GET') return send(response, 200, { secrets: secrets.about((url.searchParams.get('names') ?? '').split(',')) } satisfies { secrets: Record<string, SecretState> })
    if (!name || request.method !== 'POST') return send(response, 404, { message: 'This website doesn’t know that request.' })
    const { value: given, by = 'Someone' } = await readJson(request, 1_000_000).catch(() => ({})) as { value?: unknown; by?: string }
    const change = { name, ...takeSecret(name, given) }
    if ('wrong' in change) return send(response, 422, { message: change.wrong })
    if (change.value !== undefined && secrets.onServer(name)) return send(response, 422, { message: `${name} is set in the server’s own settings, and those win. Take it out there first, and start the website again.` })
    try {
      const problems = await setSecret(change, String(by).slice(0, 200))
      send(response, 200, { secrets: secrets.about([name]), problems })
    } catch (error) {
      if (!(error instanceof Refused)) console.error(hide(String((error as Error).message), { [name]: change.value }))
      send(response, error instanceof Refused ? 422 : 500, { message: error instanceof Unsaved ? 'Nothing was changed, because the website’s server couldn’t save it. Its log shows more.' : error instanceof Refused ? `Nothing was changed, and visitors noticed nothing. With${change.value === undefined ? 'out' : ''} it, the website${hide(error.message, { [name]: change.value }).replace(/^The new build/, '').replace(', so it isn’t live', '')}` : 'The website hit a fault of its own. Its log shows more.' })
    }
  }
  class Unsaved extends Error {}
  /** The code that's running starts again with it, beside the one visitors have, and only takes over if it works. It gives what's still broken, if something was before. */
  const setSecret = (one: { name: string; value: string | undefined }, by: string) => change(async (): Promise<Problem[]> => {
    const wrap = <Result>(work: () => Result) => { try { return work() } catch (error) { throw new Unsaved((error as Error).message) } }
    const keep = wrap(() => secrets.prepare(one.name, one.value, by))
    const id = running?.id ?? now()
    if (!id || secrets.onServer(one.name)) { wrap(keep); return [] }
    try { return await use(id, secrets.values(one), () => wrap(keep)) } catch (error) {
      // Nobody can see a website that's stopped, and it may need more than one before it starts.
      if (running || !(error instanceof Refused) || error.shows) throw error
      wrap(keep)
      return [{ path: '', message: hide(error.message, { [one.name]: one.value }).replace(/^The new build/, 'The website') }]
    }
  })

  const page = (response: ServerResponse, status: number, title: string, words: string) => { response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...(status === 503 && { 'retry-after': '5' }) }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>:root{color-scheme:light dark}body{max-width:32em;margin:15vh auto;padding:0 24px;font:16px/1.5 system-ui}</style><h1>${title}</h1><p>${words}</p>`) }
  /** Lets in whoever came from the admin. */
  async function admit(request: IncomingMessage, response: ServerResponse, url: URL) {
    const isLink = url.pathname === '/_wiblet/open'
    const wanted = isLink ? pageIn(url.searchParams.get('to')) : url.pathname + url.search
    const who = isLink ? opens(key, 'open', url.searchParams.get('pass') ?? '') : opens(key, 'seen', request.headers.cookie?.split('; ').find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1))
    let known: boolean
    try { known = who !== undefined && (!door || await door.knows(who)) } catch { page(response, 503, 'One moment', 'Wiblet can’t look up who you are right now. Try again in a few seconds.'); return false }
    if (known && !isLink) return true
    if (known) response.writeHead(303, { location: wanted, 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'set-cookie': `${COOKIE}=${seal(key, 'seen', who!, Date.now() + LET_IN * 24 * 60 * MINUTE)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${LET_IN * 24 * 60 * 60}${test!.startsWith('https:') ? '; Secure' : ''}` }).end()
    // Whoever is signed in there is back in a moment, and sees none of this.
    else if (door && opensPage(request)) response.writeHead(303, { location: `${door.address}?to=${encodeURIComponent(wanted)}`, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }).end()
    else if (isLink) page(response, 403, 'This link has run out', 'Open the draft website from Wiblet’s admin again.')
    else page(response, 403, 'This is a draft website', 'Sign in to Wiblet to see it.')
    return false
  }

  /** Code that nobody has looked at yet, or a draft that it can't cope with, may never finish drawing a page. Then nothing else there gets an answer either, so it starts again. */
  async function unstick(one: Named) {
    const there = await fetch(`http://127.0.0.1:${one.port}/_wiblet/site`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) }).then(() => true, () => false)
    if (there || running !== one || one.child.killed || stopped) return
    console.error('A page of the draft website never finished drawing.')
    one.child.kill('SIGKILL')
  }

  const server = createServer(async (request, response) => {
    const url = URL.parse(request.url ?? '/', 'http://website')
    if (!url) return void response.writeHead(400).end()
    const [, isBridge, id] = /^\/_wiblet\/(build)(?:\/([^/]+))?$/.exec(url.pathname) ?? []
    if (isBridge) return answerBuild(request, response, id)
    const secret = /^\/_wiblet\/secrets(?:\/([^/]+))?$/.exec(url.pathname)
    if (secret) return answerSecrets(request, response, url, secret[1])
    const bridge = url.pathname.startsWith('/_wiblet/') && url.pathname !== '/_wiblet/open' && !(test && url.pathname === FRESH)
    // The admin reads the pictures that the code starts with.
    if (test && !bridge && !(url.pathname !== '/_wiblet/open' && sameKey(request.headers.authorization, key)) && !await admit(request, response, url)) return
    if (bridge && !sameKey(request.headers.authorization, key)) return send(response, 401, { message: 'The admin’s key doesn’t match this website’s key.' })
    if (bridge) {
      await changing
      // The admin may have stopped waiting.
      if (response.destroyed) return
      const done = new Promise<void>((heard) => response.once('close', heard)); asked.add(done); void done.then(() => asked.delete(done))
    }
    if (fresh && url.pathname === FRESH) return fresh.hear(response)
    if (!running) return bridge ? send(response, 503, { message: now() ? 'The website is starting. Try again in a moment.' : 'No code has been put live here yet.' }) : page(response, 503, 'Nothing here yet', 'This website is on its way.')
    const one = running
    const at = fresh?.now() ?? ''
    const slow = test ? setTimeout(() => void unstick(one), SLOW).unref() : undefined
    response.on('close', () => clearTimeout(slow))
    const inside = ask({ host: '127.0.0.1', port: running.port, agent, method: request.method, path: request.url, headers: Object.fromEntries(Object.entries(request.headers).filter(([name]) => !HOP.has(name))) }, (answer) => {
      if (fresh && bridge && request.method === 'POST' && /^\/_wiblet\/(content|drafts)$/.test(url.pathname)) response.on('finish', fresh.changed)
      const headers = { ...answer.headers, ...(test && { 'x-robots-tag': 'noindex' }) }
      if (fresh && !bridge && request.method === 'GET' && headers['content-type']?.startsWith('text/html') && !headers['content-encoding']) {
        delete headers['content-length']
        return void text(answer).then((html) => response.writeHead(answer.statusCode!, headers).end(fresh.page(html, at)), () => response.destroy())
      }
      response.writeHead(answer.statusCode!, headers)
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
  return { url, stop: async () => { stopped = true; ending.abort(); fresh?.stop(); agent.destroy(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await changing; await running?.stop() } }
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
