// Drafts are drawn beside the admin, and so is everything that's about to be published. Code that loops forever or runs out of memory is stopped there, and the live website never meets it.
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import { createElement as h } from 'react'
import { definePage, defineSite } from 'wiblet'
import { startHost } from 'wiblet/host'
import { openDrawing, standIns } from '../apps/admin/src/drawing.ts'
import { connectWebsite } from '../apps/admin/src/website.ts'
import { buildSite } from 'wiblet/build'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { serve } from './website.ts'
import { addPackages, openDatabaseFor } from './install.ts'

/** With every plugin that comes with Wiblet. */
const PLUGGED = `
import { definePage, defineSite, field } from 'wiblet'
import { email } from 'wiblet/email'
import { defineForm, Form, forms } from 'wiblet/forms'
import { posthog } from 'wiblet/posthog'
import { searchConsole } from 'wiblet/search-console'
const contact = defineForm({ title: 'Contact', fields: { name: { kind: 'text', label: 'Name' } } })
export default defineSite({
  name: 'Plugged', address: 'https://plugged.example', layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>,
  pages: { home: definePage({ title: 'Home', path: '/', fields: { heading: field.text({ label: 'Heading' }) }, start: { heading: 'Hi' }, component: ({ content }) => <><h1>{content.heading}</h1><Form form={contact} /></> }) },
  plugins: [forms({ forms: { contact } }), email({ from: 'Jo <jo@plugged.example>' }), posthog({ region: 'eu' }), searchConsole({})],
})
`

const root = join(import.meta.dirname, '..')
const key = 'a-key-that-is-long-enough'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('a website on a server draws no drafts itself', async (t) => {
  const site = defineSite({ name: 'X', layout: ({ children }) => h('html', null, h('body', null, children)), pages: { home: definePage({ title: 'Home', path: '/', component: () => h('h1', null, 'Hi') }) } })
  const data = mkdtempSync(join(tmpdir(), 'wiblet-np-'))
  const website = createWebsite({ load: async () => site, key, data, preview: false })
  t.after(() => { website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  const response = await fetch(`${url}/_wiblet/preview`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: {} }) })
  assert.equal(response.status, 404)
  assert.match((await response.json() as { message: string }).message, /draws no drafts/)
})

/** Its posts loop forever, eat memory or fail with some titles. Its home page does too, but only with other posts in its list. */
const SITE = `
import { defineCollection, definePage, defineSite, field, useEntries } from 'wiblet'
function hostile(words: string) {
  if (words === 'HANG') for (;;) { /* never ends */ }
  if (words === 'GROW') { const big: string[] = []; for (;;) big.push('x'.repeat(1_000_000)) }
  if (words === 'FAIL') throw new Error('No such post')
  // It works on the live website, which has this setting.
  if (words.startsWith('SHOP') && !process.env.SHOP_URL) throw new Error('No shop')
  if (words === 'SHOP FAIL') throw new Error('No such thing in ' + process.env.SHOP_URL)
  return words
}
const posts = defineCollection({ title: 'Posts', item: 'post', path: '/blog', titledBy: 'title', fields: { title: field.text({ label: 'Title' }) }, start: { title: '' }, component: ({ content }) => <h1>{hostile(content.title)}</h1> })
const Home = () => <ul>{useEntries(posts).map((one) => <li key={one.id}>{hostile(one.content.title.replace('LIST ', ''))}</li>)}</ul>
export default defineSite({ name: 'Drawn', layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>, pages: { home: definePage({ title: 'Home', path: '/', component: Home }) }, collections: { posts } })
`
let place: string | undefined
/** The file that a build travels in. It's made once. */
async function build(code = SITE) {
  place ??= realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-drawn-')))
  const name = code === SITE ? 'first' : 'plugged'
  const file = join(place, `${name}.tgz`)
  if (existsSync(file)) return file
  const folder = join(place, name)
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  writeFileSync(join(folder, 'src/site.tsx'), code)
  execFileSync('tar', ['-czf', file, '-C', await buildSite({ root: folder, out: join(place, `${name}-build`) }), '.'])
  return file
}
after(() => { if (place) rmSync(place, { recursive: true, force: true }) })

const post = (title: string) => ({ title, seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false })
const running = (inside: string) => execSync('ps -eo args').toString().split('\n').filter((line) => line.includes(inside) && line.includes('server.js'))

