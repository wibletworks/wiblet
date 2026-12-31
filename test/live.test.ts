// The live build: one folder that runs with nothing around it, and that only a publish or a deploy can change.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'
import { BRIDGE_VERSION } from 'wiblet'
import { buildSite } from 'wiblet/build'
import { install, openDatabaseFor, keys, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const siteKey = `${keys.site}-long-enough-to-use`

function temporary(t: TestContext) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-live-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

test('a live website runs on its own, and only publishing or deploying changes it', async (t) => {
  const it = await install(t)
  const place = temporary(t)
  const data = join(place, 'data')
  mkdirSync(data)
  const deploy = async () => {
    rmSync(join(place, 'site'), { recursive: true, force: true })
    renameSync(await buildSite({ root: join(root, 'test/example'), out: join(place, 'made') }), join(place, 'site'))
  }
  // Node stops it from opening any file but its own, so it can't be leaning on the repository, node_modules or the admin.
  const database = await openDatabaseFor(t)
  const run = (port = '0') => startAlone(t, ['--permission', `--allow-fs-read=${join(place, 'site')}`, `--allow-fs-read=${data}`, `--allow-fs-write=${data}`, join(place, 'site/server.js')], { WIBLET_SITE_KEY: siteKey, WIBLET_SITE_ADDRESS: "https://www.example.com/", WIBLET_DATABASE_URL: database, WIBLET_DATA: data, PORT: port })
  await deploy()
  assert.ok(!existsSync(join(place, 'site/node_modules')))
  let live = await run()
  const visit = async (path = '/') => { const response = await fetch(live.url + path); return { status: response.status, text: await response.text(), headers: response.headers } }

  const hidden = await visit()
  assert.equal(hidden.status, 404)
  assert.ok(!/isn’t published/.test(hidden.text), 'a visitor isn’t told that there’s a hidden page')

  // The same admin publishes to it, over the same Bridge.
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, siteKey)
  const red = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#f00' } }).png().toBuffer()
  const photo = (await it.call('add_media', { name: 'red.png', data: red.toString('base64') })).body
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Live post' })).body
  const saved = (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'S', body: 'B', picture: { id: photo.id, alt: 'A red one' } } })).body
  assert.match((await it.call('preview_page', { page: post.id })).body.html, /Live post/)
  await it.call('publish_page', { page: post.id, revision: saved.revision })
  assert.equal((await it.call('publish_page', { page: 'home', revision: 0 })).body.state, 'live')
  const home = await visit()
  assert.equal(home.status, 200)
  // The picture that Home's code starts with came out of the build, and is now the website's own.
  const copies = [...home.text.matchAll(/(\/media\/editor-\S+) \d+w/g)].map(([, src]) => src!)
  assert.ok(copies.length > 1)
  for (const src of copies) assert.equal((await visit(src)).status, 200)
  assert.match((await visit('/blog')).text, /Live post/)

  // Its files.
  const styles = /href="(\/assets\/[^"]+\.css)"/.exec(home.text)![1]!
  const css = await visit(styles)
  assert.deepEqual([css.status, css.headers.get('content-type'), /immutable/.test(css.headers.get('cache-control')!)], [200, 'text/css; charset=utf-8', true])
  assert.equal((await fetch(live.url + styles, { headers: { 'if-none-match': css.headers.get('etag')! } })).status, 304)
  assert.equal((await visit('/mark.svg')).headers.get('content-type'), 'image/svg+xml')
  for (const path of ['/server.js', '/package.json', '/..%2fserver.js', '/..%2f..%2fdata%2fpublished.json', '/%']) assert.ok((await visit(path)).status >= 400, path)
  assert.equal((await fetch(live.url, { method: 'POST' })).status, 405)
  assert.equal((await fetch(`${live.url}/_wiblet/site`)).status, 401)

  // A plugin's server code and its data are the website's too.
  const form = { _form: 'feedback', _page: '/guides/deploying', _at: '1', _more: '', words: 'Hello', email: '' }
  assert.equal((await fetch(`${live.url}/_plugins/forms/send`, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' })).status, 303)
  const answers = async () => (await (await fetch(`${live.url}/_wiblet/plugin`, { method: 'POST', headers: { authorization: `Bearer ${siteKey}` }, body: JSON.stringify({ bridge: BRIDGE_VERSION, plugin: 'forms', tool: 'list_answers', input: { form: 'feedback' } }) })).json() as { answer: { answers: unknown[] } }).answer.answers.length
  assert.equal(await answers(), 1)

  // The admin goes away, the website restarts, then a new build is deployed. What was published stays through all of it.
  await it.admin.stop()
  await live.stop()
  live = await run()
  assert.equal((await visit()).text, home.text)
  await live.stop()
  await deploy()
  live = await run()
  assert.equal(await answers(), 1, 'what visitors sent stays through a new build')
  assert.equal((await visit()).text, home.text)
  assert.match((await visit('/blog/live-post')).text, /Live post/)
  assert.deepEqual([(await visit(`/media/${photo.id}`)).status, (await visit(`/media/${photo.id}`)).headers.get('content-type')], [200, 'image/png'])
})

test('a build that fails leaves the last one as it was', async (t) => {
  const place = temporary(t)
  const website = join(place, 'site')
  mkdirSync(join(website, 'src'), { recursive: true })
  const code = (words: string) => `import { definePage, defineSite } from 'wiblet'
    export default defineSite({ name: 'x', layout: ({ children }) => <html><head><title>x</title></head><body>{children}</body></html>, pages: { home: definePage({ title: 'x', path: '/', component: () => <h1>${words}</h1> }) } })`
  writeFileSync(join(website, 'src/site.tsx'), code('Good'))
  mkdirSync(join(place, 'node_modules'))
  cpSync(join(root, 'packages/wiblet'), join(place, 'node_modules/wiblet'), { recursive: true })
  for (const name of readdirSync(join(root, 'node_modules'))) if (!/^(\.|@wiblet$|wiblet$)/.test(name)) symlinkSync(join(root, 'node_modules', name), join(place, 'node_modules', name))
  writeFileSync(join(place, 'tsconfig.json'), '{ "compilerOptions": { "jsx": "react-jsx" } }')

  const out = await buildSite({ root: website })
  const before = readFileSync(join(out, 'server.js'), 'utf8')
  writeFileSync(join(website, 'src/site.tsx'), `${code('Bad')}\nimport './not-there.ts'`)
  await assert.rejects(buildSite({ root: website }))
  assert.equal(readFileSync(join(out, 'server.js'), 'utf8'), before)
  assert.deepEqual(readdirSync(website).sort(), ['dist', 'src'], 'and nothing half made is left behind')

  // This one isn't in Wiblet's repository at all.
  const { url } = await startAlone(t, [join(out, 'server.js')], { WIBLET_SITE_KEY: siteKey, WIBLET_DATA: join(place, 'data'), PORT: '0' })
  assert.match(await (await fetch(url)).text(), /<h1>Good<\/h1>/)
  await assert.rejects(startAlone(t, [join(out, 'server.js')], { PORT: '0' }), /needs WIBLET_SITE_KEY, .* and WIBLET_DATA/)
  await assert.rejects(startAlone(t, [join(out, 'server.js')], { WIBLET_SITE_KEY: 'short', WIBLET_DATA: place, PORT: '0' }), /too short/)
})

test('a build whose code can’t start says why, and leaves the last one', async (t) => {
  const folder = temporary(t)
  mkdirSync(join(folder, 'src'))
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  const write = (plugins: string) => writeFileSync(join(folder, 'src/site.tsx'), `import { definePlugin, defineSite, sendsEmail } from 'wiblet'\nexport default defineSite({ name: 'X', layout: ({ children }) => <html><head /><body>{children}</body></html>, pages: {}, plugins: [${plugins}] })\n`)
  write('')
  const out = await buildSite({ root: folder })
  const before = readFileSync(join(out, 'server.js'), 'utf8')
  write(`definePlugin({ name: 'news', title: 'News', needs: [sendsEmail] })`)
  await assert.rejects(buildSite({ root: folder }), /The website’s code doesn’t start\. The plugin News needs something that sends email\. Add a plugin that does that/)
  // A file would be served in front of the plugin, so that's found here and not by a visitor.
  mkdirSync(join(folder, 'public'))
  writeFileSync(join(folder, 'public/feed.xml'), '')
  write(`definePlugin({ name: 'news', title: 'News', routes: { feed: () => new Response('') } })`)
  writeFileSync(join(folder, 'src/site.tsx'), readFileSync(join(folder, 'src/site.tsx'), 'utf8').replace('pages: {},', "pages: {}, pluginAddresses: { '/feed.xml': 'news/feed' },"))
  await assert.rejects(buildSite({ root: folder }), /\/feed\.xml in pluginAddresses is a file in the public folder too/)
  assert.equal(readFileSync(join(out, 'server.js'), 'utf8'), before)
})
