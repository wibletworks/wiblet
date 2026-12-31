// A whole Wiblet for one test: the website in test/example, an admin with an empty database, and folders that go away afterwards.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, type TestContext } from 'node:test'
import pg from 'pg'
import { startLocalDatabase } from 'wiblet/local-database'
import { ORDER, UNDER } from 'wiblet/nest'
import { startSite } from 'wiblet/site'
import { openAdminDatabase, type DatabasePlace } from '../apps/admin/src/database.ts'
import { openKeeping } from '../apps/admin/src/keeping.ts'
import { startAdmin } from '../apps/admin/src/server.ts'
import { openStore } from '../apps/admin/src/store.ts'
import { writePublished } from '../packages/wiblet/src/published.ts'
import { entries } from '../sites/docs/guides.ts'

const root = join(import.meta.dirname, '..')
// The tests of the screens put a browser's own in its place, which has cookies.
const { fetch } = globalThis
export const keys = { site: 'site-key-for-tests', agent: 'agent-key-for-tests' }

const EXAMPLE = join(root, 'test/example')
/** The docs website's guides, as if someone had brought them in and published them. */
export const guides = () => Object.fromEntries(entries().map(({ slug, under, content }, index) => [`guides/${slug}`, { version: `guide-${index}`, by: 'Sam Lee', publishedAt: '2026-12-30T00:00:00.000Z', content: { ...content, [UNDER]: under ? `guides/${under}` : '', [ORDER]: index } }]))

export async function install(test: TestContext, website = EXAMPLE, published?: Parameters<typeof writePublished>[1]) {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-'))
  if (published) writePublished(folder, published)
  const openSite = (port = 0) => startSite({ root: website, port, key: keys.site, data: folder, watch: false })
  /** Each name is a database of its own, and :memory: is a new one every time. */
  const placeOf = async (name: string): Promise<DatabasePlace> => ({ url: await sharedDatabase(), schema: `admin_${name === ':memory:' ? randomUUID().slice(0, 8) : createHash('sha256').update(folder + name).digest('hex').slice(0, 12)}` })
  const openAdmin = async (websiteUrl: string, database = 'admin', site = keys.site, library = join(folder, 'library'), more: Partial<Parameters<typeof startAdmin>[0]> = {}) =>
    startAdmin({ port: 0, websiteUrl, keys: { ...keys, site }, database: await placeOf(database), media: library, guides: join(root, 'docs'), screens: join(root, 'apps/admin/dist'), ...more })

  const it = {
    folder,
    placeOf,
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
  return { url, stop, said: () => said, kill: () => website.kill('SIGKILL') }
}

/** A website in a folder of its own with only one page, for tests that add what they need. test/starter.test.ts tries what a new one really has. */
export function plainWebsite(folder: string) {
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  for (const name of ['src', 'posts.json']) rmSync(join(folder, name), { recursive: true })
  cpSync(join(root, 'test/bare/src'), join(folder, 'src'), { recursive: true })
  const file = join(folder, 'package.json')
  const { wiblet: _, ...about } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  writeFileSync(file, `${JSON.stringify(about, null, 2)}\n`)
}

/** What npm install does in a new website's folder, without the network. The admin of its own only comes if it's asked for. */
export function addPackages(folder: string, admin = false) {
  const packages = join(folder, 'node_modules')
  for (const [file, name] of [['wiblet.tgz', 'wiblet'], ...(admin ? [['wiblet-admin.tgz', '@wiblet/admin']] : [])] as [string, string][]) {
    if (!existsSync(join(folder, file))) continue
    mkdirSync(join(packages, name), { recursive: true })
    execFileSync('tar', ['xzf', join(folder, file), '-C', join(packages, name), '--strip-components', '1'])
  }
  for (const name of readdirSync(join(root, 'node_modules'))) if (name !== 'wiblet' && !name.startsWith('@wiblet') && !name.startsWith('.')) symlinkSync(join(root, 'node_modules', name), join(packages, name))
}

/** One database for all the admins in a file of tests, each in a schema of its own. It takes a second or two to start. */
let shared: Promise<string> | undefined
const endings: (() => Promise<void> | void)[] = []
export const sharedDatabase = () => (shared ??= openDatabaseFor({ after: (done) => { endings.push(done) } }))
after(async () => { for (const end of endings) await end() })

/** What an admin remembers, without the admin. */
export async function openRemembering(test: TestContext, schema = `admin_${randomUUID().slice(0, 8)}`) {
  const database = openAdminDatabase({ url: await sharedDatabase(), schema })
  const keeping = await openKeeping({ database, lost: () => {} })
  test.after(() => keeping.stop())
  return { ask: database.ask, keeping, store: await openStore(keeping) }
}

/** A database for one test. TEST_POSTGRES names a real server to try everything on, in place of the one that comes with Wiblet. */
export async function openDatabaseFor(test: { after: (done: () => Promise<void> | void) => void }) {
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
