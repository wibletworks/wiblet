// The PostHog plugin, with a stand-in for PostHog. Nothing here reaches the real one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { createElement } from 'react'
import { posthog, type PostHogOptions } from 'wiblet/posthog'
import { openWebsite, serve } from './website.ts'

const KEY = { POSTHOG_PROJECT_KEY: 'phc_test' }
type Site = Awaited<ReturnType<typeof openWebsite>>
/** Opens the home page as a browser would, with PostHog's script left out, and gives what it would have been told. */
async function visit(site: Site, before: (window: any) => void = () => {}) {
  const dom = new JSDOM(await (await fetch(site.url)).text(), { url: site.url, runScripts: 'dangerously', beforeParse: before })
  const window = dom.window as any
  if (window.document.readyState !== 'complete') await new Promise((done) => window.addEventListener('load', done))
  await new Promise((done) => setTimeout(done, 0))
  const script = window.document.querySelector('script[src*="array.js"]') as HTMLScriptElement | null
  return { window, script, config: window.posthog?._i[0][1], key: window.posthog?._i[0][0] }
}

test('visits are counted on the live website only, without cookies or anything more unless the code asks for it', async (t) => {
  const plain = await visit(await openWebsite(t, [posthog({ region: 'eu' })], KEY))
  assert.equal(plain.script!.src, 'https://eu-assets.i.posthog.com/static/array.js')
  assert.equal(plain.key, 'phc_test')
  const { api_host, cookieless_mode, person_profiles, autocapture, disable_session_recording, disable_surveys, capture_heatmaps, capture_exceptions, advanced_disable_flags, respect_dnt } = plain.config
  assert.deepEqual({ api_host, cookieless_mode, person_profiles, autocapture, disable_session_recording, disable_surveys, capture_heatmaps, capture_exceptions, advanced_disable_flags, respect_dnt }, { api_host: 'https://eu.i.posthog.com', cookieless_mode: 'always', person_profiles: 'never', autocapture: false, disable_session_recording: true, disable_surveys: true, capture_heatmaps: false, capture_exceptions: false, advanced_disable_flags: true, respect_dnt: true })
  assert.equal(plain.window.document.getElementById('posthog-ask'), null, 'and so nothing to ask')

  // Someone whose browser says not to follow them isn't counted.
  const site = await openWebsite(t, [posthog({ region: 'eu' })], KEY)
  for (const says of [{ globalPrivacyControl: true }, { doNotTrack: '1' }]) assert.equal((await visit(site, (window) => { for (const [name, value] of Object.entries(says)) Object.defineProperty(window.navigator, name, { value }) })).script, null)

  assert.ok(!(await (await fetch((await openWebsite(t, [posthog({ region: 'eu' })], {})).url)).text()).includes('posthog'), 'nothing without a key')
  for (const mode of ['test', 'local'] as const) assert.deepEqual(posthog({ region: 'eu' }).everyPage!({ settings: KEY, mode } as never, undefined as never), {}, `nothing on ${mode}`)
  assert.throws(() => posthog({ region: 'mars' }), /Use 'eu', 'us', or the address/)
  assert.throws(() => posthog({ region: 'eu', recordings: true }), /people who said yes/)
})

test('when cookies are asked about, nothing is kept before the answer, and it can be changed', async (t) => {
  const options: PostHogOptions = { region: 'us', cookies: 'ask', recordings: true, question: { words: 'Biscuits?', yes: 'Yes', no: 'No' } }
  const site = await openWebsite(t, [posthog(options)], KEY, {}, () => createElement('div', null, createElement('a', { href: '#', 'data-posthog-ask': true }, 'Cookies'), createElement('p', { id: 'form-contact', 'data-form': 'sent' }, 'Thanks')))
  const { window, script, config } = await visit(site)
  assert.equal(config.cookieless_mode, 'on_reject')
  assert.equal(config.disable_session_recording, false)
  assert.equal(config.session_recording.maskAllInputs, true)
  const question = window.document.getElementById('posthog-ask') as HTMLElement
  assert.match(question.textContent!, /Biscuits\?YesNo/)
  assert.equal(question.hidden, true, 'until PostHog says that this visitor hasn’t answered')

  const did: unknown[] = []
  window.posthog = { capture: (...what: unknown[]) => did.push(what[0]), get_explicit_consent_status: () => 'pending', opt_in_capturing: () => did.push('yes'), opt_out_capturing: () => did.push('no') }
  script!.dispatchEvent(new window.Event('load'))
  assert.equal(question.hidden, false)
  ;(question.querySelector('[data-answer=no]') as HTMLElement).click()
  assert.equal(question.hidden, true)
  ;(window.document.querySelector('[data-posthog-ask]') as HTMLElement).click()
  assert.equal(question.hidden, false)
  ;(question.querySelector('[data-answer=yes]') as HTMLElement).click()
  assert.deepEqual(did, ['form_sent', 'no', 'yes'])
})

