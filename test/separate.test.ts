// A live website belongs to itself. Nothing done to the admin, or to Wiblet's core, may change it.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BRIDGE_VERSION } from 'wiblet'
import { startSite } from 'wiblet/site'
import { install, keys, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')

test('a website runs from its own files, with no admin in them', async (t) => {
  const it = await install(t)
  await it.call('publish_page', { page: 'home', revision: 0 })
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-alone-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  for (const part of ['packages', 'test/example', 'docs']) cpSync(join(root, part), join(folder, part), { recursive: true, filter: (from) => !from.includes('.wiblet') })
  mkdirSync(join(folder, 'node_modules'))
  for (const name of readdirSync(join(root, 'node_modules'))) {
    if (name === '@wiblet' || name === '.bin' || name.startsWith('.vite')) continue
    symlinkSync(name === 'wiblet' ? join(folder, 'packages/wiblet') : join(root, 'node_modules', name), join(folder, 'node_modules', name))
  }
  mkdirSync(join(folder, 'test/example/.wiblet'), { recursive: true })
  cpSync(join(it.folder, 'published.json'), join(folder, 'test/example/.wiblet/published.json'))
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }')

  const { url } = await startAlone(t, [join(folder, 'packages/wiblet/src/cli.ts'), 'dev'], { WIBLET_SITE_PORT: '0' }, join(folder, 'test/example'))
  await it.admin.stop()
  const response = await fetch(url)
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Build the website in React/)
})

test('an admin from another version leaves the website alone', async (t) => {
  const it = await install(t)
  await it.call('publish_page', { page: 'home', revision: 0 })
  const before = readFileSync(join(it.folder, 'published.json'), 'utf8')
  for (const action of ['publish', 'takedown', 'preview']) {
    const response = await fetch(`${it.site.url}/_wiblet/${action}`, { method: 'POST', headers: { authorization: `Bearer ${keys.site}` }, body: JSON.stringify({ bridge: BRIDGE_VERSION + 1, page: 'home', content: { somethingNew: true } }) })
    assert.equal(response.status, 409, action)
  }
  assert.equal(readFileSync(join(it.folder, 'published.json'), 'utf8'), before)
  assert.equal((await it.visit()).status, 200)
})

test('this admin says so when a website is from another version, and sends it nothing', async (t) => {
  const it = await install(t)
  const asked: string[] = []
  const other = createServer((request, response) => { asked.push(request.url!); response.end(JSON.stringify({ bridge: BRIDGE_VERSION + 1, live: {} })) })
  await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
  t.after(() => { other.close() })
  await it.call('list_pages')
  await it.admin.stop()
  it.admin = await it.openAdmin(`http://localhost:${(other.address() as { port: number }).port}`)
  const { website } = (await it.call('list_pages')).body
  assert.deepEqual([website.on, website.refused], [false, true])
  assert.match(website.message, /different version of Wiblet/)
  const refused = await it.call('publish_page', { page: 'home', revision: 0 })
  assert.deepEqual([refused.status, refused.body.code], [502, 'website_refused'])
  assert.deepEqual([...new Set(asked)], ['/_wiblet/site'])
})

test('an admin that’s older than a website’s fields leaves the website alone', async (t) => {
  const it = await install(t)
  const other = createServer((_, response) => { response.end(JSON.stringify({ bridge: BRIDGE_VERSION, codeVersion: 1, live: {}, site: { name: 'x', pages: [{ id: 'home', title: 'Home', path: '/', start: {}, fields: { list: { kind: 'list', label: 'List', item: 'one', fields: { place: { kind: 'map', label: 'Place' } } } } }], collections: [] } })) })
  await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
  t.after(() => { other.close() })
  await it.call('list_pages')
  await it.admin.stop()
  it.admin = await it.openAdmin(`http://localhost:${(other.address() as { port: number }).port}`)
  const { website, pages } = (await it.call('list_pages')).body
  assert.deepEqual([website.on, website.refused, pages[0].title], [false, true, 'Home'])
  assert.match(website.message, /doesn’t know, “map”.*Update the admin/)
  assert.ok((await it.call('get_page', { page: 'home' })).body.fields.heading, 'it goes by what it knew before')
})

test('a website reads what the first Wiblet published, and won’t touch a file from a newer one', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-file-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'published.json')
  const open = () => startSite({ root: join(root, 'test/example'), port: 0, key: keys.site, data: folder, watch: false })
  const content = { heading: 'From before', intro: 'x', start: { label: 'a', href: '/' }, guides: [], note: '' }
  writeFileSync(file, JSON.stringify({ home: { version: 'v', publishedAt: '2026-12-29T03:00:00.000Z', by: 'You', content } }))
  const site = await open()
  assert.match(await (await fetch(site.url)).text(), /From before/)
  await site.stop()
  const newer = JSON.stringify({ format: 99, published: {} })
  writeFileSync(file, newer)
  await assert.rejects(open(), /written by a newer Wiblet/)
  assert.equal(readFileSync(file, 'utf8'), newer)
})
