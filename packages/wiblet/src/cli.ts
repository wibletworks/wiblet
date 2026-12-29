#!/usr/bin/env node
// The wiblet command, for building a website in its own folder.
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { buildSite } from './build.ts'
import { addressFrom, addressOf, ConnectProblem, copyContent, lastCopy, saveAddress } from './connect.ts'
import { init, update } from './init.ts'
import { localKeys } from './keys.ts'
import { needPort, runTogether, startOrExplain } from './terminal.ts'

const HELP = `Usage: wiblet <command>

  init <folder>      Makes a new website in a folder of its own
  dev                Runs the website on this computer, and shows each change as you make it
  connect <address>  Says which Wiblet the website belongs to, and copies what’s live from there
  pull               Copies what’s live again. Add --all to replace what you published here too
  build              Makes the live website, in dist
  start              Builds the website and runs that build, the way a server would
  update <folder>    Gives a website this copy of Wiblet

Run dev, connect, pull, build and start in the website’s folder.`

const stop = (message: string): never => { console.error(message); process.exit(1) }

const [command, ...given] = process.argv.slice(2)
const root = process.cwd()
const data = join(root, '.wiblet')
const port = process.env.WIBLET_SITE_PORT ?? '4800'

if (Number(process.versions.node.split('.')[0]) < 24) stop(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
if (['dev', 'connect', 'pull', 'build', 'start'].includes(command!) && !existsSync(join(root, 'src/site.tsx'))) stop('There’s no website in this folder, because it has no src/site.tsx. Go to the website’s folder, or make a new one with: wiblet init my-website')

/** Brings what's live to this computer, and says what came. */
async function copy(address: string, all = false) {
  const say = (link: string) => console.log(`\nTo copy the website’s content from ${new URL(address).host}, let this computer in. If your browser doesn’t open, go to:\n\n  ${link}\n`)
  const { name, pages, pictures, kept } = await copyContent({ root, data, address, all, say })
  const count = (many: number, one: string, more: string) => `${many} ${many === 1 ? one : more}`
  console.log(`Copied what’s live on ${name}: ${count(pages, 'page or entry', 'pages and entries')}, ${count(pictures, 'picture', 'pictures')}.`)
  if (kept.length) console.log(`Kept what you published on this computer: ${kept.join(', ')}.\nTo replace that too:  npx wiblet pull --all`)
}
/** Which Wiblet the website belongs to, or why that can't be read. */
const belongsTo = () => { try { return addressOf(root) } catch (error) { return stop(`The wiblet address in package.json is wrong. ${(error as Error).message}`) } }

if (command === 'init') {
  if (given.length !== 1) stop('Say which folder to make, such as: wiblet init my-website')
  const folder = resolve(given[0]!)
  await init(folder).catch((error: Error) => stop(error.message))
  console.log(`Your website is in ${folder}\n\nTo run it:\n\n  cd ${relative(root, folder) || '.'}\n  npm install\n  npm run dev`)
} else if (command === 'dev') {
  // Said before React loads, because whatever started this may have just built something for production, and React then leaves out what the preview needs.
  process.env.NODE_ENV = 'development'
  const { startSite } = await import('./site.ts')
  const address = belongsTo()
  await startOrExplain('Website', 'WIBLET_SITE_PORT', () => startSite({ root, port: Number(port), key: localKeys(data).site, data }))
  const last = lastCopy(data)
  if (last && (!address || last.address === address)) console.log(`Content  from ${new URL(last.address).host}, copied ${new Date(last.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. To copy it again:  npx wiblet pull`)
  // The website is already running, and open pages show the content when it comes.
  else if (address) await copy(address).catch((error: Error) => console.error(`${error.message} The website is running without its real content. To try again:  npx wiblet pull`))
} else if (command === 'connect' || command === 'pull') {
  try {
    const address = command === 'pull' ? belongsTo() ?? stop('This website doesn’t say which Wiblet it belongs to. Connect it first, such as: npx wiblet connect https://admin.example.com') : given[0] ? addressFrom(given[0]) : stop('Say where you open Wiblet’s admin, such as: npx wiblet connect https://admin.example.com')
    await copy(address, given.includes('--all'))
    if (command === 'connect' && address !== belongsTo()) { saveAddress(root, address); console.log('Its address is in package.json now. Commit that, and everyone who clones the website gets its content with npm run dev.') }
  } catch (error) {
    stop(error instanceof ConnectProblem ? error.message : String((error as Error).stack))
  }
} else if (command === 'update') {
  if (given.length !== 1) stop('Say which website’s folder, such as: npx wiblet update ~/Developer/my-website')
  await update(resolve(given[0]!)).catch((error: Error) => stop(error.message))
} else if (command === 'build') {
  console.log(`Built ${relative(root, await buildSite({ root }))}`)
} else if (command === 'start') {
  await needPort('Website', 'WIBLET_SITE_PORT', Number(port))
  const [website] = runTogether([{ args: [join(await buildSite({ root }), 'server.js')], env: { PORT: port, WIBLET_SITE_KEY: localKeys(data).site, WIBLET_DATA: data, WIBLET_LOCAL: '1' } }])
  website!.on('exit', (code) => process.exit(code ?? 0))
} else {
  console.log(HELP)
  if (command && !/^(-h|--help|help)$/.test(command)) process.exitCode = 1
}
