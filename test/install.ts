// A whole Wiblet for one test: the docs website, an admin with an empty database, and folders that go away afterwards.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import pg from 'pg'
import { startLocalDatabase } from 'wiblet/local-database'
import { startSite } from 'wiblet/site'
import { startAdmin } from '../apps/admin/src/server.ts'

const root = join(import.meta.dirname, '..')
// The tests of the screens put a browser's own in its place, which has cookies.
const { fetch } = globalThis
export const keys = { site: 'site-key-for-tests', agent: 'agent-key-for-tests' }

export async function install(test: TestContext, website = 'sites/docs') {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-'))
  const openSite = (port = 0) => startSite({ root: join(root, website), port, key: keys.site, data: folder, watch: false })
  const openAdmin = (websiteUrl: string, database = join(folder, 'admin.db'), site = keys.site, library = join(folder, 'library'), more: Partial<Parameters<typeof startAdmin>[0]> = {}) =>
    startAdmin({ port: 0, ...more, websiteUrl, keys: { ...keys, site }, database, media: library, guides: join(root, 'docs'), screens: join(root, 'apps/admin/dist') })

  const it = {
    folder,
    site: await openSite(),
    admin: undefined as unknown as Awaited<ReturnType<typeof openAdmin>>,
    openAdmin,
    /** Starts the website again at the address it had, from the same folder. */
    restartSite: async () => { it.site = await openSite(Number(new URL(it.site.url).port)) },
    /** What a visitor gets. */
    visit: async (path = '/') => {
      const response = await fetch(it.site.url + path)
      return { status: response.status, html: await response.text() }
    },
    call: async (name: string, input: unknown = {}, headers: Record<string, string> = {}) => {
      const response = await fetch(`${it.admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(input) })
      return { status: response.status, body: await response.json() as any, cookie: response.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ') }
    },
  }
  it.admin = await openAdmin(it.site.url)
  test.after(async () => {
    await Promise.allSettled([it.admin.stop(), it.site.stop()])
    rmSync(folder, { recursive: true, force: true })
  })
  return it
}

export const freePort = () => new Promise<number>((done) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => done(port)) }) })

/** Runs a website as its own process and waits until it says where it is. */
export async function startAlone(test: TestContext, args: string[], env: Record<string, string>, cwd = tmpdir()) {
  const website = spawn(process.execPath, args, { env: { PATH: process.env.PATH, ...env }, stdio: 'pipe', cwd })
  const stopped = new Promise<void>((done) => website.once('exit', () => done()))
  const stop = async () => { website.kill('SIGTERM'); await stopped }
  test.after(stop)
  let said = ''
  const url = await new Promise<string>((found, failed) => {
    const listen = (text: Buffer) => { said += text; const at = /http:\/\/localhost:\d+/.exec(said); if (at) found(at[0]) }
    website.stdout.on('data', listen)
    website.stderr.on('data', listen)
    void stopped.then(() => failed(new Error(said)))
  })
  return { url, stop, kill: () => website.kill('SIGKILL') }
}

/** What npm install does in a new website's folder, without the network. */
export function addPackages(folder: string) {
  const packages = join(folder, 'node_modules')
  mkdirSync(join(packages, 'wiblet'), { recursive: true })
  execFileSync('tar', ['xzf', join(folder, 'wiblet.tgz'), '-C', join(packages, 'wiblet'), '--strip-components', '1'])
  for (const name of readdirSync(join(root, 'node_modules'))) if (name !== 'wiblet' && !name.startsWith('@wiblet') && !name.startsWith('.')) symlinkSync(join(root, 'node_modules', name), join(packages, name))
}

/** A database for one test. TEST_POSTGRES names a real server to try everything on, in place of the one that comes with Wiblet. */
export async function openDatabaseFor(test: TestContext) {
  const { TEST_POSTGRES: server } = process.env
  if (!server) {
    const folder = mkdtempSync(join(tmpdir(), 'wiblet-database-'))
    const { url, stop } = await startLocalDatabase(folder)
    test.after(async () => { await stop(); rmSync(folder, { recursive: true, force: true }) })
    return url
  }
  const name = `test_${crypto.randomUUID().slice(0, 8)}`
  const client = new pg.Client({ connectionString: server })
  await client.connect()
  await client.query(`CREATE DATABASE ${name}`)
  await client.end()
  const url = new URL(server)
  url.pathname = `/${name}`
  return url.href
}
/** Asks a test's database as its owner. */
export async function askDatabase<Row extends pg.QueryResultRow>(url: string, words: string) {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try { return (await client.query<Row>(words)).rows } finally { await client.end() }
}
