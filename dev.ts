// Starts the admin and the website, each in its own process. Either one can stop without the other.
import { build } from 'vite'
import { localKeys } from 'wiblet/keys'
import { needPort, runTogether } from 'wiblet/terminal'

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
  process.exit(1)
}
await needPort('Website', 'WIBLET_SITE_PORT', Number(process.env.WIBLET_SITE_PORT ?? 4800))
await needPort('Admin', 'WIBLET_ADMIN_PORT', Number(process.env.WIBLET_ADMIN_PORT ?? 4700))
localKeys('.wiblet')
await build({ root: 'apps/admin/ui', logLevel: 'warn' })

const parts = { website: 'sites/docs/server.ts', admin: 'apps/admin/src/main.ts' }
runTogether(Object.values(parts)).forEach((child, index) => child.on('exit', (code) => {
  if (code) console.error(`The ${Object.keys(parts)[index]} stopped with an error. The other one keeps running. Press Ctrl+C to stop it.`)
}))
