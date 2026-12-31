import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { defineCollection, definePage, defineSite, field } from 'wiblet'
import { above, inReadingOrder } from 'wiblet/nest'
import { install } from './install.ts'

async function open(t: TestContext) {
  const it = await install(t, join(import.meta.dirname, 'manual'))
  const ok = async (name: string, input: object) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, `${name}: ${JSON.stringify(body)}`); return body }
  const add = async (title: string, under?: string, collection = 'services') => (await ok('create_entry', { collection, title, ...(under && { under }) })).id as string
  const publish = async (...ids: string[]) => { for (const page of ids) await ok('publish_page', { page, revision: (await ok('get_page', { page })).revision }) }
  /** Each entry with a dot for every one that it's under. */
  const tree = async (collection = 'services') => (await ok('list_entries', { collection })).entries.map((one: any) => '.'.repeat(one.depth) + one.title)
  /** What a visitor's menu holds. */
  const menu = async (collection = 'services') => {
    const { html } = await it.visit('/')
    let depth = -1
    return [...html.slice(html.indexOf(`id="${collection}"`), collection === 'services' ? html.indexOf('id="guides"') : undefined).matchAll(/<(\/?)ul|<a href="([^"]+)">([^<]+)/g)].flatMap(([, close, path, title]) => { if (path) return [`${'.'.repeat(depth + 1)}${title} ${path}`]; depth += close ? -1 : 1; return [] })
  }
  return { it, ok, add, publish, tree, menu }
}

test('whatever the entries say, everyone gets a tree', () => {
  const tree = (all: Record<string, string | undefined>) => inReadingOrder(Object.keys(all).map((id) => ({ id })), ({ id }) => (all[id] ? { nest_under: all[id] } : {})).map(({ one, depth }) => '.'.repeat(depth) + one.id).join(' ')
  assert.equal(tree({ a: undefined, b: 'a', c: 'b', d: undefined }), 'a .b ..c d')
  assert.equal(tree({ a: 'gone', b: 'a' }), 'a .b')
  assert.equal(tree({ a: 'a', b: 'a' }), 'a .b')
  // Two are under each other, and one is under those. All three are there, once.
  for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) assert.deepEqual(tree(Object.fromEntries(order.map((id) => [id, { a: 'b', b: 'a', c: 'a' }[id]]))).replaceAll('.', '').split(' ').toSorted(), ['a', 'b', 'c'])
  assert.deepEqual(above('c', (id) => ({ c: 'b', b: 'a' })[id]), ['b', 'a'])
})

