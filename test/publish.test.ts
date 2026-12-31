import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BRIDGE_VERSION } from 'wiblet'
import { WebSocket } from 'ws'
import { install, keys } from './install.ts'

test('a page is edited in the admin and published to the website', async (t) => {
  const it = await install(t)
  const first = (await it.call('get_page', { page: 'home' })).body
  assert.equal(first.state, 'not_published')
  const before = await it.visit()
  assert.equal(before.status, 404, 'nothing is public until it is published')
  assert.ok(!before.html.includes(first.draft.heading), 'not even the content in its code')

  const saved = (await it.call('save_draft', { page: 'home', revision: first.revision, changes: { heading: 'Hello <b>there</b>' } })).body
  assert.equal(saved.draft.intro, first.draft.intro, 'other fields stay as they were')
  assert.ok(!(await it.visit()).html.includes('Hello'), 'visitors don’t see drafts')
  assert.match((await it.call('preview_page', { page: 'home' })).body.html, /Hello/)
  assert.ok(!(await it.visit()).html.includes('Hello'), 'a preview publishes nothing')

  const live = (await it.call('publish_page', { page: 'home', revision: saved.revision })).body
  assert.equal(live.state, 'live')
  assert.equal(live.publishedBy, 'You')
  const { html } = await it.visit()
  assert.ok(html.includes('Hello &lt;b&gt;there&lt;/b&gt;'), 'text is shown as text, not as HTML')
})

test('the website stays up, with its content, when the admin is off', async (t) => {
  const it = await install(t)
  const { body } = await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'Still here' } })
  await it.call('publish_page', { page: 'home', revision: body.revision })
  await it.admin.stop()
  assert.match((await it.visit()).html, /Still here/)
  await it.site.stop()
  await it.restartSite()
  assert.match((await it.visit()).html, /Still here/, 'and after it restarts alone')
  assert.equal((await it.visit('/guides/using-the-admin')).status, 200)
  assert.equal((await it.visit('/nowhere')).status, 404)
  it.admin = await it.openAdmin(it.site.url, ':memory:')
  const again = (await it.call('get_page', { page: 'home' })).body
  assert.deepEqual([again.state, again.draft.heading], ['live', 'Still here'], 'an admin that lost its database starts from what is live')
})

test('drafts are safe when the website is off, and publishing says why it can’t', async (t) => {
  const it = await install(t)
  await it.call('list_pages')
  await it.site.stop()
  const saved = await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'Written offline' } })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.website.on, false)
  const refused = await it.call('publish_page', { page: 'home', revision: saved.body.revision })
  assert.deepEqual([refused.status, refused.body.code], [502, 'website_off'])
  await it.restartSite()
  assert.equal((await it.call('publish_page', { page: 'home', revision: saved.body.revision })).body.state, 'live')
  assert.match((await it.visit()).html, /Written offline/)
})

test('nobody overwrites a change they haven’t seen', async (t) => {
  const it = await install(t)
  await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'One' } })
  for (const [name, more] of [['save_draft', { changes: { heading: 'Two' } }], ['publish_page', {}], ['discard_draft', {}]] as const) {
    assert.equal((await it.call(name, { page: 'home', revision: 0, ...more })).status, 409, name)
  }
  const both = await Promise.all([['heading', 'Two'], ['intro', 'Three']].map(([name, words]) => it.call('save_draft', { page: 'home', revision: 1, changes: { [name!]: words } })))
  assert.deepEqual(both.map((one) => one.status), [200, 200])
  const { heading, intro } = (await it.call('get_page', { page: 'home' })).body.draft
  assert.deepEqual([heading, intro], ['Two', 'Three'], 'two changes from the same draft both get in')
})

test('content with problems stays a draft', async (t) => {
  const it = await install(t)
  const { body } = await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: '', start: { label: 'Go', href: 'javascript:alert(1)' } } })
  const refused = await it.call('publish_page', { page: 'home', revision: body.revision })
  assert.equal(refused.status, 422)
  assert.deepEqual(refused.body.problems.map((one: { field: string }) => one.field), ['heading', 'start'])
  assert.equal((await it.call('save_draft', { page: 'home', revision: body.revision, changes: { headline: 'x' } })).status, 422)
  assert.equal((await it.call('get_page', { page: 'nope' })).status, 404)
  assert.equal((await it.call('constructor')).status, 404)
  assert.equal((await it.call('save_draft', { page: 'using-the-admin', revision: 0, changes: { heading: 'x' } })).status, 422)
})

