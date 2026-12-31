// The captcha that a form can have, with a stand-in for Cloudflare. Nothing here reaches the real one.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { JSDOM } from 'jsdom'
import { createElement as h, Fragment } from 'react'
import { defineForm, Form, forms, useForm } from 'wiblet/forms'
import { install } from './install.ts'
import { openWebsite, serve } from './website.ts'

const KEYS = { TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key' }
/** Answers as Cloudflare says it does. A token works once, and anyone can ask about one that isn’t there. */
async function cloudflare(t: TestContext) {
  const [good, used, asked] = [new Set<string>(), new Set<string>(), [] as string[]]
  const it = { away: false, slow: 0, fault: false }
  const url = await serve(t, async (request, response) => {
    let body = ''
    for await (const one of request) body += one
    const { secret, response: token } = JSON.parse(body) as { secret: string; response: string }
    asked.push(token)
    if (it.away) return void response.writeHead(502).end('<html>Bad gateway</html>')
    const wrong = secret !== KEYS.TURNSTILE_SECRET_KEY ? 'invalid-input-secret' : it.fault ? 'internal-error' : used.has(token) ? 'timeout-or-duplicate' : !good.has(token) ? 'invalid-input-response' : undefined
    if (!wrong) used.add(token)
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ success: !wrong, 'error-codes': wrong ? [wrong] : [] }))
  })
  return Object.assign(it, { url, asked, give: (token: string) => { good.add(token); return token } })
}
const contact = (more = {}) => defineForm({ title: 'Contact', fields: { message: { kind: 'longText', label: 'Message' } }, captcha: true, ...more })
async function open(t: TestContext, env: Record<string, string> = KEYS, more = {}) {
  const its = await cloudflare(t)
  const [form, other] = [contact(more), defineForm({ title: 'Other', fields: { name: { kind: 'text', label: 'Name' } } })]
  const site = await openWebsite(t, [forms({ forms: { contact: form, other }, api: its.url })], env, {}, () => h(Fragment, null, h(Form, { form }), h(Form, { form: other })))
  const send = async (token?: string, values: Record<string, string> = {}) => {
    const response = await fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'contact', _page: '/', _at: String(Date.now() - 60_000), _more: '', message: 'Is Friday free?', ...(token !== undefined && { 'cf-turnstile-response': token }), ...values }) })
    return { status: response.status, html: await response.text() }
  }
  const kept = async (spam = false) => (await site.tool('forms', 'list_answers', { form: 'contact', spam })).body.answer.answers.length as number
  const admin = async () => JSON.stringify((await site.screen('forms')).body)
  return { its, site, send, kept, admin }
}

