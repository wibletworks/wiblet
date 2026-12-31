// Pictures: into the library, onto a page, out to the website, and away again.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { openMedia } from 'wiblet/media'
import { codePicture, codePictures } from '../apps/admin/src/code-pictures.ts'
import { run, type Context } from '../apps/admin/src/operations.ts'
import { openTogether } from '../apps/admin/src/together.ts'
import { openRemembering, install, keys } from './install.ts'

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
  assert.match((await it.visit('/blog/harbour')).html, new RegExp(`<img src="/media/${added.id}" srcSet="[^"]+" alt="The harbour &quot;at night&quot;" width="1200" height="2400"/>`))
  const shown = await fetch(`${it.site.url}/media/${added.id}`)
  assert.deepEqual([shown.status, shown.headers.get('content-type'), shown.headers.get('x-content-type-options')], [200, 'image/jpeg', 'nosniff'])

  // Phones get a narrower copy, which is as private as the picture itself.
  const { html } = await it.visit('/blog/harbour')
  const copies = [.../<img [^>]*srcSet="([^"]+)"/.exec(html)![1]!.matchAll(/(\/media\/\S+) (\d+)w/g)].map(([, src, width]) => ({ src: src!, width: Number(width) }))
  assert.deepEqual(copies.map((one) => one.width), [480, 960, 1200])
  for (const { src, width } of copies) assert.equal((await sharp(Buffer.from(await (await fetch(it.site.url + src)).arrayBuffer())).metadata()).width, width)
  assert.equal((await it.visit(copies[0]!.src.replace('.480.', '.481.'))).status, 404)
  // One published before there were narrower copies is sent whole.
  rmSync(join(it.folder, copies[0]!.src))
  assert.equal((await sharp(Buffer.from(await (await fetch(it.site.url + copies[0]!.src)).arrayBuffer())).metadata()).width, 1200)

  assert.deepEqual((await agent(it, 'list_media', {})).body.media.find((one: any) => one.id === added.id).usedOn, [{ id: post.id, title: 'Harbour', live: true, shows: 'The harbour "at night"' }])

  // The website has its own copy.
  await it.admin.stop()
  await it.site.stop()
  await it.restartSite()
  assert.equal((await fetch(`${it.site.url}/media/${added.id}`)).status, 200)

  // An admin that lost everything gets the picture back from the website.
  it.admin = await it.openAdmin(it.site.url, ':memory:', undefined, join(it.folder, 'new-library'))
  const found = (await it.call('list_media')).body.media.filter((one: any) => one.addedBy !== 'The website’s code')
  assert.deepEqual(found.map((one: any) => [one.id, one.name, one.usedOn.length]), [[added.id, 'harbour-at-night', 1]])
  assert.ok(existsSync(join(it.folder, 'new-library', added.id)))

  // In use, so it can't go. Taken down, it's gone from the website at once.
  assert.match((await it.call('delete_media', { media: added.id })).body.message, /is used on Harbour/)
  await it.call('take_down_page', { page: post.id })
  assert.equal((await it.visit(`/media/${added.id}`)).status, 404)
  assert.equal((await it.visit(copies[1]!.src)).status, 404)
  assert.equal((await it.call('delete_media', { media: added.id })).status, 422, 'the draft still has it')
  const now = (await it.call('get_page', { page: post.id })).body
  await it.call('save_draft', { page: post.id, revision: now.revision, changes: { picture: { id: '', alt: '' } } })
  assert.equal((await it.call('delete_media', { media: added.id })).status, 200)
  assert.deepEqual((await it.call('list_media')).body.deleted.map((one: any) => one.id), [added.id])

  // An old version can still ask for it. It can't be published until the picture is back.
  const versions = (await it.call('page_history', { page: post.id })).body.versions
  const old = (await it.call('restore_version', { page: post.id, revision: now.revision + 1, version: versions[0].version })).body
  assert.match(old.mustFixToPublish[0].message, /isn’t in the media library any more/)
  assert.equal((await it.call('publish_page', { page: post.id, revision: old.revision })).status, 422)
  await it.call('undelete_media', { media: added.id })
  assert.equal((await it.call('publish_page', { page: post.id, revision: old.revision })).body.state, 'live')
  assert.equal((await fetch(`${it.site.url}/media/${added.id}`)).status, 200)
})

