// Dashboards: what one can show, who sees it, and that a mistake can be taken back.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { definePlugin } from 'wiblet'
import { forms } from 'wiblet/forms'
import { browser } from './browser.ts'
import { install } from './install.ts'
import { openWebsite } from './website.ts'

const send = (url: string, form: object) => fetch(`${url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _page: '/', _at: String(Date.now() - 60_000), _more: '', name: 'Ana', ...form }) })

test('an agent builds a dashboard from what there is, and it shows what’s so now', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const ask = async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const { data } = await ask('list_data')
  assert.deepEqual(data.filter(({ from }: any) => from === 'Forms').map((one: any) => [one.data, one.gives, one.show]), [['forms/answers', 'number', ['number']], ['forms/each_day', 'days', ['chart']], ['forms/choices', 'rows', ['table', 'bars']], ['forms/forms', 'rows', ['table', 'bars']]])

  const made = await ask('save_dashboard', { title: 'How we’re doing', blocks: [
    { show: 'number', data: 'forms/answers', input: { form: 'hire' } }, { show: 'chart', data: 'forms/each_day', input: { form: 'hire' }, title: 'Hire requests' },
    { show: 'bars', data: 'forms/forms' }, { show: 'table', data: 'wiblet/published' }, { show: 'text', text: 'Counted since we opened.' },
  ] })
  assert.match(made.id, /^how-were-doing-[0-9a-f]{6}$/)
  assert.deepEqual([made.title, made.private, made.revision, made.past], ['How we’re doing', false, 1, []])
  assert.deepEqual([made.blocks[0].title, made.blocks[0].gives, made.blocks[1].title, made.blocks[1].gives.points.length], ['Answers to a form', { value: 0, note: 'last 30 days' }, 'Hire requests', 30])
  await send(it.site.url, { _form: 'hire' })
  const { blocks } = await ask('get_dashboard', { dashboard: made.id })
  assert.deepEqual([blocks[0].gives.value, blocks[1].gives.points.at(-1).value, blocks[2].gives.rows], [1, 1, [['Hire the room', 1, 1], ['Play here', 0, 0]]])

  // Its own numbers work without any plugin.
  const { id, revision } = await ask('create_entry', { collection: 'gigs', title: 'Late show' })
  assert.deepEqual((await ask('get_data', { data: 'wiblet/waiting' })).rows.map(([title]: any) => title), ['Late show'])
  const live = (await ask('get_data', { data: 'wiblet/live' })).value
  assert.ok(id && revision >= 0 && live >= 1)
  await it.visit('/nothing-here')
  assert.deepEqual((await ask('get_data', { data: 'wiblet/not_found' })).rows, [['/nothing-here', 1]])

  // What can't be is said before anything is saved.
  const wrong = async (blocks: object[], says: RegExp) => { const { status, body } = await it.call('save_dashboard', { dashboard: made.id, revision: 1, blocks }); assert.equal(status, 422, JSON.stringify(body)); assert.match(body.message, says) }
  await wrong([{ show: 'chart', data: 'forms/answers' }], /Number 1 on the dashboard is a chart, and forms\/answers gives one number\. It can be: number/)
  await wrong([{ show: 'number', data: 'forms/nothing' }], /no data called "forms\/nothing"/)
  await wrong([{ show: 'chart', data: 'forms/each_day' }], /forms\/each_day: form: /)
  await wrong([{ show: 'number', data: 'forms/answers', input: { other: 1 } }], /other/)
  await wrong([{ show: 'text' }], /needs text and no data/)
  assert.equal((await it.call('save_dashboard', { blocks: [] })).status, 422, 'a new one needs a title')
  assert.equal((await it.call('save_dashboard', { title: 'Mine', private: true })).status, 422, 'and private needs people who sign in')
  assert.equal((await it.call('get_data', { data: 'constructor/run' })).status, 422)

  // One that asks for what isn't there says so, and the rest still shows.
  const odd = await ask('save_dashboard', { dashboard: made.id, revision: 1, blocks: [{ show: 'bars', data: 'forms/choices', input: { form: 'hire', field: 'name' } }, { show: 'number', data: 'wiblet/live' }] })
  assert.match(odd.blocks[0].trouble, /isn’t a question with choices/)
  assert.equal(odd.blocks[1].gives.value, live)

  // Nobody writes over someone else's change, and every change can be taken back.
  assert.equal((await it.call('save_dashboard', { dashboard: made.id, revision: 1, title: 'Late' })).status, 409)
  assert.equal((await it.call('save_dashboard', { dashboard: made.id, title: 'Late' })).status, 409)
  const back = await ask('restore_dashboard', { dashboard: made.id, number: 0, revision: 2 })
  assert.equal((await it.call('restore_dashboard', { dashboard: made.id, number: 0, revision: 2 })).status, 409, 'the numbers have moved')
  assert.deepEqual([back.blocks.length, back.revision, back.past.map((one: any) => one.blocks)], [5, 3, [2, 5]])
  await ask('delete_dashboard', { dashboard: made.id })
  assert.deepEqual(await ask('list_dashboards').then(({ dashboards, deleted }) => [dashboards.length, deleted.length]), [0, 1])
  assert.equal((await it.call('get_dashboard', { dashboard: made.id })).status, 404)
  await ask('restore_dashboard', { dashboard: made.id })

  // An admin that has never heard from its website still opens one.
  const alone = await it.openAdmin('http://127.0.0.1:9', 'alone')
  const post = async (name: string, input: object) => (await fetch(`${alone.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json() as any
  const { id: lonely } = await post('save_dashboard', { title: 'Alone' })
  assert.deepEqual((await post('get_dashboard', { dashboard: lonely })).blocks, [])
  await alone.stop()

  // It's still there after the admin starts again, and with the website off it says why there's nothing.
  await it.admin.stop()
  await it.site.stop()
  it.admin = await it.openAdmin(it.site.url)
  const off = await ask('get_dashboard', { dashboard: made.id })
  assert.equal(off.blocks.length, 5)
  assert.ok(off.blocks.slice(0, 3).every((one: any) => one.trouble && !one.gives), JSON.stringify(off.blocks))
})

