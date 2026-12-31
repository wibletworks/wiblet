// The Email plugin, with a stand-in for Resend. Nothing here reaches the real one, and no email is sent.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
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
