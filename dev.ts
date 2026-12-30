// Runs Wiblet on this computer: the admin and a website, each in its own process. Either one can stop without the other.
//   node dev.ts [admin | site | live] [the website's folder]
//   node dev.ts server
//   node dev.ts password [an email address] [the website's folder]
// Without a folder, it's Wiblet's own docs website.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { build } from 'vite'
import { localKeys } from 'wiblet/keys'
import { startLocalDatabase } from 'wiblet/local-database'
import { needPort, runTogether, type Part } from 'wiblet/terminal'

const stop = (message: string): never => { console.error(message); process.exit(1) }
if (Number(process.versions.node.split('.')[0]) < 24) stop(`Wiblet needs Node 24 or newer. This is ${process.version}.`)

const given = process.argv.slice(2)
const only = ['admin', 'site', 'live', 'server', 'password'].includes(given[0]!) ? given.shift() : undefined
const email = only === 'password' && given[0]?.includes('@') && !existsSync(given[0]) ? given.shift() : undefined
const root = import.meta.dirname
if (only === 'server') {
  // The way it runs on a server, to try on this computer: an account to sign in with, and a website that takes builds from a repository.
  const place = join(root, '.wiblet/server')
  const { site: key } = localKeys(place)
  const [admin, site, test] = [process.env.WIBLET_ADMIN_PORT ?? '4700', process.env.WIBLET_SITE_PORT ?? '4800', process.env.WIBLET_TEST_PORT ?? '4801']
  await needPort('Website', 'WIBLET_SITE_PORT', Number(site))
  await needPort('Admin', 'WIBLET_ADMIN_PORT', Number(admin))
  await build({ root: join(root, 'apps/admin/ui'), logLevel: 'warn' })
  const database = process.env.WIBLET_DATABASE_URL ?? (await startLocalDatabase(join(place, 'website-database'))).url
  runTogether([
    { args: [join(root, 'packages/wiblet/src/host.ts')], env: { PORT: site, WIBLET_SITE_KEY: key, WIBLET_SITE_ADDRESS: `http://localhost:${site}`, WIBLET_DATA: join(place, 'website'), WIBLET_DATABASE_URL: database } },
    { args: [join(root, 'apps/admin/src/main.ts')], env: { WIBLET_ADDRESS: `http://localhost:${admin}`, WIBLET_ADMIN_PORT: admin, WIBLET_TEST_PORT: test, WIBLET_SITE_URL: `http://localhost:${site}`, WIBLET_SITE_KEY: key, WIBLET_DATA: join(place, 'admin') } },
  ])
  await new Promise(() => {})
}
const docs = join(root, 'sites/docs')
// npm runs this from the repository, wherever the person was when they typed the folder.
const folder = given[0] ? resolve(process.env.INIT_CWD ?? '.', given[0].replace(/^~(?=\/)/, process.env.HOME ?? '~')) : docs
if (!existsSync(join(folder, 'src/site.tsx'))) stop(`There’s no website in ${folder}, because it has no src/site.tsx.`)

// Each website has its own key for publishing. An older Wiblet had one for agents too.
const { agent, site: docsKey } = localKeys(join(root, '.wiblet'))
const key = folder === docs ? docsKey : localKeys(join(folder, '.wiblet')).site
/** The website's own copy of Wiblet runs it, which may be older or newer than this one. */
function command(name: string): Part {
  try {
    const about = createRequire(join(folder, 'package.json')).resolve('wiblet/package.json')
    const { bin } = JSON.parse(readFileSync(about, 'utf8')) as { bin: { wiblet: string } }
    // The admin here is Wiblet's own.
    return { args: [join(dirname(about), bin.wiblet), name, '--no-admin'], cwd: folder, env: { WIBLET_SITE_KEY: key } }
  } catch {
    return stop(`The website in ${folder} doesn’t have its packages yet. Run npm install there first.`)
  }
}

// Each website has its own people, drafts and media, kept beside what it has published.
const admin = (...args: string[]): Part => ({ args: [join(root, 'apps/admin/src/main.ts'), ...args], env: { WIBLET_SITE_KEY: key, ...(agent && { WIBLET_AGENT_KEY: agent }), WIBLET_ADMIN_DATA: folder === docs ? join(root, '.wiblet') : join(folder, '.wiblet/admin') } })
const parts: [string, Part][] = []
if (only === 'password') parts.push(['admin', admin('password', ...(email ? [email] : []))])
else if (only !== 'admin') {
  const website = command(only === 'live' ? 'start' : 'dev')
  await needPort('Website', 'WIBLET_SITE_PORT', Number(process.env.WIBLET_SITE_PORT ?? 4800))
  parts.push(['website', website])
}
if (!only || only === 'admin') {
  await needPort('Admin', 'WIBLET_ADMIN_PORT', Number(process.env.WIBLET_ADMIN_PORT ?? 4700))
  await build({ root: join(root, 'apps/admin/ui'), logLevel: 'warn' })
  parts.push(['admin', admin()])
}
runTogether(parts.map(([, part]) => part)).forEach((child, index) => child.on('exit', (code) => {
  if (code && parts.length > 1) console.error(`The ${parts[index]![0]} stopped with an error. The other one keeps running. Press Ctrl+C to stop it.`)
  if (parts.length === 1) process.exit(code ?? 0)
}))
