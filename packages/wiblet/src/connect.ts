// Brings what's live on a Wiblet somewhere else to this computer, so the whole website runs here. It only ever reads from there. Nothing here is in a live website.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { mediaFiles, mediaIn } from './content.ts'
import { listen } from './http.ts'
import { mediaInCode } from './library.ts'
import { mediaCheck, openMedia } from './media.ts'
import { readPublished, writePublished } from './published.ts'
import type { Published } from './render.ts'

/** What this folder remembers about the Wiblet it's connected to. It's in .wiblet, so git never has it. */
interface Connection { address: string; level: Level; client: string; access: string; refresh?: string; until: number }
/** What the last copy brought, by the version of each page. */
interface Copied { address: string; at: string; versions: Record<string, string> }
/** How far this computer can be let in: to look, to add pictures and drafts too, or to publish. */
export type Level = 'read' | 'edit' | 'publish'
const LEVELS: Level[] = ['read', 'edit', 'publish']
export interface LiveContent { name: string; published: Published }

/** Something to say to the person, without a stack. */
export class ConnectProblem extends Error {}
const isHere = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
const readFile = <T>(file: string): T | undefined => { try { return JSON.parse(readFileSync(file, 'utf8')) as T } catch { return undefined } }
/** Swaps the whole file at once. Only this person can read it. */
const writeFile = (file: string, value: unknown) => { writeFileSync(`${file}.next`, JSON.stringify(value, null, 2), { mode: 0o600 }); renameSync(`${file}.next`, file) }

