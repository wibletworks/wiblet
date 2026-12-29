import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineCollection, definePage, defineSite, field } from 'wiblet'
import { slugFrom } from 'wiblet/content'
import { install } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>
async function post(it: Install, title: string, publish = true) {
  const made = (await it.call('create_entry', { collection: 'posts', title })).body
  const { body } = await it.call('save_draft', { page: made.id, revision: made.revision, changes: { summary: 'What it covers', body: 'One\n\nTwo' } })
  return publish ? (await it.call('publish_page', { page: made.id, revision: body.revision })).body : body
}

test('a new post is private until it’s published, then shows everywhere', async (t) => {
  const it = await install(t)
  const draft = await post(it, 'After you publish', false)
  assert.deepEqual([draft.id, draft.path, draft.state], ['posts/after-you-publish', '/blog/after-you-publish', 'not_published'])
  assert.equal((await it.visit(draft.path)).status, 404)
  assert.ok(!(await it.visit('/blog')).html.includes('After you publish'))
  assert.match((await it.call('preview_page', { page: draft.id })).body.html, /After you publish/)

  await it.call('publish_page', { page: draft.id, revision: draft.revision })
  const home = (await it.call('save_draft', { page: 'home', revision: 0, changes: { featured: draft.id } })).body
  await it.call('publish_page', { page: 'home', revision: home.revision })
  for (const path of ['/', '/blog', draft.path]) assert.match((await it.visit(path)).html, /After you publish/, path)

  // One headline, three places, and only once it's published.
  const edited = (await it.call('save_draft', { page: draft.id, revision: draft.revision, changes: { title: 'A better headline' } })).body
  for (const path of ['/', '/blog', draft.path]) assert.ok(!(await it.visit(path)).html.includes('A better headline'), path)
  await it.call('publish_page', { page: draft.id, revision: edited.revision })
  await it.admin.stop()
  await it.site.stop()
  await it.restartSite()
  for (const path of ['/', '/blog', draft.path]) {
    const { html } = await it.visit(path)
    assert.ok(html.includes('A better headline') && !html.includes('After you publish'), `${path}, with the admin off`)
  }
  it.admin = await it.openAdmin(it.site.url, ':memory:')
  assert.deepEqual((await it.call('list_entries', { collection: 'posts' })).body.entries.map((one: { title: string; state: string }) => [one.title, one.state]), [['A better headline', 'live']], 'an admin that lost its database finds the posts again')
})

test('editing an old post doesn’t move it to the top', async (t) => {
  const it = await install(t)
  const first = await post(it, 'First')
  await new Promise((done) => setTimeout(done, 5))
  await post(it, 'Second')
  const { body } = await it.call('save_draft', { page: first.id, revision: first.revision, changes: { title: 'First, fixed' } })
  await it.call('publish_page', { page: first.id, revision: body.revision })
  const { html } = await it.visit('/blog')
  assert.ok(html.indexOf('Second') < html.indexOf('First, fixed'))
})

test('a page can’t point at a post that visitors can’t see', async (t) => {
  const it = await install(t)
  const hidden = await post(it, 'Hidden', false)
  let revision = 0
  for (const featured of [hidden.id, 'posts/typo']) {
    const { body } = await it.call('save_draft', { page: 'home', revision, changes: { featured } })
    revision = body.revision
    assert.deepEqual(body.mustFixToPublish.map((one: { field: string }) => one.field), ['featured'])
    assert.equal((await it.call('publish_page', { page: 'home', revision })).status, 422)
  }
  const none = (await it.call('save_draft', { page: 'home', revision, changes: { featured: '' } })).body
  assert.deepEqual(none.mustFixToPublish, [])
  await it.call('publish_page', { page: hidden.id, revision: hidden.revision })
  const home = (await it.call('save_draft', { page: 'home', revision: none.revision, changes: { featured: hidden.id } })).body
  await it.call('publish_page', { page: 'home', revision: home.revision })
  await it.call('take_down_page', { page: hidden.id })
  const { status, html } = await it.visit()
  assert.ok(status === 200 && !html.includes('Hidden'), 'taking a post down takes it out of the pages that show it')
  assert.equal((await it.call('get_page', { page: 'home' })).body.mustFixToPublish.length, 1)
})

test('a post can be deleted once it’s down, and brought back', async (t) => {
  const it = await install(t)
  const live = await post(it, 'Short lived')
  assert.equal((await it.call('delete_entry', { entry: live.id })).status, 422)
  await it.call('take_down_page', { page: live.id })
  await it.call('delete_entry', { entry: live.id })
  assert.equal((await it.call('get_page', { page: live.id })).status, 404)
  const back = (await it.call('undelete_entry', { entry: live.id })).body
  assert.deepEqual([back.title, back.state], ['Short lived', 'not_published'])
  assert.equal((await it.call('page_history', { page: live.id })).body.versions.length, 1)
  assert.equal((await it.call('delete_entry', { entry: 'home' })).status, 422)
})

test('each post gets an address of its own', async (t) => {
  const it = await install(t)
  const make = async (input: object) => { const { status, body } = await it.call('create_entry', { collection: 'posts', ...input }); return status === 200 ? body.path : status }
  assert.equal(await make({ title: 'Same' }), '/blog/same')
  assert.equal(await make({ title: 'Same' }), '/blog/same-2')
  assert.equal(await make({ title: 'Chosen', slug: 'my-address' }), '/blog/my-address')
  assert.equal(await make({ title: 'Chosen', slug: 'my-address' }), 422)
  for (const slug of ['Has Spaces', '../up', 'a--b', '']) assert.equal(await make({ title: 'x', slug }), 422, slug)
  assert.equal(await make({ title: '  ' }), 422)
  assert.equal(await make({ title: '日本語' }), '/blog/post')
  assert.equal(await make({ title: 'x', collection: 'nope' }), 404)
  assert.equal(slugFrom('Crème brûlée: Jayden’s way!'), 'creme-brulee-jaydens-way')
})

test('mistakes in a site’s code are named when it starts', () => {
  const component = () => null
  const posts = defineCollection({ title: 'Posts', item: 'post', path: '/blog', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', component })
  const page = definePage({ title: 'Home', path: '/', fields: { pick: field.entry({ label: 'Pick', from: posts }) }, start: { pick: '' }, component })
  assert.throws(() => defineSite({ name: 'x', layout: component, pages: { home: page } }), /"pick" of page "home" picks from a collection that isn’t in/)
  assert.throws(() => defineSite({ name: 'x', layout: component, pages: { posts: page }, collections: { posts } }), /same id/)
  assert.doesNotThrow(() => defineSite({ name: 'x', layout: component, pages: { home: page }, collections: { posts } }))
})