test('entries go under each other, in the order that people give them', async (t) => {
  const { it, ok, add, publish, tree, menu } = await open(t)
  const lighting = await add('Lighting')
  const sound = await add('Sound')
  const movers = await add('Moving heads', lighting)
  const spots = await add('Spots', movers)
  assert.deepEqual(await tree(), ['Lighting', '.Moving heads', '..Spots', 'Sound'])
  assert.equal((await ok('get_page', { page: spots })).path, '/services/lighting/moving-heads/spots')
  assert.equal((await ok('get_page', { page: spots })).parent, movers)

  // One can't go live before what it's under.
  const { mustFixToPublish, revision } = await ok('get_page', { page: spots })
  assert.match(mustFixToPublish[0].message, /Moving heads|under/)
  assert.notEqual((await it.call('publish_page', { page: spots, revision })).status, 200)
  await publish(lighting, sound, movers, spots)
  assert.deepEqual(await menu(), ['Lighting /services/lighting', '.Moving heads /services/lighting/moving-heads', '..Spots /services/lighting/moving-heads/spots', 'Sound /services/sound'])
  const { html } = await it.visit('/services/lighting/moving-heads/spots')
  assert.match(html, /<nav><a href="\/services\/lighting">Lighting<\/a><a href="\/services\/lighting\/moving-heads">Moving heads<\/a><\/nav>/)
  const trail = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]!)
  assert.match(JSON.stringify(trail), /BreadcrumbList.*Lighting.*Moving heads.*Spots/)
  assert.equal((await it.visit('/services/spots')).status, 404)
  assert.match((await it.visit('/sitemap.xml')).html, /\/services\/lighting\/moving-heads\/spots</)

  // Moving it is a draft like any other change, and everything under it comes along.
  const { moved } = await ok('place_entry', { entry: movers, under: sound })
  assert.deepEqual(moved, [movers])
  assert.deepEqual(await tree(), ['Lighting', 'Sound', '.Moving heads', '..Spots'])
  assert.equal((await it.visit('/services/lighting/moving-heads/spots')).status, 200)
  assert.match((await ok('preview_page', { page: movers })).html, /<nav><a href="\/services\/sound">Sound/)
  await publish(movers)
  assert.deepEqual(await menu(), ['Lighting /services/lighting', 'Sound /services/sound', '.Moving heads /services/sound/moving-heads', '..Spots /services/sound/moving-heads/spots'])
  for (const [from, to] of [['/services/lighting/moving-heads', '/services/sound/moving-heads'], ['/services/lighting/moving-heads/spots', '/services/sound/moving-heads/spots']]) {
    const answer = await fetch(it.site.url + from, { redirect: 'manual' })
    assert.deepEqual([answer.status, answer.headers.get('location')], [301, to])
  }
  // A new address for the one on top moves the others too.
  await ok('move_entry', { entry: sound, slug: 'audio' })
  assert.equal((await fetch(`${it.site.url}/services/lighting/moving-heads/spots`)).url, `${it.site.url}/services/audio/moving-heads/spots`)

  // Only the one that moves gets a new number.
  assert.deepEqual((await ok('place_entry', { entry: sound, before: lighting })).moved, [sound])
  assert.deepEqual(await tree(), ['Sound', '.Moving heads', '..Spots', 'Lighting'])
})

test('one can’t go under itself, where it can’t be, or at an address that’s taken', async (t) => {
  const { it, add, publish, ok, tree } = await open(t)
  const a = await add('A'), b = await add('B', a), c = await add('C', b)
  const refused = async (name: string, input: object, message: RegExp) => { const { status, body } = await it.call(name, input); assert.ok(status >= 400, name); assert.match(body.message, message) }
  await refused('place_entry', { entry: a, under: a }, /the one that moves/)
  await refused('place_entry', { entry: a, under: c }, /“C” is under it already/)
  await refused('save_draft', { page: a, revision: (await ok('get_page', { page: a })).revision, changes: { nest_under: c } }, /under it already/)
  await refused('place_entry', { entry: c, under: 'guides/x' }, /no service with the id/)
  await refused('place_entry', { entry: c, before: a }, /right under that one/)
  await refused('place_entry', { entry: 'home' }, /Only an entry of a nested/)
  // The same last part is fine under another one, and not beside it.
  const again = await add('B')
  assert.equal((await ok('get_page', { page: again })).path, '/services/b')
  await refused('place_entry', { entry: again, under: a }, /already uses the address \/services\/a\/b/)

  // Two people each move one under the other, and publish. The second is told.
  await publish(a, b, again)
  await ok('place_entry', { entry: a, under: again })
  await publish(a)
  assert.deepEqual(await tree(), ['B', '.A', '..B', '...C'])
  await refused('place_entry', { entry: again, under: a }, /under it already/)
})