test('a slot can start with a picture from the code, which is then a picture like any other', async (t) => {
  const it = await install(t)
  const home = (await agent(it, 'get_page', { page: 'home' })).body
  const { id } = home.draft.picture
  assert.match(id, /^editor-[0-9a-f]{12}-\d+x\d+\.jpg$/)
  assert.match(home.draft.picture.alt, /^The Wiblet editor/)
  assert.deepEqual([home.canDiscard, home.mustFixToPublish], [false, []])
  const [item] = (await it.call('list_media')).body.media
  assert.deepEqual([item.id, item.name, item.addedBy, item.usedOn.length], [id, 'editor', 'The website’s code', 1])
  assert.match((await it.call('preview_page', { page: 'home' })).body.html, new RegExp(`src="/media/${id}"`))

  // Nobody replaced it, so it's published as it is, with the description from the code.
  await it.call('publish_page', { page: 'home', revision: 0 })
  assert.match((await it.visit()).html, new RegExp(`src="/media/${id}" srcSet="[^"]+" alt="The Wiblet editor`))
  assert.equal((await it.visit(`/media/${id}`)).status, 200)

  // An agent swaps it. The code's one stays in the library, because discarding or a new page can go back to it.
  const file = join(it.folder, 'red.png')
  await picture().png().toFile(file)
  const red = (await agent(it, 'add_media', { path: file })).body
  const saved = (await agent(it, 'save_draft', { page: 'home', revision: 0, changes: { picture: { id: red.id, alt: 'Red' } } })).body
  await agent(it, 'publish_page', { page: 'home', revision: saved.revision })
  assert.match((await it.visit()).html, new RegExp(`src="/media/${red.id}" alt="Red"`))
  assert.match((await agent(it, 'delete_media', { media: id })).body.message, /is what “Home” starts with/)
})

test('a slot added to a page that’s already live shows the code’s own file until it’s published again', async (t) => {
  const it = await install(t)
  await it.call('publish_page', { page: 'home', revision: 0 })
  await it.site.stop()
  const file = join(it.folder, 'published.json')
  const kept = JSON.parse(readFileSync(file, 'utf8'))
  delete kept.published.home.content.picture
  writeFileSync(file, JSON.stringify(kept))
  await it.restartSite()
  const src = /<img class="wide" src="([^"]+)" alt="The Wiblet editor/.exec((await it.visit()).html)![1]!
  assert.match(src, /editor.*\.jpg$/)
  assert.equal((await fetch(it.site.url + src)).status, 200)
})

