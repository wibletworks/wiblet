import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startAdmin } from './server.ts'

const root = join(import.meta.dirname, '../../..')
const admin = await startAdmin({
  port: Number(process.env.WIBLET_ADMIN_PORT ?? 4400),
  websiteUrl: process.env.WIBLET_SITE_URL ?? `http://localhost:${process.env.WIBLET_SITE_PORT ?? 4500}`,
  keys: localKeys(join(root, '.wiblet')),
  database: join(root, '.wiblet/wiblet.db'),
  guides: join(root, 'docs'),
  screens: join(root, 'apps/admin/dist'),
})
console.log(`Admin    ${admin.url}`)
