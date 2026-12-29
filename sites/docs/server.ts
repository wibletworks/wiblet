import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startSite } from 'wiblet/site'

const site = await startSite({
  root: import.meta.dirname,
  port: Number(process.env.WIBLET_SITE_PORT ?? 4500),
  key: localKeys(join(import.meta.dirname, '../../.wiblet')).site,
})
console.log(`Website  ${site.url}`)
