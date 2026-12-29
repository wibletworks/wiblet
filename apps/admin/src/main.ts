import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startOrExplain } from 'wiblet/terminal'
import { openPeople } from './people.ts'
import { startAdmin } from './server.ts'
import { openStore } from './store.ts'

const root = join(import.meta.dirname, '../../..')
/** Where the drafts, the history and the media library are kept. */
const data = process.env.WIBLET_ADMIN_DATA ?? join(root, '.wiblet')
const database = join(data, 'wiblet.db')
const port = Number(process.env.WIBLET_ADMIN_PORT ?? 4700)

/** What git calls the person at this computer. */
function owner() {
  try { return execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined } catch { return undefined }
}

const [command, email] = process.argv.slice(2)
if (command === 'password') {
  // For when nobody who can sign in is left to ask. Whoever can run this could read the database anyway.
  const store = openStore(database)
  const people = openPeople(store.db)
  // The provider may be what isn't working.
  people.setProvider(people.settings().provider)
  const all = people.list()
  const one = all.find((each) => each.email === email?.trim().toLowerCase()) ?? (all.length === 1 && !email ? all[0] : undefined)
  if (one) console.log(`${one.name} can choose a new password here, once, within 7 days. The admin has to be running.\n\n  http://localhost:${port}/join#${people.passwordLink(one.id, 'The terminal').token}\n`)
  else console.error(all.length ? `Say whose password it is, by email address: ${all.map((each) => each.email).join(', ')}` : 'Nobody has made an account here yet, so nobody has a password.')
  store.close()
  process.exit(one ? 0 : 1)
}

await startOrExplain('Admin', 'WIBLET_ADMIN_PORT', () => startAdmin({
  port,
  websiteUrl: process.env.WIBLET_SITE_URL ?? `http://localhost:${process.env.WIBLET_SITE_PORT ?? 4800}`,
  keys: localKeys(data),
  database,
  media: join(data, 'media'),
  guides: join(root, 'docs'),
  screens: join(root, 'apps/admin/dist'),
  owner: owner(),
}))
