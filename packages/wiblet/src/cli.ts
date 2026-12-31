#!/usr/bin/env node
// The wiblet command, for building a website in its own folder.
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { buildSite } from './build.ts'
import { addressOf, copyContent, lastCopy, saveAddress } from './connect.ts'
import { addressFrom, ConnectProblem } from './given.ts'
import { importEntries } from './import.ts'
import { adminIn, init, update, updateRules } from './init.ts'
import { ON_NPM } from './new.ts'
import { addMedia, listMedia, mediaInCode, useMedia } from './library.ts'
import { localKeys } from './keys.ts'
import { openSecrets, sayLost } from './secrets.ts'
import { saySlips, slipsAt } from './slips.ts'
import { needPort, runTogether, startOrExplain, type Part } from './terminal.ts'

const HELP = `Usage: wiblet <command>

  init <folder>      Makes a new website in a folder of its own
  dev                Runs the website and an admin of its own on this computer, and shows each change as you make it
  connect <address>  Says which Wiblet the website belongs to, and copies what’s live from there
  pull               Copies what’s live again. Add --all to replace what you published here too
  media              Lists the pictures in Wiblet’s media library
  media add <file>   Puts a picture in the library, and names it in src/media.ts for your code. Add --alt "what it shows"
  media use <id>     Names one that’s in the library already
  import <file>      Adds many entries to a collection from a JSON file. Add --check to only look, or --publish.
                     They go to the admin on this computer, unless --to says another
  build              Makes the live website, in dist
  check              Says what in the code people or agents can’t use well. It never stops a build
  password [email]   Makes a link to choose a new password, for the admin on this computer
  start              Builds the website and runs that build, the way a server would
  update <folder>    Gives a website this copy of Wiblet, from Wiblet’s own folder
  update             Brings Wiblet’s part of AGENTS.md up to date, after you put a newer wiblet.tgz in

Run dev, connect, pull, media, import, build, check, password and start in the website’s folder.`

const stop = (message: string): never => { console.error(message); process.exit(1) }

const [command, ...given] = process.argv.slice(2)
const root = process.cwd()
const data = join(root, '.wiblet')
const port = process.env.WIBLET_SITE_PORT ?? '4800'
const adminPort = process.env.WIBLET_ADMIN_PORT ?? '4700'

