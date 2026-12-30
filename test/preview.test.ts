// The local preview: which component a change to the code is in, and what open pages are told about it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { WebSocket } from 'ws'
import { findComponent, findPlaces, whatChanged } from '../packages/wiblet/src/code.ts'
import { BRIDGE_VERSION } from 'wiblet'
import { patch } from 'wiblet/patch'
import { addPackages, install, keys, startAlone } from './install.ts'
import { openTab, until } from './tab.ts'

const root = join(import.meta.dirname, '..')
const code = `import { definePage } from 'wiblet'

const Price = ({ amount }: { amount: number }) => <b>\${amount}</b>

function Card({ title }: { title: string }) {
  const big = title.length > 20
  return (
    <article>
      <h2 className={big ? 'big' : ''}>{title}</h2>
      <Price amount={4} />
    </article>
  )
}

export default definePage({
  title: 'Shop',
  path: '/shop',
  component: () => <><h1>Shop</h1><Card title="Tea" /></>,
})
`
const changed = (from: string, to: string) => { const { file: _, ...change } = whatChanged('src/shop.tsx', code, code.replace(from, to)); return change }

test('a change goes by the component it’s in, and the smallest element that holds it', () => {
  assert.deepEqual(changed('<h2 ', '<h2 id="name" '), { name: 'Card', elements: ['src/shop.tsx:9:7'] })
  assert.deepEqual(changed('<b>$', '<b>£'), { name: 'Price', elements: ['src/shop.tsx:3:51'] })
  // The page itself goes by its title.
  assert.deepEqual(changed('<h1>Shop', '<h1>Our shop'), { name: 'Shop', elements: ['src/shop.tsx:18:22'] })
  // Work done outside its elements could change any of them.
  assert.deepEqual(changed('> 20', '> 30'), { name: 'Card', elements: ['src/shop.tsx:8:5'] })
  // Changing which component is used shows in the element around it.
  assert.deepEqual(changed('amount={4}', 'amount={5}'), { name: 'Card', elements: ['src/shop.tsx:8:5'] })
  assert.deepEqual(changed("path: '/shop'", "path: '/store'"), { elements: [] })
  assert.deepEqual(changed('</article>', '</artic'), { elements: [] }, 'half-written code')
  assert.deepEqual(findComponent('src/shop.tsx', code, 'Card'), { file: 'src/shop.tsx', name: 'Card', elements: ['src/shop.tsx:8:5'] })
  assert.deepEqual(findComponent('src/shop.tsx', code, 'Cart').elements, [])
  assert.deepEqual(findPlaces('src/shop.tsx', code), [{ path: '/shop', component: 'Shop' }])
  assert.deepEqual(findPlaces('src/shop.tsx', code.replace('component: () =>', 'component: function Front() { return').replace('</>,', '</> },')), [{ path: '/shop', component: 'Front' }])
})

/** A new website, running from its code, and what its open pages are told. */
async function preview(t: TestContext) {
  const folder = join(realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-preview-'))), 'site')
  t.after(() => rmSync(join(folder, '..'), { recursive: true, force: true }))
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  // Whatever starts it may have been building something for production.
  const { url } = await startAlone(t, [join(folder, 'node_modules/wiblet/src/cli.js'), 'dev'], { WIBLET_SITE_PORT: '0', NODE_ENV: 'production' }, folder)
  return {
    folder, url,
    visit: async (path = '/') => { const response = await fetch(url + path); return { status: response.status, html: await response.text() } },
    listen: async (event: string) => {
      const token = /const wsToken = "([^"]+)"/.exec(await (await fetch(`${url}/@vite/client`)).text())![1]
      const page = new WebSocket(`${url.replace('http', 'ws')}/?token=${token}`, 'vite-hmr')
      t.after(() => page.terminate())
      let last: any
      page.on('message', (text) => { const news = JSON.parse(String(text)); if (news.event === event) page.emit('news', last = news.data) })
      await new Promise((open, failed) => { page.once('open', open); page.once('error', failed) })
      return { next: () => new Promise<any>((heard) => page.once('news', heard)), last: () => last, answer: (event: string, make: (news: any) => object) => page.on('news', (news) => page.send(JSON.stringify({ type: 'custom', event, data: make(news) }))) , close: () => page.terminate() }
    },
  }
}

