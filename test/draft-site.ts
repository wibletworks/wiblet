// An admin on a server with a draft website beside it, made from a repository, for the tests of who may open that.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { startHost } from 'wiblet/host'
import { browser } from './browser.ts'
import { freePort, install } from './install.ts'
import { repository } from './repository.ts'

const key = 'a-key-that-is-long-enough'

export async function openDraftSite(t: TestContext) {
  const it = await install(t)
  const repo = repository(t)
  repo.commit('Begin')
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, draftPort] = [await freePort(), await freePort()]
  const draft = `http://localhost:${draftPort}`
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: draft, port: draftPort } } })
  const me = browser(it)
  assert.equal((await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })).status, 200)
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  /** Opens a page as a browser does, wherever that leads. */
  const walk = async (who: typeof me, address: string) => {
    for (let steps = 0; ; steps++) {
      assert.ok(steps < 5, address)
      const response = await who.go(address, { headers: { accept: 'text/html' } })
      const to = response.headers.get('location')
      if (!to) return { at: new URL(address).href, status: response.status, html: await response.text() }
      address = new URL(to, address).href
    }
  }
  return { it, me, ask, draft, walk }
}
