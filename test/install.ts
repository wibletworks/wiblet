// A whole Wiblet for one test: the docs website, an admin with an empty database, and folders that go away afterwards.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { startSite } from 'wiblet/site'
import { startAdmin } from '../apps/admin/src/server.ts'

const root = join(import.meta.dirname, '..')
export const keys = { site: 'site-key-for-tests', agent: 'agent-key-for-tests' }

export async function install(test: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-'))
  const openSite = (port = 0) => startSite({ root: join(root, 'sites/docs'), port, key: keys.site, data: folder, watch: false })
  const openAdmin = (websiteUrl: string, database = join(folder, 'admin.db')) =>
    startAdmin({ port: 0, websiteUrl, keys, database, guides: join(root, 'docs'), screens: join(root, 'apps/admin/dist') })

  const it = {
    folder,
    site: await openSite(),
    admin: undefined as unknown as Awaited<ReturnType<typeof openAdmin>>,
    openAdmin,
    /** Starts the website again at the address it had, from the same folder. */
    restartSite: async () => { it.site = await openSite(Number(new URL(it.site.url).port)) },
    /** What a visitor gets. */
    visit: async (path = '/') => {
      const response = await fetch(it.site.url + path)
      return { status: response.status, html: await response.text() }
    },
    call: async (name: string, input: unknown = {}, headers: Record<string, string> = {}) => {
      const response = await fetch(`${it.admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(input) })
      return { status: response.status, body: await response.json() as any }
    },
  }
  it.admin = await openAdmin(it.site.url)
  test.after(async () => {
    await Promise.allSettled([it.admin.stop(), it.site.stop()])
    rmSync(folder, { recursive: true, force: true })
  })
  return it
}
