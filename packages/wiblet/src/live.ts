// The entry of a live website. build.ts puts this, the website's code and everything both need into one file.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, sep } from 'node:path'
import { listen } from './http.ts'
import type { Site } from './index.ts'
import { settings } from './unset.ts'
import { createWebsite } from './website.ts'

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm',
}

/** Every file it can serve is known at the start, so no address can reach anything else. */
function readFiles(folder: string) {
  const names = existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()) : []
  return new Map(names.map((one) => {
    const full = join(one.parentPath, one.name)
    const body = readFileSync(full)
    return [full.slice(folder.length).split(sep).join('/'), { body, type: TYPES[extname(one.name).toLowerCase()] ?? 'application/octet-stream', tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"` }] as const
  }))
}

/** Whether anything in the website's code is newer than the build beside it. The admin asks every few seconds. */
function whenOlder(code: string, build: string) {
  const built = statSync(build).mtimeMs
  let [asked, older] = [0, false]
  return () => {
    // Once it's older, it stays that way.
    if (older || Date.now() - asked < 2000) return older
    asked = Date.now()
    try { older = ['src', 'public'].map((one) => join(code, one)).filter(existsSync).flatMap((one) => readdirSync(one, { recursive: true, withFileTypes: true })).some((one) => one.isFile() && !one.name.startsWith('.') && statSync(join(one.parentPath, one.name)).mtimeMs > built) } catch { /* A file went away while it looked. */ }
    return older
  }
}

export async function startLive(site: Site, folder: string) {
  const files = readFiles(join(folder, 'public'))
  const taken = Object.keys(site.pluginAddresses ?? {}).find((path) => files.has(path))
  if (taken) throw new Error(`The address ${taken} in pluginAddresses is a file in the public folder too. Change one of them`)
  // A build is started once like this, to see that its code runs at all.
  if (settings.WIBLET_TRY) return
  const { wiblet: { styles = [] } } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { wiblet: { styles?: string[] } }
  const { WIBLET_SITE_KEY: key, WIBLET_DATA: data, PORT = '4800', HOST = '127.0.0.1', WIBLET_TEST: test, WIBLET_SITE_ADDRESS: address, WIBLET_DATABASE_URL: database, WIBLET_DATABASE_THROWAWAY: throwaway, WIBLET_PREVIEW: drafts, WIBLET_CODE: code } = settings
  const missing = [!key && 'WIBLET_SITE_KEY, the key that the admin publishes with', !data && 'WIBLET_DATA, a folder to keep the published content in'].filter(Boolean)
  if (missing.length) throw new Error(`The website needs ${missing.join(', and ')}.`)
  if (key!.length < 24) throw new Error('WIBLET_SITE_KEY is too short to be safe. Use at least 24 characters that nobody could guess.')

  // On a server, drafts are drawn in a process of their own, beside the admin. Without the host there's only this one.
  const hosted = !!settings.WIBLET_HOSTED
  const website = createWebsite({ load: async () => site, key: key!, data: data!, address: address || undefined, test: !!test, styles: () => styles, local: !!settings.WIBLET_LOCAL, preview: hosted ? !!drafts : true, database, throwaway: !!throwaway, older: code ? whenOlder(code, join(folder, 'server.js')) : undefined })
  const server = createServer((request, response) => {
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'strict-origin-when-cross-origin')
    let path = ''
    try { path = decodeURIComponent((request.url ?? '/').split('?')[0]!) } catch { return void response.writeHead(400).end() }
    const found = request.method === 'GET' || request.method === 'HEAD' ? files.get(path) : undefined
    if (!found) return void website.answer(request, response)
    // The build names these after what's in them, so a browser can keep them for good.
    const headers = { 'content-type': found.type, etag: found.tag, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }
    // The admin's preview shows the page from another address, and browsers only take a font or a mask from elsewhere if this says so.
    if (/^(font|image)\//.test(found.type)) response.setHeader('access-control-allow-origin', '*')
    if (request.headers['if-none-match'] === found.tag) return void response.writeHead(304, headers).end()
    response.writeHead(200, { ...headers, 'content-length': found.body.length }).end(request.method === 'HEAD' ? undefined : found.body)
  })
  console.log(`Website  ${await listen(server, Number(PORT), HOST)}`)
  // The pages work without the database, so nobody waits for it. Whoever starts a new build asks about this before it goes live.
  if (!drafts) void website.prepare().then((trouble) => {
    if (trouble) console.error(`${trouble} The website’s pages work without its database, and its plugins don’t.`)
    // The one before has a few seconds to finish what it was doing.
    else setTimeout(() => void website.bringTheRest(), 15_000).unref()
  })
  const hidden = await website.unpublished()
  if (hidden.length) console.log(`         Not published, so visitors can’t see: ${hidden.join(', ')}`)
  // Only when it's being tried on someone's computer. On a server, whatever started it may come and go.
  if (settings.WIBLET_LOCAL) process.once('disconnect', () => process.exit())
  // Nobody can reach it without the host that started it, so it goes when that does, even if the host was killed.
  const parent = process.ppid
  if (settings.WIBLET_HOSTED) setInterval(() => { if (process.ppid !== parent) process.exit() }, 1000).unref()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { server.close(() => void website.idle().then(() => process.exit(0))); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref() })
}