test('the numbers show in the admin, for the whole website and for a page', async (t) => {
  const asked: { url: string; key: string; query: string; values: Record<string, string> }[] = []
  let status = 200
  const today = new Date().toISOString().slice(0, 10)
  const stand = await serve(t, async (request, response) => {
    let body = ''
    for await (const one of request) body += one
    const { query: { query, values }, refresh } = JSON.parse(body)
    assert.equal(refresh, 'force_blocking', 'or PostHog gives what it kept from before')
    asked.push({ url: request.url!, key: request.headers.authorization!, query, values })
    // Without a limit, PostHog gives the first hundred.
    if (query.includes('GROUP BY day')) assert.match(query, /LIMIT 400$/)
    const results = query.includes('GROUP BY day') ? [[today, 1200]] : query.includes('GROUP BY path') ? [['/', 800, 300], ['/hire', 400, 90]] : query.includes('GROUP BY source') ? [['www.google.com', 120]] : query.includes('GROUP BY form') ? [['contact', 7]] : values.path ? [[400, 90]] : [[1200, 340]]
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(status === 200 ? { results } : { detail: 'phx_secret' }))
  })
  const env = { ...KEY, POSTHOG_PERSONAL_KEY: 'phx_secret', POSTHOG_PROJECT_ID: '42' }
  const site = await openWebsite(t, [posthog({ region: stand })], env)
  const screen = JSON.stringify((await site.screen('posthog')).body)
  for (const says of ['"value":"340"', '"value":"1,200"', 'sent the form “contact”', '/hire', 'www.google.com', `{"at":"${today}","value":1200}`]) assert.ok(screen.includes(says), says)
  const questions = asked.length
  await site.screen('posthog')
  assert.equal(asked.length, questions, 'the same again within ten minutes comes from here')
  assert.equal(asked[0]!.url, '/api/projects/42/query/')
  assert.equal(asked[0]!.key, 'Bearer phx_secret')
  assert.ok(asked.every(({ values }) => values.host === 'harbour.example'), 'only this website’s own')
  const before = asked.length
  await site.screen('posthog')
  assert.equal(asked.length, before, 'without asking the same again')
  assert.match(JSON.stringify((await site.screen('posthog', 'page', { page: 'hire', path: '/hire' })).body), /"times opened","value":"400"/)
  assert.deepEqual([asked.at(-1)!.values.path, asked.at(-1)!.query.includes('/hire')], ['/hire', false], 'a path is never part of the query')
  assert.deepEqual((await site.tool('posthog', 'visits')).body.answer.pages[1], { path: '/hire', views: 400, visitors: 90 })

  // The same for one page, which an agent or a script asks for.
  const { answer: page } = (await site.tool('posthog', 'page_visits', { path: '/hire', days: 7 })).body
  assert.deepEqual(page, { path: '/hire', views: 400, visitors: 90, days: [{ day: today, views: 1200 }], from: [{ source: 'www.google.com', visitors: 120 }] })
  for (const { query, values } of asked.slice(-3)) assert.deepEqual([/INTERVAL 7 DAY/.test(query), values, query.includes('/hire')], [true, { host: 'harbour.example', path: '/hire' }, false])
  // A dashboard can put an earlier period beside the newest one.
  const data = async (name: string, input: object) => { const { status, body } = await site.ask({ plugin: 'posthog', data: name, input }); return status === 200 ? body.answer : body.message }
  assert.deepEqual(await data('visitors', { days: 7, before: 7 }), { value: 340, note: 'the 7 days before that' })
  assert.ok(asked.slice(-3).every(({ query }) => query.includes('timestamp > now() - INTERVAL 14 DAY AND timestamp <= now() - INTERVAL 7 DAY')))
  const earlier = (await data('opened_each_day', { days: 7, before: 1 })).points
  assert.deepEqual([earlier.length, earlier.at(-1).at], [7, new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)])
  assert.match(await data('visitors', { days: 365, before: 366 }), /only goes back 730 days/)
  assert.match(await data('visitors', { path: 'hire' }), /Start the path with \//)
  for (const input of [{ path: '/hire', days: 0 }, { path: '/hire', days: 1.5 }, { path: '/hire', days: '1 DAY) OR (1' }, { path: 'hire' }]) assert.equal((await site.tool('posthog', 'page_visits', input)).status, 422, JSON.stringify(input))

  status = 403
  const refused = await (await openWebsite(t, [posthog({ region: stand })], env)).screen('posthog')
  assert.match(JSON.stringify(refused.body), /needs the permission to read queries/)
  assert.ok(!JSON.stringify(refused.body).includes('phx_secret'))
  const unset = await openWebsite(t, [posthog({ region: stand })], KEY)
  assert.match(JSON.stringify((await unset.screen('posthog')).body), /it needs a personal API key and the project’s number/)
  assert.deepEqual((await unset.screen('posthog', 'page', { path: '/' })).body.blocks, [])
})
