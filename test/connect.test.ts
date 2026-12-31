// A developer's computer with a copy of a real website's content, which only ever comes from there and never goes back.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'
import { addressFrom, copyContent, lastCopy } from '../packages/wiblet/src/connect.ts'
import { startSite } from 'wiblet/site'
import { browser } from './browser.ts'
import { addPackages, install, keys, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const cli = join(root, 'packages/wiblet/src/cli.ts')
process.env.BROWSER = 'none'
delete process.env.WIBLET_TOKEN
type Install = Awaited<ReturnType<typeof install>>

const place = (t: TestContext) => { const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-connect-'))); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder }
async function publish(it: Install, page: string, changes: object) {
  const { body } = await it.call('get_page', { page })
  const saved = await it.call('save_draft', { page, revision: body.revision, changes })
  assert.equal(saved.status, 200, saved.body.message)
  const done = await it.call('publish_page', { page, revision: saved.body.revision })
  assert.equal(done.status, 200, done.body.message)
}
/** Someone says yes, or no, in the browser that the command opened. */
async function answer(it: Install, link: string, given: object = { answer: 'yes', name: 'My laptop', level: 'read' }) {
  const me = browser(it)
  const screen = (await me.go(link)).headers.get('location')!
  const post = async (body: object) => (await me.go(screen, { method: 'POST', headers: { 'content-type': 'application/json', origin: it.admin.url }, body: JSON.stringify(body) })).json() as Promise<any>
  const asking = await post({})
  let next: string | null = (await post(given)).url
  let last: Response | undefined
  while (next) { last = await me.go(next); next = last.headers.get('location') && new URL(last.headers.get('location')!, next).href }
  return { asking, shown: await last!.text() }
}

test('the whole website runs from a copy of what’s live, with nobody else around', async (t) => {
  const it = await install(t)
  const photo = await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#246' } }).jpeg().toBuffer()
  const { id } = (await it.call('add_media', { name: 'harbour.jpg', data: photo.toString('base64') })).body
  await publish(it, 'home', { heading: 'The real words', picture: { id, alt: 'The harbour' } })
  for (const title of ['First', 'Second']) { const { body } = await it.call('create_entry', { collection: 'posts', title }); await publish(it, body.id, { summary: 'Real', body: 'Real' }) }
  // An older post that's published again keeps its place.
  await publish(it, 'posts/first', { summary: 'Real again' })
  await it.call('create_entry', { collection: 'posts', title: 'Only a draft' })

  const folder = place(t)
  const data = join(folder, '.wiblet')
  const copy = (more: object = {}) => copyContent({ root: folder, data, address: it.admin.url, say: () => assert.fail('it signed in already'), ...more })
  // The developer's own website is running already, and it's a new one as far as visitors to it know.
  const mine = await startSite({ root: join(root, 'test/example'), port: 0, key: keys.site, data })
  t.after(() => mine.stop())
  const visit = async (path = '/') => (await fetch(mine.url + path)).text()
  assert.doesNotMatch(await visit(), /The real words/)

  let signedIn: ReturnType<typeof answer>
  const result = await copy({ say: (link: string) => { signedIn = answer(it, link) } })
  const { asking, shown } = await signedIn!
  assert.deepEqual([asking.level, asking.here, / on /.test(asking.name)], ['read', true, true], 'it only asks to look')
  assert.match(shown, /That’s done/)
  assert.deepEqual(result, { name: 'Wiblet docs', pages: 3, pictures: 1, kept: [], lost: [] })

  assert.match(await visit(), /The real words/, 'a website that’s running takes it in')
  const real = (await it.visit('/blog')).html
  const order = (html: string) => [...html.matchAll(/href="(\/blog\/[^"]+)"/g)].map(([, path]) => path)
  assert.deepEqual(order(real), ['/blog/second', '/blog/first'])
  assert.deepEqual(order(await visit('/blog')), order(real))
  const files = readdirSync(join(data, 'media')).sort()
  assert.equal(files.length, 3, 'the picture and its narrower copies')
  for (const file of files) assert.deepEqual(Buffer.from(await (await fetch(`${mine.url}/media/${file}`)).arrayBuffer()), Buffer.from(await (await fetch(`${it.site.url}/media/${file}`)).arrayBuffer()))
  for (const name of ['connection.json', 'copied.json']) assert.equal(statSync(join(data, name)).mode & 0o777, 0o600)
  assert.equal((await fetch(`${mine.url}/.wiblet/connection.json`)).status, 404)

  // What's published here stays here, and another copy leaves it alone unless it's told not to.
  const local = await it.openAdmin(mine.url, join(folder, 'admin.db'), keys.site, join(folder, 'library'))
  t.after(() => local.stop())
  const here = { ...it, admin: local, call: async (name: string, input: unknown = {}) => { const response = await fetch(`${local.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }); return { status: response.status, body: await response.json() as any, cookie: '' } } }
  assert.equal((await here.call('get_page', { page: 'home' })).body.draft.heading, 'The real words', 'the admin here starts from the copy')
  await publish(here, 'home', { heading: 'Trying something' })
  assert.match((await it.visit()).html, /The real words/)
  await publish(it, 'posts/first', { summary: 'Newer still' })
  await it.call('take_down_page', { page: 'posts/second' })
  assert.deepEqual((await copy()).kept, ['home'])
  assert.match(await visit(), /Trying something/)
  assert.match(await visit('/blog'), /Newer still/)
  assert.deepEqual(order(await visit('/blog')), ['/blog/first'])
  assert.deepEqual((await copy({ all: true })).kept, [])
  assert.match(await visit(), /The real words/)

  // An access token that has run out is replaced quietly. One that was removed has to be asked for again.
  const connection = join(data, 'connection.json')
  const before = JSON.parse(readFileSync(connection, 'utf8'))
  writeFileSync(connection, JSON.stringify({ ...before, until: 0 }))
  await copy()
  assert.notEqual(JSON.parse(readFileSync(connection, 'utf8')).access, before.access)
  const list = await (await fetch(`${it.admin.url}/api/agents`)).json() as any
  await it.call('agents', { remove: list.agents.find(({ name }: any) => name === 'My laptop').id })
  const { at } = lastCopy(data)!
  await assert.rejects(copy({ say: (link: string) => { void answer(it, link, { answer: 'no' }) } }), /Someone said no/)
  assert.equal(lastCopy(data)!.at, at)

  await it.admin.stop()
  await it.site.stop()
  assert.match(await visit(), /The real words/)
  await assert.rejects(copy(), /isn’t answering/)
})

test('one operation at a time takes a token too, and does no more than it was let in for', async (t) => {
  const it = await install(t)
  const { token } = (await it.call('agents', { name: 'Looker', level: 'read' })).body
  const ask = async (name: string, input: object, given = token) => (await it.call(name, input, { authorization: `Bearer ${given}` }))
  assert.deepEqual((await ask('live_content', {})).body, { name: 'Wiblet docs', published: {} })
  assert.equal((await ask('save_draft', { page: 'home', revision: 0, changes: {} })).status, 403)
  assert.equal((await ask('agents', { name: 'Another', level: 'publish' })).status, 404, 'it can’t make itself another way in')
  assert.equal((await ask('list_pages', {}, 'nonsense')).status, 401)
  await it.site.stop()
  assert.match((await ask('live_content', {})).body.message, /isn’t answering/)
})

/** Runs a website's own wiblet command. */
const runner = (t: TestContext, folder: string) => (args: string[], env: object = {}, cwd = folder) => {
  const child = spawn(process.execPath, [join(folder, 'node_modules/wiblet/src/cli.js'), ...args], { cwd, env: { PATH: process.env.PATH, BROWSER: 'none', WIBLET_SITE_PORT: '0', ...env } })
  t.after(() => { child.kill() })
  let said = ''
  child.stdout.on('data', (text) => { said += text })
  child.stderr.on('data', (text) => { said += text })
  const ended = new Promise<number | null>((done) => child.once('close', done))
  return { said: () => said, ended, until: async (what: RegExp) => { while (!what.test(said)) { if (child.exitCode !== null) assert.fail(said); await new Promise((done) => setTimeout(done, 20)) } return what.exec(said)! } }
}

test('a clone gets its content the first time it runs', async (t) => {
  const it = await install(t)
  const folder = join(place(t), 'my-website')
  execFileSync(process.execPath, [cli, 'init', folder])
  addPackages(folder)
  const run = runner(t, folder)
  await publish(it, 'home', { heading: 'From the real one' })

  // It says which Wiblet it belongs to, for everyone.
  const { token } = (await it.call('agents', { name: 'CI', level: 'read' })).body
  const lost = run(['pull'])
  assert.equal(await lost.ended, 1)
  assert.match(lost.said(), /doesn’t say which Wiblet/)
  const first = run(['connect', it.admin.url], { WIBLET_TOKEN: token })
  assert.equal(await first.ended, 0, first.said())
  assert.match(first.said(), /Copied what’s live on Wiblet docs: 1 page or entry, 1 picture\./)
  const about = readFileSync(join(folder, 'package.json'), 'utf8')
  assert.equal(JSON.parse(about).wiblet.address, it.admin.url)
  assert.ok(!about.includes(token))

  const clone = join(place(t), 'clone')
  mkdirSync(clone)
  for (const name of readdirSync(folder)) if (name !== '.wiblet') cpSync(join(folder, name), join(clone, name), { recursive: true, verbatimSymlinks: true })
  const website = run(['dev'], {}, clone)
  const [url] = await website.until(/http:\/\/localhost:\d+/)
  assert.match(await (await fetch(url)).text(), /Your website is running/, 'it runs before anyone has answered')
  const [link] = await website.until(/http:\S+oauth\/authorize\S+/)
  await answer(it, link)
  await website.until(/Copied what’s live/)
  assert.match(await (await fetch(url)).text(), /From the real one/)
  await run(['dev'], {}, clone).until(/Content {2}from localhost:\d+, copied .*wiblet pull/)
})

test('leave to publish from the terminal is only for that once', async (t) => {
  const it = await install(t)
  const folder = place(t)
  mkdirSync(join(folder, 'src'))
  writeFileSync(join(folder, 'src/site.tsx'), '')
  writeFileSync(join(folder, 'posts.json'), JSON.stringify({ collection: 'posts', entries: [{ slug: 'one', content: { title: 'One', summary: 'S', body: 'B' } }] }))
  const child = spawn(process.execPath, [cli, 'import', 'posts.json', '--to', it.admin.url, '--publish'], { cwd: folder, env: { PATH: process.env.PATH, BROWSER: 'none' } })
  t.after(() => { child.kill() })
  let said = ''
  for (const from of [child.stdout, child.stderr]) from.on('data', (text) => { said += text })
  const ended = new Promise((done) => child.once('close', done))
  while (!/authorize\S+\n/.test(said)) await new Promise((done) => setTimeout(done, 20))
  const { asking } = await answer(it, /http:\S+oauth\/authorize\S+/.exec(said)![0], { answer: 'yes', name: 'My laptop', level: 'publish' })
  assert.equal(asking.level, 'publish')
  assert.equal(await ended, 0, said)
  assert.match(said, /add entries and publish them.*Published 1 entry\./s)
  assert.throws(() => statSync(join(folder, '.wiblet/connection.json')), /ENOENT/)
})

test('a picture goes in the library from the terminal, and the code uses it by name', async (t) => {
  const it = await install(t)
  const folder = join(place(t), 'my-website')
  execFileSync(process.execPath, [cli, 'init', folder])
  addPackages(folder)
  const run = runner(t, folder)
  const photo = join(folder, 'Harbour at night.jpg')
  writeFileSync(photo, await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#246' } }).jpeg().toBuffer())
  const token = async (level: string) => (await it.call('agents', { name: level, level })).body.token
  const [read, edit] = [{ WIBLET_TOKEN: await token('read') }, { WIBLET_TOKEN: await token('edit') }]
  assert.equal(await run(['connect', it.admin.url], read).ended, 0)

  const refused = run(['media', 'add', photo], read)
  assert.equal(await refused.ended, 1)
  assert.match(refused.said(), /didn’t let you do this/)
  const add = run(['media', 'add', photo, '--alt', 'The harbour, from Jo’s "boat"'], edit)
  assert.equal(await add.ended, 0, add.said())
  assert.match(add.said(), /media\.harbourAtNight/)
  const [one] = (await it.call('list_media')).body.media
  const file = join(folder, 'src/media.ts')
  assert.match(readFileSync(file, 'utf8'), /^ {2}harbourAtNight: \{ id: 'harbour-at-night-[0-9a-f]{12}-1200x600\.jpg', alt: 'The harbour, from Jo’s "boat"' \},$/m)
  const same = readFileSync(file, 'utf8')
  assert.equal(await run(['media', 'use', one.id], read).ended, 0)
  assert.equal(readFileSync(file, 'utf8'), same, 'it has a name already')
  const listed = run(['media'], read)
  await listed.ended
  assert.ok(listed.said().includes(one.id))
  const second = (await it.call('add_media', { name: 'harbour-at-night.png', data: (await sharp({ create: { width: 60, height: 40, channels: 3, background: '#111' } }).png().toBuffer()).toString('base64') })).body
  assert.equal(await run(['media', 'use', second.id, '--alt', "It's small"], read).ended, 0)
  assert.match(readFileSync(file, 'utf8'), /harbourAtNight2: .*alt: 'It\\'s small' \},\n\}\)\n$/)

  // By name in the code, and to start a field with. A name that isn't there is found by the check.
  const page = join(folder, 'src/pages/home.tsx')
  writeFileSync(page, `import { definePage, field } from 'wiblet'
import { media } from '../media.ts'

export default definePage({
  title: 'Home', path: '/',
  fields: { photo: field.media({ label: 'Photo' }) },
  start: { photo: media.harbourAtNight2 },
  component: ({ content }) => <><img {...media.harbourAtNight} id="code" /><img {...content.photo} id="field" /></>,
})
`)
  const check = () => execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8', stdio: 'pipe' })
  assert.equal(check(), '')
  const code = readFileSync(page, 'utf8')
  writeFileSync(page, code.replace('media.harbourAtNight}', 'media.harborAtNight}'))
  assert.throws(check, ({ stdout }: any) => /harborAtNight/.test(stdout))
  writeFileSync(page, code)

  const website = run(['dev'])
  const [url] = await website.until(/http:\/\/localhost:\d+/)
  const html = await (await fetch(url)).text()
  assert.match(html, new RegExp(`src="/media/${one.id}"`))
  assert.equal((await fetch(`${url}/media/${one.id}`)).status, 200, 'it’s here, with no admin around')

  // A clone doesn't have the file until it pulls.
  rmSync(join(folder, '.wiblet/media'), { recursive: true })
  await run(['dev']).until(/2 pictures that the code uses aren’t on this computer/)
  const pull = run(['pull'], read)
  await pull.ended
  assert.match(pull.said(), /2 pictures/)
  assert.equal((await fetch(`${url}/media/${one.id}`)).status, 200)

  // A live website gets it from the admin, without anyone publishing anything.
  execFileSync(process.execPath, [join(folder, 'node_modules/wiblet/src/cli.js'), 'build'], { cwd: folder })
  const live = await startAlone(t, [join(folder, 'dist/server.js')], { PORT: '0', WIBLET_SITE_KEY: 'a-key-that-is-long-enough', WIBLET_DATA: join(folder, 'live') })
  const ask = (path: string) => fetch(live.url + path).then(({ status }) => status)
  assert.equal(await ask(`/media/${one.id}`), 404)
  await it.admin.stop()
  const admin = it.admin = await it.openAdmin(live.url, undefined, 'a-key-that-is-long-enough')
  for (let tries = 0; await ask(`/media/${one.id}`) !== 200; tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 50)) }
  assert.equal(await ask(`/media/${one.id.replace('.jpg', '.480.jpg')}`), 200)
  const call = async (name: string, input: object) => (await fetch(`${admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json() as Promise<any>
  assert.deepEqual((await call('get_page', { page: 'home' })).draft.photo, { id: second.id, alt: "It's small" }, 'the same picture, not another copy of it')
  assert.match((await call('delete_media', { media: one.id })).message, /code uses “Harbour at night”/)
})

test('it only connects to an address that keeps it private', () => {
  assert.equal(addressFrom('admin.example.com/pages'), 'https://admin.example.com')
  assert.equal(addressFrom('http://localhost:4700/'), 'http://localhost:4700')
  assert.throws(() => addressFrom('http://admin.example.com'), /https/)
  assert.throws(() => addressFrom('ftp://admin.example.com'), /isn’t a web address/)
})
