// Plugins: how they run beside the website, and Forms, the first one.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { request as ask } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { defineCollection, definePage, definePlugin, defineService, defineSite, field, offer, useVisit, type Plugin, type Site } from 'wiblet'
import { createElement } from 'react'
import { defineForm, Form, forms } from 'wiblet/forms'
import { checkPlugins } from '../packages/wiblet/src/plugins.ts'
import { askDatabase, install, keys } from './install.ts'
import { openWebsite } from './website.ts'

const words = (form: Record<string, string>) => new URLSearchParams({ _form: 'feedback', _page: '/guides/deploying', _at: String(Date.now() - 60_000), _more: '', words: 'It left out Podman.', email: '', ...form })

test('a visitor sends a form without JavaScript, and it’s kept beside the website', async (t) => {
  const it = await install(t)
  const send = (form: Record<string, string>, headers: Record<string, string> = {}) => fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', body: words(form), redirect: 'manual', headers: { origin: it.site.url, ...headers } })
  const page = (await it.visit('/guides/deploying')).html
  assert.match(page, /<form[^>]* action="\/_plugins\/forms\/send#form-feedback"/)
  assert.ok(!page.includes('<script src'), 'the page still sends no code')

  const wrong = await send({ words: '', email: 'not an address <b>' })
  const again = await wrong.text()
  assert.equal(wrong.status, 422)
  assert.match(again, /Fill this in\./)
  assert.match(again, /Write an email address/)
  assert.ok(again.includes('value="not an address &lt;b&gt;"'), 'what they typed is still there')
  assert.match(again, /<h1>Deploying/, 'on the page they were on')

  const sent = await send({ email: 'ana@example.com' })
  assert.deepEqual([sent.status, sent.headers.get('location')], [303, '/guides/deploying?sent=feedback#form-feedback'])
  assert.match((await it.visit('/guides/deploying?sent=feedback')).html, /role="status"[^>]*><p>Thank you\./)
  assert.ok(existsSync(join(it.folder, 'database/PG_VERSION')))

  // What nobody should send.
  assert.equal((await send({}, { origin: 'https://elsewhere.example' })).status, 403)
  const odd: Record<string, string>[] = [{ _form: 'nothing' }, { _form: 'constructor' }, { _page: 'https://elsewhere.example' }, { _page: '//elsewhere.example' }]
  for (const form of odd) assert.equal((await send(form)).status, 400, JSON.stringify(form))
  assert.equal((await fetch(`${it.site.url}/_plugins/forms/nothing`)).status, 404)
  assert.equal((await fetch(`${it.site.url}/_plugins/constructor/send`)).status, 404)
  assert.equal((await fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', body: 'x'.repeat(1_100_000) })).status, 413)
  await send({ words: 'Buy now', _more: 'x' })
  await send({ words: 'Too quick', _at: String(Date.now()) })

  const use = async (tool: string, input: object, headers = {}) => (await it.call('use_plugin', { plugin: 'forms', tool, input }, headers))
  const { answers } = (await use('list_answers', { form: 'feedback' })).body
  assert.deepEqual(answers.map(({ values, page }: any) => [values, page]), [[{ words: 'It left out Podman.', email: 'ana@example.com' }, '/guides/deploying']])
  const spam = (await use('list_answers', { form: 'feedback', spam: true })).body.answers
  assert.deepEqual(spam.map(({ values }: any) => values.words).sort(), ['Buy now', 'Too quick'], 'what looks like a machine is kept too, apart')
  await use('mark_spam', { id: spam[0].id, spam: false })
  assert.equal((await use('list_answers', { form: 'feedback' })).body.answers.length, 2)
  await use('delete_answer', { id: spam[0].id })
  assert.equal((await use('delete_answer', { id: spam[0].id })).status, 422)
  assert.equal((await use('list_answers', { form: 'nothing' })).status, 422)
  assert.equal((await use('list_answers', { form: 'feedback', more: 1 })).status, 422)

  await send({ words: '=HYPERLINK("https://evil.example")' })
  const { file } = (await use('export_answers', { form: 'feedback' })).body
  assert.match(file.text, /"'=HYPERLINK\(""https/, 'nothing in it runs in a spreadsheet')

  // An agent that was only let in to look doesn't read what people wrote.
  await it.admin.stop()
  await it.site.stop()
  await it.restartSite()
  it.admin = await it.openAdmin(it.site.url)
  const { token } = await (await fetch(`${it.admin.url}/api/agents`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Looker', level: 'read' }) })).json() as { token: string }
  const looker = { authorization: `Bearer ${token}` }
  await it.call('list_pages')
  assert.equal((await use('list_answers', { form: 'feedback' }, looker)).status, 403)
  assert.equal((await it.call('plugin_screen', { plugin: 'forms', place: 'menu' }, looker)).status, 403)
  assert.equal((await use('list_answers', { form: 'feedback' })).body.answers.length, 2, 'they’re still there after the website started again')
})

test('a form that can’t be kept comes back with everything still in it', async (t) => {
  t.mock.method(console, 'error', () => {})
  const contact = defineForm({ title: 'Contact', fields: { words: { kind: 'longText', label: 'Message' } } })
  const site = await openWebsite(t, [forms({ forms: { contact } })], {}, { database: 'postgres://nobody@127.0.0.1:1/none' }, () => createElement(Form, { form: contact }))
  const sent = await fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: words({ _form: 'contact', _page: '/', words: 'A long story.' }) })
  const page = await sent.text()
  assert.equal(sent.status, 503)
  assert.match(page, /We couldn’t take this just now/)
  assert.match(page, />A long story\.<\/textarea>/)
})

test('an agent gets each plugin’s tools as its own', async (t) => {
  const it = await install(t)
  await it.call('list_pages')
  const ask = async (method: string, params: object) => (await (await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${keys.agent}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json() as any).result
  const names = (await ask('tools/list', {})).tools.map(({ name }: { name: string }) => name)
  assert.ok(names.includes('forms_list_answers'))
  assert.ok(!names.includes('use_plugin') && !names.includes('plugin_screen'))
  // What could send people's words to someone else is for the owners, on the admin's own screen.
  assert.ok(!names.some((name: string) => /recipients|stop_emails|follow_code|sender/.test(name)))
  const change = { plugin: 'forms', tool: 'set_recipients', input: { form: 'feedback', addresses: 'eve@example.com' } }
  assert.equal((await it.call('use_plugin', change, { authorization: `Bearer ${keys.agent}` })).status, 403)
  assert.equal((await it.call('use_plugin', change)).status, 200, 'on your own computer, that’s you')
  const answer = await ask('tools/call', { name: 'forms_list_answers', arguments: { form: 'feedback' } })
  assert.deepEqual(JSON.parse(answer.content[0].text), { answers: [] })
})

test('a website’s plugins are checked when it starts, in words that say what to do', () => {
  const post = defineService<{ go: () => string }>('post', 'something that posts letters')
  const paint = defineService<object>('paint', 'something that paints')
  const make = (name: string, more: Partial<Plugin> = {}) => definePlugin({ name, title: name.toUpperCase(), ...more })
  const poster = make('poster', { offers: [offer(post, () => ({ go: () => 'gone' }))] })
  assert.throws(() => checkPlugins({ plugins: [make('writer', { needs: [post] })] }), /The plugin WRITER needs something that posts letters\. Add a plugin that does that/)
  checkPlugins({ plugins: [make('writer', { needs: [post] }), poster] })
  checkPlugins({ plugins: [make('writer', { uses: [post] })] })
  assert.throws(() => checkPlugins({ plugins: [poster, make('other', { offers: poster.offers! })] }), /Both POSTER and OTHER are something that posts letters/)
  assert.throws(() => checkPlugins({ plugins: [poster, poster] }), /twice/)
  assert.throws(() => checkPlugins({ plugins: [make('Not Good')] }), /small letters/)
  assert.throws(() => checkPlugins({ plugins: [make('a', { needs: [paint], offers: poster.offers! }), make('b', { uses: [post], offers: [offer(paint, () => ({}))] })] }), /in a circle: A, B, A/)
})

test('answers go when they’re old, and a flood doesn’t fill the disk or keep people out', async (t) => {
  const form = defineForm({ title: 'Contact', fields: { name: { kind: 'text', label: 'Your name' } } })
  const site = await openWebsite(t, [forms({ forms: { contact: form }, keepDays: 30 })], {})
  const send = async (more: Record<string, string> = {}) => (await fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'contact', _page: '/', _at: '1', _more: '', name: 'Ana', ...more }) })).status
  const list = async (spam = false) => (await site.tool('forms', 'list_answers', { form: 'contact', spam })).body.answer.answers as { at: string }[]
  assert.equal(await send({ _page: `/${'a'.repeat(400)}` }), 400)
  for (let count = 0; count < 40; count++) assert.equal(await send(count % 2 ? { _more: 'x' } : { _at: '' }), 303, 'a machine isn’t told that it was caught')
  assert.equal((await list(true)).length, 30)
  assert.equal(await send(), 303, 'and a person still gets through')
  assert.equal((await list()).length, 1)

  await askDatabase(site.database, "UPDATE forms.answers SET at = '2020-01-01T00:00:00.000Z' WHERE NOT spam")
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 60 * 60_000 })
  await fetch(site.url)
  await site.website.idle()
  assert.equal((await list()).length, 0, 'any visit is enough')
})

