// From a push to visitors: each commit goes to the draft website by itself, and goes live when someone says so.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { startHost } from 'wiblet/host'
import { listen } from 'wiblet/http'
import { openAdminDatabase } from '../apps/admin/src/database.ts'
import { overSsh, repositoryAddress, type Build } from '../apps/admin/src/deploys.ts'
import { openHistory, sayMerge } from '../apps/admin/src/history.ts'
import { openKeeping } from '../apps/admin/src/keeping.ts'
import { openStore } from '../apps/admin/src/store.ts'
import sharp from 'sharp'
import { browser } from './browser.ts'
import { freePort, install } from './install.ts'
import { repository } from './repository.ts'

const key = 'a-key-that-is-long-enough'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('a push goes to test, and live is its own step', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  // It has notes too, and a page that lists them.
  writeFileSync(join(repo.folder, 'src/notes.tsx'), `import { defineCollection, definePage, field, useEntries } from 'wiblet'
export const notes = defineCollection({ title: 'Notes', item: 'note', path: '/notes', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', start: { title: 'A note' }, component: ({ content }) => <h1>{content.title}</h1> })
export const list = definePage({ title: 'Notes', path: '/notes', fields: {}, start: {}, component: () => <ul>{useEntries(notes).map((one) => <li key={one.id}><a href={one.path}>{one.content.title}</a></li>)}</ul> })
`)
  const site = join(repo.folder, 'src/site.tsx')
  writeFileSync(site, `import { list, notes } from './notes.tsx'\n${readFileSync(site, 'utf8').replace('pages: { home }', 'collections: { notes },\n  pages: { home, list }')}`)
  const sticky = (code: string) => code.replace('{content.heading}', "{content.heading === 'Never ends' ? (() => { for (;;) { /* stuck */ } })() : content.heading}")
  for (const [name, content] of Object.entries({ '.env': 'SECRET=1', 'keys/server.pem': 'x', 'website.env': 'A=1', '.env.example': 'A=', 'secrets/stripe': 'x', 'docs/naïve “notes”.md': 'é'.repeat(40_000), 'long.txt': `${Array.from({ length: 2000 }, (_, at) => `line ${at}`).join('\n')}\n`, 'picture.bin': '\0\u0001' })) { mkdirSync(dirname(join(repo.folder, name)), { recursive: true }); writeFileSync(join(repo.folder, name), content) }
  symlinkSync('/etc/passwd', join(repo.folder, 'a-link'))
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const first = repo.commit('Say hello', (code) => sticky(code.replace('<h1>', '<h1 id="one">')))
  process.env.WIBLET_PREVIEW_TIMEOUT = '1500'
  t.after(() => { delete process.env.WIBLET_PREVIEW_TIMEOUT })
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  // What's in front of the website on a server of its own, which can stop waiting for it.
  let impatient = false
  const front = createServer((from, back) => {
    const { hostname, port } = new URL(live.url)
    const on = request({ hostname, port, path: from.url, method: from.method, headers: from.headers }, (answer) => { if (!back.headersSent) answer.pipe(back.writeHead(answer.statusCode!, answer.headers)) })
    from.pipe(on)
    if (impatient && from.url!.startsWith('/_wiblet/build/')) from.once('end', () => back.writeHead(504).end('<h1>Gateway timeout</h1>'))
  })
  const frontUrl = await listen(front, 0)
  t.after(() => { front.closeAllConnections(); front.close() })
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  const start = () => it.openAdmin(frontUrl, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  it.admin = await start()
  const me = browser(it)
  assert.equal((await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })).status, 200)
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }

  const before = await ask('deploys')
  assert.match(before.key, /^ssh-ed25519 \S+ wiblet$/)
  assert.deepEqual([before.repository, before.builds], [undefined, []])
  assert.match((await me.post('connect_repository', { address: join(repo.place, 'nothing') })).body.message, /isn’t a repository’s address/)
  assert.match((await me.post('connect_repository', { address: repo.folder, branch: 'other' })).body.message, /no branch called “other”/)
  assert.equal((await ask('connect_repository', { address: repo.folder })).repository.branch, 'main')
  await it.admin.deploys!.idle()

  let now = await ask('deploys')
  assert.deepEqual(now.builds.map(({ commit, message, author, state, log }: any) => ({ commit, message, author, state, log })), [{ commit: first, message: 'Say hello', author: 'Sam', state: 'ready', log: undefined }])
  const [{ id: one }] = now.builds
  assert.deepEqual([now.test.now, now.live.now], [one, undefined], 'nothing goes live by itself')
  const tester = browser(it)
  // The menu's own link asks for one when it's pressed, and only lets in someone who's signed in.
  const opened = async (from?: typeof me) => { const response = await (from?.go ?? fetch)(`${it.admin.url}/open-draft`, { redirect: 'manual' }); return [response.status, response.headers.get('location')] }
  assert.deepEqual([(await opened(me))[0], String((await opened(me))[1]).startsWith((await ask('list_pages')).website.draft), await opened()], [303, true, [200, null]])
  // Opening a page there goes by the admin and comes back to it. Whoever isn't signed in stops at the sign-in page.
  const asPage = { headers: { accept: 'text/html' } }
  const walk = async (who: typeof me, address: string) => { for (let steps = 0; ; steps++) { assert.ok(steps < 5, address); const response = await who.go(address, asPage); const to = response.headers.get('location'); if (!to) return { at: address, status: response.status, html: await response.text() }; address = new URL(to, address).href } }
  const onDraft = `http://localhost:${testPort}`
  const stopped = await walk(browser(it), `${onDraft}/notes?q=1`)
  assert.deepEqual([stopped.at, stopped.status], [`${it.admin.url}/open-draft?to=%2Fnotes%3Fq%3D1`, 200])
  const visitor = browser(it)
  assert.equal((await visitor.post('sign_in', { email: 'jo@example.com', password: 'correct horse battery' })).status, 200)
  const arrived = await walk(visitor, `${onDraft}/notes?q=1`)
  assert.deepEqual([arrived.at, arrived.status, /Draft website<style/.test(arrived.html)], [`${onDraft}/notes?q=1`, 200, true])
  // Signing out ends it there too, at once.
  assert.equal((await visitor.post('sign_out')).status, 200)
  assert.match((await walk(visitor, `${onDraft}/notes`)).at, /\/open-draft\?to=%2Fnotes$/)
  await tester.go((await ask('deploys')).test.link)
  const onTest = async (path = '/') => (await tester.go(`http://localhost:${testPort}${path}`)).text()
  assert.match(await onTest(), /id="one"/)
  assert.equal((await fetch(`http://localhost:${testPort}`)).status, 403)

  // Someone who may only look can read the code that it runs, as it is in git.
  for (const folder of ['a/../b', 'sites/./a']) assert.equal((await me.post('connect_repository', { address: repo.folder, folder })).status, 422, folder)
  const looker = (await me.post('agents', { name: 'Reader', level: 'read' })).body.token
  const read = async (name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${looker}` })
  const listed = (await read('list_source')).body
  assert.deepEqual([listed.website, listed.commit, listed.message, listed.sameOnBoth], ['draft', first, 'Say hello', undefined])
  const paths = listed.files.map(({ path }: any) => path)
  assert.ok(['src/site.tsx', 'src/pages/home.tsx', 'package.json', 'docs/naïve “notes”.md'].every((path) => paths.includes(path)), paths.join())
  assert.deepEqual([listed.leftOut, paths.filter((path: string) => /env$|link|node_modules|\.git\//.test(path))], [['.env', 'keys/server.pem', 'secrets/stripe', 'website.env'], []])
  assert.deepEqual((await read('list_source', { folder: './src/pages/' })).body.files.map(({ path }: any) => path), ['src/pages/home.tsx'])
  assert.equal((await read('list_source', { folder: '/' })).body.files.length, paths.length)
  assert.equal((await read('read_source', { path: '.env.example' })).body.content, 'A=')
  assert.match((await read('read_source', { path: 'src/pages/home.tsx' })).body.content, /id="one"/)
  assert.equal((await read('read_source', { path: 'docs/naïve “notes”.md' })).body.content, 'é'.repeat(40_000))
  const long = (await read('read_source', { path: 'long.txt', from_line: 1501 })).body
  assert.deepEqual([long.lines, long.content.split('\n')[0]], [{ from: 1501, to: 2001, of: 2001 }, 'line 1500'])
  for (const [path, status] of [['.env', 403], ['keys/server.pem', 403], ['a-link', 404], ['../deploy/key', 404], ['../../deploy/key', 404], ['nv', 404], ['/etc/passwd', 404], ['.git/config', 404], ['node_modules/wiblet/package.json', 404], ['--help', 404], ['src/../.env', 403], ['picture.bin', 422]] as const) assert.equal((await read('read_source', { path })).status, status, path)
  assert.equal((await read('read_source', { path: 'src/site.tsx', website: 'live' })).status, 404, 'nothing is live yet')

  // An agent that can only change drafts can't do it.
  const { token } = (await me.post('agents', { name: 'Drafter', level: 'edit' })).body
  const agent = (name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${token}` })
  const offered = Object.keys((await (await fetch(`${it.admin.url}/api`, { headers: { authorization: `Bearer ${token}` } })).json() as any).paths)
  assert.deepEqual(['deploys', 'build_now', 'put_live', 'connect_repository'].map((name) => offered.includes(`/api/${name}`)), [true, true, false, false])
  assert.equal((await agent('put_live', { build: one })).status, 403)
  assert.equal((await agent('connect_repository', { address: repo.folder })).status, 403)
  assert.equal((await agent('deploys')).body.key, undefined)

  assert.equal((await ask('put_live', { build: one })).live.now, one)
  assert.equal((await ask('publish_page', { page: 'home', revision: 0 })).state, 'live')
  assert.match(await (await fetch(live.url)).text(), /id="one"/)
  // What's published shows on the draft website too, pictures and all.
  const { draft, revision } = await ask('get_page', { page: 'home' })
  await ask('publish_page', { page: 'home', revision: (await ask('save_draft', { page: 'home', revision, changes: { ...draft, heading: 'Published words' } })).revision })
  for (let tries = 0; !/Published words/.test(await onTest()); tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 30)) }

  // The next commit only changes the draft website, with the live words in it.
  repo.commit('Say it louder', (code) => sticky(code.replace('<h1>', '<h1 id="two">')))
  await ask('build_now')
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.builds[0].message, now.test.now === now.builds[0].id, now.live.now], ['Say it louder', true, one])
  assert.match(await onTest(), /id="two"[^>]*>Published words/)
  assert.match(await (await fetch(live.url)).text(), /id="one"/)

  // It has what nobody has published yet as well, as if they had, and says so. Visitors get none of it.
  const until = async (path: string, what: RegExp) => { for (let tries = 0; ; tries++) { const html = await onTest(path); if (what.test(html)) return html; assert.ok(tries < 200, html); await new Promise((done) => setTimeout(done, 30)) } }
  assert.match(await onTest(), /Draft website<style/)
  const change = async (page: string, changes: object) => ask('save_draft', { page, revision: (await ask('get_page', { page })).revision, changes })
  const photo = (await sharp({ create: { width: 400, height: 200, channels: 3, background: '#246' } }).jpeg().toBuffer()).toString('base64')
  const { id: picture } = await ask('add_media', { name: 'harbour.jpg', data: photo })
  await change('home', { heading: 'Unpublished words', photo: { id: picture, alt: 'The harbour' } })
  assert.match(await until('/', /Unpublished words/), /this page has changes that aren’t live<style/)
  assert.equal((await tester.go(`http://localhost:${testPort}/media/${picture}`)).status, 200)
  assert.match((await ask('create_entry', { collection: 'notes', title: 'A new note' })).id, /^notes\/a-new-note$/)
  await until('/notes', /href="\/notes\/a-new-note"/)
  assert.match(await onTest('/notes/a-new-note'), /this page isn’t live yet<style/)
  for (const path of ['/', '/notes', '/notes/a-new-note']) assert.doesNotMatch(await (await fetch(live.url + path)).text(), /Unpublished words|A new note|wiblet-label/, path)
  // One that's drafted again keeps its place in the list, and what's published gives way only once the newer words are there.
  await ask('publish_page', { page: 'notes/a-new-note', revision: (await ask('get_page', { page: 'notes/a-new-note' })).revision })
  assert.match(await until('/notes/a-new-note', /Draft website<style/), /A new note/)
  await ask('create_entry', { collection: 'notes', title: 'Newer' })
  await change('notes/a-new-note', { title: 'Changed again' })
  assert.match(await until('/notes', /Changed again/), /Newer.*Changed again/s)
  await ask('delete_entry', { entry: 'notes/newer' })
  // A draft that the code never finishes takes nothing else with it for long.
  await change('home', { heading: 'Never ends' })
  await until('/notes/a-new-note', /Changed again/)
  await new Promise((done) => setTimeout(done, 1500))
  void tester.go(`http://localhost:${testPort}/`).catch(() => undefined)
  await change('home', { heading: 'Unpublished words' })
  const began = Date.now()
  await until('/notes/a-new-note', /Changed again/)
  assert.ok(Date.now() - began < 20_000)
  await new Promise((done) => setTimeout(done, 4000))
  await until('/', /Unpublished words/)
  // Whoever is removed can't look any more, and nobody else notices.
  const { link } = await ask('invite_person', { name: 'Kim' })
  const kim = browser(it)
  assert.equal((await kim.post('join', { token: link.split('#')[1], name: 'Kim', email: 'kim@example.com', password: 'correct horse battery' })).status, 200)
  assert.equal((await walk(kim, onDraft)).at, `${onDraft}/`)
  await ask('remove_person', { person: (await ask('list_people')).people.find(({ name }: any) => name === 'Kim').id })
  assert.match((await walk(kim, onDraft)).at, /\/open-draft/)
  assert.equal((await tester.go(onDraft)).status, 200)
  // An agent's link lets a browser in until the agent is removed.
  const shown = browser(it)
  await shown.go((await agent('deploys')).body.test.link)
  assert.equal((await shown.go(onDraft)).status, 200)
  await me.post('agents', { remove: (await me.post('agents', { name: 'Gone soon', level: 'read' })).body.agents.find(({ name }: any) => name === 'Drafter').id })
  assert.equal((await shown.go(onDraft)).status, 403)
  // They're still there with the next build and after the admin starts again, and gone once they're thrown away.
  await it.admin.stop()
  it.admin = await start()
  await until('/', /Unpublished words/)
  await ask('discard_draft', { page: 'home', revision: (await ask('get_page', { page: 'home' })).revision })
  await until('/', /Published words.*Draft website<style/s)
  await ask('take_down_page', { page: 'notes/a-new-note' })
  await ask('delete_entry', { entry: 'notes/a-new-note' })
  await until('/notes', /^(?!.*Changed again)/s)

  // The two websites run different code now, and either can be read.
  for (const [website, id] of [['draft', 'two'], ['live', 'one']]) { const { body } = await read('read_source', { path: 'src/pages/home.tsx', website }); assert.deepEqual([body.website, body.sameOnBoth, body.content.includes(`id="${id}"`)], [website, false, true]) }

  // What's live may be a commit that the server doesn't have any more, so it gets that one again.
  rmSync(join(repo.place, 'server/deploy/code'), { recursive: true })
  await ask('build_now')
  await it.admin.deploys!.idle()
  assert.match((await read('read_source', { path: 'src/pages/home.tsx', website: 'live' })).body.content, /id="one"/)

  // One that doesn't build says why, and changes nothing.
  repo.commit('Break it', () => 'export default nonsense(')
  await ask('build_now')
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.equal(now.builds[0].state, 'failed')
  assert.match(now.builds[0].log, /home\.tsx/)
  assert.match(await onTest(), /id="two"/)
  assert.match((await me.post('put_live', { build: now.builds[0].id })).body.message, /failed/)

  // One that builds, and then fails with what's published, runs on test with the pages it fails on. It can't go live.
  repo.commit('Miss a word', (code) => code.replace('{content.heading}', '{content.heading === "Published words" ? (content as any).no.thing : content.heading}'))
  await ask('build_now')
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.builds[0].state, now.builds[0].problems.map(({ path }: any) => path)], ['ready', ['/']])
  assert.match((await me.post('put_live', { build: now.builds[0].id })).body.message, /can’t draw a page/)
  assert.match(await (await fetch(live.url)).text(), /id="one"/)

  // Going on to a good one, and back again. The words stay as they are.
  const two = now.builds.find(({ message }: any) => message === 'Say it louder').id
  impatient = true
  assert.equal((await ask('put_live', { build: two })).live.now, two, 'the website carries on when what’s in front of it doesn’t wait')
  impatient = false
  assert.match(await (await fetch(live.url)).text(), /id="two"[^>]*>Published words/)
  assert.equal((await ask('put_live', { build: one })).live.now, one)
  assert.match(await (await fetch(live.url)).text(), /id="one"[^>]*>Published words/)

  // The admin draws drafts with the code in Wiblet, so a page that it breaks can't be seen there until it's mended.
  assert.match((await me.post('preview_page', { page: 'home' })).body.message, /reading 'thing'/)
  repo.commit('Mend it', (code) => sticky(code.replace('<h1>', '<h1 id="two">')))
  await ask('build_now')
  await it.admin.deploys!.idle()

  // A draft that the live code never finishes can't be published, and the live website never hears of it.
  let page = await ask('get_page', { page: 'home' })
  assert.match((await ask('preview_page', { page: 'home' })).html, /id="two"[^>]*>Published words/)
  page = await ask('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Never ends' } })
  assert.match((await me.post('preview_page', { page: 'home' })).body.message, /didn’t finish drawing/)
  const refused = me.post('publish_page', { page: 'home', revision: page.revision })
  assert.match(await (await fetch(live.url)).text(), /id="one"[^>]*>Published words/)
  assert.deepEqual([(await refused).status, /never finishes drawing/.test((await refused).body.message)], [422, true])
  assert.equal((await ask('get_page', { page: 'home' })).state, 'changed')
  page = await ask('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Published words' } })

  // Everything is still there after the admin starts again, and visitors never noticed.
  await it.admin.stop()
  assert.equal((await fetch(live.url)).status, 200)
  // A backup leaves out what the draft website runs, because Wiblet still has the build.
  rmSync(join(repo.place, 'server/test/builds'), { recursive: true })
  it.admin = await start()
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.builds.length, now.live.now, now.builds[0].state], [6, one, 'ready'], 'the newest commit isn’t built twice')
  assert.equal(now.test.now, now.builds[0].id)

  await ask('disconnect_repository')
  assert.equal((await ask('deploys')).repository, undefined)
  await assert.rejects(fetch(`http://localhost:${testPort}`))
  assert.equal((await fetch(live.url)).status, 200)
  assert.ok(!existsSync(join(repo.place, 'server/deploy/code')))
  assert.match((await ask('preview_page', { page: 'home' })).html, /id="one"/, 'drafts are still drawn with what’s live')
})

