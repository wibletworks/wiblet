import { join } from 'node:path'
import { localKeys } from 'wiblet/keys'
import { startOrExplain } from 'wiblet/terminal'
import { startAdmin } from './server.ts'

const root = join(import.meta.dirname, '../../..')
/** Where the drafts, the history and the media library are kept. */
const data = process.env.WIBLET_ADMIN_DATA ?? join(root, '.wiblet')
await startOrExplain('Admin', 'WIBLET_ADMIN_PORT', () => startAdmin({
  port: Number(process.env.WIBLET_ADMIN_PORT ?? 4700),
  websiteUrl: process.env.WIBLET_SITE_URL ?? `http://localhost:${process.env.WIBLET_SITE_PORT ?? 4800}`,
  keys: localKeys(data),
  database: join(data, 'wiblet.db'),
  media: join(data, 'media'),
  guides: join(root, 'docs'),
  screens: join(root, 'apps/admin/dist'),
}))
