// Builds the live website and runs it on this computer, as a server would: from the built folder alone.
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { buildSite } from 'wiblet/build'
import { localKeys } from 'wiblet/keys'

const folder = await buildSite({ root: import.meta.dirname })
const website = spawn(process.execPath, [join(folder, 'server.js')], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: process.env.WIBLET_SITE_PORT ?? '4800',
    WIBLET_SITE_KEY: localKeys(join(import.meta.dirname, '../../.wiblet')).site,
    WIBLET_DATA: join(import.meta.dirname, '.wiblet'),
  },
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => website.kill(signal))
website.on('exit', (code) => process.exit(code ?? 0))
