import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startSite } from 'wiblet/site'
import { startOrExplain } from 'wiblet/terminal'

await startOrExplain('Website', 'WIBLET_SITE_PORT', () => startSite({
  root: import.meta.dirname,
  port: Number(process.env.WIBLET_SITE_PORT ?? 4800),
  key: localKeys(join(import.meta.dirname, '../../.wiblet')).site,
}))
