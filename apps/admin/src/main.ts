import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startLocalDatabase } from 'wiblet/local-database'
import { DatabaseOff } from 'wiblet/postgres'
import { startOrExplain } from 'wiblet/terminal'
import { before } from './before.ts'
import { DatabaseProblem, openAdminDatabase } from './database.ts'
import { openPeople } from './people.ts'
import { isPrivate } from './website.ts'
import { startAdmin } from './server.ts'

/** Wiblet's own folder, or nothing if a website has this in its packages. */
const root = [join(import.meta.dirname, '../../..')].find((one) => existsSync(join(one, 'docs/connecting-an-agent.md')))
const { env } = process
const stop = (message: string): never => { console.error(message); process.exit(1) }

/** On a server, the address that people open. Then nobody gets in without an account. */
const address = env.WIBLET_ADDRESS ? serverAddress(env.WIBLET_ADDRESS) : undefined
function serverAddress(given: string) {
  const url = URL.parse(given)
  if (!url || url.pathname !== '/' || url.search || url.hash) return stop(`WIBLET_ADDRESS is where people open the admin, such as https://admin.example.com. "${given}" isn’t an address like that.`)
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') return stop('WIBLET_ADDRESS has to start with https://, because people send their passwords there. Something in front of Wiblet has to do the HTTPS.')
  const missing = [['WIBLET_SITE_URL', 'where the website is'], ['WIBLET_SITE_KEY', 'the key that the website was started with'], ['WIBLET_DATA', 'a folder for the media library and the builds'], ...(url.hostname === 'localhost' ? [] : [['WIBLET_ADMIN_DATABASE_URL', 'a Postgres database for everything else, such as postgres://user:password@host/admin']])].filter(([name]) => !env[name!])
  if (missing.length) return stop(`On a server, Wiblet also needs:\n${missing.map(([name, what]) => `  ${name}  ${what}`).join('\n')}`)
  return url.origin
}
/** Where the admin reaches the website. The key goes with everything it sends there. */
const websiteUrl = (env.WIBLET_SITE_URL || `http://localhost:${env.WIBLET_SITE_PORT ?? 4800}`).replace(/\/$/, '')
if (!URL.canParse(websiteUrl) || !isPrivate(websiteUrl)) stop(`WIBLET_SITE_URL has to start with https://, or others on the way could read the key that publishes to the website. "${websiteUrl}" doesn’t. Something in front of the website has to do the HTTPS.`)
const testPort = Number(env.WIBLET_TEST_PORT ?? 4801)
/** Where people open the draft website. Only on this computer does it have an address of its own accord. */
const testAddress = env.WIBLET_TEST_ADDRESS ? otherAddress(env.WIBLET_TEST_ADDRESS) : address && new URL(address).hostname === 'localhost' ? `http://localhost:${testPort}` : undefined
function otherAddress(given: string) {
  const url = URL.parse(given)
  if (!url || url.pathname !== '/' || (url.protocol !== 'https:' && url.hostname !== 'localhost') || url.origin === address) return stop(`WIBLET_TEST_ADDRESS is where people open the draft website, such as https://draft.example.com. It can’t be the admin’s own address. "${given}" isn’t an address like that.`)
  return url.origin
}
const host = env.HOST ?? '127.0.0.1'
if (!address && !['127.0.0.1', 'localhost'].includes(host)) stop('Other computers could open this admin, and nobody has to sign in yet. Set WIBLET_ADDRESS to where they open it, such as https://admin.example.com.')