/** A live website, and what draws drafts for its admin, with nothing shared but the address and the key. */
async function open(t: TestContext, { page = 1500, everything = 3000, quiet = 60_000, standIn = {} as Record<string, string>, code = SITE, settings = {} as Record<string, string> } = {}) {
  const file = await build(code)
  const data = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-drawing-')))
  t.after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5 }))
  const asked: string[] = []
  const host = await startHost({ key, data: join(data, 'live'), port: 0, env: { PATH: process.env.PATH, SHOP_URL: 'https://shop.example', ...settings } })
  t.after(() => host.stop())
  // It hears everything the website is asked.
  const front = await serve(t, (request, response) => { asked.push(request.url!); void (async () => { const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer); const answer = await fetch(host.url + request.url, { method: request.method!, headers: { authorization: request.headers.authorization ?? '', 'content-type': 'application/json' }, ...(chunks.length && { body: new Uint8Array(Buffer.concat(chunks)) }) }); response.writeHead(answer.status).end(Buffer.from(await answer.arrayBuffer())) })() })
  const website = connectWebsite(front, key)
  const versions: Record<string, string> = {}
  let has = true
  const drawing = openDrawing({ website, live: () => ({ ...versions }), packed: () => (has ? file : join(data, 'nothing')), data: join(data, 'drafts'), key: 'another-key-that-is-long-enough', env: { PATH: process.env.PATH, ...standIn }, limits: { page, everything, memory: 128, quiet } })
  t.after(() => drawing.stop())
  await website.sendBuild('first', new Blob([new Uint8Array(readFileSync(file))]).stream() as ReadableStream, readFileSync(file).length)
  const publish = async (id: string, title: string) => { await website.publish(id, { version: `${id} ${title}`, publishedAt: new Date().toISOString(), by: 'Jo', content: post(title) }); versions[id] = title }
  const visit = async (path = '/') => { const at = performance.now(); const response = await fetch(host.url + path); return { status: response.status, html: await response.text(), ms: performance.now() - at } }
  return { drawing, publish, visit, asked, data, website, lose: () => { has = false } }
}

test('a draft is drawn beside the admin, with the code and the content that are live', async (t) => {
  const { drawing, publish, asked, data } = await open(t)
  await publish('posts/one', 'First post')
  assert.match((await drawing.preview('posts/two', post('A draft')))!.html, /<h1 data-wiblet-field="title"[^>]*>A draft<\/h1>/)
  assert.match((await drawing.preview('home', {}))!.html, /<li>First post<\/li>/)
  // It follows what's published, without starting again.
  const [process] = running(join(data, 'drafts'))
  await publish('posts/one', 'Another title')
  assert.match((await drawing.preview('home', {}))!.html, /<li>Another title<\/li>/)
  assert.deepEqual(running(join(data, 'drafts')), [process])
  assert.deepEqual(asked.filter((one) => /preview|try/.test(one)), [], 'the live website is never asked to draw one')
})

test('a draft that never finishes is stopped, and nobody else notices', async (t) => {
  const { drawing, publish, visit, data } = await open(t)
  await publish('posts/one', 'First post')
  // The same one in two windows, and someone else's.
  const [first, again, other] = [drawing.preview('posts/one', post('HANG')), drawing.preview('posts/one', post('HANG')), drawing.preview('posts/two', post('Fine'))]
  const late = [first, again].map((one) => assert.rejects(one, /didn’t finish drawing\. That took more than 1\.5 seconds/))
  for (let i = 0; i < 5; i++) { const one = await visit(); assert.equal(one.status, 200); assert.ok(one.ms < 1000) }
  await Promise.all(late)
  assert.match((await other)!.html, />Fine</)
  await assert.rejects(drawing.preview('posts/one', post('GROW')), /may have run out of memory/)
  assert.match((await drawing.preview('posts/one', post('Fixed')))!.html, />Fixed</)
  // Even one that's stuck is gone when the admin stops.
  const stuck = assert.rejects(drawing.preview('posts/one', post('HANG')))
  await wait(300)
  drawing.stop()
  await stuck
  await wait(200)
  assert.deepEqual(running(join(data, 'drafts')), [])
})

test('what would break the website is found before it’s published', async (t) => {
  const { drawing, publish, visit, website } = await open(t)
  await publish('posts/one', 'First post')
  await drawing.tryOut('posts/two', post('Second post'))
  await assert.rejects(drawing.tryOut('posts/two', post('HANG')), /the page never finishes drawing\. Nothing was published/)
  await assert.rejects(drawing.tryOut('posts/two', post('FAIL')), /The page’s code failed with this content: No such post/)
  // The post is fine by itself, and the home page lists it.
  await assert.rejects(drawing.tryOut('posts/two', post('LIST HANG')), /another page of the website never finishes drawing\. Nothing was published/)
  await assert.rejects(drawing.tryOut('posts/two', post('LIST FAIL')), /This would break another page of the website\.[^]*\/: No such post/)
  assert.deepEqual([(await visit()).status, (await visit('/blog/two')).status], [200, 404])
  // A page that's broken already doesn't stop the others.
  await website.publish('posts/three', { version: '3', publishedAt: new Date().toISOString(), by: 'Jo', content: post('LIST FAIL') })
  await publish('posts/one', 'First post, again')
  assert.equal((await visit()).status, 500)
  await drawing.tryOut('posts/two', post('Second post'))
})

