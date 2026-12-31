// Two people change the same page at the same moment, while something takes its time.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { run, type Context } from '../apps/admin/src/operations.ts'
import { openTogether } from '../apps/admin/src/together.ts'
import { connectWebsite } from '../apps/admin/src/website.ts'
import { install, keys, openRemembering } from './install.ts'

/** The operations with a real website and store. Trying out a publish takes a moment, as it does on a server. */
async function setUp(t: TestContext) {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  await it.admin.stop()
  const { store } = await openRemembering(t)
  const together = openTogether(store, () => {})
  t.after(() => together.stop())
  const drawing = { broken: false, tryOut: async () => { const { broken } = drawing; drawing.broken = false; await wait(150); if (broken) throw new Error('This would break another page') } }
  const context = { store, together, website: connectWebsite(it.site.url, keys.site), startPictures: new Map(), guides: '', media: { has: () => true }, people: {}, seo: { soon() {} }, deploys: { published() {}, drawing, site: async () => undefined, onDraft() {}, waiting: async () => undefined, building() {}, newCommits: () => 0, draftAddress() {} } } as unknown as Context
  const as = (by: string) => (name: string, input: object) => run({ ...context, by }, name, input) as Promise<any>
  const [sam, kim] = [as('Sam'), as('Kim')]
  const { collections: [{ id: collection }] } = await sam('list_pages', {})
  const { id: page } = await sam('create_entry', { collection, title: 'Boat' })
  const say = async (changes: object) => sam('save_draft', { page, revision: (await sam('get_page', { page })).revision, changes })
  const publish = async () => sam('publish_page', { page, revision: (await sam('get_page', { page })).revision })
  await say({ title: 'Old title', day: '2026-12-30' })
  return { it, store, drawing, sam, kim, page, collection, say, publish }
}

test('an entry moves while it’s being published, and visitors get the new words at the new address', async (t) => {
  const { it, sam, kim, page, say, publish } = await setUp(t)
  await publish()
  await say({ title: 'New title' })
  const publishing = publish()
  await wait(50)
  await Promise.all([publishing, kim('move_entry', { entry: page, slug: 'moved' })])
  assert.match((await it.visit('/gigs/moved')).html, /New title/)
  assert.equal((await sam('get_page', { page })).state, 'live')
})

test('a move that fails while someone publishes leaves the entry where it was', async (t) => {
  const { it, sam, kim, drawing, page, say, publish } = await setUp(t)
  const { path } = await publish()
  await say({ title: 'New title' })
  drawing.broken = true
  const moving = assert.rejects(kim('move_entry', { entry: page, slug: 'moved' }), /break another page/)
  await wait(50)
  await Promise.all([moving, publish()])
  assert.equal((await sam('get_page', { page })).path, path)
  assert.match((await it.visit(path)).html, /New title/)
  assert.equal((await it.visit('/gigs/moved')).status, 404)
})

test('an entry that’s being published can’t be deleted meanwhile', async (t) => {
  const { sam, kim, page, collection, publish } = await setUp(t)
  const publishing = publish()
  await wait(50)
  await Promise.all([publishing, assert.rejects(kim('delete_entry', { entry: page }), /Take it down first/)])
  assert.deepEqual((await sam('list_entries', { collection })).entries.map(({ id, state }: any) => [id, state]), [[page, 'live']])
})

test('bringing back a version never takes away what someone typed meanwhile', async (t) => {
  const { store, sam, kim, page, publish } = await setUp(t)
  await publish()
  const { versions: [{ version }] } = await sam('page_history', { page })
  const { revision } = await sam('get_page', { page })
  const { version: find } = store
  store.version = async (...given) => { await wait(100); return find(...given) }
  const restoring = assert.rejects(sam('restore_version', { page, revision, version }), { code: 'changed_since' })
  await wait(30)
  await kim('save_draft', { page, revision, changes: { title: 'Typed meanwhile' } })
  await restoring
  assert.equal((await sam('get_page', { page })).draft.title, 'Typed meanwhile')
})