if (Number(process.versions.node.split('.')[0]) < 24) stop(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
if (['dev', 'connect', 'pull', 'media', 'import', 'build', 'check', 'password', 'start'].includes(command!) && !existsSync(join(root, 'src/site.tsx'))) stop('There’s no website in this folder, because it has no src/site.tsx. Go to the website’s folder, or make a new one with: npm create wiblet')

const from = (address: string, why = `copy the website’s content from ${new URL(address).host}`) => ({ root, data, address, say: (link: string) => console.log(`\nTo ${why}, let this computer in. If your browser doesn’t open, go to:\n\n  ${link}\n`) })
/** Brings what's live to this computer, and says what came. */
async function copy(address: string, all = false) {
  const { name, pages, pictures, kept, lost } = await copyContent({ ...from(address), all })
  const count = (many: number, one: string, more: string) => `${many} ${many === 1 ? one : more}`
  console.log(`Copied what’s live on ${name}: ${count(pages, 'page or entry', 'pages and entries')}, ${count(pictures, 'picture', 'pictures')}.`)
  if (lost.length) console.log(`These pictures aren’t there any more: ${lost.join(', ')}.`)
  if (kept.length) console.log(`Kept what you published on this computer: ${kept.join(', ')}.\nTo replace that too:  npx wiblet pull --all`)
}
const needAddress = () => belongsTo() ?? stop('This website doesn’t say which Wiblet it belongs to. Connect it first, such as: npx wiblet connect https://admin.example.com')
/** Stops with only the message, when that's all there is to say. */
const plainly = async (what: () => Promise<void>) => { try { await what() } catch (error) { stop(error instanceof ConnectProblem ? error.message : String((error as Error).stack)) } }
/** Which Wiblet the website belongs to, or why that can't be read. */
const belongsTo = () => { try { return addressOf(root) } catch (error) { return stop(`The wiblet address in package.json is wrong. ${(error as Error).message}`) } }

const NO_ADMIN = existsSync(join(root, 'wiblet.tgz')) ? `This website has no admin of its own yet. To add one, run this in Wiblet’s folder:  npx wiblet update ${JSON.stringify(root)}` : `This website has no admin of its own. To add one:  npm install --save-dev @wiblet/admin@npm:${ON_NPM['@wiblet/admin']}`
/** Stops here if the website's port is taken, or the admin's. */
async function needPorts(admin: unknown) {
  if (admin && port === adminPort && port !== '0') stop(`The website and its admin can’t both have port ${port}. Give one of them another, such as: WIBLET_ADMIN_PORT=${Number(port) + 10}`)
  await needPort('Website', 'WIBLET_SITE_PORT', Number(port))
  if (admin) await needPort('Admin', 'WIBLET_ADMIN_PORT', Number(adminPort))
}
/** Says so when the database isn't the one on this computer, because what plugins keep then goes there. */
const sayDatabase = (url: string | undefined) => { const at = url && URL.parse(url); if (at) console.log(`Database ${at.host}${at.pathname}, because WIBLET_DATABASE_URL says so. Plugins read and change what’s there.`) }
/** The website's own admin, for this computer. It never works with a website anywhere else, whatever the terminal says. */
function ownAdmin(...args: string[]): Part | undefined {
  const found = given.includes('--no-admin') ? undefined : adminIn(root)
  if (!found) { if (!given.includes('--no-admin')) console.log(NO_ADMIN); return }
  return { args: [join(found, 'src/main.js'), ...args], env: { HOST: '127.0.0.1', WIBLET_ADDRESS: '', WIBLET_ADMIN_DATABASE_URL: '', WIBLET_SITE_ADDRESS: '', WIBLET_SITE_URL: `http://localhost:${port}`, WIBLET_SITE_KEY: localKeys(data).site, WIBLET_ADMIN_DATA: join(data, 'admin') } }
}

/** The first time a website runs here, its own admin gets the example entries that package.json names. A website that belongs to a Wiblet gets its real ones instead. */
async function bringExamples() {
  const { wiblet } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { wiblet?: { examples?: unknown } }
  if (typeof wiblet?.examples !== 'string' || belongsTo()) return
  const file = wiblet.examples
  await untilRunning()
  try {
    const { published } = await importEntries({ ...from(`http://localhost:${adminPort}`), once: true, own: true }, resolve(root, file), { check: false, publish: true, replace: false, say: () => {} })
    console.log(`Examples ${published.length} from ${file}, only on this computer`)
  } catch (error) { console.error(`The examples in ${file} didn’t come in. ${(error as Error).message}\nTo try again:  npx wiblet import ${file} --publish`) }
}
/** Waits until the admin has found the website, or gives up after a minute and leaves it to whoever asks next to say what's wrong. */
async function untilRunning() {
  for (let tries = 0; tries < 240; tries++) {
    const answer = await fetch(`http://localhost:${adminPort}/api/list_pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((one) => one.json(), () => undefined).catch(() => undefined) as { website?: { on?: boolean } } | undefined
    if (answer?.website?.on) return
    await setTimeout(250)
  }
}

if (command === 'init') {
  if (given.length !== 1) stop('Say which folder to make, such as: wiblet init my-website')
  const folder = resolve(given[0]!)
  await init(folder).catch((error: Error) => stop(error.message))
  console.log(`Your website is in ${folder}\n\nTo run it:\n\n  cd ${relative(root, folder) || '.'}\n  npm install\n  npm run dev`)
} else if (command === 'dev' && !given.includes('--no-admin')) {
  const admin = ownAdmin()
  await needPorts(admin)
  const isNew = !existsSync(join(data, 'admin'))
  const parts: [string, Part][] = [['website', { args: [process.argv[1]!, 'dev', '--no-admin'] }], ...(admin ? [['admin', admin] as [string, Part]] : [])]
  runTogether(parts.map(([, part]) => part)).forEach((child, index) => child.on('exit', (code) => {
    if (parts.length === 1) process.exit(code ?? 0)
    if (code) console.error(`The ${parts[index]![0]} stopped with an error. The other one keeps running. Press Ctrl+C to stop it.`)
  }))
  if (admin && isNew) await bringExamples()
} else if (command === 'dev') {
  // Said before React loads, because whatever started this may have just built something for production, and React then leaves out what the preview needs.
  process.env.NODE_ENV = 'development'
  // Only the website's own .env can name another database, because a terminal may still have a real server's.
  delete process.env.WIBLET_DATABASE_URL
  const { startSite } = await import('./site.ts')
  const address = belongsTo()
  await startOrExplain('Website', 'WIBLET_SITE_PORT', () => startSite({ root, port: Number(port), key: localKeys(data).site, data }))
  sayDatabase(process.env.WIBLET_DATABASE_URL)
  const last = lastCopy(data)
  if (last && (!address || last.address === address)) {
    console.log(`Content  from ${new URL(last.address).host}, copied ${new Date(last.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. To copy it again:  npx wiblet pull`)
    const missing = mediaInCode(root).filter((id) => !existsSync(join(data, 'media', id))).length
    if (missing) console.log(`         ${missing === 1 ? 'A picture that the code uses isn’t' : `${missing} pictures that the code uses aren’t`} on this computer yet. That brings ${missing === 1 ? 'it' : 'them'}.`)
  }
  // The website is already running, and open pages show the content when it comes.
  else if (address) await copy(address).catch((error: Error) => console.error(`${error.message} The website is running without its real content. To try again:  npx wiblet pull`))
} else if (command === 'connect' || command === 'pull') {
  await plainly(async () => {
    const address = command === 'pull' ? needAddress() : given[0] ? addressFrom(given[0]) : stop('Say where you open Wiblet’s admin, such as: npx wiblet connect https://admin.example.com')
    await copy(address, given.includes('--all'))
    if (command === 'connect' && address !== belongsTo()) { saveAddress(root, address); console.log('Its address is in package.json now. Commit that, and everyone who clones the website gets its content with npm run dev.') }
  })
} else if (command === 'media') {
  await plainly(async () => {
    const where = from(needAddress(), given[0] === 'add' ? 'add pictures to the media library' : undefined)
    const at = given.indexOf('--alt')
    const alt = at < 0 ? '' : given.splice(at, 2)[1] ?? stop('Say what the picture shows after --alt, such as: --alt "The harbour at night"')
    const [action, ...what] = given
    const named = (name: string) => console.log(`  ${name}  <img {...media.${name}} />`)
    if (!action) {
      const all = await listMedia(where)
      for (const { id, name, usedOn } of all) console.log(`${name}\n  ${id}${usedOn.length ? `\n  On ${usedOn.map(({ title }) => title).join(', ')}` : ''}`)
      if (!all.length) console.log('The media library is empty. To add a picture:  npx wiblet media add photo.jpg --alt "What it shows"')
    } else if (action === 'add' && what.length && !(alt && what.length > 1)) {
      const added = await addMedia(where, what.map((file) => resolve(file)), alt)
      console.log(`In the library, and in src/media.ts as:\n`)
      for (const { name } of added) named(name)
      if (!alt) console.log('\nSay what each one shows in src/media.ts, for people who can’t see it.')
    } else if (action === 'use' && what.length === 1) {
      console.log('In src/media.ts as:\n')
      named(await useMedia(where, what[0]!, alt))
    } else stop('Use one of these:\n\n  npx wiblet media\n  npx wiblet media add photo.jpg --alt "What it shows"\n  npx wiblet media use <id from the list>\n\nTo add several at once, leave out --alt and describe them in src/media.ts.')
  })
} else if (command === 'import') {
  await plainly(async () => {
    const at = given.indexOf('--to')
    const address = at < 0 ? undefined : addressFrom(given.splice(at, 2)[1] ?? stop('Say where you open Wiblet’s admin after --to, such as: --to https://admin.example.com'))
    const [has, files] = [(name: string) => given.includes(name), given.filter((one) => !one.startsWith('--'))]
    const odd = given.find((one) => one.startsWith('--') && !['--check', '--publish', '--replace'].includes(one))
    if (files.length !== 1 || odd) stop(`${odd ? `There’s no ${odd}. ` : ''}Use one of these:\n\n  npx wiblet import gear.json --check\n  npx wiblet import gear.json\n  npx wiblet import gear.json --publish\n\nAdd --replace to change the ones that are there already, and --to https://admin.example.com to send them to another Wiblet than the one on this computer.`)
    const [check, publish] = [has('--check'), has('--publish')]
    const { saved, published, failed, waiting, down, unseen, stopped } = await importEntries({ ...from(address ?? `http://localhost:${adminPort}`, publish && !check ? 'add entries and publish them' : 'add entries as drafts'), once: true, own: !address }, resolve(files[0]!), { check, publish, replace: has('--replace'), say: console.log })
    const those = (does: string) => saved.filter((one) => one.does === does)
    const entries = (many: number) => `${many} ${many === 1 ? 'entry' : 'entries'}`
    if (check) console.log('Nothing is wrong with it, and nothing was saved. This is what it would do:')
    if (those('added').length) console.log(`${check ? 'Add' : 'Added'} ${entries(those('added').length)}${check || publish ? '' : ' as drafts'}.`)
    if (those('changed').length) console.log(`${check ? 'Change' : 'Changed'} ${entries(those('changed').length)}.`)
    if (those('same').length) console.log(`${entries(those('same').length)} ${those('same').length === 1 ? 'says' : 'say'} the same already.${unseen ? ' Whether a picture’s file has changed wasn’t looked at. --replace sends them again.' : ''}`)
    if (those('kept').length) console.log(`${check ? 'Leave' : 'Left'} ${entries(those('kept').length)} that ${those('kept').length === 1 ? 'says' : 'say'} something else. To change ${those('kept').length === 1 ? 'it' : 'them'}, add --replace.\n${those('kept').map(({ id, differs }) => `  ${id}: ${differs?.join(', ')}`).join('\n')}`)
    const left = [...new Set(saved.flatMap((one) => one.left ?? []))]
    if (left.length) console.log(`The file doesn’t give every new entry these fields, so they say what the template starts with: ${left.join(', ')}.`)
    if (published.length) console.log(`Published ${entries(published.length)}.`)
    if (waiting.length) console.log(`Visitors don’t see the newest draft of these, which this file didn’t change. Publish them in the admin, or add --replace:\n  ${waiting.join('\n  ')}`)
    if (down.length) console.log(`Someone took these down, so they stay down. Publish them in the admin if they should come back:\n  ${down.join('\n  ')}`)
    if (stopped) stop(`What was saved is still there, but publishing stopped. ${stopped}`)
    if (failed.length) stop(`${entries(failed.length)} didn’t go live, and ${failed.length === 1 ? 'is still a draft' : 'are still drafts'}:\n${failed.map(({ page, message, problems = [] }) => `  ${page}: ${problems.length ? problems.map((one) => `${one.field}, ${one.message}`).join(' ') : message}`).join('\n')}`)
  })
} else if (command === 'update') {
  if (!given.length && existsSync(join(root, 'src/site.tsx'))) { console.log(updateRules(root) ? 'Changed Wiblet’s part of AGENTS.md. The rest of it is as it was.' : 'AGENTS.md has the newest rules already, or there isn’t one here.'); process.exit() }
  if (given.length !== 1) stop('Say which website’s folder, such as: npx wiblet update ~/Developer/my-website')
  await update(resolve(given[0]!)).catch((error: Error) => stop(error.message))
} else if (command === 'build') {
  console.log(`Built ${relative(root, await buildSite({ root }))}`)
  const slips = slipsAt(root)
  if (slips.length) console.warn(`\n${saySlips(slips)}`)
} else if (command === 'check') {
  const slips = slipsAt(root)
  if (slips.length) console.warn(saySlips(slips))
} else if (command === 'password') {
  const [child] = runTogether([ownAdmin('password', ...given) ?? process.exit(1)])
  child!.on('exit', (code) => process.exit(code ?? 1))
} else if (command === 'start') {
  const admin = ownAdmin()
  await needPorts(admin)
  sayDatabase(process.env.WIBLET_DATABASE_URL)
  // Only npm run dev reads it, because a server has no such file. Its names are said and never its values. In a file that's written wrong, part of a key can look like a name.
  const file = join(root, '.env')
  // Those from the admin do count, as they would there.
  const kept = openSecrets({ data, key: localKeys(data).site, env: process.env })
  sayLost(kept)
  const secrets = kept.values()
  const inFile = existsSync(file) ? Object.keys(parseEnv(readFileSync(file, 'utf8'))).filter((name) => process.env[name] === undefined) : []
  const both = inFile.filter((name) => Object.hasOwn(secrets, name))
  if (both.length) console.log(`${both.join(', ')} ${both.length > 1 ? 'are' : 'is'} set in the admin and in .env. npm start uses the admin’s, and npm run dev the one in .env.\n`)
  const unread = inFile.filter((name) => !both.includes(name))
  const names = unread.filter((name) => /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(name) && name.length < 60)
  if (unread.length) console.log(`There’s a .env file here, and npm start doesn’t read it${names.length ? `, so ${names.length > 1 ? 'these aren’t' : 'this isn’t'} set: ${names.join(', ')}` : ''}.\nTo have them here too, take them out of there and set them in the admin, under Secrets, while npm run dev is running.\nOr start the website with the file:  node --env-file=.env ${relative(root, process.argv[1]!)} start\n`)
  const { startLocalDatabase } = await import('./local-database.ts')
  const local = process.env.WIBLET_DATABASE_URL ? undefined : await startLocalDatabase(join(data, 'database'))
  const [website] = runTogether([{ args: [join(await buildSite({ root }), 'server.js')], env: { ...secrets, PORT: port, WIBLET_SITE_KEY: localKeys(data).site, WIBLET_DATA: data, WIBLET_LOCAL: '1', WIBLET_CODE: root, ...(local && { WIBLET_DATABASE_URL: local.url }) } }, ...(admin ? [admin] : [])])
  website!.on('exit', (code) => void Promise.resolve(local?.stop()).finally(() => process.exit(code ?? 0)))
} else {
  console.log(HELP)
  if (command && !/^(-h|--help|help)$/.test(command)) process.exitCode = 1
}
