// Where old addresses lead, and what visitors didn't find.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openAddresses } from 'wiblet/addresses'
import { install } from './install.ts'

test('a post that moves keeps everything, and its old address leads to the new one', async (t) => {
  const it = await install(t)
  const go = async (path: string, headers = {}) => { const response = await fetch(it.site.url + path, { redirect: 'manual', headers }); return [response.status, response.headers.get('location')] }
  const post = (await it.call('create_entry', { collection: 'posts', title: 'First' })).body
  let now = (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'S', body: 'B' } })).body
  await it.call('publish_page', { page: post.id, revision: now.revision })
  const home = (await it.call('save_draft', { page: 'home', revision: 0, changes: { featured: post.id } })).body
  await it.call('publish_page', { page: 'home', revision: home.revision })
  now = (await it.call('get_page', { page: post.id })).body
  await it.call('save_draft', { page: post.id, revision: now.revision, changes: { summary: 'Not live yet' } })

  assert.equal((await it.call('move_entry', { entry: post.id, slug: 'Not good' })).status, 422)
  const moved = (await it.call('move_entry', { entry: post.id, slug: 'second' })).body
  assert.deepEqual([moved.id, moved.path, moved.state, moved.draft.summary], ['posts/first', '/blog/second', 'changed', 'Not live yet'])
  assert.deepEqual(await go('/blog/first?from=mail'), [301, '/blog/second?from=mail'])
  const page = await it.visit('/blog/second')
  assert.deepEqual([page.status, page.html.includes('Not live yet')], [200, false], 'moving it doesn’t publish the draft')
  assert.match((await it.visit()).html, /href="\/blog\/second"/, 'what points at it still does')
  assert.match((await it.visit('/sitemap.xml')).html, /\/blog\/second</)

  // Moving again never sends anyone twice, and going back isn't a circle.
  await it.call('move_entry', { entry: post.id, slug: 'third' })
  assert.deepEqual([await go('/blog/first'), await go('/blog/second')], [[301, '/blog/third'], [301, '/blog/third']])
  await it.call('move_entry', { entry: post.id, slug: 'first' })
  assert.deepEqual([(await go('/blog/first'))[0], await go('/blog/third')], [200, [301, '/blog/first']])

  // Another post can have the address that it left.
  const other = (await it.call('create_entry', { collection: 'posts', title: 'Third' })).body
  assert.deepEqual([other.id, other.path], ['posts/third', '/blog/third'])
  assert.equal((await it.call('move_entry', { entry: other.id, slug: 'first' })).status, 422, 'but not one that’s in use')
  await it.call('move_entry', { entry: post.id, slug: 'third-time' })
  assert.equal((await it.call('create_entry', { collection: 'posts', title: 'First' })).body.id, 'posts/first-2')

  // It survives the website starting again, and an admin that lost its database.
  await it.admin.stop()
  await it.site.stop()
  await it.restartSite()
  it.admin = await it.openAdmin(it.site.url, ':memory:')
  assert.deepEqual(await go('/blog/first'), [301, '/blog/third-time'])
  assert.equal((await it.call('get_page', { page: post.id })).body.path, '/blog/third-time')

  // Taken down, with somewhere for its visitors to go.
  await it.call('take_down_page', { page: post.id, send_to: '/blog' })
  assert.deepEqual([await go('/blog/third-time'), await go('/blog/first')], [[301, '/blog'], [301, '/blog']])
})

test('redirects are added and removed, and what visitors miss is listed', async (t) => {
  const it = await install(t)
  const status = async (path: string, headers = {}) => (await fetch(it.site.url + path, { redirect: 'manual', headers })).status
  await status('/old', { referer: `${it.site.url}/guides/deploying?x=1` })
  await status('/old', { referer: 'https://elsewhere.example/page' })
  await status('/wp-login.php')
  await status('/.env')
  const { missing } = (await it.call('list_redirects')).body
  assert.deepEqual(missing.map(({ path, count, from }: Record<string, unknown>) => [path, count, from]), [['/old', 2, '/guides/deploying']])

  const added = (await it.call('add_redirect', { from: `${it.site.url}/old/`, to: '/blog' })).body
  assert.deepEqual([added.missing.length, added.redirects[0].from, added.redirects[0].to, added.redirects[0].by], [0, '/old', '/blog', 'You'])
  assert.equal(await status('/old'), 301)
  assert.equal(await status('/old/'), 301)
  await it.call('add_redirect', { from: '/gone' })
  assert.equal(await status('/gone'), 410)
  for (const [from, to] of [['/blog', '/'], ['/a', 'javascript:alert(1)'], ['/a', '//evil.example'], ['/a', '/a'], ['/', '/blog']]) assert.equal((await it.call('add_redirect', { from, to })).status, 422, `${from} to ${to}`)
  await it.call('remove_redirect', { from: '/old' })
  assert.equal(await status('/old'), 404)
})

test('a page that moves in the code, or in a build that’s put back, is followed', (t) => {
  const data = mkdtempSync(join(tmpdir(), 'wiblet-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const before = openAddresses(data)
  before.look([{ id: 'about', path: '/about' }, { id: 'home', path: '/' }])
  before.set('/who', '/about#team', 'You')
  const after = openAddresses(data)
  after.look([{ id: 'about', path: '/us' }, { id: 'home', path: '/' }])
  assert.deepEqual([after.find('/about')?.to, after.find('/who')?.to], ['/us', '/us#team'])
  const back = openAddresses(data)
  back.look([{ id: 'about', path: '/about' }, { id: 'home', path: '/' }])
  assert.deepEqual([back.find('/about'), back.find('/us')?.to], [undefined, '/about'])
  // Two that swap need no redirect at all.
  back.look([{ id: 'about', path: '/' }, { id: 'home', path: '/about' }])
  assert.deepEqual([back.find('/'), back.find('/about')], [undefined, undefined])
})

test('addresses in any language work, and the home page can’t lead away', async (t) => {
  const it = await install(t)
  const go = async (path: string) => { const response = await fetch(it.site.url + path, { redirect: 'manual' }); return [response.status, response.headers.get('location')] }
  assert.equal((await it.call('add_redirect', { from: '/café', to: '/日本?q=é' })).status, 200)
  assert.deepEqual(await go('/café'), [301, '/%E6%97%A5%E6%9C%AC?q=%C3%A9'])
  await it.call('remove_redirect', { from: '/caf%C3%A9' })
  assert.equal((await go('/café'))[0], 404)
  assert.equal((await go('/50%-off'))[0], 404)

  const { revision } = (await it.call('get_page', { page: 'home' })).body
  assert.equal((await it.call('publish_page', { page: 'home', revision })).status, 200)
  for (const send_to of ['/blog', 'gone', '/a b']) assert.equal((await it.call('take_down_page', { page: 'home', send_to })).status, 422)
  assert.equal((await go('/'))[0], 200, 'and it’s still up')
})
