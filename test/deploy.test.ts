// From a push to visitors: each commit goes to the test website by itself, and goes live when someone says so.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { startHost } from 'wiblet/host'
import { overSsh, repositoryAddress } from '../apps/admin/src/deploys.ts'
import { browser } from './browser.ts'
import { addPackages, freePort, install } from './install.ts'

const root = join(import.meta.dirname, '..')
const key = 'a-key-that-is-long-enough'

/** A website's repository, and a folder for a server that can build it without the network. */
function repository(t: TestContext) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-deploy-')))
  t.after(() => rmSync(place, { recursive: true, force: true, maxRetries: 5 }))
  const folder = join(place, 'website')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  // The packages are above both the repository and where it's built, so npm has none to get.
  addPackages(folder)
  renameSync(join(folder, 'node_modules'), join(place, 'node_modules'))
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'website', version: '1.0.0', private: true, type: 'module', scripts: { build: `node ${join(place, 'node_modules/wiblet/src/cli.js')} build` } }))
  writeFileSync(join(folder, 'package-lock.json'), JSON.stringify({ name: 'website', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'website', version: '1.0.0' } } }))
  assert.ok(about.dependencies.wiblet)
  rmSync(join(folder, 'wiblet.tgz'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: folder, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  const home = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(home, 'utf8')
  return { place, folder, git, code, commit(message: string, change = (one: string) => one) { writeFileSync(home, change(code)); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD') } }
}

test('a push goes to test, and live is its own step', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  const first = repo.commit('Say hello', (one) => one.replace('<h1>', '<h1 id="one">').replace('{content.heading}', "{content.heading === 'Never ends' ? (() => { for (;;) { /* stuck */ } })() : content.heading}"))
  process.env.WIBLET_PREVIEW_TIMEOUT = '1500'
  t.after(() => { delete process.env.WIBLET_PREVIEW_TIMEOUT })
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  const start = () => it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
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
  await tester.go((await ask('deploys')).test.link)
  const onTest = async (path = '/') => (await tester.go(`http://localhost:${testPort}${path}`)).text()
  assert.match(await onTest(), /id="one"/)
  assert.equal((await fetch(`http://localhost:${testPort}`)).status, 403)

  // An agent that can only change drafts can't do it.
  const { token } = (await me.post('agents', { name: 'Drafter', level: 'edit' })).body
  const agent = (name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${token}` })
  assert.equal((await agent('put_live', { build: one })).status, 403)
  assert.equal((await agent('connect_repository', { address: repo.folder })).status, 403)
  assert.equal((await agent('deploys')).body.key, undefined)

  assert.equal((await ask('put_live', { build: one })).live.now, one)
  assert.equal((await ask('publish_page', { page: 'home', revision: 0 })).state, 'live')
  assert.match(await (await fetch(live.url)).text(), /id="one"/)
  // What's published shows on the test website too, pictures and all.
  const { draft, revision } = await ask('get_page', { page: 'home' })
  await ask('publish_page', { page: 'home', revision: (await ask('save_draft', { page: 'home', revision, changes: { ...draft, heading: 'Published words' } })).revision })
  for (let tries = 0; !/Published words/.test(await onTest()); tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 30)) }

  // The next commit only changes the test website, with the live words in it.
  repo.commit('Say it louder', (code) => code.replace('<h1>', '<h1 id="two">'))
  await ask('build_now')
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.builds[0].message, now.test.now === now.builds[0].id, now.live.now], ['Say it louder', true, one])
  assert.match(await onTest(), /id="two"[^>]*>Published words/)
  assert.match(await (await fetch(live.url)).text(), /id="one"/)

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
  assert.equal((await ask('put_live', { build: two })).live.now, two)
  assert.match(await (await fetch(live.url)).text(), /id="two"[^>]*>Published words/)
  assert.equal((await ask('put_live', { build: one })).live.now, one)
  assert.match(await (await fetch(live.url)).text(), /id="one"[^>]*>Published words/)

  // A draft that the live code never finishes can't be published, and the live website never hears of it.
  let page = await ask('get_page', { page: 'home' })
  assert.match((await ask('preview_page', { page: 'home' })).html, /id="one"[^>]*>Published words/)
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
  it.admin = await start()
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.builds.length, now.live.now, now.builds[0].state], [4, one, 'ready'], 'the newest commit isn’t built twice')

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