test('a repository’s address never has a secret in it', () => {
  assert.equal(repositoryAddress(' https://github.com/you/website/ ', false), 'https://github.com/you/website')
  assert.equal(repositoryAddress('git@github.com:you/website.git', false), 'git@github.com:you/website.git')
  assert.equal(overSsh('https://github.com/you/website'), 'git@github.com:you/website.git')
  assert.throws(() => repositoryAddress('https://token@github.com/you/website', false), /Leave the password/)
  assert.throws(() => repositoryAddress('https://you:token@github.com/you/website', false), /Leave the password/)
  for (const one of ['ext::sh -c id', '--upload-pack=id', 'file:///etc', '/etc', 'http://github.com/you/website', '']) assert.throws(() => repositoryAddress(one, false), /isn’t a repository/)
})

test('connecting a repository fills the admin by itself, before anything is live', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  writeFileSync(join(repo.folder, 'src/notes.tsx'), `import { defineCollection, definePage, field } from 'wiblet'
export const notes = defineCollection({ title: 'Notes', item: 'note', path: '/notes', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', start: { title: 'A note' }, component: ({ content }) => <h1>{content.title}</h1> })
export const team = definePage({ title: 'Team', path: '/team', fields: { names: field.text({ label: 'Names' }) }, start: { names: 'Just us' }, component: ({ content }) => <h1>{content.names}</h1> })
`)
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  const full = `import { notes, team } from './notes.tsx'\n${plain.replace('pages: { home }', 'collections: { notes },\n  pages: { home, team }')}`
  mkdirSync(join(repo.folder, 'public'), { recursive: true })
  writeFileSync(join(repo.folder, 'public/boat.png'), await sharp({ create: { width: 40, height: 20, channels: 3, background: '#246' } }).png().toBuffer())
  // One as it may be in anyone's code, and one where keys are kept.
  const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>alert(1)</script></svg>'
  writeFileSync(join(repo.folder, 'src/mark (1).svg'), MARK)
  mkdirSync(join(repo.folder, 'src/secrets'))
  writeFileSync(join(repo.folder, 'src/secrets/key.png'), 'a key')
  const withBoat = (code: string) => code.replace(/start: \{/, "start: { photo: { src: '/boat.png', alt: 'A boat' },")
  const push = async (message: string, code: string, home?: (code: string) => string) => { writeFileSync(site, code); repo.commit(message, home); await ask('build_now'); await it.admin.deploys!.idle() }
  writeFileSync(site, full)
  repo.commit('Begin', withBoat)

  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const nothing = await ask('list_pages')
  assert.deepEqual([nothing.pages, nothing.website.on, nothing.website.notLive], [[], true, true])

  // Wiblet isn't let in yet, so it says what for, and carries on by itself once it is.
  const locked = join(repo.place, 'locked')
  mkdirSync(locked)
  const waits = await ask('connect_repository', { address: locked })
  assert.deepEqual([waits.repository, waits.asked.address, /^ssh-ed25519 /.test(waits.key)], [undefined, locked, true])
  repo.git('clone', '-q', repo.folder, locked)
  for (let tries = 0; !(await ask('deploys')).repository; tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 100)) }
  assert.equal((await ask('deploys')).asked, undefined)
  await ask('disconnect_repository')

  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  const { pages, collections, website } = await ask('list_pages')
  assert.deepEqual([pages.map(({ id, state, needsCode }: any) => [id, state, needsCode]), collections.map(({ id }: any) => id), website.notLive], [[['home', 'not_published', 'all'], ['team', 'not_published', 'all']], ['notes'], true])
  // The pictures in its code are in the library too, as files that only change there.
  const { inCode } = await ask('list_media')
  assert.deepEqual(inCode, [{ file: 'public/boat.png', bytes: readFileSync(join(repo.folder, 'public/boat.png')).length, address: '/in-code/public/boat.png' }, { file: 'src/mark (1).svg', bytes: MARK.length, address: '/in-code/src/mark%20(1).svg' }])
  const [boat, drawn] = inCode as [any, any]
  const show = (path: string, signedIn = true) => (signedIn ? me.go(it.admin.url + path) : fetch(it.admin.url + path))
  assert.deepEqual(Buffer.from(await (await show(boat.address)).arrayBuffer()), readFileSync(join(repo.folder, 'public/boat.png')))
  const mark = await show(drawn.address)
  assert.deepEqual([mark.headers.get('content-type'), mark.headers.get('content-security-policy'), await mark.text()], ['image/svg+xml', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", MARK])
  for (const path of ['/in-code/src/site.tsx', '/in-code/public/..%2Fsecrets%2Fkey.png', '/in-code/public/nothing.png', '/in-code/src/secrets/key.png', '/in-code/README.md']) assert.equal((await show(path)).status, 404, path)
  assert.equal((await show(boat.address, false)).status, 404)
  // It starts with what the code says, pictures too, and shows on the draft website as it's changed.
  const home = await ask('get_page', { page: 'home' })
  assert.match(home.draft.photo.id, /^boat-[0-9a-f]{12}-40x20\.png$/)
  assert.match((await ask('preview_page', { page: 'home' })).html, /<h1/)
  await ask('save_draft', { page: 'team', revision: 0, changes: { names: 'Jo and Sam' } })
  const tester = browser(it)
  await tester.go((await ask('deploys')).test.link)
  const until = async (path: string, what: RegExp) => { for (let tries = 0; ; tries++) { const html = await (await tester.go(`http://localhost:${testPort}${path}`)).text(); if (what.test(html)) return; assert.ok(tries < 200, html); await new Promise((done) => setTimeout(done, 30)) } }
  await until('/team', /Jo and Sam/)
  const publish = async (page: string) => me.post('publish_page', { page, revision: (await ask('get_page', { page })).revision })
  assert.match((await publish('team')).body.message, /Publish it together with that code/)

  const [{ id: first }] = (await ask('deploys')).builds
  await ask('put_live', { build: first })
  assert.equal((await publish('team')).body.state, 'live')
  assert.equal((await publish('home')).body.state, 'live')
  assert.match(await (await fetch(`${live.url}/team`)).text(), /Jo and Sam/)

  // Newer code with one more field and a new page, without the old one. People can write for it before it's live, and go on publishing what live can show.
  const more = (code: string) => withBoat(code).replace('fields: {', "fields: { extra: field.text({ label: 'Extra' }),").replace("start: { photo", "start: { extra: 'More', photo").replace('<h1>', '<p id="extra">{content.extra}</p><h1>')
  await push('Add more', full.replace('home, team', 'home').replace("import { notes, team }", 'import { notes }').replace('collections: { notes }', "collections: { notes: { ...notes, title: 'Our notes' } }"), more)
  const next = await ask('list_pages')
  assert.deepEqual([next.pages.map(({ id, state }: any) => [id, state]), next.leaving], [[['home', 'live']], [{ id: 'team', title: 'Team', path: '/team' }]])
  assert.match(await (await fetch(`${live.url}/team`)).text(), /Jo and Sam/, 'visitors still see it')
  let page = await ask('get_page', { page: 'home' })
  page = await ask('save_draft', { page: 'home', revision: page.revision, changes: { extra: 'Only new code has this' } })
  assert.deepEqual([page.state, page.needsCode], ['changed', 'all'])
  assert.match((await publish('home')).body.message, /needs code that isn’t live yet/)
  await ask('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Both have this' } })
  page = (await publish('home')).body
  assert.deepEqual([page.state, page.needsCode], ['changed', 'all'], 'the rest still waits')
  assert.match(await (await fetch(live.url)).text(), /Both have this/)
  assert.match((await ask('preview_page', { page: 'home' })).html, /Only new code has this/)

  // Back to code without the field, an edit there, and on again: nothing that anyone wrote is lost.
  await push('Take it out', full, withBoat)
  page = await ask('get_page', { page: 'home' })
  assert.deepEqual([page.state, Object.keys(page.fields).includes('extra')], ['live', false])
  await ask('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Changed in between' } })
  assert.equal((await ask('get_page', { page: 'team' })).draft.names, 'Jo and Sam')
  await push('Put it back', full, more)
  assert.deepEqual((({ extra, heading }) => [extra, heading])((await ask('get_page', { page: 'home' })).draft), ['Only new code has this', 'Changed in between'])
  await until('/', /Only new code has this.*Changed in between/s)
})