test('with a captcha, only what Cloudflare says a person sent is kept, and each token works once', async (t) => {
  const { its, site, send, kept, admin } = await open(t)
  assert.equal((await send(its.give('one'))).status, 303)
  assert.equal(await kept(), 1)
  // Used already, made up, left out, and far too long.
  for (const token of ['one', 'made-up', undefined, '', 'x'.repeat(3000)]) {
    const { status, html } = await send(token)
    assert.equal(status, 422, String(token).slice(0, 20))
    assert.match(html, /We couldn’t tell that a person is sending this/)
    assert.ok(html.includes('Is Friday free?</textarea>') && html.includes('data-captcha'), 'what they wrote is there, with a new check')
  }
  assert.ok(!its.asked.some((token) => token.length > 2048))
  assert.equal(await kept(), 1)
  assert.equal((await send(its.give('two'))).status, 303, 'the same person can try again')

  // A mistake in the form is said first, so the token isn’t used up by it. What looks like a machine still goes with the spam, as before.
  const before = its.asked.length
  assert.match((await send(its.give('three'), { message: '' })).html, /Fill this in/)
  assert.equal((await send(undefined, { _more: 'x' })).status, 303)
  assert.deepEqual([its.asked.length, await kept(), await kept(true)], [before, 2, 1])
  assert.equal((await send('three')).status, 303)
  assert.ok(!(await admin()).includes('captcha on'), 'nothing’s wrong')

  // A form without one isn’t asked.
  assert.equal((await fetch(`${site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'other', _page: '/', _at: '1', name: 'Ana' }) })).status, 303)
  assert.ok(!JSON.stringify((await site.page('forms', 'form', { form: 'contact' }, true)).body).includes('secret-key'))
  const about = await (await fetch(`${site.url}/_wiblet/site`, { headers: { authorization: 'Bearer key' } })).text()
  assert.ok(about.includes('"value":"site-key"') && !about.includes('secret-key'))
})

test('when it can’t check, the form works without it, and the admin says what’s wrong', async (t) => {
  await t.test('a key is missing', async (t) => {
    const { its, site, send, kept, admin } = await open(t, { TURNSTILE_SITE_KEY: 'site-key' })
    assert.equal((await send()).status, 303)
    assert.deepEqual([await kept(), its.asked], [1, []])
    assert.match(await admin(), /The captcha on “Contact” isn’t working yet","text":"The Turnstile secret key isn’t set\. Until then the form works without it\.","secrets":true/)
    assert.ok(!(await (await fetch(site.url)).text()).includes('api.js'), 'nothing loads from Cloudflare')
  })
  await t.test('the secret key is wrong', async (t) => {
    const { its, send, kept, admin } = await open(t, { ...KEYS, TURNSTILE_SECRET_KEY: 'another' })
    assert.equal((await send(its.give('one'))).status, 303)
    assert.equal((await send()).status, 303)
    assert.equal(await kept(), 2)
    assert.match(await admin(), /Cloudflare doesn’t know the Turnstile secret key/)
  })
  await t.test('Cloudflare is away, or has a fault', async (t) => {
    const { its, send, kept, admin } = await open(t)
    its.away = true
    assert.deepEqual([(await send('any')).status, (await send()).status, await kept()], [303, 303, 2])
    assert.match(await admin(), /Cloudflare can’t be reached just now/)
  })
  await t.test('a fault with one token doesn’t open the door while the rest works', async (t) => {
    const { its, send, kept } = await open(t)
    assert.equal((await send()).status, 422)
    its.fault = true
    assert.equal((await send('odd')).status, 422)
    assert.equal(await kept(), 0)
  })
  await t.test('nobody gets through', async (t) => {
    const { its, send, admin } = await open(t)
    for (let count = 0; count < 5; count++) await send(`from-another-widget-${count}`)
    assert.match(await admin(), /The captcha on “Contact” hasn’t let anyone through yet/)
    await send(its.give('one'))
    assert.ok(!(await admin()).includes('captcha on'))
  })
})

test('it only loads where such a form is, and shows its check inside the form', async (t) => {
  const { its, site } = await open(t)
  const html = await (await fetch(site.url)).text()
  const { window } = new JSDOM(html, { url: site.url, runScripts: 'dangerously', beforeParse: (window) => { Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener() {} }) }); window.HTMLCanvasElement.prototype.getContext = (() => null) as any } })
  const { document } = window
  assert.equal(document.querySelectorAll('form').length, 2)
  assert.deepEqual([...document.querySelectorAll('[data-captcha]')].map((one) => one.closest('form')!.id), ['form-contact'])
  assert.equal(document.querySelector('[data-captcha]')!.nextElementSibling!.tagName, 'BUTTON')
  assert.equal(document.querySelector('[aria-hidden] [data-captcha]'), null)
  const script = document.querySelector<HTMLScriptElement>('script[src]')!
  assert.equal(script.src, `${its.url}/api.js?render=explicit&onload=wibletCaptcha`)
  const drawn: { at: Element; options: any }[] = []
  Object.assign(window, { turnstile: { render: (at: Element, options: object) => { drawn.push({ at, options }); return 'one' }, remove() {} } })
  ;(window as any).wibletCaptcha()
  assert.deepEqual(drawn.map(({ at, options: { sitekey, theme, size } }) => [!!at.closest('form'), sitekey, theme, size]), [[true, 'site-key', 'light', 'compact']])
  // It says so when it can’t load. What goes wrong after that, Cloudflare says in the check itself.
  const trouble = document.querySelector<HTMLElement>('[data-captcha] [role=status]')!
  assert.equal(trouble.hidden, true)
  script.onerror!('')
  assert.equal(trouble.hidden, false)
  assert.match(html, /<noscript><style>/)
  window.close()

  const thanks = await (await fetch(`${site.url}/?sent=contact`)).text()
  assert.ok(!thanks.includes('data-captcha') && !thanks.includes('api.js'), 'nothing to check once it’s sent')
  // A form that’s laid out in the website’s own code has it where the hidden parts are.
  const own = contact()
  const Own = () => { const { form, hidden, button } = useForm(own); return h('form', form, hidden, h('button', null, button)) }
  const mine = await openWebsite(t, [forms({ forms: { own }, api: its.url })], KEYS, {}, () => h(Own))
  assert.match(await (await fetch(mine.url)).text(), /<form.*data-captcha.*<\/form>.*wibletCaptcha/s)
})

test('people and agents switch it on for a form like they change its words, and an agent never reads or changes the secret', async (t) => {
  const it = await install(t)
  const html = async () => (await it.visit('/guides/deploying')).html
  assert.ok(!(await html()).includes('data-captcha'), 'a form that was there has none')
  const page = '_forms.feedback'
  const { revision, draft } = (await it.call('get_page', { page })).body
  assert.equal(draft.captcha, false)
  const saved = (await it.call('save_draft', { page, revision, changes: { captcha: true } })).body
  assert.ok(!(await html()).includes('data-captcha'), 'not until it’s published')
  assert.equal((await it.call('publish_page', { page, revision: saved.revision })).status, 200)
  assert.ok((await html()).includes('data-captcha'))
  assert.match(JSON.stringify((await it.call('plugin_screen', { plugin: 'forms', place: 'menu' })).body), /The captcha on “[^”]+” isn’t working yet","text":"Its two keys from Cloudflare aren’t set/)

  const { token } = await (await fetch(`${it.admin.url}/api/agents`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Writer', level: 'publish' }) })).json() as { token: string }
  const agent = { authorization: `Bearer ${token}` }
  assert.equal((await it.call('get_page', { page }, agent)).body.draft.captcha, true)
  const { plugins: [{ settings }] } = (await it.call('list_plugin_settings', { plugin: 'forms' }, agent)).body
  assert.deepEqual(settings.map(({ name, plain, says }: any) => [name, !!plain, says]), [['TURNSTILE_SITE_KEY', true, undefined], ['TURNSTILE_SECRET_KEY', false, undefined]])
  assert.equal((await it.call('change_plugin_setting', { plugin: 'forms', name: 'TURNSTILE_SECRET_KEY', where: 'live', value: 'mine' }, agent)).status, 403)
})