/** Where the media library and the builds are kept, and the database if it has no server of its own. */
const data = env.WIBLET_ADMIN_DATA ?? (address ? env.WIBLET_DATA! : join(root ?? process.cwd(), '.wiblet'))
/** Says where the database that comes with Wiblet is, while an admin runs it. */
const running = join(data, 'admin-database.url')
const place = (url: string) => ({ url, old: before(data, !env.WIBLET_ADMIN_DATABASE_URL) })
/** On your own computer there's nothing to install. */
async function openPlace() {
  if (env.WIBLET_ADMIN_DATABASE_URL) return { ...place(env.WIBLET_ADMIN_DATABASE_URL), stop: async () => {} }
  mkdirSync(data, { recursive: true })
  const local = await startLocalDatabase(join(data, 'admin-database'))
  return { ...place(local.url), stop: local.stop }
}
const port = Number(env.WIBLET_ADMIN_PORT ?? (address && env.PORT) ?? 4700)

/** What git calls the person at this computer. */
function owner() {
  try { return execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined } catch { return undefined }
}
const sayFirst = (link: string) => console.log(`\nNobody has made an account yet. Whoever opens this makes the first one, and is the owner:\n\n  ${link}\n`)

const [command, email] = process.argv.slice(2)
if (command === 'password') {
  // For when nobody who can sign in is left to ask. Whoever can run this could read the database anyway.
  let database: ReturnType<typeof openAdminDatabase> | undefined
  let done = async () => {}
  if (!env.WIBLET_ADMIN_DATABASE_URL) try {
    // An admin that's running here has the database open.
    database = openAdminDatabase(place(readFileSync(running, 'utf8')))
    await database.prepare()
  } catch { await database?.stop(); database = undefined }
  if (!database) {
    const { stop: close, ...given } = await openPlace()
    done = close
    database = openAdminDatabase(given)
    await database.prepare().catch((error: Error) => stop(error.message))
  }
  const people = openPeople(database.ask)
  const join = `${address ?? `http://localhost:${port}`}/join#`
  // The provider may be what isn't working.
  await people.setProvider((await people.settings()).provider)
  const all = await people.list()
  const one = all.find((each) => each.email === email?.trim().toLowerCase()) ?? (all.length === 1 && !email ? all[0] : undefined)
  if (one) console.log(`${one.name} can choose a new password here, once, within 7 days. The admin has to be running.\n\n  ${join}${(await people.passwordLink(one.id, 'The terminal')).token}\n`)
  else if (!all.length && address) sayFirst(join + await people.firstLink())
  else console.error(all.length ? `Say whose password it is, by email address: ${all.map((each) => each.email).join(', ')}` : 'Nobody has made an account here yet, so nobody has a password.')
  await database.stop()
  await done()
  process.exit(one || (!all.length && address) ? 0 : 1)
}

await startOrExplain('Admin', 'WIBLET_ADMIN_PORT', async () => {
  const { stop: closeDatabase, ...database } = await openPlace()
  const admin = await startAdmin({
    port,
    host,
    address,
    websiteUrl,
    websiteAddress: env.WIBLET_SITE_ADDRESS?.replace(/\/$/, '') || undefined,
    deploys: address ? { data, test: testAddress ? { address: testAddress, port: testPort } : undefined } : undefined,
    keys: localKeys(data),
    database,
    lost: () => stop('Another Wiblet admin is using this one’s database now, so this one has stopped.'),
    media: join(data, 'media'),
    guides: join(root ?? dirname(createRequire(import.meta.url).resolve('wiblet/package.json')), 'docs'),
    screens: join(import.meta.dirname, '../dist'),
    owner: owner(),
  }).catch((error: unknown) => { if (error instanceof DatabaseOff || error instanceof DatabaseProblem) return stop(error.message); throw error })
  if (admin.firstLink) sayFirst(admin.firstLink)
  if (!env.WIBLET_ADMIN_DATABASE_URL) writeFileSync(running, database.url, { mode: 0o600 })
  // Ctrl+C can arrive twice, from the terminal and from what started this. Whatever stops it gives it a moment to put things away.
  let stopping = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(0), 8000).unref()
    rmSync(running, { force: true })
    void admin.stop().then(closeDatabase).finally(() => process.exit(0))
  })
  return { url: address ?? admin.url }
})