test('open pages hear what was changed, and what’s wrong', async (t) => {
  const { folder, url, visit, listen } = await preview(t)
  const at = (html: string, words: string) => new RegExp(`data-wiblet-code="([^"]+)"[^>]*>${words}`).exec(html)?.[1]

  const before = await visit()
  assert.match(before.html, /src="\/@wiblet\/preview"/)
  assert.equal((await fetch(`${url}/@wiblet/preview`)).status, 200)

  const next = (await listen('wiblet:changed')).next
  const file = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(file, 'utf8')
  const save = async (text: string) => { const heard = next(); writeFileSync(file, text); return heard }

  const change = await save(code.replace('<h1>', '<h1 id="top">'))
  const after = await visit()
  assert.match(after.html, /<h1 id="top"/)
  assert.deepEqual(change, { file: 'src/pages/home.tsx', name: 'Home', elements: [at(after.html, 'Your website is running')] })

  const line = code.split('\n').findIndex((one) => one.includes('<h1>')) + 1
  for (const [mistake, says] of [['<h1>{content.nothing.at(0)}', /Cannot read properties of undefined/], ['<h1>{content.heading', /PARSE_ERROR/]] as const) {
    await save(code.replace('<h1>{content.heading}', mistake))
    const { status, html } = await visit()
    const fault = JSON.parse(/id="wiblet-fault">(.*?)<\/script>/s.exec(html)?.[1] ?? '{}')
    assert.equal(status, 500)
    assert.match(fault.message, says)
    assert.equal(fault.loc.file, file)
    assert.ok(Math.abs(fault.loc.line - line) <= 1, `line ${fault.loc.line}, not ${line}`)
  }
  await save(code)
  assert.equal((await visit()).status, 200)

  // An editor that empties the file, writes it, and then tidies it. Open pages hear once, of all of it.
  const heard = next()
  const open = openSync(file, 'w')
  await setTimeout(5)
  writeSync(open, code.replace('<h1>', '<h1 id="one">'))
  closeSync(open)
  await setTimeout(30)
  writeFileSync(file, code.replace('<h1>', '<h1 id="two">'))
  assert.deepEqual(await heard, change)
  assert.match((await visit()).html, /<h1 id="two"/)
})