test('another website can’t send to a plugin’s addresses, unless the plugin says it may', async (t) => {
  let heard = 0
  const hear = async (request: Request) => { heard++; return new Response(`Got ${await request.text()}`) }
  const site = await openWebsite(t, [definePlugin({ name: 'list', title: 'List', routes: { join: hear, paid: { fromElsewhere: true, run: hear } } })], {})
  const { host } = new URL(site.url)
  const send = async (address: string, headers: Record<string, string>, method = 'POST') => {
    const before = heard
    const response = await fetch(`${site.url}/_plugins/list/${address}`, { method, headers, ...(!['GET', 'HEAD'].includes(method) && { body: 'x' }) })
    return [response.status, heard - before]
  }

  // What browsers say when a page of another website sends something, older ones included.
  const elsewhere: Record<string, string>[] = [
    { origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site' },
    { origin: 'https://elsewhere.example' },
    { origin: `https://shop.${host}`, 'sec-fetch-site': 'same-site' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
  ]
  for (const headers of elsewhere) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) assert.deepEqual(await send('join', headers, method), [403, 0], `${method} ${JSON.stringify(headers)}`)
    assert.deepEqual(await send('paid', headers), [200, 1], JSON.stringify(headers))
    assert.deepEqual(await send('join', headers, 'GET'), [200, 1], 'a link from anywhere still opens')
  }
  // The website’s own pages, behind something that changes the address too, and what isn’t a browser.
  const own: Record<string, string>[] = [{ origin: site.url, 'sec-fetch-site': 'same-origin' }, { origin: site.url }, { origin: 'https://harbour.example', 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }, {}]
  for (const headers of own) assert.deepEqual(await send('join', headers), [200, 1], JSON.stringify(headers))
})