test('a starting picture that isn’t there leaves the slot empty and says so', async (t) => {
  const warned: string[] = []
  t.mock.method(console, 'warn', (words: string) => warned.push(words))
  const fields = { photo: { kind: 'media', label: 'Photo' } }
  const page = (id: string, src: string) => ({ id, title: id, path: `/${id}`, fields, start: { photo: { src, alt: 'x' } } })
  const website = { url: 'http://localhost:1', startPicture: async () => undefined, describe: async () => ({ site: { name: 'x', pages: [page('a', '/gone.jpg'), page('b', 'https://elsewhere.example/x.jpg')], collections: [] }, live: {}, codeVersion: 1 }) }
  const { store } = await openRemembering(t)
  const together = openTogether(store, () => {})
  t.after(() => together.stop())
  const context = { store, together, media: openMedia(join('/nowhere')), website, startPictures: new Map(), guides: '', by: 'You' } as unknown as Context
  for (const id of ['a', 'b', 'a']) assert.deepEqual((await run(context, 'get_page', { page: id }) as any).draft, { photo: { id: '', alt: '' } })
  assert.equal(warned.length, 2, 'once each')
  assert.match(warned[0]!, /“a” starts with a picture that didn’t load, \/gone\.jpg/)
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

  assert.match((await add('notes.jpg', 'just words')).message, /can’t read that picture/)
  assert.match((await add('scan.tiff', await picture().tiff().toBuffer())).message, /can’t use that kind of file/)
  assert.match((await it.call('add_media', {})).body.message, /either the path/)
  assert.match((await it.call('add_media', { path: 'photo.jpg' })).body.message, /whole path/)
  assert.match((await it.call('add_media', { path: join(it.folder, 'none.jpg') })).body.message, /no file at/)
  writeFileSync(join(it.folder, 'secret.txt'), 'secret')
  assert.ok(!JSON.stringify(await it.call('add_media', { path: join(it.folder, 'secret.txt') })).includes('"secret"'))
  assert.equal(readdirSync(join(it.folder, 'library')).filter((name) => !name.startsWith('editor-')).length, 7)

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

test('an agent says what a picture shows, on each page by itself, in fields and in rich text', async (t) => {
  const it = await install(t)
  const { body: added } = await it.call('add_media', { name: 'ferry.png', data: (await picture().png().toBuffer()).toString('base64') })
  const [one, two] = [await postWith(it, 'One', added.id, ''), await postWith(it, 'Two', added.id, 'The ferry')]
  await it.call('save_draft', { page: one.id, revision: one.revision, changes: { body: `Words before.\n\n> ![](/media/${added.id})\n\nWords *after*.` } })
  const uses = async () => ((await it.call('list_media')).body.media as any[]).find(({ id }) => id === added.id).usedOn.map((use: any) => [use.title, use.shows, !!use.undescribed])
  assert.deepEqual((await uses()).sort(), [['One', '', true], ['Two', 'The ferry', false]])

  // Another name is only for whoever looks for it. Its address stays, and so does the page.
  const renamed = await agent(it, 'rename_media', { media: added.id, name: ' The  ferry ' })
  assert.deepEqual([renamed.body.name, renamed.body.id], ['The ferry', added.id])
  assert.equal((await it.call('rename_media', { media: added.id, name: ' ' })).status, 422)
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url)
  assert.equal((await it.call('list_media')).body.media.find(({ id }: any) => id === added.id).name, 'The ferry')
  const { body } = await agent(it, 'describe_media', { media: added.id, page: one.id, shows: '  The [last] ferry\ncoming in ' })
  assert.deepEqual(body.usedOn.find((use: any) => use.id === one.id).shows, 'The [last] ferry coming in')
  assert.deepEqual((await uses()).sort(), [['One', 'The [last] ferry coming in', false], ['Two', 'The ferry', false]])
  const { draft, mustFixToPublish } = (await it.call('get_page', { page: one.id })).body
  assert.deepEqual([draft.picture.alt, mustFixToPublish], ['The [last] ferry coming in', []])
  assert.match(draft.body, /^Words before\.\n\n> !\[The \\\[last\\?\] ferry coming in\]\(\/media\/ferry-[^)]+\)\n\nWords \*after\*\.$/)
  assert.equal((await it.visit(`/media/${added.id}`)).status, 404, 'it’s only in the draft')

  // Saying the same again changes nothing, and a page without it says so.
  assert.equal((await agent(it, 'describe_media', { media: added.id, page: one.id, shows: 'The [last] ferry coming in' })).failed, false)
  const wrong = await agent(it, 'describe_media', { media: added.id, page: 'home', shows: 'A ferry' })
  assert.deepEqual([wrong.failed, wrong.body.message], [true, '“The ferry” isn’t on that page, or it’s only decoration there, which needs no words.'])
  assert.equal((await it.call('get_page', { page: two.id })).body.draft.picture.alt, 'The ferry')
})