test('open pages show drafts, cursors and what an agent says it’s working on', async (t) => {
  const { folder, url, visit, listen } = await preview(t)
  const work = await listen('wiblet:work')
  const it = await install(t)
  await it.admin.stop()
  it.admin = await it.openAdmin(url, join(folder, '.wiblet/admin.db'), JSON.parse(readFileSync(join(folder, '.wiblet/keys.json'), 'utf8')).site)
  const agent = async (name: string, input: object) => {
    const response = await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer agent-key-for-tests' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) })
    return JSON.parse((await response.json() as any).result.content[0].text)
  }
  const doing = async (path = '/') => JSON.parse(/id="wiblet-page">(.*?)<\/script>/s.exec((await visit(path)).html)![1]!)

  // An agent's words show before anyone publishes them, with its cursor after them.
  const { revision, code: place } = await agent('get_page', { page: 'home' })
  // The agent can tell which copy of the code this is, and where the page is in it.
  assert.equal((await agent('list_pages', {})).website.folder, folder)
  assert.deepEqual(place, { file: 'src/pages/home.tsx', component: 'Home' })
  await until('the admin found the website', () => work.last()?.people.length)
  const photo = await agent('add_media', { name: 'dot.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' })
  const saved = await agent('save_draft', { page: 'home', revision, changes: { photo: { id: photo.id, alt: 'A dot' } } })
  await agent('save_draft', { page: 'home', revision: saved.revision, changes: { heading: 'Written by an agent' } })
  await until('its words', async () => /<h1[^>]*data-wiblet-words="0-19"[^>]*>Written by an agent</.test((await visit()).html))
  const now = await doing()
  assert.equal(now.state, 'not_published')
  assert.deepEqual(now.doing.people, [{ page: 'home', name: 'Agent', colour: 'Agent', path: 'heading', index: 19, from: 19, title: 'Home', address: '/' }])
  assert.equal((await fetch(`${url}${/<img[^>]* src="([^"]+)"/.exec((await visit()).html)![1]}`)).status, 200, 'a draft’s picture shows')

  // Someone types and highlights in the admin.
  const tab = await openTab(t, it)
  tab.type('heading', 'Now ')
  tab.draft.at(tab.text('heading'), 7, 4)
  await until('their highlight', async () => (await doing()).doing.people.some((one: any) => one.name === 'Someone in Wiblet' && one.index === 7 && one.from === 4))
  assert.match((await visit()).html, />Now Written by an agent</)

  // An agent says what it's working on before it changes anything, from the top of a bigger repository.
  const file = join(folder, 'src/pages/home.tsx')
  const silent = await agent('show_work', { ...place, file: `sites/mine/${place.file}` })
  assert.deepEqual([silent.shown, /didn’t say/.test(silent.message)], [false, true])
  let drawn = true
  work.answer('wiblet:drawn', ({ at }) => ({ at, path: drawn ? '/' : '/about', drawn, visible: true, broken: false }))
  assert.deepEqual(await agent('show_work', place), { shown: true, message: 'Home is outlined at /, in a page that’s open in a browser.' })
  drawn = false
  const elsewhere = await agent('show_work', place)
  assert.deepEqual([elsewhere.shown, /open at \/about, and Home isn’t on that page/.test(elsewhere.message)], [false, true])
  const { code } = (await doing()).doing
  assert.deepEqual([code.by, code.name, code.file], ['Agent', 'Home', 'src/pages/home.tsx'])
  writeFileSync(file, `// One more line\n${readFileSync(file, 'utf8')}`)
  const line = (one: any) => Number(one.elements[0].split(':')[1])
  await until('it moved with the code', async () => line((await doing()).doing.code) === line(code) + 1)
  for (const wrong of [{ file: 'src/pages/none.tsx' }, { file: '../../etc/passwd' }, { file: 'src/pages/home.tsx', component: 'Cart' }]) {
    const answer = await agent('show_work', wrong)
    assert.equal(answer.shown, false)
    assert.match(answer.message, /no code file|no component/)
  }
  assert.equal((await doing()).doing.code.name, 'Home')

  // Publishing makes it the ordinary page again, and a change after that is a draft.
  assert.equal((await it.call('publish_page', { page: 'home', revision: (await it.call('get_page', { page: 'home' })).body.revision })).status, 200)
  await until('it’s live', async () => (await doing()).state === 'live')
  tab.type('heading', 'And ')
  await until('a draft again', async () => (await doing()).state === 'draft')
  assert.deepEqual((await agent('get_page', { page: 'home' })).unpublished, [{ field: 'heading', live: 'Now Written by an agent', draft: 'And Now Written by an agent' }])
  // The corner's button shows what visitors see, and only in the browser that asked.
  const published = async (path = '/') => { const response = await fetch(url + path, { headers: { cookie: 'a=b; wiblet_see=published' } }); const html = await response.text(); return { status: response.status, html, about: JSON.parse(/id="wiblet-page">(.*?)<\/script>/s.exec(html)![1]!) } }
  const seen = await published()
  assert.match(seen.html, /<h1[^>]*>Now Written by an agent</)
  assert.ok(!seen.html.includes('data-wiblet-field'))
  assert.deepEqual([seen.about.state, seen.about.asVisitors], ['live', true])
  assert.match((await visit()).html, /And Now Written by an agent/)
  assert.deepEqual([(await published('/nothing')).status, (await published('/nothing')).about.state], [404, 'missing'])
  await it.call('take_down_page', { page: 'home' })
  await until('it’s down', async () => (await published()).status === 404)
  assert.deepEqual([(await published()).about.state, (await published()).about.title, (await visit()).status], ['not_published', 'Home', 200])

  work.close()
  await until('nobody’s there', async () => /No page of the website is open/.test((await agent('show_work', place)).message))
})

test('a live website takes nothing but what’s published', async (t) => {
  const it = await install(t)
  const response = await fetch(`${it.site.url}/_wiblet/work`, { method: 'POST', headers: { authorization: `Bearer ${keys.site}` }, body: JSON.stringify({ bridge: BRIDGE_VERSION, drafts: { home: { heading: 'Early' } } }) })
  assert.equal(response.status, 404)
  assert.doesNotMatch((await it.visit()).html, /Early/)
  assert.equal((await it.call('show_work', { file: 'src/pages/home.tsx' })).body.shown, false)
})

test('a page that follows the code keeps what a person did on it', () => {
  const page = (html: string) => new JSDOM(`<body>${html}</body>`).window.document.body
  const open = page('<details open=""><summary>More</summary><input></details><p class="old">One</p>')
  const [details, input] = [open.querySelector('details')!, open.querySelector('input')!]
  input.value = 'half a sentence'
  patch(open, page('<details><summary>Even more</summary><input></details><p>Two</p>'))
  assert.equal(open.querySelector('details'), details)
  assert.deepEqual([details.open, input.value, open.querySelector('p')!.outerHTML], [true, 'half a sentence', '<p>Two</p>'])
})
