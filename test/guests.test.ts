// Guests, who see the draft website with a code and nothing else.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openGuests, type Guests } from '../apps/admin/src/guests.ts'
import { browser } from './browser.ts'
import { openDraftSite } from './draft-site.ts'
import { openRemembering } from './install.ts'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('a code is hard to guess, easy to type, and never kept', async (t) => {
  const { store, ask } = await openRemembering(t)
  const guests = openGuests(store)
  const { guest, code } = await guests.add(' Ana ', 'Sam', 30)
  assert.match(code, /^[CDFGHJKMNPQRTVWXYZ234679]{4}(-[CDFGHJKMNPQRTVWXYZ234679]{4}){2}$/)
  assert.equal(new Set((await Promise.all(Array.from({ length: 20 }, () => guests.add('Many', 'Sam', null)))).map((one) => one.code)).size, 20)
  const mark = guests.enter(code)
  assert.match(mark, /^[\w-]+$/)
  for (const typed of [code.toLowerCase(), code.replaceAll('-', ''), ` ${code.replaceAll('-', ' ')} `]) assert.equal(guests.enter(typed), mark, typed)
  for (const wrong of ['', code.slice(0, -1), `${code}C`, guest.id, mark, mark.replace('guest-', '')]) assert.throws(() => guests.enter(wrong), /doesn’t work/, wrong)
  // Neither what's kept nor what's listed gives it away.
  const everywhere = JSON.stringify([await ask`SELECT * FROM kept`, guests.list()])
  assert.ok(everywhere.includes('Ana') && !everywhere.includes(code) && !everywhere.includes(code.replaceAll('-', '')))
  assert.ok(!JSON.stringify(guests.list()).includes(mark.replace('guest-', '')))
  await assert.rejects(guests.add(' ', 'Sam', 30), /Give a name/)
})

test('a guest’s time runs out, comes back with more, and ends with a new code or when they’re removed', async (t) => {
  const { store } = await openRemembering(t)
  const guests: Guests = openGuests(store)
  const { guest: { id, until }, code } = await guests.add('Ana', 'Sam', 30)
  assert.ok(Math.abs(Date.parse(until!) - Date.now() - 30 * 86_400_000) < 5000)
  const mark = guests.enter(code)
  assert.deepEqual([guests.knows(mark), !!guests.list()[0]!.lastSeen, guests.knows('guest-'), guests.knows('guest-nobody')], [true, true, false, false])
  // The same as waiting for it.
  store.keep('guests', store.kept<object[]>('guests')!.map((one) => ({ ...one, until: new Date(Date.now() + 50).toISOString() })))
  await wait(80)
  assert.deepEqual([guests.knows(mark), guests.list()[0]!.ended], [false, true])
  assert.throws(() => guests.enter(code), /doesn’t work/)
  assert.equal((await guests.change(id, { days: null })).until, undefined)
  assert.deepEqual([guests.enter(code), guests.knows(mark)], [mark, true])
  assert.deepEqual([(await guests.change(id, { name: 'Ana Ruiz' })).name, guests.list()[0]!.until], ['Ana Ruiz', undefined])
  const { code: next } = await guests.newCode(id)
  assert.equal(guests.knows(mark), false, 'whoever had the old code is out')
  assert.throws(() => guests.enter(code), /doesn’t work/)
  const now = guests.enter(next)
  assert.equal(await guests.remove(id), 'Ana Ruiz')
  assert.equal(guests.knows(now), false)
  await assert.rejects(guests.remove(id), /already been removed/)
})

test('a guest sees the draft website with a code, and nothing of the admin', async (t) => {
  const { it, me, ask, draft, walk } = await openDraftSite(t)
  const { guest, code, draft: said } = await ask('add_guest', { name: 'Ana Ruiz' })
  assert.equal(said, draft)
  const ana = browser(it)
  const door = await walk(ana, `${draft}/?look=1`)
  assert.equal(new URL(door.at).pathname, '/open-draft')
  const enter = (who: typeof me, given: string, to = new URL(door.at).searchParams.get('to')!) => who.post('guest', { code: given, to })
  for (const wrong of ['', 'CCCC-CCCC-CCCC']) assert.deepEqual([(await enter(ana, wrong)).status, (await walk(ana, draft)).at.startsWith(it.admin.url)], [403, true])
  const { status, body: { url } } = await enter(ana, code.toLowerCase())
  assert.equal(status, 200)
  const inside = await walk(ana, url)
  assert.deepEqual([inside.at, inside.status, /Draft website/.test(inside.html)], [`${draft}/?look=1`, 200, true])
  // Another website can't be where it leads.
  assert.ok((await walk(ana, (await enter(ana, code, 'https://evil.example/')).body.url)).at.startsWith(draft))

  // It's the draft website and nothing more: no session, no screens, no API and no MCP.
  assert.equal(ana.cookies().size, 0)
  for (const name of ['list_pages', 'list_people', 'deploys', 'get_page', 'add_guest']) assert.equal((await ana.post(name)).status, 401, name)
  for (const token of [code, url.split('pass=')[1]]) assert.equal((await it.call('list_pages', {}, { authorization: `Bearer ${token}` })).status, 401)
  const bridge = await fetch(`${draft}/_wiblet/site`, { headers: { authorization: `Bearer ${code}` } })
  assert.equal(bridge.status, 401)

  // Only an owner decides. Others see who's a guest, and no agent can make one.
  const kim = browser(it)
  await kim.post('join', { token: (await ask('invite_person', { name: 'Kim' })).link.split('#')[1], name: 'Kim', email: 'kim@example.com', password: 'correct horse battery' })
  for (const [name, input] of [['add_guest', { name: 'Eve' }], ['change_guest', { guest: guest.id, days: null }], ['new_guest_code', { guest: guest.id }], ['remove_guest', { guest: guest.id }]] as const) assert.equal((await kim.post(name, input)).status, 403, name)
  const [listed] = (await kim.post('list_people')).body.guests
  assert.deepEqual([listed.name, listed.madeBy, !!listed.lastSeen, Object.keys(listed).includes('code')], ['Ana Ruiz', 'Jo', true, false])
  const { token } = (await me.post('agents', { name: 'Helper', level: 'publish' })).body
  const asAgent = { authorization: `Bearer ${token}` }
  assert.equal((await it.call('add_guest', { name: 'Eve' }, asAgent)).status, 403)
  assert.ok(!Object.keys((await (await fetch(`${it.admin.url}/api`, { headers: asAgent })).json() as any).paths).some((path) => path.includes('guest')))

  // A new code puts out whoever came in with the old one, and removing them does the same, on their next page.
  const { code: next } = await ask('new_guest_code', { guest: guest.id })
  assert.ok((await walk(ana, draft)).at.startsWith(it.admin.url))
  assert.equal((await enter(ana, code)).status, 403)
  assert.equal((await walk(ana, (await enter(ana, next)).body.url)).status, 200)
  // Somebody else going changes nothing for a guest.
  await ask('remove_person', { person: (await ask('list_people')).people.find(({ name }: any) => name === 'Kim').id })
  assert.ok((await walk(ana, draft)).at.startsWith(draft))
  assert.deepEqual(await ask('remove_guest', { guest: guest.id }), { removed: 'Ana Ruiz' })
  assert.ok((await walk(ana, draft)).at.startsWith(it.admin.url))
  assert.equal((await ana.go(`${draft}/media/x.jpg`)).status, 403)
  assert.equal((await me.post('add_guest', { name: 'Eve', days: 0 })).status, 422)
})
