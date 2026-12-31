// Dashboards: what one can show, who sees it, and that a mistake can be taken back.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { definePlugin, periodOf } from 'wiblet'
import { defineForm, forms } from 'wiblet/forms'
import { browser } from './browser.ts'
import { askDatabase, install } from './install.ts'
import { shop } from './shop.ts'
import { openWebsite } from './website.ts'

const send = (url: string, form: object) => fetch(`${url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _page: '/', _at: String(Date.now() - 60_000), _more: '', name: 'Ana', ...form }) })

test('an agent builds a dashboard from what there is, and it shows what’s so now', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const ask = async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const { data } = await ask('list_data')
  assert.deepEqual(data.filter(({ from }: any) => from === 'Forms').map((one: any) => [one.data, one.gives, one.show]), [['forms/answers', 'number', ['number']], ['forms/each_day', 'days', ['chart']], ['forms/choices', 'rows', ['table', 'bars']], ['forms/forms', 'rows', ['table', 'bars']], ['forms/sent_from', 'rows', ['table', 'bars']]])
  assert.ok(Object.hasOwn(data.find((one: any) => one.data === 'forms/answers').input, 'before'))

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
  await wrong([{ show: 'table', data: 'forms/choices' }], /forms\/choices: form: /)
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

test('people pick something at the top, and the parts that go by it follow', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const ask = async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  await send(it.site.url, { _form: 'hire' })
  const days = { name: 'days', title: 'Period', options: [7, 30, 365].map((value) => ({ value, title: `${value} days` })), start: 30 }
  const form = { name: 'form', title: 'Form', options: [{ value: null, title: 'All' }, { value: 'hire', title: 'Hire' }, { value: 'play', title: 'Play' }], start: null }
  const made = await ask('save_dashboard', { title: 'Forms', filters: [days, form], blocks: [
    { id: 'sent', show: 'number', data: 'forms/answers', input: { form: { filter: 'form' } } }, { show: 'chart', data: 'forms/each_day', input: { days: 14 } }, { show: 'table', data: 'forms/forms' }, { show: 'text', text: 'Hello' },
  ] })
  assert.deepEqual(made.blocks.map((one: any) => one.id), ['sent', 'each-day', 'forms', 'text'], 'a part without a name gets one')
  assert.deepEqual([made.filters, made.blocks[0].gives, made.blocks[1].gives.points.length], [[days, form], { value: 1, note: 'last 30 days' }, 14])
  const picked = await ask('get_dashboard', { dashboard: made.id, pick: { days: '7', form: 'play' } })
  assert.deepEqual([picked.blocks[0].gives, picked.blocks[1].gives.points.length, picked.blocks[2].gives.columns[1]], [{ value: 0, note: 'last 7 days' }, 14, 'Last 7 days'])
  assert.equal((await ask('get_dashboard', { dashboard: made.id })).blocks[0].gives.value, 1, 'and it stays so for nobody else')
  for (const [pick, says] of [[{ days: 8 }, /Period can’t be 8\. It can be: 7, 30, 365/], [{ page: '/' }, /no filter called "page"\. It has: days, form/]] as const) { const { status, body } = await it.call('get_dashboard', { dashboard: made.id, pick }); assert.equal(status, 422); assert.match(body.message, says) }

  // Whatever someone could pick has to work.
  const wrong = async (change: object, says: RegExp) => { const { status, body } = await it.call('save_dashboard', { dashboard: made.id, revision: 1, ...change }); assert.equal(status, 422, JSON.stringify(body)); assert.match(body.message, says) }
  const plain = { show: 'number', data: 'wiblet/live' }
  await wrong({ filters: [days], blocks: [plain] }, /Nothing goes by the filter Period/)
  await wrong({ filters: [form], blocks: [{ show: 'number', data: 'forms/answers' }] }, /Nothing goes by the filter Form\. Give a part \{"filter": "form"\}/)
  await wrong({ filters: [days], blocks: [{ show: 'number', data: 'forms/answers', input: { form: { filter: 'form' } } }] }, /goes by a filter called form, and there isn’t one/)
  await wrong({ filters: [{ ...days, start: 90 }] }, /Period opens on 90, and that isn’t one of its options/)
  await wrong({ filters: [{ ...days, options: [...days.options, { value: 730, title: 'Two years' }] }, form] }, /Number 1 on the dashboard, with Period: Two years: days has to be a whole number from 1 to 365/)
  await wrong({ filters: [form], blocks: [{ show: 'bars', data: 'forms/choices', input: { form: { filter: 'form' }, field: 'when' } }] }, /forms\/choices: form: /)
  await wrong({ blocks: [{ id: 'one', ...plain }, { id: 'one', ...plain }] }, /two parts with the id one/)

  // An agent changes one part and leaves the rest.
  const change = (revision: number, ...changes: object[]) => it.call('change_dashboard', { dashboard: made.id, revision, changes })
  const { body: next } = await change(1, { change: 'sent', to: { title: 'Sent', input: null } }, { add: { show: 'number', data: 'wiblet/live' }, before: 'each-day' }, { move: 'text', before: 'sent' }, { remove: 'forms' }, { filters: [days] })
  assert.deepEqual(next.blocks.map((one: any) => one.id), ['text', 'sent', 'live', 'each-day'])
  assert.deepEqual([next.blocks[1].title, next.blocks[1].input, next.filters.length, next.revision], ['Sent', undefined, 1, 2])
  assert.match((await change(2, { remove: 'forms' })).body.message, /no part with the id forms\. There’s: text, sent, live, each-day/)
  assert.equal((await change(1, { remove: 'text' })).status, 409)
  // Without the last part that goes by it, there's nothing left to pick.
  assert.deepEqual((await change(2, { remove: 'sent' })).body.filters, [])
  const back = await ask('restore_dashboard', { dashboard: made.id, number: 1, revision: 3 })
  assert.deepEqual([back.filters, back.blocks.length], [[days, form], 4], 'going back brings the filters back too')
})

test('a part shows the days before beside its own, or says why it can’t', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const admin = await it.openAdmin((await openWebsite(t, [shop()], {})).url, 'shop', 'key')
  t.after(() => admin.stop())
  const call = async (name: string, input: object) => { const response = await fetch(`${admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }); return { status: response.status, body: await response.json() as any } }
  const days = { name: 'days', title: 'Period', options: [7, 30, 60].map((value) => ({ value, title: `${value} days` })), start: 30 }
  const { body: { id, blocks } } = await call('save_dashboard', { title: 'Compared', filters: [days], blocks: [{ show: 'number', data: 'shop/sold', compare: true }, { show: 'chart', data: 'shop/each_day', compare: true }, { show: 'bars', data: 'shop/things', compare: true }] })
  assert.deepEqual([blocks[0].gives, blocks[0].was], [{ value: 30, note: 'last 30 days' }, { value: 50, note: 'the 30 days before that' }])
  assert.deepEqual([blocks[1].gives.points.length, blocks[1].was.points.length, Date.parse(blocks[1].gives.points[0].at) - Date.parse(blocks[1].was.points.at(-1).at)], [30, 30, 86_400_000])
  assert.deepEqual([blocks[2].gives.rows, blocks[2].was.rows], [[['Hat', 30], ['Scarf', 1]], [['Hat', 50]]])

  // It still shows what there is when there's nothing that old.
  const { body: longer } = await call('get_dashboard', { dashboard: id, pick: { days: 60 } })
  assert.deepEqual([longer.blocks[0].gives.value, longer.blocks[0].was, longer.blocks[0].alone], [80, undefined, 'This only goes back 60 days, so there’s nothing to compare the last 60 days with.'])
  // One number as a percentage of another, over the same days.
  const save = async (block: object, filters: object[] = []) => (await call('save_dashboard', { title: 'Share', filters, blocks: [{ show: 'number', data: 'shop/sold', ...block }] })).body
  assert.deepEqual((await save({ input: { days: 10 }, of: { data: 'shop/sold', input: { days: 40 } } })).blocks[0], { id: 'sold', show: 'number', data: 'shop/sold', input: { days: 10 }, of: { data: 'shop/sold', input: { days: 40 } }, title: 'Sold out of Sold', gives: { value: 25, note: '10 of 40, last 10 days' } })
  const { blocks: [share] } = await save({ of: { data: 'shop/visitors' }, compare: true }, [{ ...days, start: 7 }])
  assert.deepEqual([share.gives, share.was], [{ value: 10, note: '7 of 70, last 7 days' }, { value: 10, note: '7 of 70, the 7 days before that' }], 'both go by what’s picked')
  assert.match((await save({ of: { data: 'wiblet/live', input: {} } })).blocks[0].gives.note, /^30 of \d+, last 30 days$/)
  assert.match((await save({ of: { data: 'shop/nobody' } })).blocks[0].trouble, /Nobody is 0, so nothing can be a percentage of it/)
  assert.match((await save({ of: { data: 'shop/things' } })).message, /can’t be a percentage of shop\/things, because that isn’t one number/)
  assert.match((await save({ show: 'chart', data: 'shop/each_day', of: { data: 'shop/sold' } })).message, /only a number can be a percentage/)

  for (const [data, says] of [['wiblet/live', /wiblet\/live can’t look at an earlier period/], ['shop/ever', /Give shop\/ever a number of days/]] as const) {
    const { status, body } = await call('save_dashboard', { title: 'No', blocks: [{ show: 'number', data, compare: true }] })
    assert.deepEqual([status, says.test(body.message)], [422, true], body.message)
  }
})

