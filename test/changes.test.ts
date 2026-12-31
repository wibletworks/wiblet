// Who changed what: each person and agent has their own, and a private dashboard shows to nobody else.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { install } from './install.ts'

test('what each person and agent changed is there under their name, newest first', async (t) => {
  const it = await install(t)
  const sam = (await it.call('start', { name: 'Sam Lee', email: 'sam@example.com', password: 'correct horse battery' })).cookie
  const link = (await it.call('invite_person', { name: 'Kim' }, { cookie: sam })).body.link as string
  const kim = (await it.call('join', { token: link.split('#')[1], name: 'Kim Park', email: 'kim@example.com', password: 'correct horse battery' })).cookie
  const as = (cookie: string) => async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input, { cookie }); assert.equal(status, 200, JSON.stringify(body)); return body }
  const [asSam, asKim] = [as(sam), as(kim)]
  const change = async (ask: typeof asSam, words: string) => ask('save_draft', { page: 'home', revision: (await ask('get_page', { page: 'home' })).revision, changes: { heading: words } })

  assert.deepEqual(await asSam('list_changes'), { changes: [], latest: [] })
  await asKim('publish_page', { page: 'home', revision: (await change(asKim, 'From Kim')).revision })
  await change(asSam, 'From Sam')
  await asKim('save_dashboard', { title: 'Only mine', private: true, blocks: [{ show: 'number', data: 'wiblet/live' }] })

  const said = ({ changes }: any) => changes.map((one: any) => [one.by, one.did, one.title, one.what, !!one.waits])
  assert.deepEqual(said(await asKim('list_changes')), [['Kim Park', 'changed', 'Only mine', 'dashboard', false], ['Sam Lee', 'edited', 'Home', 'page', true], ['Kim Park', 'published', 'Home', 'page', false]])
  // Sam doesn't hear about a dashboard that only Kim sees, not even that it's there.
  const seen = await asSam('list_changes')
  assert.deepEqual(said(seen), [['Sam Lee', 'edited', 'Home', 'page', true], ['Kim Park', 'published', 'Home', 'page', false]])
  assert.deepEqual(seen.changes[0].fields, ['Heading'])
  assert.deepEqual(seen.latest.map((one: any) => [one.by, one.did]), [['Sam Lee', 'edited'], ['Kim Park', 'published']])
  assert.deepEqual(said(await asSam('list_changes', { by: 'Kim Park' })), [['Kim Park', 'published', 'Home', 'page', false]])
  assert.equal((await asSam('list_changes', { most: 1 })).changes.length, 1)
  // What was taken down waits for nothing.
  await asSam('take_down_page', { page: 'home' })
  assert.deepEqual(said(await asSam('list_changes', { by: 'Sam Lee' })), [['Sam Lee', 'edited', 'Home', 'page', false]])
})