/** Everything that makes an SVG more than a drawing, each with something that still draws. */
const HOSTILE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY bad "<script>alert(1)</script>"><!ENTITY file SYSTEM "file:///etc/passwd">]>
<!-- <script>alert(1)</script> -->
<svg:svg xmlns:svg="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 100" onload="alert(1)" ONCLICK="alert(1)">
  <svg:script>alert(1)</svg:script><svg:script href="https://evil.example/a.js"/>
  <svg:style><![CDATA[@import "https://evil.example/a.css"; @font-face { font-family: x; src: url(https://evil.example/f) } .a { fill: #e54; background: url('https://evil.example/b') } .b { fill: url(#paint) }]]></svg:style>
  <svg:style>.c { back\\67round: url(https://evil.example/c) }</svg:style>
  <svg:defs><svg:linearGradient id="paint"><svg:stop offset="0" stop-color="#fff"/></svg:linearGradient></svg:defs>
  <svg:foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="https://evil.example"></iframe></body></svg:foreignObject>
  <svg:a xlink:href="javascript:alert(1)"><svg:path class="a" d="M0 0h200v100z" fill="url(#paint)" stroke="url(https://evil.example/d)" onmouseover="alert(1)"/></svg:a>
  <svg:rect width="10" height="10" style="fill: red; filter: url(//evil.example/e)"><svg:animate attributeName="href" to="javascript:alert(1)"/><svg:set attributeName="onclick" to="alert(1)"/></svg:rect>
  <svg:image href="https://evil.example/pixel.png"/><svg:image xlink:href="data:image/svg+xml;base64,PHN2Zz4="/><svg:use href="https://evil.example/x.svg#a"/><svg:use xlink:href="#paint"/>
  <svg:text x="1">&bad;</svg:text><svg:text x="2">Tom &amp; &lt;script&gt;&#106;s</svg:text><svg:iframe src="javascript:alert(1)"/><svg:handler type="text/ecmascript">alert(1)</svg:handler>
</svg:svg>`

test('an SVG keeps what draws, and nothing that runs, loads or leads away', async (t) => {
  const it = await install(t)
  const add = async (name: string, file: Buffer | string) => (await it.call('add_media', { name, data: Buffer.from(file).toString('base64') })).body
  const logo = await add('Our logo.svg', HOSTILE)
  assert.match(logo.id, /^our-logo-[0-9a-f]{12}-200x100\.svg$/)
  const response = await fetch(`${it.admin.url}/media/${logo.id}`)
  const drawing = await response.text()
  assert.doesNotMatch(drawing, /script>|alert|evil|javascript|\son\w+=|foreignObject|iframe|animate|<set|<a[ >]|handler|ENTITY|passwd|@import|font-face|svg:/i)
  assert.equal(drawing, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><style>.a { fill: #e54; background: none } .b { fill: url(#paint) }</style><style></style><defs><linearGradient id="paint"><stop offset="0" stop-color="#fff"/></linearGradient></defs><g><path class="a" d="M0 0h200v100z" fill="url(#paint)"/></g><rect width="10" height="10" style="fill: red; filter: none"></rect><use/><use href="#paint"/><text x="1"></text><text x="2">Tom &amp; &lt;script&gt;js</text></svg>')
  // Opened by itself it can't do anything either, in the admin or on the website.
  for (const one of [response, await fetch(`${it.site.url}/_wiblet/media/${logo.id}`, { headers: { authorization: 'Bearer key' } })].filter(({ ok }) => ok)) assert.deepEqual([one.headers.get('content-type'), one.headers.get('content-security-policy'), one.headers.get('x-content-type-options')], ['image/svg+xml', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", 'nosniff'])

  // Its size comes from whatever says it. It's never a file with copies.
  const size = async (inside: string) => { const { width, height, message } = await add('a.svg', `<svg xmlns="http://www.w3.org/2000/svg" ${inside}><path d="M0 0h9v9z"/></svg>`); return message ?? [width, height] }
  assert.deepEqual([await size('width="30" height="20"'), await size('viewBox="0 0 24.4 12" width="100%"'), await size('width="1in" viewBox="0 0 2 1"'), await size('viewBox="0,0,9000,4500"')], [[30, 20], [24, 12], [96, 48], [2400, 1200]])
  assert.match(await size(''), /doesn’t say how large it is/)
  for (const [file, why] of [
    ['<svg viewBox="0 0 1 1"><g></svg>', /isn’t written right/], ['<svg viewBox="0 0 1 1"><path d="a" d="b"/></svg>', /isn’t written right/], ['<svg viewBox="0 0 1 1"/><script>alert(1)</script>', /isn’t written right|./],
    [`<svg viewBox="0 0 1 1">${'<g>'.repeat(5000)}`, /isn’t written right/], ['<html><svg viewBox="0 0 1 1"/></html>', /something else in it/], [Buffer.from('<svg viewBox="0 0 1 1"/>'.padEnd(2_100_000)), /the most is 2 MB/], [Buffer.concat([Buffer.from('<svg viewBox="0 0 1 1">'), Buffer.from([0xff]), Buffer.from('</svg>')]), /UTF-8/],
  ] as const) { const answer = await add('b.svg', file); if (answer.message) assert.match(answer.message, why); else assert.doesNotMatch(await (await fetch(`${it.admin.url}/media/${answer.id}`)).text(), /script/) }

  // On a page it's a picture like any other, but nobody sees it in a preview of a shared page.
  const page = (await it.call('create_entry', { collection: 'posts', title: 'With a logo' })).body
  const saved = (await it.call('save_draft', { page: page.id, revision: page.revision, changes: { picture: { id: logo.id, alt: 'Our logo' }, summary: 'Short', body: 'Words' } })).body
  const shared = (await it.call('save_draft', { page: page.id, revision: saved.revision, changes: { seo_picture: { id: logo.id, alt: '' } } })).body
  const refused = (await it.call('publish_page', { page: page.id, revision: shared.revision })).body
  assert.match(JSON.stringify(refused), /can’t show an SVG/)
  const without = (await it.call('save_draft', { page: page.id, revision: shared.revision, changes: { seo_picture: { id: '', alt: '' } } })).body
  const published = await it.call('publish_page', { page: page.id, revision: without.revision })
  assert.equal(published.status, 200, JSON.stringify(published.body))
  const html = await (await fetch(`${it.site.url}${without.path ?? '/posts/with-a-logo'}`)).text()
  assert.match(html, new RegExp(`<img[^>]*src="/media/${logo.id.replaceAll('.', '\\.')}"`))
  assert.doesNotMatch(html, new RegExp(`og:image"[^>]*${logo.id}`))
  const seen = await fetch(`${it.site.url}/media/${logo.id}`)
  assert.deepEqual([seen.status, seen.headers.get('content-security-policy')?.includes('sandbox'), await seen.text()], [200, true, drawing])
})

test('on someone’s own computer, the pictures in the website’s folder are in the library too', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-in-code-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  for (const place of ['src/pages', 'public/.hidden', 'elsewhere']) mkdirSync(join(folder, place), { recursive: true })
  for (const file of ['src/pages/boat.JPG', 'public/logo.svg', 'public/.hidden/a.png', 'elsewhere/b.png', 'src/site.tsx']) writeFileSync(join(folder, file), file)
  symlinkSync(join(folder, 'elsewhere/b.png'), join(folder, 'public/link.png'))
  const context = { website: { describe: async () => ({ local: { folder } }) } } as unknown as Context
  assert.deepEqual(await codePictures(context, folder), { inCode: [{ file: 'public/logo.svg', bytes: 15, address: '/in-code/public/logo.svg' }, { file: 'src/pages/boat.JPG', bytes: 18, address: '/in-code/src/pages/boat.JPG' }] })
  assert.deepEqual(await codePicture(context, 'src/pages/boat.JPG'), { type: 'image/jpeg', body: Buffer.from('src/pages/boat.JPG') })
  for (const file of ['public/link.png', 'public/.hidden/a.png', 'public/../elsewhere/b.png', 'elsewhere/b.png', 'src/site.tsx']) assert.equal(await codePicture(context, file), undefined, file)
})