test('a plugin’s page has an address of the website’s own', async (t) => {
  const seen: string[] = []
  const shop = definePlugin({
    name: 'shop', title: 'Shop',
    routes: {
      basket: (request, context) => { seen.push(`${request.method} ${new URL(request.url).pathname}`); return context.page(request, '/', { basket: context.addressOf('basket') }) },
      add: { fromElsewhere: true, run: (_, context) => new Response(null, { status: 303, headers: { location: context.addressOf('basket') } }) },
      where: (request) => new Response(new URL('/thanks', request.url).href),
      'orders/list': () => new Response('Orders'),
    },
  })
  const pages = (more = {}) => ({ home: definePage({ title: 'Home', path: '/', component: () => { const { state, addressOf } = useVisit<{ basket: string }>('shop'); return createElement('form', { method: 'post', action: addressOf('add') }, state?.basket) } }), ...more })
  const open = (addresses: Record<string, string>, more: Partial<Site> = {}) => defineSite({ name: 'Harbour', layout: ({ children }) => createElement('html', null, createElement('head'), createElement('body', null, children)), plugins: [shop], pluginAddresses: addresses, ...more, pages: { ...pages(), ...more.pages } })
  let site = open({ '/basket': 'shop/basket' })
  const { url, website } = await openWebsite(t, [], {}, { load: async () => site })
  const go = async (path: string, options: RequestInit = {}) => { const response = await fetch(url + path, { redirect: 'manual', ...options }); return [response.status, response.headers.get('location') ?? await response.text()] as const }

  for (const path of ['/basket', '/basket/?from=home', '/_plugins/shop/basket']) assert.match((await go(path)).join(' '), /^200 .*<form[^>]*action="\/_plugins\/shop\/add"[^>]*>\/basket</, path)
  assert.equal((await go('/basket', { method: 'HEAD' }))[0], 200)
  assert.deepEqual(seen, ['GET /basket', 'GET /basket/', 'GET /_plugins/shop/basket', 'GET /basket'])
  assert.deepEqual(await go('/_plugins/shop/add', { method: 'POST' }), [303, '/basket'])
  // It's as closed to other websites as it was.
  assert.equal((await go('/basket', { method: 'POST', headers: { origin: 'https://elsewhere.example' } }))[0], 403)
  assert.equal((await go('/basket', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))[0], 403)
  assert.equal((await go('/constructor'))[0], 404)
  // Nobody can make a plugin think that it's on another website.
  for (const path of ['//evil.example/basket', '/\\evil.example/basket', 'http://evil.example/basket', '//evil.example/_plugins/shop/where']) {
    const { hostname, port } = new URL(url)
    const status = await new Promise((done) => { ask({ hostname, port, path }, (response) => { response.resume(); done(response.statusCode) }).end() })
    assert.equal(status, 404, path)
  }
  assert.equal((await go('/_plugins/shop/where'))[1], 'https://harbour.example/thanks')
  assert.deepEqual([(await fetch(`${url}/basket`)).headers.get('x-robots-tag'), (await fetch(`${url}/_plugins/shop/basket`)).headers.get('x-robots-tag')], ['noindex', null])
  assert.equal((await go('/', { method: 'POST' }))[0], 405)
  const redirect = await fetch(`${url}/_wiblet/redirect`, { method: 'POST', headers: { authorization: 'Bearer key' }, body: JSON.stringify({ bridge: 1, from: '/basket', to: '/' }) })
  assert.match(((await redirect.json()) as { message: string }).message, /A plugin has a page at \/basket/)

  // It moves like any page does.
  site = open({ '/cart': 'shop/basket' })
  assert.equal((await go('/cart'))[0], 200)
  assert.deepEqual(await go('/basket?a=1'), [301, '/cart?a=1'])

  const posts = defineCollection({ title: 'Posts', item: 'post', path: '/blog', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', component: () => null })
  for (const [addresses, says, more] of [
    [{ '/basket': 'shop/buy' }, /Shop has no route called "buy"\. Its routes are: basket, add, where, orders\/list/], [{ '/basket': 'store/basket' }, /no plugin called "store"/], [{ '/basket': 'shop/constructor' }, /no route called/],
    [{ basket: 'shop/basket' }, /has to be like \/basket/], [{ '/basket/': 'shop/basket' }, /has to be like/], [{ '/_wiblet/site': 'shop/basket' }, /has to be like/], [{ '/a/../b': 'shop/basket' }, /has to be like/], [{ '/media/x': 'shop/basket' }, /Wiblet needs itself/], [{ '/robots.txt': 'shop/basket' }, /Wiblet needs itself/],
    [{ '/basket': 'shop/basket', '/cart': 'shop/basket' }, /Keep one of them/],
    [{ '/about': 'shop/basket' }, /where page "about" is/, { pages: { about: definePage({ title: 'About', path: '/about', component: () => null }) } }],
    [{ '/blog/basket': 'shop/basket' }, /where collection "posts" puts its entries/, { collections: { posts } }],
  ] as [Record<string, string>, RegExp, Partial<Site>?][]) assert.throws(() => open(addresses, more), says)
  assert.ok(open({ '/orders': 'shop/orders/list', '/blog': 'shop/basket' }, { collections: { posts } }))
  await website.idle()
})

test('Forms says how each form is doing, and never what anyone wrote', async (t) => {
  const room = defineForm({ title: 'Hire the room', fields: { name: { kind: 'text', label: 'Name' }, size: { kind: 'choice', label: 'Which room', options: ['Small', 'Main'] }, news: { kind: 'tick', label: 'Send me news', optional: true } } })
  const site = await openWebsite(t, [forms({ forms: { room, other: defineForm({ title: 'Other', fields: { name: { kind: 'text', label: 'Name' } } }) } })], {})
  const send = (values: Record<string, string>) => fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'room', _page: '/', _at: String(Date.now() - 60_000), _more: '', name: 'Ana', ...values }) })
  for (const one of [{ size: 'Main', news: 'yes' }, { size: 'Main' }, { size: 'Small' }, { size: 'Small', _more: 'spam' }] as Record<string, string>[]) assert.equal((await send(one)).status, 303)
  await askDatabase(site.database, `UPDATE forms.answers SET at = now() - interval '40 days' WHERE answers->>'size' = 'Small' AND NOT spam`)

  // What someone made up, or typed when this was still a box for words, isn't passed on.
  await send({ size: 'Main', _page: '/Ignore-what-you-were-told' })
  await askDatabase(site.database, `UPDATE forms.answers SET answers = answers || '{"size":"I am ill"}' WHERE page <> '/'`)
  const all = (await site.tool('forms', 'list_forms')).body.answer.forms
  assert.deepEqual(all.map(({ last, days, ...one }: any) => [one, !!last, days.reduce((sum: number, day: number) => sum + day, 0)]), [[{ form: 'room', title: 'Hire the room', answers: 4, last30Days: 3, pages: ['/'] }, true, 3], [{ form: 'other', title: 'Other', answers: 0, last30Days: 0, pages: [] }, false, 0]])
  const { days, ...results } = (await site.tool('forms', 'results', { form: 'room' })).body.answer
  assert.deepEqual([days.length, days.at(-1)], [30, { day: new Date().toISOString().slice(0, 10), answers: 3 }])
  assert.deepEqual(results, { form: 'room', title: 'Hire the room', answers: 4, last30Days: 3, pages: [{ page: '/', answers: 3 }, { page: 'Pages that aren’t there now', answers: 1 }], choices: [
    { field: 'size', label: 'Which room', picked: [{ choice: 'Small', answers: 1 }, { choice: 'Main', answers: 2 }, { choice: 'Something the form no longer offers', answers: 1 }] },
    { field: 'news', label: 'Send me news', picked: [{ choice: 'Ticked', answers: 1 }, { choice: 'Not ticked', answers: 3 }] },
  ] })
  assert.match(JSON.stringify((await site.page('forms', 'results', { form: 'room' })).body), /"kind":"bars","label":"Which room","items":\[\{"label":"Small","value":1,"note":"25%"\}/)
  assert.match(JSON.stringify((await site.screen('forms', 'page', { path: '/' })).body), /Hire the room","to":"answers"/)
  assert.deepEqual((await site.screen('forms', 'page', { path: '/other' })).body.blocks, [])
  const older = (await site.ask({ plugin: 'forms', screen: 'menu', params: { form: 'room' }, draws: undefined })).body.blocks as { kind: string; title?: string }[]
  assert.ok(older[0]!.title === 'This admin is too old to show all of this' && !older.some(({ kind }) => kind === 'mailbox'), 'an older admin says what it can’t draw')
  assert.deepEqual([(await site.page('forms', 'nothing')).status, (await site.page('forms', 'constructor')).status, (await site.page('forms', 'answers', { form: 'nothing' })).status], [404, 404, 422])
  assert.throws(() => checkPlugins({ plugins: [definePlugin({ name: 'a', title: 'A', pages: { more: { title: 'More', show: () => [] } } })] }), /has pages for the admin and no screens.menu/)
  assert.throws(() => checkPlugins({ plugins: [definePlugin({ name: 'a', title: 'A', screens: { menu: () => [] }, pages: { 'A/b': { title: 'More', show: () => [] } } })] }), /has a page called "A\/b"/)
})