test('data can look at an earlier period, and says so when there’s nothing that old', async (t) => {
  for (const [given, days, before, note] of [[{}, 30, 0, 'last 30 days'], [{ days: 1 }, 1, 0, 'last day'], [{ days: 7, before: 7 }, 7, 7, 'the 7 days before that'], [{ days: 7, before: 1 }, 7, 1, '7 days, up to 1 day ago']] as const) {
    const period = periodOf(given, { until: Date.parse('2026-12-31T06:00:00Z') })
    assert.deepEqual([period.days, period.before, period.note, period.each.length], [days, before, note, days])
    assert.equal(period.each.at(-1), new Date(Date.parse('2026-12-31') - before * 86_400_000).toISOString().slice(0, 10))
  }
  for (const given of [{ days: 0 }, { days: 1.5 }, { days: 366 }, { days: '7' }]) assert.throws(() => periodOf(given), /days has to be a whole number from 1 to 365/)
  for (const given of [{ before: -1 }, { before: '7' }]) assert.throws(() => periodOf(given), /before has to be/)

  const name = { kind: 'text', label: 'Name' } as const
  const site = await openWebsite(t, [forms({ keepDays: 60, forms: { hire: defineForm({ title: 'Hire', fields: { name, why: { kind: 'choice', label: 'Why?', options: ['Wedding', 'Gig'] } } }), ask: defineForm({ title: 'Ask', fields: { name } }) } })], {})
  const data = async (name: string, input: object = {}) => { const { status, body } = await site.ask({ plugin: 'forms', data: name, input }); return status === 200 ? body.answer : body.message }
  await data('answers')
  let made = 0
  const add = (form: string, page: string, daysAgo: number, answers: object = {}) => askDatabase(site.database, `INSERT INTO forms.answers (id, form, at, page, answers) VALUES ('${++made}', '${form}', now() - interval '${daysAgo} days', '${page}', '${JSON.stringify(answers)}')`)
  await add('hire', '/', 1, { why: 'Gig' }); await add('hire', '/', 6, { why: 'Wedding' }); await add('hire', '/gone', 10, { why: 'Wedding' }); await add('ask', '/', 2)
  assert.deepEqual(await data('answers', { days: 7 }), { value: 3, note: 'last 7 days' })
  assert.deepEqual(await data('answers', { days: 7, before: 7, form: 'hire' }), { value: 1, note: 'the 7 days before that' })
  assert.equal((await data('answers', { form: 'hire', page: '/' })).value, 2)
  assert.match(await data('answers', { page: '/hier' }), /no page at “\/hier”/)
  assert.deepEqual((await data('each_day', { days: 3 })).points.map((one: any) => one.value), [1, 1, 0])
  assert.deepEqual((await data('sent_from', { form: 'hire' })).rows, [['/', 2], ['Pages that aren’t there now', 1]])
  assert.deepEqual((await data('choices', { form: 'hire', field: 'why' })).rows, [['Wedding', 2], ['Gig', 1]])
  assert.deepEqual((await data('choices', { form: 'hire', field: 'why', days: 7 })).rows, [['Wedding', 1], ['Gig', 1]])
  assert.deepEqual(await data('forms', { days: 7, before: 7 }), { columns: ['Form', 'The 7 days before that', 'In all'], rows: [['Hire', 1, 3], ['Ask', 0, 1]] })
  assert.match(await data('answers', { days: 60, before: 60 }), /only goes back 60 days, and 60 days with before 60 needs 120/)
  assert.match(await data('answers', { days: 90 }), /only goes back 60 days, and that needs 90/)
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