test('without a copy of the live code it says so, and code that was put there by hand draws its own', async (t) => {
  const { drawing, lose, website } = await open(t)
  lose()
  await assert.rejects(drawing.tryOut('posts/one', post('Fine')), /no copy of the code that’s live/)
  const other = openDrawing({ website: { ...website, running: async () => undefined }, live: () => ({}), packed: () => '', data: realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-none-'))), key, env: {}, limits: { page: 1, everything: 1, memory: 1, quiet: 1 } })
  assert.equal(await other.preview('posts/one', post('Fine')), undefined)
})

test('it goes when nobody has needed it for a while', async (t) => {
  const { drawing, data } = await open(t, { quiet: 300 })
  await drawing.preview('home', {})
  assert.equal(running(join(data, 'drafts')).length, 1)
  await wait(700)
  assert.deepEqual(running(join(data, 'drafts')), [])
  assert.ok(await drawing.preview('home', {}))
})

test('a page that needs one of the website’s settings can still be published, and still not if it would break there', async (t) => {
  const { drawing, publish, visit, asked } = await open(t)
  await publish('posts/one', 'First post')
  asked.length = 0
  // Nothing here has the setting, so the website says how it goes.
  await drawing.tryOut('posts/two', post('SHOP'))
  assert.equal(asked.filter((one) => one.endsWith('/try')).length, 1)
  await assert.rejects(drawing.tryOut('posts/two', post('SHOP FAIL')), /The page’s code failed with this content: No such thing in https:\/\/shop\.example/)
  // Only the home page needs it.
  await drawing.tryOut('posts/two', post('LIST SHOP'))
  await assert.rejects(drawing.tryOut('posts/two', post('LIST SHOP FAIL')), /This would break another page of the website\.[^]*\/: No such thing/)
  await publish('posts/two', 'SHOP')
  assert.deepEqual([(await visit()).status, (await visit('/blog/two')).status], [200, 200])
  // The others are still tried, and one that never finishes still never gets there.
  asked.length = 0
  await assert.rejects(drawing.tryOut('posts/three', post('HANG')), /never finishes drawing/)
  assert.deepEqual(asked.filter((one) => /preview|try/.test(one)), [])
  // A draft can't be drawn without it, and it says what's missing.
  await assert.rejects(drawing.preview('posts/two', post('SHOP')), (error: Error) => /No shop\n\nDrafts are drawn without the website’s own settings, and its code looked for SHOP_URL\. You can still publish this, because the live website has them and tries it there first\. To see drafts of it, give the admin’s server a stand-in, in a setting called WIBLET_STAND_IN_SHOP_URL\.$/.test(error.message))
})

test('a value to use in place of a setting lets its page be drawn and tried here', async (t) => {
  assert.deepEqual(standIns({ WIBLET_STAND_IN_SHOP_URL: 'https://stand-in.example', WIBLET_STAND_IN_NODE_OPTIONS: '--no', WIBLET_STAND_IN_WIBLET_SITE_KEY: 'no', WIBLET_SITE_KEY: 'no', SECRET: 'no' }), { SHOP_URL: 'https://stand-in.example' })
  const { drawing, asked } = await open(t, { standIn: { SHOP_URL: 'https://stand-in.example' } })
  assert.match((await drawing.preview('posts/two', post('SHOP')))!.html, />SHOP</)
  await drawing.tryOut('posts/two', post('SHOP'))
  assert.deepEqual(asked.filter((one) => /preview|try/.test(one)), [], 'the live website isn’t needed')
})

test('pages with every plugin switched on are drawn and tried without the plugins’ settings', async (t) => {
  const { drawing, website, asked, visit } = await open(t, { code: PLUGGED, settings: { RESEND_API_KEY: 'not-a-real-key', POSTHOG_PROJECT_KEY: 'phc_not_real', GOOGLE_SEARCH_KEY: '{}', WIBLET_DATABASE_URL: await openDatabaseFor(t) } })
  const content = { heading: 'Hello', seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false }
  const { html } = (await drawing.preview('home', content))!
  assert.match(html, />Hello</)
  assert.match(html, /<form/)
  assert.doesNotMatch(html, /phc_not_real/)
  await drawing.tryOut('home', content)
  assert.deepEqual(asked.filter((one) => /preview|try/.test(one)), [])
  await website.publish('home', { version: '1', publishedAt: new Date().toISOString(), by: 'Jo', content })
  assert.match((await visit()).html, /phc_not_real[^]*>Hello</)
})