test('taking down and deleting ask about what’s under it', async (t) => {
  const { it, add, publish, ok, tree, menu } = await open(t)
  const a = await add('A'), b = await add('B', a), c = await add('C', b), d = await add('D')
  await publish(a, b, c, d)
  const no = await it.call('take_down_page', { page: a })
  assert.match(no.body.message, /Visitors can see 2 services under this one/)
  await ok('take_down_page', { page: a, everything_under: true, send_to: '/services/d' })
  assert.deepEqual(await menu(), ['D /services/d'])
  assert.equal((await fetch(`${it.site.url}/services/a/b/c`)).url, `${it.site.url}/services/d`)
  assert.match((await it.call('delete_entry', { entry: a })).body.message, /There are 2 services under this one/)
  assert.deepEqual((await ok('delete_entry', { entry: a, everything_under: true })).under, [b, c])
  assert.deepEqual(await tree(), ['D'])
  // One undo brings them all back where they were.
  await ok('undelete_entry', { entry: a })
  assert.deepEqual(await tree(), ['A', '.B', '..C', 'D'])
  // By itself it comes back at the top if what it was under is gone.
  await ok('delete_entry', { entry: a, everything_under: true })
  await ok('undelete_entry', { entry: b })
  assert.deepEqual((await tree()).toSorted(), ['.C', 'B', 'D'])
})

test('side by side, addresses stay the same wherever an entry goes', async (t) => {
  const { it, ok, publish, tree, menu } = await open(t)
  const { entries } = await ok('save_entries', { collection: 'guides', entries: [
    { slug: 'start', content: { title: 'Start' } }, { slug: 'first', under: 'start', content: { title: 'First' } }, { slug: 'second', under: 'start', content: { title: 'Second' } }, { slug: 'more', content: { title: 'More' } },
  ] })
  assert.deepEqual(entries.map(({ path }: any) => path), ['/guides/start', '/guides/first', '/guides/second', '/guides/more'])
  assert.deepEqual(await tree('guides'), ['Start', '.First', '.Second', 'More'])
  await publish(...entries.map(({ id }: any) => id))
  await ok('place_entry', { entry: 'guides/second', under: 'guides/more' })
  await publish('guides/second')
  assert.deepEqual(await menu('guides'), ['Start /guides/start', '.First /guides/first', 'More /guides/more', '.Second /guides/second'])
  // Again with the same list, only what says where it goes is put back.
  assert.deepEqual((await ok('save_entries', { collection: 'guides', entries: [{ slug: 'second', content: { title: 'Second' } }] })).entries.map(({ does }: any) => does), ['same'])
  const wrong = await it.call('save_entries', { collection: 'guides', entries: [{ slug: 'new', under: 'nowhere', content: { title: 'New' } }] })
  assert.match(JSON.stringify(wrong.body), /no guide at “nowhere”/)
})

test('the website’s own API and an old version of an entry know about the tree', async (t) => {
  const { it, add, publish, ok, tree } = await open(t)
  const a = await add('A'), b = await add('B', a), c = await add('C')
  await publish(a, b, c)
  const { entries } = await (await fetch(`${it.site.url}/api/services`)).json() as any
  assert.deepEqual(entries.map((one: any) => [one.title, one.parent]), [['A', undefined], ['B', a], ['C', undefined]])
  await ok('place_entry', { entry: b, under: c })
  const { version } = (await ok('page_history', { page: b })).versions.at(-1)
  await ok('restore_version', { page: b, version, revision: (await ok('get_page', { page: b })).revision })
  assert.deepEqual(await tree(), ['A', 'C', '.B'])
})

test('a website’s code says what’s wrong with its nesting', () => {
  const title = field.text({ label: 'Title' })
  const one = (path: string, more: object = {}) => defineCollection({ title: 'Things', item: 'thing', path, fields: { title }, titledBy: 'title', component: () => null, ...more })
  const site = (collections: Record<string, ReturnType<typeof one>>) => () => defineSite({ name: 'Manual', layout: () => null, pages: { home: definePage({ title: 'Home', path: '/', component: () => null }) }, collections })
  assert.throws(site({ a: one('/a', { nested: true }), b: one('/a/b') }), /can’t be inside \/a/)
  assert.throws(site({ a: one('/a', { fields: { title, nest_height: title } }) }), /nest_/)
  site({ a: one('/a', { nested: 'flat' }), b: one('/a/b') })()
})
