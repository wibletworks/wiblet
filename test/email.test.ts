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
  assert.match(JSON.stringify((await site.screen('forms')).body), /One answer wasn’t emailed/)
  const { answers: [failed] } = (await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer
  assert.equal((await site.tool('forms', 'send_again', { id: failed.id })).body.answer.email, 'Sent')

  const screen = JSON.stringify((await site.screen('email')).body)
  assert.match(screen, /office@harbour\.example/)
  assert.ok(!screen.includes('re_secret') && !screen.includes('Is Friday free'), 'neither the key nor what an email said')
  assert.equal((await site.tool('email', 'send_test', { to: 'not an address' })).status, 422)
  const about = await (await fetch(`${site.url}/_wiblet/site`, { headers: { authorization: 'Bearer key' } })).text()
  assert.match(about, /"RESEND_API_KEY","label":"an API key from Resend that can send","set":true/)
  assert.ok(!about.includes('re_secret'))
})

test('answers are kept when email isn’t set up, and the admin says so', async (t) => {
  for (const [plugins, why] of [[[], 'No plugin that sends email is set up.'], [[email({ from: 'a@b.example', api: 'http://127.0.0.1:9' })], 'RESEND_API_KEY isn’t set']] as const) {
    const site = await openWebsite(t, [forms({ forms: { contact: contact() } }), ...plugins], {})
    await fill(site.url)
    await until(async () => !!(await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0]?.email)
    assert.ok((await site.tool('forms', 'list_answers', { form: 'contact' })).body.answer.answers[0].email.startsWith(why))
    assert.match(JSON.stringify((await site.screen('forms')).body), new RegExp(`Nobody gets an email about these.*${why.slice(0, 12)}`))
  }
  const site = await openWebsite(t, [email({ from: 'a@b.example', api: 'http://127.0.0.1:9' })], { RESEND_API_KEY: 'x' }, { test: true })
  assert.match((await site.tool('email', 'send_test', { to: 'a@b.example' })).body.message, /test website doesn’t send email/)
  assert.throws(() => email({ from: 'The Harbour' }), /can’t send from "The Harbour"/)
})