export function addressFrom(given: string) {
  const url = URL.parse(/^[a-z]+:\/\//i.test(given) ? given : `https://${given}`)
  if (!url || !/^https?:$/.test(url.protocol)) throw new ConnectProblem(`“${given}” isn’t a web address. Give the one that you open Wiblet’s admin at, such as https://admin.example.com.`)
  if (url.protocol === 'http:' && !isHere(url)) throw new ConnectProblem('That address has to start with https://, because your access to it would travel in the open.')
  return url.origin
}

/** Which Wiblet a website belongs to. It's in package.json, so everyone who clones the website has it. */
export const addressOf = (root: string) => { const given = readFile<{ wiblet?: { address?: unknown } }>(join(root, 'package.json'))?.wiblet?.address; return typeof given === 'string' ? addressFrom(given) : undefined }
export function saveAddress(root: string, address: string) {
  const file = join(root, 'package.json')
  const text = readFileSync(file, 'utf8')
  const about = JSON.parse(text) as { wiblet?: object }
  const space = /^\{\r?\n([ \t]+)/.exec(text)?.[1] ?? '  '
  writeFileSync(file, `${JSON.stringify({ ...about, wiblet: { ...about.wiblet, address } }, null, space)}\n`)
}
export const lastCopy = (data: string) => readFile<Copied>(join(data, 'copied.json'))

async function reach(address: string, path: string, options: RequestInit = {}, seconds = 30) {
  try {
    return await fetch(address + path, { ...options, signal: AbortSignal.timeout(seconds * 1000) })
  } catch {
    throw new ConnectProblem(`Wiblet at ${address} isn’t answering.${isHere(new URL(address)) ? ' Start it with npm run dev in the website’s folder.' : ''}`)
  }
}

/** Has the person's own browser open an address. BROWSER=none leaves that to them. */
function openBrowser(url: string) {
  if (process.env.BROWSER === 'none') return
  const [command, ...args] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url]
  spawn(command!, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref()
}

const page = (title: string, words: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wiblet</title><style>:root{color-scheme:light dark}body{max-width:32em;margin:15vh auto;padding:0 24px;font:16px/1.5 system-ui}</style><h1>${title}</h1><p>${words}</p>`

async function askForTokens(address: string, client: string, body: Record<string, string>): Promise<Connection | undefined> {
  const response = await reach(address, '/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: client, resource: `${address}/mcp`, ...body }) })
  const answer = await response.json().catch(() => undefined) as { access_token?: string; scope?: string; refresh_token?: string; expires_in?: number } | undefined
  if (response.status >= 500) throw new ConnectProblem(`Wiblet at ${address} hit a fault of its own.`)
  return response.ok && answer?.access_token ? { address, level: LEVELS.findLast((one) => answer.scope?.split(' ').includes(one)) ?? 'read', client, access: answer.access_token, ...(answer.refresh_token && { refresh: answer.refresh_token }), until: Date.now() + (answer.expires_in ?? 0) * 1000 } : undefined
}

/** Someone says yes in their browser, the same way as for an agent. */
async function signIn(address: string, name: string, level: Level, say: (link: string) => void): Promise<Connection> {
  const about = await reach(address, '/.well-known/oauth-protected-resource/mcp')
  const { resource, resource_name } = await about.json().catch(() => ({})) as { resource?: string; resource_name?: string }
  if (!about.ok || resource_name !== 'Wiblet') throw new ConnectProblem(`There’s no Wiblet admin at ${address}, or it’s too old for this. Give the address that you open the admin at.`)
  if (resource !== `${address}/mcp`) throw new ConnectProblem(`Wiblet there goes by another address, ${new URL(resource!).origin}. Use that one.`)

  let back: (query: URLSearchParams) => void
  const answered = new Promise<URLSearchParams>((done) => { back = done })
  const state = randomBytes(24).toString('base64url')
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost')
    // Only the answer to this question counts, whatever else finds the port.
    const ours = pathname === '/signed-in' && searchParams.get('state') === state
    response.writeHead(ours ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' })
    response.end(!ours ? page('Nothing here', 'This isn’t the page you want.') : searchParams.has('code') ? page('That’s done', 'You can close this tab and go back to your terminal.') : page('Nothing was changed', 'You can close this tab.'))
    if (ours) back(searchParams)
  })
  const redirect = `${(await listen(server, 0)).replace('localhost', '127.0.0.1')}/signed-in`
  try {
    const registered = await reach(address, '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: name, redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) })
    const { client_id: client } = await registered.json().catch(() => ({})) as { client_id?: string }
    if (!client) throw new ConnectProblem(`Wiblet at ${address} wouldn’t start a sign-in.`)
    const verifier = randomBytes(32).toString('base64url')
    const link = `${address}/oauth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: redirect, response_type: 'code', scope: LEVELS.slice(0, LEVELS.indexOf(level) + 1).join(' '), state, resource: `${address}/mcp`, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`
    say(link)
    openBrowser(link)
    const answer = await Promise.race([answered, setTimeout(10 * 60_000, undefined, { ref: false })])
    if (!answer) throw new ConnectProblem('Nobody answered in the browser within 10 minutes.')
    const code = answer.get('code')
    if (!code) throw new ConnectProblem('Someone said no in the browser.')
    const got = await askForTokens(address, client, { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier })
    if (!got) throw new ConnectProblem('The sign-in didn’t finish. Try again.')
    return got
  } finally {
    server.close()
  }
}

/** Asks for things with a token that works, signing in when it has to. */
export async function openConnection({ root, data, address, say, once, own }: Where, level: Level) {
  const file = join(data, 'connection.json')
  // That one is for the real website's Wiblet.
  const given = own ? undefined : process.env.WIBLET_TOKEN
  let now = readFile<Connection>(file)
  const others = once && now && now.address !== address
  if (now?.address !== address || LEVELS.indexOf(now.level) < LEVELS.indexOf(level)) now = undefined
  // Leave to publish is only for this once, so it's never written down. Neither is another Wiblet's, over the one that this website is connected to.
  const keep = (next: Connection) => { if (level === 'publish' || others) return (now = next); mkdirSync(data, { recursive: true }); writeFile(file, now = next); return next }
  const renew = async () => {
    const next = now?.refresh && await askForTokens(address, now.client, { grant_type: 'refresh_token', refresh_token: now.refresh })
    return keep(next || await signIn(address, `${basename(root)} on ${hostname().replace(/\.(local|lan)$/, '')}`.slice(0, 45) + (level === 'publish' ? ', to publish' : ''), level, say))
  }
  // Its own admin, beside it on this computer, lets this in as the person at it. If people sign in there, this has to ask as well.
  if (own) {
    const post = (path: string, options: RequestInit = {}, seconds?: number) => reach(address, path, options, seconds)
    const { website } = await post('/api/list_pages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((answer) => answer.json()).catch((error: unknown) => { if (error instanceof ConnectProblem) throw error; return {} }) as { website?: { folder?: string } }
    if (website?.folder && website.folder !== root) throw new ConnectProblem(`The admin at ${address} belongs to another website, in ${website.folder}. Stop that one and run npm run dev here.`)
    if (website) return post
  }
  return async (path: string, options: RequestInit = {}, seconds?: number) => {
    const ask = (token: string) => reach(address, path, { ...options, headers: { ...options.headers, authorization: `Bearer ${token}` } }, seconds)
    let response = await ask(given ?? (now && now.until > Date.now() + 60_000 ? now : await renew()).access)
    if (response.status === 401 && given) throw new ConnectProblem('WIBLET_TOKEN doesn’t work any more, or never did. Make a new one on the admin’s Agents screen.')
    // It was removed there, or that Wiblet has forgotten it.
    if (response.status === 401) response = await ask((await renew()).access)
    return response
  }
}

export interface Where {
  root: string
  /** The website's .wiblet folder. */
  data: string
  /** The Wiblet it belongs to. */
  address: string
  /** The address was only given for this command. */
  once?: boolean
  /** It's the website's own admin, on this computer. */
  own?: boolean
  /** Called with the address to open, if someone has to sign in. */
  say: (link: string) => void
}
export type Ask = Awaited<ReturnType<typeof openConnection>>

/** Runs one of Wiblet's operations there. */
export async function operate<Answer>(ask: Ask, address: string, name: string, input: object = {}, seconds = 120) {
  const response = await ask(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }, seconds)
  const answer = await response.json().catch(() => undefined) as Answer & { message?: string; problems?: { field: string; message: string }[] } | undefined
  if (response.ok && answer) return answer
  throw new ConnectProblem(response.status === 404 && /no operation/.test(answer?.message ?? '') ? `Wiblet at ${address} is too old for this. Update it first.` : answer?.message ? [answer.message, ...(answer.problems ?? []).map((one) => `  ${one.field}: ${one.message}`)].join('\n') : `Wiblet at ${address} gave an answer that can’t be read (${response.status}).`)
}

/** Brings a picture and its narrower copies here, unless they already are. Gives false if that Wiblet doesn't have it. */
export async function bringPicture(ask: Ask, data: string, id: string) {
  const media = openMedia(join(data, 'media'))
  // The picture itself comes last, so one that broke off halfway is asked for again.
  for (const file of mediaFiles(id).reverse().filter((one) => !media.has(one))) {
    const got = await ask(`/media/${file}`, {}, 120)
    if (got.status === 404) return false
    if (!got.ok) throw new ConnectProblem(`The picture ${file} didn’t arrive (${got.status}).`)
    const bytes = Buffer.from(await got.arrayBuffer())
    if (file === id && !id.includes(`-${mediaCheck(bytes)}-`)) throw new ConnectProblem(`The picture ${file} didn’t arrive whole. Try again.`)
    media.write(file, bytes)
  }
  return true
}

/** Copies what visitors see to this computer, and the pictures that the code uses. Those come first, so a copy that breaks off halfway leaves the last one as it was. `all` replaces what was published on this computer too. */
export async function copyContent({ all, ...where }: Where & { all?: boolean }) {
  const { root, data, address } = where
  const ask = await openConnection(where, 'read')
  const { name, published } = await operate<LiveContent>(ask, address, 'live_content')
  const inCode = mediaInCode(root)
  const pictures = new Set([...mediaIn(published), ...inCode])
  const lost: string[] = []
  for (const id of pictures) if (!await bringPicture(ask, data, id)) lost.push(id)

  const before = readPublished(data)
  const copied = lastCopy(data)?.versions ?? {}
  // What someone published here since is theirs, and isn't anywhere else.
  const mine = all ? [] : Object.keys(before).filter((id) => before[id]!.version !== copied[id] && before[id]!.version !== published[id]?.version)
  const next: Published = { ...published, ...Object.fromEntries(mine.map((id) => [id, before[id]!])) }
  writePublished(data, next)
  writeFile(join(data, 'copied.json'), { address, at: new Date().toISOString(), versions: Object.fromEntries(Object.entries(published).map(([id, { version }]) => [id, version])) } satisfies Copied)
  return { name, pages: Object.keys(published).length, pictures: pictures.size - lost.length, kept: mine, lost }
}
