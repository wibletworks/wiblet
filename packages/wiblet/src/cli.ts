#!/usr/bin/env node
// The wiblet command, for building a website in its own folder.
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { buildSite } from './build.ts'
import { init } from './init.ts'
import { localKeys } from './keys.ts'
import { needPort, runTogether, startOrExplain } from './terminal.ts'

const HELP = `Usage: wiblet <command>

  init <folder>  Makes a new website in a folder of its own
  dev            Runs the website on this computer, and shows each change as you make it
  build          Makes the live website, in dist
  start          Builds the website and runs that build, the way a server would

Run dev, build and start in the website’s folder.`

const stop = (message: string): never => { console.error(message); process.exit(1) }

const [command, ...given] = process.argv.slice(2)
const root = process.cwd()
const data = join(root, '.wiblet')
const port = process.env.WIBLET_SITE_PORT ?? '4800'

if (Number(process.versions.node.split('.')[0]) < 24) stop(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
if (['dev', 'build', 'start'].includes(command!) && !existsSync(join(root, 'src/site.tsx'))) stop('There’s no website in this folder, because it has no src/site.tsx. Go to the website’s folder, or make a new one with: wiblet init my-website')

if (command === 'init') {
  if (given.length !== 1) stop('Say which folder to make, such as: wiblet init my-website')
  const folder = resolve(given[0]!)
  await init(folder).catch((error: Error) => stop(error.message))
  console.log(`Your website is in ${folder}\n\nTo run it:\n\n  cd ${relative(root, folder) || '.'}\n  npm install\n  npm run dev`)
} else if (command === 'dev') {
  // Said before React loads, because whatever started this may have just built something for production, and React then leaves out what the preview needs.
  process.env.NODE_ENV = 'development'
  const { startSite } = await import('./site.ts')
  await startOrExplain('Website', 'WIBLET_SITE_PORT', () => startSite({ root, port: Number(port), key: localKeys(data).site, data }))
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