test('one publish puts code and pages live together, and one undo takes all of it back', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  writeFileSync(join(repo.folder, 'src/notes.tsx'), `import { defineCollection, definePage, defineSection, field, Sections, useEntries } from 'wiblet'
const words = defineSection({ title: 'Words', fields: { text: field.text({ label: 'Text' }) }, component: ({ content }) => <p>{content.text}</p> })
export const notes = defineCollection({ title: 'Notes', item: 'note', path: '/notes', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', start: { title: 'A note' }, component: ({ content }) => <h1>{content.title}</h1> })
export const team = definePage({ title: 'Team', path: '/team', fields: { names: field.text({ label: 'Names' }), best: field.entry({ label: 'Best note', from: notes, optional: true }), rows: field.list({ label: 'Rows', item: 'row', optional: true, fields: { name: field.text({ label: 'Name' }) } }), parts: field.sections({ label: 'Parts', optional: true, of: { words } }) }, start: { names: 'Just us', rows: [{ name: 'One' }, { name: 'Two' }], parts: [] }, component: ({ content }) => <><h1>{content.names}</h1><Sections of={content.parts} /></> })
`)
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  const full = `import { notes, team } from './notes.tsx'\n${plain.replace('pages: { home }', 'collections: { notes },\n  pages: { home, team }')}`
  writeFileSync(site, full)
  repo.commit('Begin')
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const push = async (message: string, code: string, home?: (code: string) => string) => { writeFileSync(site, code); const commit = repo.commit(message, home); await ask('build_now'); await it.admin.deploys!.idle(); return commit }
  const change = async (page: string, changes: object) => ask('save_draft', { page, revision: (await ask('get_page', { page })).revision, changes })
  const seen = async (path: string) => { const response = await fetch(live.url + path); return response.ok ? await response.text() : response.status }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  assert.equal((await ask('deploys')).builds[0].log, undefined)

  // The first time, everything goes, and an entry goes before the page that shows it.
  await ask('create_entry', { collection: 'notes', title: 'Hello' })
  await ask('create_entry', { collection: 'notes', title: 'Bad' })
  await change('notes/bad', { title: '' })
  await change('team', { best: 'notes/hello' })
  let now = await ask('waiting_changes')
  assert.deepEqual([now.code.first, now.code.message, now.code.adds, now.last], [true, 'Begin', [], undefined])
  assert.deepEqual(now.changes.map(({ id, kind, needsCode, needs, problems }: any) => [id, kind, needsCode, needs.map(({ id }: any) => id), problems.length]), [['home', 'new', 'all', [], 0], ['team', 'new', 'all', ['notes/hello'], 0], ['notes/bad', 'new', 'all', [], 1], ['notes/hello', 'new', 'all', [], 0]])
  assert.equal((await ask('list_pages')).waiting, 5)
  const everything = ({ code, changes }: any) => ({ ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  const reader = (await me.post('agents', { name: 'Drafter', level: 'edit' })).body.token
  assert.equal((await it.call('publish_changes', everything(now), { authorization: `Bearer ${reader}` })).status, 403)
  now = await ask('publish_changes', everything(now))
  assert.deepEqual([now.code, now.publishing, now.last.pages.map(({ id }: any) => id), now.last.left.map(({ id }: any) => id), now.last.canUndo], [undefined, undefined, ['home', 'notes/hello', 'team'], ['notes/bad'], true])
  assert.match(await seen('/team') as string, /Just us/)
  assert.deepEqual(now.changes.map(({ id }: any) => id), ['notes/bad'])
  await ask('delete_entry', { entry: 'notes/bad' })

  // Newer code with a page more, without another one and without a section's kind, beside changes to the words.
  await change('team', { names: 'Jo', rows: [{ name: 'One' }, { name: 'Three' }], parts: [{ section: 'words', text: 'Some words' }] })
  now = await ask('waiting_changes')
  assert.deepEqual([now.code, now.changes[0].fields], [undefined, [
    { field: 'names', label: 'Names', live: 'Just us', draft: 'Jo' }, { field: 'rows.1.name', label: 'Rows 2, Name', live: 'Two', draft: 'Three' }, { field: 'parts', label: 'Parts', live: '', draft: '1 section' },
  ]])
  await ask('publish_changes', everything(now))
  const [{ id: first }] = (await ask('deploys')).builds
  const about = "import { definePage, field } from 'wiblet'\nconst about = definePage({ title: 'About', path: '/about', fields: { words: field.text({ label: 'Words' }) }, start: { words: 'All about it' }, component: ({ content }) => <h1>{content.words}</h1> })\n"
  await push('Tidy up', about + plain.replace("import { definePage", '//').replace('pages: { home }', 'pages: { home, about }'))
  mkdirSync(join(repo.folder, 'public'), { recursive: true })
  writeFileSync(join(repo.folder, 'public/dot.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  writeFileSync(join(repo.folder, 'public/extra.js'), 'alert(1)')
  writeFileSync(join(repo.folder, 'src/newer.css'), "h1 { background: url('/dot.svg') }")
  const newest = await push('Say more', about + plain.replace('pages: { home }', 'pages: { home, about }'), (code) => `import '../newer.css'\n${code}`.replace('<h1>', '<h1 id="newer">').replace('fields: {', "fields: { extra: field.text({ label: 'Extra', optional: true }),").replace(/start: \{/, "start: { extra: '',"))
  await change('home', { heading: 'Newer words' })
  now = await ask('waiting_changes')
  assert.deepEqual([now.code.commit, now.code.commits.map(({ message }: any) => message), now.code.adds.map(({ id }: any) => id), now.code.takesAway.map(({ id }: any) => id), now.code.goesBack], [newest, ['Say more', 'Tidy up'], ['about'], ['team', 'notes'], undefined])
  assert.deepEqual(now.changes.map(({ id, needsCode }: any) => [id, needsCode]), [['home', undefined], ['about', 'all']])
  // The page before and after: each with its own words, its own fields and its own code.
  const [before, after] = [(await ask('preview_page', { page: 'home', live: true })).html, (await ask('preview_page', { page: 'home' })).html]
  assert.deepEqual([before, after].map((html) => [html.includes('Newer words'), html.includes('id="newer"')]), [[false, false], [true, true]])
  assert.equal((await me.post('preview_page', { page: 'about', live: true })).status, 422)
  // The live website doesn't have the new styles, so the admin does, for whoever is signed in. Nothing that runs comes from there.
  const sheets = [...new Set<string>(after.match(/\/draft-files\/[\w-]+\/assets\/[\w.-]+\.css/g))]
  assert.ok(sheets.length && !before.includes('/draft-files/'))
  const css = await Promise.all(sheets.map((one) => me.go(it.admin.url + one)))
  const dot = /\/draft-files\/[\w-]+\/dot\.svg/.exec((await Promise.all(css.map((one) => one.text()))).join())![0]
  const picture = await me.go(it.admin.url + dot)
  assert.deepEqual([css[0]!.headers.get('content-type'), picture.status, /sandbox/.test(picture.headers.get('content-security-policy')!)], ['text/css; charset=utf-8', 200, true])
  assert.equal((await fetch(it.admin.url + sheets[0])).status, 404)
  for (const one of ['/extra.js', '/../server.js', '/..%2fserver.js', '/%2e%2e/package.json']) assert.equal((await me.go(`${it.admin.url}/draft-files/${sheets[0]!.split('/')[2]}${one}`)).status, 404, one)
  // A page of its own can go without the code, and one that needs the code can't.
  now = await ask('publish_changes', { pages: [everything(now).pages[1]] })
  assert.match(now.last.left[0].message, /needs code|code that’s live/)
  assert.equal(now.last.canUndo, false)
  // Whoever looked before someone else changed it is told.
  const old = everything(now)
  await change('home', { heading: 'Newest words' })
  // The team's page and a note go off with this code, and that takes saying it.
  assert.deepEqual(now.code.takesOff, [{ id: 'team', title: 'Team', path: '/team' }, { id: 'notes/hello', title: 'Hello', path: '/notes/hello' }])
  assert.equal((await me.post('publish_changes', old)).status, 422)
  now = await ask('publish_changes', { ...old, takes_off: 2 })
  assert.deepEqual([now.last.code.message, now.last.pages.map(({ id }: any) => id), /Someone changed the draft/.test(now.last.left[0].message)], ['Say more', ['about'], true])
  assert.deepEqual([/All about it/.test(await seen('/about') as string), /id="newer"/.test(await seen('/') as string), await seen('/team')], [true, true, 404])

  // What went live before: this one, and the ones before it.
  const { publishes } = await ask('list_publishes')
  assert.deepEqual([publishes[0].id, publishes[0].code.commit, publishes[0].pages, publishes[0].canUndo, publishes[1].canUndo], [now.last.id, newest, [{ id: 'about', title: 'About', first: true }], true, undefined])
  assert.ok(publishes.some((one: any) => one.code?.commit !== newest && one.pages.some(({ id }: any) => id === 'home')))
  assert.equal((await ask('list_changes')).changes.filter((one: any) => one.did === 'published' && one.what === 'commit' && one.title === 'Say more' && one.id === newest).length, 1)

  // All of it back, and none of the words are gone.
  now = await ask('undo_publish', { publish: now.last.id })
  assert.deepEqual([(await ask('deploys')).live.now, await seen('/about'), /Jo<\/h1><p>Some words/.test(await seen('/team') as string)], [first, 404, true])
  assert.deepEqual([now.last.undone.by, now.last.canUndo, now.code.message, now.changes.map(({ id, kind }: any) => [id, kind])], ['Jo', false, 'Say more', [['home', 'changed'], ['about', 'new']]])
  assert.match((await me.post('undo_publish', { publish: now.last.id })).body.message, /undone already/)

  // Code that has the page, and not the section that's on it.
  await push('Fewer kinds', full.replace("from './notes.tsx'", "from './fewer.tsx'"))
  writeFileSync(join(repo.folder, 'src/fewer.tsx'), readFileSync(join(repo.folder, 'src/notes.tsx'), 'utf8').replace('of: { words }', "of: { other: defineSection({ title: 'Other', fields: {}, component: () => null }) }"))
  await push('Fewer kinds', full.replace("from './notes.tsx'", "from './fewer.tsx'"))
  now = await ask('waiting_changes')
  assert.deepEqual([now.code.takesAway, now.code.hides.map(({ id, fields }: any) => [id, fields])], [[], [['team', ['Parts']]]])
  // And words go back to what they were, when only words were published.
  now = await ask('waiting_changes')
  await ask('publish_changes', { pages: [everything(now).pages[0]] })
  assert.match(await seen('/') as string, /Newest words/)
  await ask('undo_publish', { publish: (await ask('waiting_changes')).last.id })
  assert.doesNotMatch(await seen('/') as string, /Newest words/)
  assert.equal((await ask('get_page', { page: 'home' })).draft.heading, 'Newest words')

  // Other code changes what search engines find, so the live website is read again, and once more after going back.
  const checked = async (was: string) => { for (const stop = Date.now() + 40_000; Date.now() < stop; await wait(300)) { const { checkedAt } = await ask('seo_report'); if (checkedAt > was) return checkedAt } }
  const once = (await ask('check_site')).checkedAt
  now = await ask('waiting_changes')
  now = await ask('publish_changes', { build: now.code.build, pages: [] })
  assert.deepEqual([now.last.code.message, now.last.pages], ['Fewer kinds', []])
  const twice = await checked(once)
  assert.ok(twice, 'it’s checked after only code went live')
  await ask('undo_publish', { publish: now.last.id })
  assert.ok(await checked(twice), 'and after that was undone')
})

test('the admin and the draft website have the commit that someone brought in, and a push changes neither', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  // The website is a folder of a bigger repository.
  const top = join(repo.place, 'work')
  mkdirSync(join(top, 'other'), { recursive: true })
  execFileSync('cp', ['-r', repo.folder, join(top, 'site')])
  rmSync(join(top, 'site/.git'), { recursive: true, force: true })
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: top, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  writeFileSync(join(top, '.gitignore'), 'node_modules\ndist\n')
  const home = join(top, 'site/src/pages/home.tsx')
  const code = readFileSync(home, 'utf8')
  const commit = (message: string, id?: string, more = (code: string) => code) => { if (id) writeFileSync(home, more(code.replace('<h1>', `<h1 id="${id}">`))); else writeFileSync(join(top, 'other', `${message}.txt`), message); git('add', '-A'); git('commit', '-q', '-m', message); return git('rev-parse', 'HEAD') }
  const one = commit('One', 'one')
  commit('Elsewhere')
  const two = commit('Two', 'two', (code) => code.replace('fields: {', "fields: { extra: field.text({ label: 'Extra' }),").replace('start: {', "source: 'site/src/pages/home.tsx', start: { extra: 'More',"))
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  const start = () => it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  it.admin = await start()
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const settled = async () => { await it.admin.deploys!.idle(); return ask('deploys') }
  const pushed = async () => { await it.admin.deploys!.look(); return settled() }
  const all = ({ code, changes }: any) => ({ ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  const where = ({ commits }: any) => commits.map((one: any) => [one.message, one.inWiblet ? 'here' : '', one.live ? 'live' : '', one.isNew ? 'new' : '', one.outside ? 'outside' : ''].filter(Boolean).join(' '))
  await ask('connect_repository', { address: top, folder: 'site' })
  let now = await settled()
  // The first one comes in by itself.
  assert.deepEqual([where(now), now.builds[0].commit, now.newCommits, now.broughtIn], [['Two here', 'Elsewhere outside', 'One'], two, 0, undefined])
  await ask('publish_changes', all(await ask('waiting_changes')))
  const page = await ask('get_page', { page: 'home' })
  await ask('save_draft', { page: 'home', revision: page.revision, changes: { extra: 'Written for two' } })

  // A push is only listed. What people work with, the preview and the draft website stay as they were.
  const drawn = async () => /id="(\w+)"/.exec((await ask('preview_page', { page: 'home' })).html)![1]
  assert.equal(await drawn(), 'two')
  const three = commit('Three', 'three')
  now = await pushed()
  assert.deepEqual([where(now), now.newCommits, now.builds.length, await drawn()], [['Three new', 'Two here live', 'Elsewhere outside', 'One'], 1, 1, 'two'])
  assert.equal((await ask('list_pages')).newCommits, 1)
  const waits = await ask('waiting_changes')
  assert.deepEqual([waits.code, waits.changes.length], [undefined, 1], 'nobody brought it in, so it isn’t waiting to be published')

  // What one commit changed, by its files, and the pages among them.
  const about = await ask('get_commit', { commit: three.slice(0, 8) })
  assert.deepEqual([about.message, about.files, about.howMany, about.pages.map(({ id }: any) => id), about.would], ['Three', [{ path: 'site/src/pages/home.tsx', did: 'changed' }], 1, ['home'], undefined])
  const begun = await ask('get_commit', { commit: one })
  assert.deepEqual([begun.files.every(({ path }: any) => path.startsWith('site/')), begun.outside > 0], [true, true], 'what else is in the repository is only counted')
  assert.equal((await me.post('get_commit', { commit: 'f'.repeat(40) })).status, 404)

  // An older one, which was never built, so nobody can say yet what it would change.
  assert.equal((await ask('bring_in_commit', { commit: one.slice(0, 8), check: true })).would, undefined)
  await ask('bring_in_commit', { commit: one.slice(0, 8) })
  now = await settled()
  assert.deepEqual([where(now), now.newCommits, now.broughtIn.by, now.broughtIn.commit], [['Three new', 'Two live new', 'Elsewhere new outside', 'One here'], 3, 'Jo', one])
  assert.equal((await ask('get_page', { page: 'home' })).draft.extra, undefined, 'the admin goes along')
  assert.equal(await drawn(), 'one')
  // It says what visitors would lose. What it hides is only what they have.
  const back = await ask('waiting_changes')
  assert.deepEqual([back.code.goesBack.map(({ message }: any) => message), back.code.commits, back.code.hides.map(({ fields }: any) => fields)], [['Two', 'Elsewhere'], [], [['Extra']]])
  // One that was built already says what would change.
  const { would } = await ask('bring_in_commit', { commit: two, check: true })
  assert.deepEqual(would, { adds: [], takesAway: [], hides: [], gains: [{ id: 'home', title: 'Home', path: '/', fields: ['Extra'] }], plugins: { adds: [], takesAway: [] }, says: [], takesOff: [] })
  assert.equal((await ask('deploys')).broughtIn.commit, one, 'looking changes nothing')

  // A restart changes nothing either.
  await it.admin.stop()
  it.admin = await start()
  assert.deepEqual(where(await pushed()), ['Three new', 'Two live new', 'Elsewhere new outside', 'One here'])

  // Back to one that was built before, which needs no new build, with its words still there.
  await ask('bring_in_commit', { commit: two })
  now = await settled()
  assert.deepEqual([where(now), now.builds.length], [['Three new', 'Two here live', 'Elsewhere outside', 'One'], 2])
  assert.equal((await ask('get_page', { page: 'home' })).draft.extra, 'Written for two')
  assert.deepEqual((await ask('bring_in_commit', { commit: one, check: true })).would.hides.map(({ fields }: any) => fields), [['Extra']])

  // One that doesn't build changes nothing, and neither does one that isn't the branch's.
  const broken = commit('Broken', 'x', () => 'export default nonsense(')
  await pushed()
  await ask('bring_in_commit', { commit: broken })
  now = await settled()
  assert.deepEqual([where(now), now.commits[0].state, now.broughtIn.commit, await drawn()], [['Broken new', 'Three new', 'Two here live', 'Elsewhere outside', 'One'], 'failed', two, 'two'])
  // It isn't tried again by itself.
  assert.equal((await pushed()).builds.length, now.builds.length)
  git('checkout', '-q', '-b', 'side', three)
  const side = commit('Side', 'side')
  git('checkout', '-q', 'main')
  assert.equal((await me.post('bring_in_commit', { commit: side })).status, 404)

  // An agent that can't publish may bring one in too.
  commit('Four', 'four')
  await pushed()
  const { token } = (await me.post('agents', { name: 'Drafter', level: 'edit' })).body
  assert.equal((await it.call('bring_in_commit', { commit: 'newest' }, { authorization: `Bearer ${token}` })).status, 200)
  now = await settled()
  assert.deepEqual([where(now)[0], now.newCommits, now.broughtIn.by], ['Four here', 0, 'Drafter for Jo'])
  // A merge is one step, with the title of its pull request.
  git('checkout', '-q', 'side')
  git('merge', '-q', '-s', 'ours', '-m', 'x', 'main')
  commit('In between', 'five')
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', 'side', '-m', 'Merge pull request #5 from you/side\n\nAdd five')
  now = await pushed()
  assert.deepEqual(where(now).slice(0, 2), ['Add five (#5) new', 'Four here'])
  // Building the newest again brings it in as well.
  await ask('build_now')
  now = await settled()
  assert.deepEqual([where(now)[0], now.broughtIn.by, await drawn()], ['Add five (#5) here', 'Jo', 'five'])
  // Each time someone brought one in is there under their name.
  const brought = (await ask('list_changes', { by: 'Jo' })).changes.filter(({ did }: any) => did === 'brought_in')
  assert.deepEqual([brought[0].title, brought[0].id, brought[0].what, brought.length > 1], ['Add five (#5)', now.broughtIn.commit, 'commit', true])
})

test('when draft and live run different code, visitors only get what someone could see and publish', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const parts = join(repo.folder, 'src/parts.tsx')
  writeFileSync(parts, `import { definePage, defineSection, field, Sections } from 'wiblet'
const words = defineSection({ title: 'Words', fields: { text: field.text({ label: 'Text' }) }, component: ({ content }) => <p>{content.text}</p> })
const banner = defineSection({ title: 'Banner', fields: { text: field.text({ label: 'Text' }) }, component: ({ content }) => <b>{content.text}</b> })
export const team = definePage({ title: 'Team', path: '/team', fields: { names: field.text({ label: 'Names' }), note: field.text({ label: 'Note' }), photo: field.media({ label: 'Photo', optional: true }), parts: field.sections({ label: 'Parts', of: { words, banner } }) }, start: { names: 'Us', note: 'A note', parts: [{ section: 'words', text: 'W' }, { section: 'banner', text: 'B' }] }, component: ({ content }) => <><h1>{content.names}</h1><i>{content.note}</i><Sections of={content.parts} /></> })
`)
  const all = readFileSync(parts, 'utf8')
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  const full = `import { team } from './parts.tsx'\n${plain.replace('pages: { home }', 'pages: { home, team }')}`
  writeFileSync(site, full)
  repo.commit('Begin')
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  const start = () => it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  it.admin = await start()
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const settled = async () => { await it.admin.deploys!.look(); await it.admin.deploys!.idle() }
  const push = async (message: string, code: string, its = full, home?: (code: string) => string) => { writeFileSync(parts, code); writeFileSync(site, its); repo.commit(message, home); await ask('build_now'); await settled(); assert.equal((await ask('deploys')).commits[0].inWiblet, true) }
  const change = async (changes: object, page = 'team') => ask('save_draft', { page, revision: (await ask('get_page', { page })).revision, changes })
  const publish = async (page = 'team') => ask('publish_page', { page, revision: (await ask('get_page', { page })).revision })
  const all1 = ({ code, changes }: any) => ({ ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  const seen = async () => /<h1>.*<\/b>|<h1>.*?<\/p>/.exec(await (await fetch(`${live.url}/team`)).text())?.[0]

  // The admin stops while the very first build is on its way. It starts again by itself.
  await ask('connect_repository', { address: repo.folder })
  for (let tries = 0; !(await ask('deploys')).builds.length; tries++) { assert.ok(tries < 200); await new Promise((done) => setTimeout(done, 20)) }
  await it.admin.stop()
  // Stopping in the middle of git’s own first step leaves half a folder.
  for (const half of ['code/.git', 'history']) {
    const folder = join(repo.place, 'server/deploy', half)
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(join(folder, 'refs/heads'), { recursive: true })
    for (const name of ['HEAD', 'config.lock', 'refs/heads/now.lock']) writeFileSync(join(folder, name), name === 'HEAD' ? 'ref: refs/heads/main\n' : '')
  }
  it.admin = await start()
  await settled()
  const restarted = await ask('deploys')
  assert.equal(restarted.commits[0].inWiblet, true, JSON.stringify({ ...restarted, commits: restarted.commits.length }))

  // It may also stop after the draft website has the build, and before the build says that it's done.
  await it.admin.stop()
  const keeping = await openKeeping({ database: openAdminDatabase(await it.placeOf('admin')), lost: () => {} })
  const store = await openStore(keeping)
  store.keep('builds', store.kept<Build[]>('builds')!.map((one) => ({ ...one, state: 'building', doing: 'draft' })))
  await keeping.stop()
  it.admin = await start()
  await settled()
  const again = await ask('deploys')
  assert.deepEqual([again.commits[0].inWiblet, again.builds.length, again.builds[0].state, again.builds[0].doing], [true, 1, 'ready', undefined])
  assert.ok((await ask('waiting_changes')).code, 'so it can go live')

  const photo = (await sharp({ create: { width: 40, height: 20, channels: 3, background: '#246' } }).png().toBuffer()).toString('base64')
  const { id: picture } = await ask('add_media', { name: 'crew.png', data: photo })
  await change({ photo: { id: picture, alt: 'The crew' } })
  await ask('publish_changes', all1(await ask('waiting_changes')))
  await change({ note: 'A secret so far' })

  // Code without the note and without banners. The rest can be published, and neither goes along nor goes missing.
  const fewer = all.replace("note: field.text({ label: 'Note' }), ", '').replace("note: 'A note', ", '').replace('<i>{content.note}</i>', '').replace('of: { words, banner }', 'of: { words }').replace(", { section: 'banner', text: 'B' }", '')
  await push('Fewer', fewer)
  await change({ names: 'Jo' })
  assert.deepEqual((({ state, needsCode }) => [state, needsCode])(await ask('get_page', { page: 'team' })), ['changed', undefined])
  await publish()
  assert.equal(await seen(), '<h1>Jo</h1><i>A note</i><p>W</p><b>B</b>')
  await change({ parts: [{ section: 'words', text: 'More' }] })
  await publish()
  assert.equal(await seen(), '<h1>Jo</h1><i>A note</i><p>More</p><b>B</b>')

  // Newer code with another kind. What the live code can't show stays as it is there.
  await push('More', all.replace('const banner =', "const quote = defineSection({ title: 'Quote', fields: { text: field.text({ label: 'Text' }) }, component: ({ content }) => <q>{content.text}</q> })\nconst banner =").replace('of: { words, banner }', 'of: { words, banner, quote }'))
  assert.equal((await ask('get_page', { page: 'team' })).draft.note, 'A secret so far')
  await change({ names: 'Sam', note: 'A note', parts: [{ section: 'quote', text: 'Q' }] })
  assert.equal((await ask('get_page', { page: 'team' })).needsCode, 'some')
  assert.deepEqual((({ state, needsCode }) => [state, needsCode])(await publish()), ['changed', 'all'])
  assert.equal(await seen(), '<h1>Sam</h1><i>A note</i><p>More</p><b>B</b>')

  // The newer code lets a field be empty. The live code says no to that, so it waits for it, and nobody can publish it without.
  await change({ names: 'Sam', note: 'A note', parts: [{ section: 'words', text: 'More' }] })
  await publish()
  await push('Takes less', all.replace("note: field.text({ label: 'Note' })", "note: field.text({ label: 'Note', optional: true })"))
  await change({ note: '' })
  assert.equal((await ask('get_page', { page: 'team' })).needsCode, 'all')
  for (const [name, input] of [['publish_page', (await ask('get_page', { page: 'team' })).revision], ['publish_pages', undefined]] as const) {
    const { body } = await me.post(name, input === undefined ? { pages: [{ page: 'team', revision: (await ask('get_page', { page: 'team' })).revision }] } : { page: 'team', revision: input })
    assert.match(JSON.stringify(body), /needs code that isn’t live yet/, name)
  }
  const { changes } = await ask('waiting_changes')
  assert.match((await ask('publish_changes', { pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })).last.left[0].message, /needs code that isn’t live yet/)
  assert.equal(await seen(), '<h1>Sam</h1><i>A note</i><p>More</p>')

  // A page that the code in Wiblet doesn't have. Its picture is still in use.
  await push('No team', all, plain)
  assert.deepEqual((await ask('list_media')).media[0].usedOn, [{ id: 'team', title: 'Team', live: true }])
  assert.equal((await me.post('delete_media', { media: picture })).status, 422)

  // Code that fails on what's live isn't ticked, and says so no longer once that's mended.
  await push('Fragile', all, full, (code) => code.replace('{content.heading}', "{content.heading.includes('!') ? content.heading : (content as any).no.thing}"))
  assert.deepEqual((await ask('waiting_changes')).code.problems.map(({ path }: any) => path), ['/'])
  await change({ heading: 'Hello!' }, 'home')
  await publish('home')
  for (let tries = 0; (await ask('waiting_changes')).code.problems; tries++) { assert.ok(tries < 200); await new Promise((done) => setTimeout(done, 30)) }

  // Another branch starts afresh, at its own newest commit.
  const { commits } = await ask('deploys')
  await ask('bring_in_commit', { commit: commits.at(-1).commit })
  await settled()
  repo.git('checkout', '-q', '-b', 'next')
  repo.commit('On next')
  await ask('connect_repository', { address: repo.folder, branch: 'next' })
  await settled()
  const now = await ask('deploys')
  assert.deepEqual([now.commits[0].message, now.commits[0].inWiblet, now.newCommits, now.broughtIn.by], ['On next', true, 0, 'Jo'])

  // The same repository at another address: the draft website is built from there, and nothing that anyone wrote or sees is different.
  const moved = join(repo.place, 'moved')
  cpSync(repo.folder, moved, { recursive: true })
  const { revision } = await ask('get_page', { page: 'home' })
  await ask('save_draft', { page: 'home', revision, changes: { heading: 'Still here' } })
  const visitors = await (await fetch(live.url)).text()
  await ask('connect_repository', { address: moved, branch: 'next' })
  await settled()
  const there = await ask('deploys')
  assert.deepEqual([there.repository.address, there.commits[0].message, there.commits[0].inWiblet], [moved, 'On next', true])
  assert.equal((await ask('get_page', { page: 'home' })).draft.heading, 'Still here')
  assert.equal(await (await fetch(live.url)).text(), visitors)
})

test('a commit’s message can’t pass for another commit', async (t) => {
  const { folder, git, commit } = repository(t)
  commit('One')
  const [real, odd] = [git('rev-parse', 'HEAD'), 'f'.repeat(40)]
  commit(`Two\n\nMore\x1e${odd}\x1f\x00`.replace('\x00', ''))
  const history = openHistory({ folder: join(folder, '../history'), command: async (name, args, cwd) => execFileSync(name, args, { cwd, encoding: 'utf8' }) })
  await history.update(folder, 'main')
  const list = await history.list('')
  assert.deepEqual([list.length, list[1]!.commit, list.some((one) => one.commit === odd)], [2, real, false])
  assert.equal(sayMerge('A\x1b[31m red\tone', ''), 'A [31m red one')
})

test('a merge is called what its pull request was', () => {
  assert.equal(sayMerge('Merge pull request #12 from you/fix', 'Fix the menu\n\nMore'), 'Fix the menu (#12)')
  assert.equal(sayMerge('Merge pull request #12 from you/fix', ''), 'Merge pull request #12 from you/fix')
  assert.equal(sayMerge('Fix it', 'More'), 'Fix it')
})

test('GitHub is reached at its other port when SSH’s own doesn’t get through', async (t) => {
  const it = await install(t)
  const { place, folder, commit } = repository(t)
  writeFileSync(join(folder, '.gitignore'), 'node_modules\ndist\n')
  const one = commit('One')
  // Stands in for ssh. What each try asked for is in a file, and so is which ports get through.
  const bin = join(place, 'bin'), [tries, open] = [join(place, 'tries'), join(place, 'open')]
  mkdirSync(bin)
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh
port=22; case "$*" in *Port=443*) port=443;; esac
echo "$port $*" >> '${tries}'
if grep -q $port '${open}'; then exec git-upload-pack '${folder}'; fi
# As ssh says it when a connection that was open goes silent.
if grep -q silent '${open}'; then echo "Timeout, server github.com not responding." >&2; exit 255; fi
echo "ssh: connect to host github.com port $port: Connection timed out" >&2; exit 255
`, { mode: 0o755 })
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  t.after(() => { process.env.PATH = path })
  const ports = () => { const all = existsSync(tries) ? readFileSync(tries, 'utf8').trim().split('\n').map((line) => line.split(' ')[0]) : []; rmSync(tries, { force: true }); return all }
  const key = 'a-key-that-is-long-enough'
  const live = await startHost({ key, data: join(place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })

  writeFileSync(open, 'none')
  const address = 'git@github.com:you/website.git'
  const { status, body } = await me.post('connect_repository', { address })
  assert.deepEqual([status, ports()], [422, ['22', '443']])
  assert.match(body.message, /can’t reach that repository\. The server that has it didn’t answer/)

  writeFileSync(open, '443')
  assert.equal((await me.post('connect_repository', { address })).status, 200)
  await it.admin.deploys!.idle()
  let now = (await me.post('deploys')).body
  assert.deepEqual([now.repository.address, now.commits[0].commit, now.commits[0].state], [address, one, 'ready'], 'its address stays the one that was given')
  const asked = readFileSync(tries, 'utf8')
  assert.match(asked, /^443 .*HostKeyAlias=github\.com/m, 'whoever answers there has to be GitHub')
  assert.equal(ports().filter((one) => one === '22').length, 0, 'it goes on with the one that worked')

  // It goes back the same way.
  writeFileSync(open, '22')
  await it.admin.deploys!.look()
  assert.deepEqual(ports(), ['443', '22'])

  // A build whose connection goes silent tries the other port, and doesn't wait for a quarter of an hour.
  const two = commit('Two')
  await it.admin.deploys!.look()
  assert.match(readFileSync(tries, 'utf8'), /ServerAliveInterval=5 -o ServerAliveCountMax=3/)
  ports()
  writeFileSync(open, 'silent')
  await me.post('bring_in_commit', { commit: two })
  await it.admin.deploys!.idle()
  const [failed] = (await me.post('deploys')).body.builds
  assert.deepEqual([failed.commit, failed.state], [two, 'failed'])
  assert.match(failed.log, /not responding.*The server that has it didn’t answer/s)
  assert.deepEqual([new Set(ports()).size, failed.log.match(/\$ git fetch/g).length], [2, 1], 'at both ports, and the branch isn’t asked for as well')
  writeFileSync(open, '22')
  await me.post('bring_in_commit', { commit: two })
  await it.admin.deploys!.idle()
  assert.equal((await me.post('deploys')).body.builds[0].state, 'ready')

  writeFileSync(open, 'none')
  await it.admin.deploys!.look()
  now = (await me.post('deploys')).body
  assert.match(now.trouble, /can’t reach the repository now.*tries again every minute/)
  assert.doesNotMatch(now.trouble, /without saying why/)
})
