// Builds the live website and runs it on this computer, as a server would: from the built folder alone.
import { join } from 'node:path'
import { buildSite } from 'wiblet/build'
import { localKeys } from 'wiblet/keys'
import { needPort, runTogether } from 'wiblet/terminal'

const PORT = process.env.WIBLET_SITE_PORT ?? '4800'
await needPort('Website', 'WIBLET_SITE_PORT', Number(PORT))
const folder = await buildSite({ root: import.meta.dirname })
const [website] = runTogether([join(folder, 'server.js')], {
  ...process.env,
  PORT,
  WIBLET_SITE_KEY: localKeys(join(import.meta.dirname, '../../.wiblet')).site,
  WIBLET_DATA: join(import.meta.dirname, '.wiblet'),
  WIBLET_LOCAL: '1',
})
website!.on('exit', (code) => process.exit(code ?? 0))