test('a private dashboard isn’t there for anyone else, and only whoever made it decides', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const password = 'correct horse battery'
  const [sam, kim] = [browser(it), browser(it)]
  await sam.post('start', { name: 'Sam Lee', email: 'sam@example.com', password })
  await kim.post('join', { token: (await sam.post('invite_person', { name: 'Kim' })).body.link.split('#')[1], name: 'Kim', email: 'kim@example.com', password })
  const agentOf = async (one: ReturnType<typeof browser>, level: string) => { const { token } = (await one.post('agents', { name: 'Claude', level })).body; return (name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${token}` }) }
  const [sams, kims, looker] = [await agentOf(sam, 'edit'), await agentOf(kim, 'publish'), await agentOf(sam, 'read')]

  const mine = (await sams('save_dashboard', { title: 'Mine', private: true, blocks: [{ show: 'number', data: 'wiblet/live' }] })).body
  assert.deepEqual([mine.private, mine.by, mine.canHide], [true, 'Claude for Sam Lee', true])
  assert.equal((await sam.post('get_dashboard', { dashboard: mine.id })).status, 200, 'whoever it works for has it too')
  assert.equal((await looker('get_dashboard', { dashboard: mine.id })).status, 200)
  assert.equal((await looker('save_dashboard', { title: 'No' })).status, 403)
  for (const other of [(name: string, input: object = {}) => kim.post(name, input), kims]) {
    assert.deepEqual((await other('list_dashboards')).body.dashboards, [])
    for (const [name, input] of [['get_dashboard', {}], ['save_dashboard', { revision: 1, title: 'Hers' }], ['delete_dashboard', {}], ['restore_dashboard', { number: 0 }]] as const) assert.equal((await other(name, { dashboard: mine.id, ...input })).status, 404, name)
  }

  // Once it's for everyone, others change it too, and can't take it for themselves.
  await sams('save_dashboard', { dashboard: mine.id, revision: 1, blocks: [{ show: 'text', text: 'For nobody else' }] })
  await sams('save_dashboard', { dashboard: mine.id, revision: 2, blocks: [] })
  const shared = (await sam.post('save_dashboard', { dashboard: mine.id, revision: 3, private: false })).body
  assert.deepEqual([shared.private, shared.past.length], [false, 0], 'what it said while it was private stays private')
  assert.equal((await kim.post('save_dashboard', { dashboard: mine.id, revision: 4, title: 'Ours' })).body.canHide, false)
  assert.equal((await kim.post('save_dashboard', { dashboard: mine.id, revision: 5, private: true })).status, 403)
  assert.equal((await sam.post('save_dashboard', { dashboard: mine.id, revision: 5, private: true })).body.private, true)
})

test('a plugin’s data is only what it names, and no longer than a page', async (t) => {
  const site = await openWebsite(t, [definePlugin({ name: 'shop', title: 'Shop', settings: { SHOP_KEY: { label: 'a key' } }, data: { stock: { title: 'Stock', description: 'What’s left.', gives: 'rows', input: { size: { type: 'text', description: 'Which', optional: true } }, run: ({ settings }) => ({ columns: ['Item', 'Left'], rows: Array.from({ length: 300 }, (_, index) => [`${settings.SHOP_KEY} ${index}`, index]) }) }, odd: { title: 'Odd', description: 'Goes wrong.', gives: 'number', run: () => ({ value: 0 / 0 }) } } }), forms({ forms: {} })], { SHOP_KEY: 'a-secret-nobody-sees' })
  const { answer } = (await site.ask({ plugin: 'shop', data: 'stock', input: {} })).body
  assert.equal(answer.rows.length, 100)
  assert.ok(!JSON.stringify(answer).includes('a-secret'), 'not even here')
  for (const [plugin, data] of [['shop', 'nothing'], ['shop', 'constructor'], ['other', 'stock']]) assert.equal((await site.ask({ plugin, data, input: {} })).status, 404)
  const odd = await site.ask({ plugin: 'shop', data: 'odd', input: {} })
  assert.deepEqual([odd.status, /meant to give a number/.test(odd.body.message)], [422, true])
  const about = await (await fetch(`${site.url}/_wiblet/site`, { headers: { authorization: 'Bearer key' } })).json() as any
  assert.deepEqual(about.site.plugins[0].data, { stock: { title: 'Stock', description: 'What’s left.', gives: 'rows', input: { size: { type: 'text', description: 'Which', optional: true } } }, odd: { title: 'Odd', description: 'Goes wrong.', gives: 'number' } })
})
