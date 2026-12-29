// The local preview: which component a change to the code is in, and what open pages are told about it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { WebSocket } from 'ws'
import { findComponent, whatChanged } from '../packages/wiblet/src/code.ts'
import { patch } from 'wiblet/patch'
import { addPackages, startAlone } from './install.ts'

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
})

test('open pages hear what was changed, and what’s wrong', async (t) => {
  const folder = join(realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-preview-'))), 'site')
  t.after(() => rmSync(join(folder, '..'), { recursive: true, force: true }))
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  const { url } = await startAlone(t, [join(folder, 'node_modules/wiblet/src/cli.js'), 'dev'], { WIBLET_SITE_PORT: '0', NODE_ENV: 'production' }, folder)
  const visit = async () => { const response = await fetch(url); return { status: response.status, html: await response.text() } }
  const at = (html: string, words: string) => new RegExp(`data-wiblet-code="([^"]+)"[^>]*>${words}`).exec(html)?.[1]

  const before = await visit()
  assert.match(before.html, /src="\/@wiblet\/preview"/)
  assert.equal((await fetch(`${url}/@wiblet/preview`)).status, 200)

  const token = /const wsToken = "([^"]+)"/.exec(await (await fetch(`${url}/@vite/client`)).text())![1]
  const page = new WebSocket(`${url.replace('http', 'ws')}/?token=${token}`, 'vite-hmr')
  t.after(() => page.terminate())
  await new Promise((open, failed) => { page.once('open', open); page.once('error', failed) })
  const next = () => new Promise<any>((heard) => page.on('message', function listen(text) { const { event, data } = JSON.parse(String(text)); if (event === 'wiblet:changed') { page.off('message', listen); heard(data) } }))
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
