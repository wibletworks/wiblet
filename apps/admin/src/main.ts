import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startOrExplain } from 'wiblet/terminal'
import { openPeople } from './people.ts'
import { startAdmin } from './server.ts'
import { openStore } from './store.ts'

const root = join(import.meta.dirname, '../../..')
const { env } = process
const stop = (message: string): never => { console.error(message); process.exit(1) }

/** On a server, the address that people open. Then nobody gets in without an account. */
const address = env.WIBLET_ADDRESS ? serverAddress(env.WIBLET_ADDRESS) : undefined
function serverAddress(given: string) {
  const url = URL.parse(given)
  if (!url || url.pathname !== '/' || url.search || url.hash) return stop(`WIBLET_ADDRESS is where people open the admin, such as https://admin.example.com. "${given}" isn’t an address like that.`)
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') return stop('WIBLET_ADDRESS has to start with https://, because people send their passwords there. Something in front of Wiblet has to do the HTTPS.')
  const missing = [['WIBLET_SITE_URL', 'where the website is'], ['WIBLET_SITE_KEY', 'the key that the website was started with'], ['WIBLET_DATA', 'a folder for the drafts, the history and the media library']].filter(([name]) => !env[name!])
  if (missing.length) return stop(`On a server, Wiblet also needs:\n${missing.map(([name, what]) => `  ${name}  ${what}`).join('\n')}`)
  return url.origin
}
const testPort = Number(env.WIBLET_TEST_PORT ?? 4801)
/** Where people open the test website. Only on this computer does it have an address of its own accord. */
const testAddress = env.WIBLET_TEST_ADDRESS ? otherAddress(env.WIBLET_TEST_ADDRESS) : address && new URL(address).hostname === 'localhost' ? `http://localhost:${testPort}` : undefined
function otherAddress(given: string) {
  const url = URL.parse(given)
  if (!url || url.pathname !== '/' || (url.protocol !== 'https:' && url.hostname !== 'localhost') || url.origin === address) return stop(`WIBLET_TEST_ADDRESS is where people open the test website, such as https://test.example.com. It can’t be the admin’s own address. "${given}" isn’t an address like that.`)
  return url.origin
}
const host = env.HOST ?? '127.0.0.1'
if (!address && !['127.0.0.1', 'localhost'].includes(host)) stop('Other computers could open this admin, and nobody has to sign in yet. Set WIBLET_ADDRESS to where they open it, such as https://admin.example.com.')

/** Where the drafts, the history and the media library are kept. */
const data = env.WIBLET_ADMIN_DATA ?? (address ? env.WIBLET_DATA! : join(root, '.wiblet'))
const database = join(data, 'wiblet.db')
const port = Number(env.WIBLET_ADMIN_PORT ?? (address && env.PORT) ?? 4700)

/** What git calls the person at this computer. */
function owner() {
  try { return execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined } catch { return undefined }
}
const sayFirst = (link: string) => console.log(`\nNobody has made an account yet. Whoever opens this makes the first one, and is the owner:\n\n  ${link}\n`)

const [command, email] = process.argv.slice(2)
if (command === 'password') {
  // For when nobody who can sign in is left to ask. Whoever can run this could read the database anyway.
  const store = openStore(database)
  const people = openPeople(store.db)
  const join = `${address ?? `http://localhost:${port}`}/join#`
  // The provider may be what isn't working.
  people.setProvider(people.settings().provider)
  const all = people.list()
  const one = all.find((each) => each.email === email?.trim().toLowerCase()) ?? (all.length === 1 && !email ? all[0] : undefined)
  if (one) console.log(`${one.name} can choose a new password here, once, within 7 days. The admin has to be running.\n\n  ${join}${people.passwordLink(one.id, 'The terminal').token}\n`)
  else if (!all.length && address) sayFirst(join + people.firstLink())
  else console.error(all.length ? `Say whose password it is, by email address: ${all.map((each) => each.email).join(', ')}` : 'Nobody has made an account here yet, so nobody has a password.')
  store.close()
  process.exit(one || (!all.length && address) ? 0 : 1)
}

await startOrExplain('Admin', 'WIBLET_ADMIN_PORT', async () => {
  const admin = await startAdmin({
    port,
    host,
    address,
    websiteUrl: (env.WIBLET_SITE_URL ?? `http://localhost:${env.WIBLET_SITE_PORT ?? 4800}`).replace(/\/$/, ''),
    websiteAddress: env.WIBLET_SITE_ADDRESS?.replace(/\/$/, ''),
    deploys: address ? { data, test: testAddress ? { address: testAddress, port: testPort } : undefined } : undefined,
    keys: localKeys(data),
    database,
    media: join(data, 'media'),
    guides: join(root, 'docs'),
    screens: join(root, 'apps/admin/dist'),
    owner: owner(),
  })
  if (admin.firstLink) sayFirst(admin.firstLink)
  // A container gives it a moment to stop by itself.
  if (address) for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { setTimeout(() => process.exit(0), 5000).unref(); void admin.stop().finally(() => process.exit(0)) })
  return { url: address ?? admin.url }
})
