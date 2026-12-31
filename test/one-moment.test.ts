import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { startHost } from 'wiblet/host'
import { browser } from './browser.ts'
import { freePort, install } from './install.ts'
import { repository } from './repository.ts'

const key = 'a-key-that-is-long-enough'

test('pages in the code become entries, and visitors never miss one', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  writeFileSync(site, `import { definePage } from 'wiblet'\n${plain.replace("import { definePage", '//').replace('pages: { home }', "pages: { home, first: definePage({ title: 'First', path: '/guides/first', component: () => <h1>From the code</h1> }) }")}`)
  repo.commit('Write the guide in the code')
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const everything = ({ code, changes }: any) => ({ ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  const publish = async () => { let now = await ask('publish_changes', everything(await ask('waiting_changes'))); while (now.publishing) now = await ask('waiting_changes'); return now }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  await publish()
  assert.match(await (await fetch(`${live.url}/guides/first`)).text(), /From the code/)

  const collection = (body: string) => `import { defineCollection, field, useTree } from 'wiblet'\nconst guides = defineCollection({ title: 'Guides', item: 'guide', path: '/guides', nested: 'flat', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', component: ({ content }) => ${body} })\n${plain.replace('pages: { home }', 'collections: { guides },\n  pages: { home }')}`
  writeFileSync(site, collection("<main><h1>{content.title}</h1><p>{useTree(guides).map((one) => `${one.content.title} ${one.children.length}`).join(', ')}</p></main>"))
  repo.commit('Move the guide into a collection')
  await ask('build_now')
  await it.admin.deploys!.idle()
  await ask('save_entries', { collection: 'guides', entries: [{ slug: 'start', content: { title: 'Start' } }, { slug: 'first', under: 'start', content: { title: 'First, in Wiblet' } }, { slug: 'second', under: 'start', content: { title: 'Second' } }] })

  // Without the entry that has the same address, the code would take it off the live website. So that takes saying it.
  const waits = await ask('waiting_changes')
  assert.deepEqual(waits.code.takesOff, [{ id: 'first', title: 'First', path: '/guides/first', back: 'guides/first' }])
  assert.deepEqual((await ask('get_commit', { commit: 'newest' })).would.takesOff, waits.code.takesOff)
  for (const input of [{ build: waits.code.build, pages: [] }, { build: waits.code.build, pages: [], takes_off: 2 }]) {
    const { status, body } = await me.post('publish_changes', input)
    assert.deepEqual([status, /takes 1 page off the live website.*\/guides\/first\. Nothing has gone live/.test(body.message)], [422, true])
  }
  assert.match((await me.post('put_live', { build: waits.code.build })).body.message, /takes 1 page off/)
  assert.match(await (await fetch(`${live.url}/guides/first`)).text(), /From the code/)

  const answers = new Set<string>()
  let looking = true
  const visitor = (async () => { while (looking) { const response = await fetch(`${live.url}/guides/first`); const html = await response.text(); answers.add(response.status !== 200 ? `${response.status}` : html.includes('From the code') ? 'old' : /<p>.*<\/p>/.exec(html)![0]) } })()
  const now = await publish()
  await new Promise((done) => setTimeout(done, 200))
  looking = false
  await visitor
  assert.deepEqual([...answers], ['old', '<p>Start 2</p>'])
  assert.deepEqual([now.changes, now.last.left, now.last.pages.map(({ id }: any) => id), now.last.canUndo], [[], [], ['guides/start', 'guides/first', 'guides/second'], true])

  // And all of it back. The entries are drafts again, with their words.
  await ask('undo_publish', { publish: now.last.id })
  assert.match(await (await fetch(`${live.url}/guides/first`)).text(), /From the code/)
  assert.deepEqual((await ask('waiting_changes')).changes.map(({ id, kind }: any) => [id, kind]), [['guides/start', 'new'], ['guides/first', 'new'], ['guides/second', 'new']])

  // Code that can't draw one of them stays out, and what went ahead of it is taken back.
  writeFileSync(site, collection("<h1>{content.title === 'Second' ? (() => { throw new Error('Not this one') })() : content.title}</h1>"))
  repo.commit('Break the second one')
  await ask('build_now')
  await it.admin.deploys!.idle()
  const { failed, last } = await publish()
  assert.match(JSON.stringify([failed, last]), /Not this one/)
  assert.match(await (await fetch(`${live.url}/guides/first`)).text(), /From the code/)
  const kept = JSON.stringify(await (await fetch(`${live.url}/_wiblet/content`, { headers: { authorization: `Bearer ${key}` } })).json())
  assert.ok(!kept.includes('guides/'), kept)
})
