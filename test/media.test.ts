// Pictures: into the library, onto a page, out to the website, and away again.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { install, keys } from './install.ts'

const picture = (width = 60, height = 40, color = '#f04426') => sharp({ create: { width, height, channels: 3, background: color } })
type It = Awaited<ReturnType<typeof install>>
const agent = (it: It, name: string, args: object) => fetch(`${it.admin.url}/mcp`, {
  method: 'POST', headers: { authorization: `Bearer ${keys.agent}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
}).then(async (response) => { const { result } = await response.json() as any; return { failed: !!result.isError, body: JSON.parse(result.content[0].text) } })
async function postWith(it: It, title: string, id: string, alt = 'A red square') {
  const post = (await it.call('create_entry', { collection: 'posts', title })).body
  return (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'S', body: 'B', picture: { id, alt } } })).body
}

test('an agent adds a photo, and it goes public only with the page that uses it', async (t) => {
  const it = await install(t)
  // A phone's photo: on its side, too big, and with the place it was taken.
  const photo = join(it.folder, 'Harbour at Night.JPG')
  await picture(3000, 1500).jpeg().withExif({ IFD0: { Copyright: 'Someone' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '33/1 51/1 0/1' } }).withMetadata({ orientation: 6 }).toFile(photo)
  assert.ok((await sharp(photo).metadata()).exif)
  const added = (await agent(it, 'add_media', { path: photo })).body
  assert.match(added.id, /^harbour-at-night-[0-9a-f]{12}-1200x2400\.jpg$/)
  assert.deepEqual([added.name, added.width, added.height, added.addedBy, added.usedOn], ['Harbour at Night', 1200, 2400, 'Agent', []])
  const kept = await sharp(Buffer.from(await (await fetch(`${it.admin.url}/media/${added.id}`)).arrayBuffer())).metadata()
  assert.deepEqual([kept.exif, kept.orientation, kept.width, kept.height], [undefined, undefined, 1200, 2400])

  // It has to be described before it can be published.
  const blank = await postWith(it, 'Harbour', added.id, '')
  assert.deepEqual(blank.mustFixToPublish, [{ field: 'picture', message: 'Say what the picture shows, for people who can’t see it.', blank: true }])
  const post = (await agent(it, 'save_draft', { page: blank.id, revision: blank.revision, changes: { picture: { id: added.id, alt: 'The harbour "at night"' } } })).body
  assert.match((await agent(it, 'preview_page', { page: post.id })).body.html, new RegExp(`<img src="/media/${added.id}"`))
  assert.equal((await it.visit(`/media/${added.id}`)).status, 404, 'a draft’s picture isn’t public')

  assert.equal((await agent(it, 'publish_page', { page: post.id, revision: post.revision })).body.state, 'live')
  assert.match((await it.visit('/blog/harbour')).html, new RegExp(`<img src="/media/${added.id}" alt="The harbour &quot;at night&quot;" width="1200" height="2400"/>`))
  const shown = await fetch(`${it.site.url}/media/${added.id}`)
  assert.deepEqual([shown.status, shown.headers.get('content-type'), shown.headers.get('x-content-type-options')], [200, 'image/jpeg', 'nosniff'])
  assert.deepEqual((await agent(it, 'list_media', {})).body.media[0].usedOn, [{ id: post.id, title: 'Harbour', live: true }])

  // The website has its own copy.
  await it.admin.stop()
  await it.site.stop()
  await it.restartSite()
  assert.equal((await fetch(`${it.site.url}/media/${added.id}`)).status, 200)

  // An admin that lost everything gets the picture back from the website.
  it.admin = await it.openAdmin(it.site.url, ':memory:', undefined, join(it.folder, 'new-library'))
  const found = (await it.call('list_media')).body.media
  assert.deepEqual(found.map((one: any) => [one.id, one.name, one.usedOn.length]), [[added.id, 'harbour-at-night', 1]])
  assert.ok(existsSync(join(it.folder, 'new-library', added.id)))

  // In use, so it can't go. Taken down, it's gone from the website at once.
  assert.match((await it.call('delete_media', { media: added.id })).body.message, /is used on Harbour/)
  await it.call('take_down_page', { page: post.id })
  assert.equal((await it.visit(`/media/${added.id}`)).status, 404)
  assert.equal((await it.call('delete_media', { media: added.id })).status, 422, 'the draft still has it')
  const now = (await it.call('get_page', { page: post.id })).body
  await it.call('save_draft', { page: post.id, revision: now.revision, changes: { picture: { id: '', alt: '' } } })
  assert.equal((await it.call('delete_media', { media: added.id })).status, 200)
  assert.deepEqual([(await it.call('list_media')).body.media.length, (await it.call('list_media')).body.deleted.length], [0, 1])

  // An old version can still ask for it. It can't be published until the picture is back.
  const versions = (await it.call('page_history', { page: post.id })).body.versions
  const old = (await it.call('restore_version', { page: post.id, revision: now.revision + 1, version: versions[0].version })).body
  assert.match(old.mustFixToPublish[0].message, /isn’t in the media library any more/)
  assert.equal((await it.call('publish_page', { page: post.id, revision: old.revision })).status, 422)
  await it.call('undelete_media', { media: added.id })
  assert.equal((await it.call('publish_page', { page: post.id, revision: old.revision })).body.state, 'live')
  assert.equal((await fetch(`${it.site.url}/media/${added.id}`)).status, 200)
})

test('each kind of picture works, and anything else is refused with a reason', async (t) => {
  const it = await install(t)
  const add = async (name: string, file: Buffer | string) => (await it.call('add_media', { name, data: Buffer.from(file).toString('base64') })).body
  for (const [kind, ending] of [['jpeg', 'jpg'], ['png', 'png'], ['webp', 'webp'], ['gif', 'gif'], ['avif', 'avif']] as const) assert.match((await add(`a.${kind}`, await picture().toFormat(kind).toBuffer())).id, new RegExp(`^a-[0-9a-f]{12}-60x40\\.${ending}$`))
  const frames = await sharp(await Promise.all(['#f00', '#0f0', '#00f'].map((color) => picture(60, 40, color).png().toBuffer())), { join: { animated: true } }).gif().toBuffer()
  const moving = await add('moving.gif', frames)
  assert.deepEqual([moving.width, moving.height], [60, 40])
  assert.equal((await sharp(join(it.folder, 'library', moving.id)).metadata()).pages, 3)
  assert.match((await add('../../写真.png', await picture().png().toBuffer())).id, /^picture-[0-9a-f]{12}-60x40\.png$/)

  assert.match((await add('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>')).message, /SVG drawings go in the website’s code/)
  assert.match((await add('notes.jpg', 'just words')).message, /can’t read that picture/)
  assert.match((await add('scan.tiff', await picture().tiff().toBuffer())).message, /can’t use that kind of file/)
  assert.match((await it.call('add_media', {})).body.message, /either the path/)
  assert.match((await it.call('add_media', { path: 'photo.jpg' })).body.message, /whole path/)
  assert.match((await it.call('add_media', { path: join(it.folder, 'none.jpg') })).body.message, /no file at/)
  writeFileSync(join(it.folder, 'secret.txt'), 'secret')
  assert.ok(!JSON.stringify(await it.call('add_media', { path: join(it.folder, 'secret.txt') })).includes('"secret"'))
  assert.equal(readdirSync(join(it.folder, 'library')).length, 7)

  const page = (await it.call('create_entry', { collection: 'posts', title: 'x' })).body
  for (const id of ['../published.json', 'photo.jpg', 'a-0123456789ab-0x0.jpg']) assert.equal((await it.call('save_draft', { page: page.id, revision: page.revision, changes: { picture: { id, alt: '' } } })).status, 422, id)
})

test('only the admin’s key can send a picture, and only whole', async (t) => {
  const it = await install(t)
  const { id } = (await it.call('add_media', { name: 'a.png', data: (await picture().png().toBuffer()).toString('base64') })).body
  const put = (name: string, key: string, body: string) => fetch(`${it.site.url}/_wiblet/media/${name}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body }).then((response) => response.status)
  assert.equal(await put(id, 'wrong', 'x'), 401)
  assert.equal(await put(id, keys.site, 'not the picture'), 422)
  assert.equal(await put('..%2fpublished.json', keys.site, 'x'), 422)
  assert.equal((await it.visit(`/_wiblet/media/${id}`)).status, 401)
  assert.ok(!existsSync(join(it.folder, 'media')))
})