test('an earlier version comes back, and a discard can be undone', async (t) => {
  const it = await install(t)
  let revision = 0
  for (const heading of ['First', 'Second']) {
    revision = (await it.call('save_draft', { page: 'home', revision, changes: { heading } })).body.revision
    await it.call('publish_page', { page: 'home', revision })
  }
  const { versions } = (await it.call('page_history', { page: 'home' })).body
  assert.deepEqual(versions.map((one: { live: boolean }) => one.live), [true, false])
  const restored = (await it.call('restore_version', { page: 'home', revision, version: versions[1].version })).body
  assert.deepEqual([restored.draft.heading, restored.state, restored.discarded.heading], ['First', 'changed', 'Second'])
  assert.match((await it.visit()).html, /Second/)
  const discarded = (await it.call('discard_draft', { page: 'home', revision: restored.revision })).body
  assert.deepEqual([discarded.draft.heading, discarded.state, discarded.discarded.heading], ['Second', 'live', 'First'])
  await it.call('restore_version', { page: 'home', revision: discarded.revision, version: versions[1].version })
  await it.call('publish_page', { page: 'home', revision: discarded.revision + 1 })
  assert.match((await it.visit()).html, /First/)
})

test('a page can be taken down and put back', async (t) => {
  const it = await install(t)
  await it.call('publish_page', { page: 'home', revision: 0 })
  assert.equal((await it.visit()).status, 200)
  const down = (await it.call('take_down_page', { page: 'home' })).body
  assert.deepEqual([down.state, (await it.visit()).status], ['not_published', 404])
  await it.call('publish_page', { page: 'home', revision: down.revision })
  assert.equal((await it.visit()).status, 200)
  assert.equal((await it.call('page_history', { page: 'home' })).body.versions.length, 2)
})

test('other websites and wrong keys get nothing', async (t) => {
  const it = await install(t)
  assert.equal((await it.call('list_pages', {}, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await it.call('list_pages', {}, { 'content-type': 'text/plain' })).status, 405)
  assert.equal((await fetch(`${it.admin.url}/api/connection`, { headers: { origin: 'https://evil.example' } })).status, 403)
  const post = (action: string, authorization: string, body: object) => fetch(`${it.site.url}/_wiblet/${action}`, { method: 'POST', headers: { authorization }, body: JSON.stringify({ bridge: BRIDGE_VERSION, ...body }) })
  assert.equal((await post('publish', 'Bearer wrong', { page: 'home' })).status, 401)
  assert.equal((await post('publish', `Bearer ${keys.site}`, { page: 'home', content: { heading: 'only this' } })).status, 422)
  assert.equal((await fetch(`${it.site.url}/_wiblet/site`)).status, 401)
  assert.ok(!(await it.visit()).html.includes('only this'))
})

test('open screens hear about a change at once, and other websites hear nothing', async (t) => {
  const it = await install(t)
  const listen = (origin: string) => new WebSocket(`${it.admin.url.replace('http', 'ws')}/live`, { headers: { origin } })
  const ours = listen(it.admin.url)
  t.after(() => ours.close())
  await new Promise((done, failed) => ours.once('open', done).once('error', failed))
  const heard = new Promise((done) => ours.once('message', (data) => done(String(data))))
  await it.call('get_page', { page: 'home' })
  const { revision } = (await it.call('get_page', { page: 'home' })).body
  await it.call('save_draft', { page: 'home', revision, changes: { heading: 'New' } })
  assert.equal(await heard, '{"type":"changed"}')
  await assert.rejects(new Promise((done, failed) => listen('https://elsewhere.example').once('open', done).once('error', failed)), /403/)
})

test('the last publish is one from the editor too', async (t) => {
  const it = await install(t)
  const ask = async (name: string, input: object = {}) => (await it.call(name, input)).body
  assert.equal((await ask('waiting_changes')).since, undefined)
  const { revision } = await ask('save_draft', { page: 'home', revision: 0, changes: { heading: 'From Publish' } })
  let now = await ask('publish_changes', { pages: [{ page: 'home', revision }] })
  while (now.publishing) now = await ask('waiting_changes')
  assert.deepEqual([now.last.pages.map(({ id }: any) => id), now.since], [['home'], undefined])
  const again = await ask('save_draft', { page: 'home', revision, changes: { heading: 'From its editor' } })
  await ask('publish_page', { page: 'home', revision: again.revision })
  const { since, last } = await ask('waiting_changes')
  assert.deepEqual([since.id, since.title, since.by, since.at > last.at], ['home', 'Home', 'You', true])
})
