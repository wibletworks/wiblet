// The Email plugin, with a stand-in for Resend. Nothing here reaches the real one, and no email is sent.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { definePage, defineSite } from 'wiblet'
import { email } from 'wiblet/email'
import { defineForm, Form, forms } from 'wiblet/forms'
import { openWebsite, serve } from './website.ts'

const until = async (what: () => Promise<boolean>) => { for (let tries = 0; tries < 200; tries++) { if (await what()) return; await new Promise((done) => setTimeout(done, 30)) } throw new Error('It never happened') }

const contact = () => defineForm({ title: 'Contact', fields: { name: { kind: 'text', label: 'Your name' }, email: { kind: 'email', label: 'Your email address' }, message: { kind: 'longText', label: 'Message' } }, notify: 'office@harbour.example' })
const fill = (url: string) => fetch(`${url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'contact', _page: '/', _at: '1', _more: '', name: 'Ana', email: 'ana@example.com', message: 'Is Friday free?' }) })

test('a form tells someone by email, through whatever sends it', async (t) => {
  const got: { headers: Record<string, unknown>; body: any }[] = []
  const answers = [{ status: 500, body: {} }, { status: 200, body: { id: '1' } }, { status: 403, body: { name: 'validation_error', message: 'The harbour.example domain is not verified.' } }]
  const resend = await serve(t, async (request, response) => {
    let body = ''
    for await (const one of request) body += one
    assert.equal(request.url, '/emails')
    got.push({ headers: request.headers, body: JSON.parse(body) })
    const answer = answers.shift() ?? { status: 200, body: { id: '2' } }
    response.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body))
  })
  const form = contact()
  const site = await openWebsite(t, [forms({ forms: { contact: form } }), email({ from: 'The Harbour <hello@harbour.example>', api: resend })], { RESEND_API_KEY: 're_secret', OTHER: 'x' }, {}, () => createElement(Form, { form }))
  assert.equal((await fill(site.url)).status, 303, 'the visitor doesn’t wait for the email')
  await until(async () => (await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0].email === 'Sent')
  assert.equal(got.length, 2, 'it tries again after a moment’s trouble')
  assert.equal(got[0]!.headers['idempotency-key'], got[1]!.headers['idempotency-key'], 'as the same email')
  assert.equal(got[1]!.headers.authorization, 'Bearer re_secret')
  assert.deepEqual(got[1]!.body, { from: 'The Harbour <hello@harbour.example>', to: ['office@harbour.example'], subject: 'Contact: a new message', text: 'Your name\nAna\n\nYour email address\nana@example.com\n\nMessage\nIs Friday free?\n\nSent from https://harbour.example/', reply_to: 'ana@example.com' })

  // One that Resend refuses is kept, says why, and can go again.
  await fill(site.url)
  await until(async () => /Verify its domain in Resend first/.test((await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0].email))
  assert.match(JSON.stringify((await site.screen('forms')).body), /One answer to “Contact” wasn’t emailed/)
  const { answers: [failed] } = (await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer
  assert.equal((await site.tool('forms', 'send_again', { id: failed.id })).body.answer.email, 'Sent')

  const screen = JSON.stringify((await site.ask({ plugin: 'email', screen: 'settings', owner: true })).body)
  assert.match(screen, /office@harbour\.example/)
  assert.ok(!screen.includes('re_secret') && !screen.includes('Is Friday free'), 'neither the key nor what an email said')
  assert.equal((await site.tool('email', 'send_test', { to: 'not an address' })).status, 422)
  const about = await (await fetch(`${site.url}/_wiblet/site`, { headers: { authorization: 'Bearer key' } })).text()
  assert.match(about, /"RESEND_API_KEY","label":"an API key from Resend that can send","title":"Resend API key",[^{}]*"set":true/)
  assert.ok(!about.includes('re_secret'))
})

test('answers are kept when email isn’t set up, and the admin says so', async (t) => {
  for (const [plugins, why] of [[[], 'No plugin that sends email is set up.'], [[email({ from: 'a@b.example', api: 'http://127.0.0.1:9' })], 'The Resend API key isn’t set']] as const) {
    const site = await openWebsite(t, [forms({ forms: { contact: contact() } }), ...plugins], {})
    await fill(site.url)
    await until(async () => !!(await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0]?.email)
    assert.ok((await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0].email.startsWith(why))
    assert.match(JSON.stringify((await site.screen('forms')).body), new RegExp(`Nobody gets an email about “Contact”.*${why.slice(0, 12)}`))
  }
  const site = await openWebsite(t, [email({ from: 'a@b.example', api: 'http://127.0.0.1:9' })], { RESEND_API_KEY: 'x' }, { test: true })
  assert.match((await site.tool('email', 'send_test', { to: 'a@b.example' })).body.message, /draft website doesn’t send email/)
  assert.throws(() => email({ from: 'The Harbour' }), /can’t send from "The Harbour"/)
})

test('an owner changes who hears about a form and who emails come from, and nobody else can', async (t) => {
  const got: any[] = []
  const resend = await serve(t, async (request, response) => { let body = ''; for await (const one of request) body += one; got.push(JSON.parse(body)); response.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"1"}') })
  const plugins = [forms({ forms: { contact: contact(), quiet: defineForm({ title: 'Quiet', fields: { name: { kind: 'text', label: 'Name' } } }) } }), email({ from: 'The Harbour <hello@harbour.example>', api: resend })]
  const site = await openWebsite(t, plugins, { RESEND_API_KEY: 're_secret' })
  const owner = (plugin: string, tool: string, input: object = {}) => site.ask({ plugin, tool, input, by: 'Olive', owner: true })
  const see = async (plugin: string, page?: string, more: object = {}) => JSON.stringify((await site.ask({ plugin, ...(page ? { page } : { screen: plugin === 'email' ? 'settings' : 'menu' }), params: {}, ...more })).body.blocks)
  const sent = async () => { const before = got.length; await fill(site.url); await until(async () => got.length > before); return got.at(-1) }

  // Someone who isn't an owner sees no addresses and can't change them, whichever admin asks.
  assert.match(await see('forms', 'emails', { owner: true }), /office@harbour\.example/)
  assert.doesNotMatch(await see('forms', 'emails'), /office@harbour\.example|set_recipients/)
  assert.doesNotMatch(await see('email'), /set_sender/)
  for (const [plugin, tool, input] of [['forms', 'set_recipients', { form: 'contact', addresses: 'eve@example.com' }], ['forms', 'stop_emails', { form: 'contact' }], ['forms', 'follow_code', { form: 'contact' }], ['email', 'set_sender', { from: 'eve@example.com' }], ['email', 'follow_code', {}]] as const) {
    for (const more of [{}, { owner: 'yes' }, { owner: false }]) { const { status, body } = await site.ask({ plugin, tool, input, by: 'Eve', ...more }); assert.equal(status, 422); assert.match(body.message, /Only an owner/) }
  }
  assert.deepEqual((await sent()).to, ['office@harbour.example'])

  for (const addresses of ['', ' , ', 'nobody', 'a@b.example\r\nbcc: eve@example.com x', '<a@b.example>', 'a\u202e@b.example', 'a\u200b@b.example', Array.from({ length: 21 }, (_, one) => `a${one}@b.example`).join()]) assert.equal((await owner('forms', 'set_recipients', { form: 'contact', addresses })).status, 422, addresses)
  assert.equal((await owner('forms', 'set_recipients', { form: 'nothing', addresses: 'a@b.example' })).status, 422)
  assert.equal((await owner('forms', 'set_recipients', { form: 'contact', addresses: 'sam@harbour.example, ana@harbour.example,sam@harbour.example' })).status, 200)
  for (const from of ['', 'Sam', 'Sam <sam@harbour.example>\nBcc: eve@example.com', 'a <b@c.example> <d@e.example>', 'Sam <sam\u202e@harbour.example>']) assert.equal((await owner('email', 'set_sender', { from })).status, 422, from)
  await owner('email', 'set_sender', { from: 'The Pier <pier@harbour.example>' })
  const next = await sent()
  assert.deepEqual([next.to, next.from], [['sam@harbour.example', 'ana@harbour.example'], 'The Pier <pier@harbour.example>'])
  const screen = await see('forms', 'emails', { owner: true })
  assert.match(screen, /"In the code","value":"office@harbour\.example"/)
  assert.match(screen, /"sam@harbour\.example, ana@harbour\.example","Olive"/)
  assert.match(await see('email', undefined, { owner: true }), /"The Pier <pier@harbour\.example>","Olive"/)

  // Someone who isn't an owner doesn't get to read them where the emails are listed either.
  for (const seen of [await see('email'), await see('forms', 'emails'), await see('forms'), await see('forms', undefined, { owner: true }), JSON.stringify((await site.tool('email', 'list_sent')).body)]) assert.doesNotMatch(seen, /sam@harbour|office@harbour/)
  assert.match(await see('email'), /2 addresses/)
  // Only a change is a line in the history.
  await owner('forms', 'set_recipients', { form: 'contact', addresses: 'sam@harbour.example ana@harbour.example' })
  await owner('forms', 'follow_code', { form: 'quiet' })
  assert.equal((await see('forms', 'emails', { owner: true })).match(/"Olive"/g)!.length, 1)
  assert.doesNotMatch(await see('forms', 'emails', { owner: true, params: { form: 'quiet' } }), /"Olive"/)

  // With nobody to tell, an answer isn't waiting for an email.
  await owner('forms', 'stop_emails', { form: 'contact' })
  await fill(site.url)
  assert.equal((await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0].email, undefined)
  await owner('forms', 'follow_code', { form: 'contact' })
  await owner('email', 'follow_code')
  const back = await sent()
  assert.deepEqual([back.to, back.from], [['office@harbour.example'], 'The Harbour <hello@harbour.example>'])
  assert.match(await see('forms', 'emails', { owner: true, params: { form: 'quiet' } }), /Nobody\. The answers wait here/)
})

test('several forms keep apart: on one page, on two pages, with the same title, and after one is taken out of the code', async (t) => {
  const got: any[] = []
  const resend = await serve(t, async (request, response) => { let body = ''; for await (const one of request) body += one; got.push(JSON.parse(body)); response.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"1"}') })
  const ask = (title: string, notify: string) => defineForm({ title, notify, fields: { name: { kind: 'text', label: 'Name' }, email: { kind: 'email', label: 'Email' }, message: { kind: 'longText', label: 'Message' } } })
  const make = (withHire: boolean) => {
    const [contact, hire] = [ask('Contact', 'office@harbour.example'), ask('Contact', 'hire@harbour.example')]
    const both = () => createElement('main', null, createElement(Form, { form: contact }), withHire && createElement(Form, { form: hire }))
    return defineSite({ name: 'The Harbour', layout: ({ children }) => createElement('html', null, createElement('head'), createElement('body', null, children)), pages: { home: definePage({ title: 'Home', path: '/', component: both }), about: definePage({ title: 'About', path: '/about', component: () => createElement(Form, { form: contact }) }) }, plugins: [forms({ forms: { contact, ...(withHire && { stageHire: hire }) } }), email({ from: 'The Harbour <hello@harbour.example>', api: resend })] })
  }
  const first = make(true)
  const site = await openWebsite(t, [], { RESEND_API_KEY: 're_secret' }, { load: async () => first })
  const send = (at: string, form: string, page: string, more: object = {}) => fetch(`${at}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: form, _page: page, _at: String(Date.now() - 60_000), _more: '', name: `${form} person`, email: 'ana@example.com', message: `For ${form}`, ...more }) })

  // Both are on the page with ids of their own, and a mistake in one leaves the other alone.
  const html = await (await fetch(site.url)).text()
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.includes('form-contact') && ids.includes('form-stageHire'))
  const wrong = await (await send(site.url, 'stageHire', '/', { message: '' })).text()
  assert.deepEqual([wrong.match(/Fill this in\./g)!.length, wrong.indexOf('id="form-stageHire"') < wrong.indexOf('Fill this in.')], [1, true])

  await fetch(`${site.url}/about`)
  for (const [form, page] of [['contact', '/'], ['contact', '/about'], ['stageHire', '/']] as const) assert.equal((await send(site.url, form, page)).status, 303)
  await until(async () => got.length === 3)
  // Each has its own addresses, and says which one it is although both are called Contact.
  assert.deepEqual(got.map(({ to, subject }) => `${to} ${subject}`).sort(), ['hire@harbour.example Contact (stageHire): a new message', 'office@harbour.example Contact (contact): a new message', 'office@harbour.example Contact (contact): a new message'])
  const see = async (at: typeof site, page?: string, params: object = {}) => (await at.ask({ plugin: 'forms', ...(page ? { page } : { screen: 'menu' }), params, owner: true })).body.blocks as any[]
  const listed = (blocks: any[]) => blocks.find(({ kind }) => kind === 'list').rows.map(({ title, cells }: any) => [title, cells[0].text, cells[2].text, cells[4].text])
  assert.deepEqual(listed(await see(site)).sort(), [['Contact (contact)', '2 pages', '2', 'office@harbour.example'], ['Contact (stageHire)', 'Home', '1', 'hire@harbour.example']])
  assert.deepEqual((await site.tool('forms', 'results', { form: 'contact' })).body.answer.pages, [{ page: '/', answers: 1 }, { page: '/about', answers: 1 }])

  assert.match(JSON.stringify(await see(site, 'form', { form: 'stageHire' })), /"label":"On that page too","value":"Contact \(contact\)"/)
  assert.match(JSON.stringify((await site.screen('forms', 'page', { path: '/about' })).body), /Forms on this page/)

  // The code loses one. What people sent with it is still there to read, download and delete.
  const second = make(false)
  const later = await openWebsite(t, [], { RESEND_API_KEY: 're_secret' }, { load: async () => second, data: site.data, database: site.database })
  await fetch(later.url); await fetch(`${later.url}/about`)
  assert.deepEqual(listed(await see(later)).sort(), [['Contact', '2 pages', '2', 'office@harbour.example'], ['Stage hire', 'Not in the code now', '1', 'Nobody']])
  assert.deepEqual([(await see(later))[0].tabs[0].note, listed(await see(later)).at(-1)[0]], ['1', 'Stage hire'])
  assert.deepEqual((await see(later, 'newest')).find(({ kind }) => kind === 'list').rows.map(({ cells }: any) => cells[0]).sort(), ['Contact', 'Contact', 'Stage hire'])
  const answers = await see(later, 'answers', { form: 'stageHire' })
  assert.deepEqual([answers[0].title, answers[0].tabs.map(({ label }: any) => label), answers[1].title], ['Stage hire', ['Answers', 'Results'], 'This form isn’t in the website’s code any more'])
  const box = answers.find(({ kind }) => kind === 'mailbox')
  assert.deepEqual([box.items[0].title, box.open.said, box.open.acts.map(({ label }: any) => label)], ['stageHire person', 'For stageHire', ['It’s spam', 'Delete']])
  const tool = async (name: string, input: object = {}) => (await later.tool('forms', name, input)).body.answer
  assert.deepEqual((await tool('list_forms')).forms.map(({ form, removed }: any) => [form, removed]), [['contact', undefined], ['stageHire', true]])
  assert.equal((await tool('list_answers', { form: 'stageHire' })).answers.length, 1)
  assert.match((await tool('export_answers', { form: 'stageHire' })).file.text, /"Sent","Page","Name","Email","Message"[^]*"For stageHire"/)
  assert.equal((await send(later.url, 'stageHire', '/')).status, 400, 'nobody can send it now')
  const clear = (form: string, owner: boolean) => later.ask({ plugin: 'forms', tool: 'delete_answers', input: { form }, by: 'Olive', owner })
  assert.deepEqual([(await clear('stageHire', false)).status, (await clear('contact', true)).status, (await clear('stageHire', true)).status], [422, 422, 200])
  assert.equal((await see(later))[0].back, undefined, 'with one left there’s nothing to choose')
  assert.throws(() => { const one = ask('Contact', 'a@b.example'); forms({ forms: { one, two: one } }) }, /“one” and “two” are the same one/)
})

test('with 40 forms, what’s wrong with their emails is said once', async (t) => {
  const all = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`form-${index}`, defineForm({ title: `Form ${index}`, notify: 'office@harbour.example', fields: { name: { kind: 'text', label: 'Name' } } })]))
  const site = await openWebsite(t, [forms({ forms: all })], {})
  for (let index = 0; index < 5; index++) await fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: `form-${index}`, _page: '/', _at: String(Date.now() - 60_000), _more: '', name: 'Ana' }) })
  const [head, notice, list, ...more] = (await site.screen('forms')).body.blocks as any[]
  assert.deepEqual([head.tabs[0].note, notice.title, list.rows.length, more.length], ['40', 'Nobody gets an email about 40 forms', 40, 0])
  // The same once email works, and those that came before it did weren't emailed.
  await site.website.idle()
  const working = await openWebsite(t, [forms({ forms: all }), email({ from: 'a@b.example', api: 'http://127.0.0.1:9' })], { RESEND_API_KEY: 'x' }, { data: site.data, database: site.database })
  const told = ((await working.screen('forms')).body.blocks as any[]).filter(({ kind }) => kind === 'notice')
  assert.deepEqual(told.map(({ title }) => title), ['5 answers to 5 forms weren’t emailed'])
})
