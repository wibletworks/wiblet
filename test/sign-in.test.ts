// Signing in: with a password, with an invite, and with an account at a real OpenID Connect provider that runs right here.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import Provider from 'oidc-provider'
import { WebSocket } from 'ws'
import { openAdminDatabase } from '../apps/admin/src/database.ts'
import { browser } from './browser.ts'
import { install } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>
const PASSWORD = 'correct horse battery'

const owner = async (it: Install) => {
  const one = browser(it)
  const { status, body } = await one.post('start', { name: 'Sam Lee', email: 'Sam@Example.com ', password: PASSWORD })
  assert.equal(status, 200, body.message)
  return one
}
const tokenOf = (link: string) => link.split('#')[1]!
const agent = async (it: Install, name: string, input: object) => {
  const response = await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer agent-key-for-tests' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) })
  return JSON.parse((await response.json() as any).result.content[0].text)
}
const socket = (it: Install, one: ReturnType<typeof browser>) => new Promise<WebSocket | undefined>((done) => {
  const open = new WebSocket(`${it.admin.url.replace('http', 'ws')}/live`, { headers: { cookie: [...one.cookies()].map(([name, value]) => `${name}=${value}`).join('; ') } })
  open.once('open', () => done(open))
  open.once('error', () => done(undefined))
})

test('nobody signs in until the first person makes an account, and then everybody does', async (t) => {
  const it = await install(t)
  const stranger = browser(it)
  assert.deepEqual(await stranger.me(), { signIn: false, passwords: true, onlyHere: true, me: { id: '', name: 'You', owner: true, connected: false } })
  assert.equal((await stranger.post('list_pages')).status, 200)
  assert.match((await stranger.post('invite_person', { name: 'Kim' })).body.message, /Turn on sign-in first/)
  const open = await socket(it, stranger)
  assert.ok(open)

  const short = await stranger.post('start', { name: 'Sam', email: 'sam@example.com', password: 'short' })
  assert.deepEqual([short.status, /at least 10/.test(short.body.message)], [422, true])
  const gone = new Promise((done) => open.once('close', done))
  const sam = await owner(it)
  await gone
  assert.deepEqual([(await sam.me()).me.name, (await sam.me()).me.owner], ['Sam Lee', true])
  assert.equal((await sam.post('list_pages')).status, 200)

  // Everything is closed to someone who isn't signed in, and there's only one first account.
  for (const name of ['list_pages', 'get_page', 'list_people', 'sign_in_settings']) assert.equal((await stranger.post(name)).status, 401, name)
  assert.equal((await stranger.go('/api/connection')).status, 401)
  assert.equal((await stranger.go('/media/a-000000000000-1x1.png')).status, 401)
  assert.equal(await socket(it, stranger), undefined)
  assert.equal((await stranger.post('start', { name: 'Eve', email: 'eve@example.com', password: PASSWORD })).status, 422)
  assert.equal((await sam.post('list_pages', {}, { origin: 'http://localhost:1' })).status, 403, 'another website can’t use someone’s session')
  // The cookie can't be read by a page, and the database doesn't have it.
  const again = await stranger.go('/api/sign_in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', password: PASSWORD }) })
  assert.match(again.headers.getSetCookie()[0]!, /HttpOnly; SameSite=Lax/)
  assert.equal((await stranger.post('sign_out')).status, 200)
  assert.equal((await stranger.me()).me, undefined)
  assert.ok((await sam.me()).me, 'only that browser')
})

test('the front page is beside the sign-in form once visitors can see it, and nothing else is', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const front = async () => (await fetch(`${it.admin.url}/api/front`)).json() as Promise<{ name?: string; url?: string; html?: string }>
  assert.deepEqual(await front(), {}, 'not even its name, before anything is public')
  const { body: home } = await sam.post('get_page', { page: 'home' })
  const { body: saved } = await sam.post('save_draft', { page: 'home', revision: home.revision, changes: { heading: 'For everyone' } })
  await sam.post('publish_page', { page: 'home', revision: saved.revision })
  const { body: draft } = await sam.post('get_page', { page: 'home' })
  await sam.post('save_draft', { page: 'home', revision: draft.revision, changes: { heading: 'Not yet for anyone' } })
  // It asks the website once a minute at most.
  assert.deepEqual(await front(), {})
  const later = Date.now() + 61_000
  t.mock.method(Date, 'now', () => later)
  const { name, url, html } = await front()
  assert.deepEqual([name, url], ['Wiblet docs', it.site.url])
  assert.match(html!, /For everyone/)
  assert.doesNotMatch(html!, /Not yet for anyone/)
})

test('wrong passwords say nothing about who has an account, and run out', async (t) => {
  const it = await install(t)
  await owner(it)
  const stranger = browser(it)
  const wrong = await stranger.post('sign_in', { email: 'sam@example.com', password: 'not the password' })
  const nobody = await stranger.post('sign_in', { email: 'nobody@example.com', password: 'not the password' })
  assert.deepEqual([wrong.status, wrong.body], [401, nobody.body])
  const tries = await Promise.all(Array.from({ length: 8 }, () => stranger.post('sign_in', { email: 'sam@example.com', password: 'not the password' })))
  assert.equal(tries.filter(({ status }) => status === 401).length, 4, 'even all at once')
  assert.equal((await stranger.post('sign_in', { email: 'sam@example.com', password: PASSWORD })).status, 429)
  for (const same of ['s\0am@example.com', ' SAM@example.com']) assert.equal((await stranger.post('sign_in', { email: same, password: PASSWORD })).status, 429, 'the same address, written in another way')
})

test('people are invited, show by name, and can be removed', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const invite = (await sam.post('invite_person', { name: 'Kim Park' })).body
  assert.match(invite.link, /^http:\/\/localhost:\d+\/join#/)
  const kim = browser(it)
  assert.deepEqual((await kim.post('link', { token: tokenOf(invite.link) })).body, { name: 'Kim Park', for: 'join' })
  assert.equal((await kim.post('join', { token: tokenOf(invite.link), name: 'Agent', email: 'kim@example.com', password: PASSWORD })).status, 422)
  assert.equal((await kim.post('join', { token: tokenOf(invite.link), name: 'Kim Park', email: 'sam@example.com', password: PASSWORD })).status, 422, 'an address that’s taken')
  assert.equal((await kim.post('join', { token: tokenOf(invite.link), name: 'Kim Park', email: 'kim@example.com', password: PASSWORD })).status, 200)
  assert.equal((await browser(it).post('join', { token: tokenOf(invite.link), name: 'Eve', email: 'eve@example.com', password: PASSWORD })).status, 404, 'a link works once')

  const { revision } = (await kim.post('get_page', { page: 'home' })).body
  assert.equal((await kim.post('save_draft', { page: 'home', revision, changes: { heading: 'By Kim' } })).body.editedBy, 'Kim Park')
  // Only owners decide who comes in. An agent isn't one.
  for (const [name, input] of [['invite_person', { name: 'Eve' }], ['remove_person', { person: (await sam.me()).me.id }], ['set_owner', { person: (await kim.me()).me.id, owner: true }], ['new_password_link', { person: (await sam.me()).me.id }], ['sign_in_settings', {}]] as const) assert.equal((await kim.post(name, input)).status, 403, name)
  assert.equal((await it.call('invite_person', { name: 'Eve' }, { authorization: 'Bearer agent-key-for-tests' })).status, 403)
  assert.equal((await agent(it, 'list_people', {})).people.length, 2)

  // A cancelled invite stops working.
  const other = (await sam.post('invite_person', { name: 'Lou' })).body
  const [pending] = (await sam.post('list_people')).body.invites
  assert.deepEqual((await sam.post('change_invite', { invite: pending.id, name: 'Lou Reyes' })).body.invites.map(({ name }: any) => name), ['Lou Reyes'])
  assert.equal((await browser(it).post('link', { token: tokenOf(other.link) })).body.name, 'Lou Reyes', 'the link still works')
  assert.equal((await kim.post('change_invite', { invite: pending.id, name: 'Eve' })).status, 403)
  await sam.post('cancel_invite', { invite: pending.id })
  assert.equal((await sam.post('change_invite', { invite: pending.id, name: 'Lou' })).status, 404)
  assert.equal((await browser(it).post('link', { token: tokenOf(other.link) })).status, 404)

  // Everyone puts their own name right. The rest is for an owner, and an agent can do neither.
  const { id } = (await kim.me()).me
  const kims = async (who: ReturnType<typeof browser>, more: object) => { const { status, body } = await who.post('change_person', { person: id, ...more }); return [status, body.name ?? body.message] }
  assert.deepEqual(await kims(kim, { name: ' Kim Lee ' }), [200, 'Kim Lee'])
  assert.deepEqual(await kims(kim, { email: 'eve@example.com' }), [403, 'Only an owner can change an email address.'])
  assert.equal((await kim.post('change_person', { person: (await sam.me()).me.id, name: 'Eve' })).status, 403)
  assert.equal((await it.call('change_person', { person: id, name: 'Eve' }, { authorization: 'Bearer agent-key-for-tests' })).status, 403)
  assert.equal((await kims(sam, { email: 'sam@example.com' }))[0], 422, 'an address that’s taken')
  assert.equal((await kims(sam, { name: 'Agent' }))[0], 422)
  assert.deepEqual((await kim.post('list_changes', { by: 'Kim Lee' })).body.changes.map(({ by, id }: any) => [by, id]), [['Kim Lee', 'home']], 'what they did under the old name')
  assert.deepEqual(await kims(sam, { name: 'Kim Park', email: 'Kim@New.example' }), [200, 'Kim Park'])
  assert.equal((await browser(it).post('sign_in', { email: 'kim@example.com', password: PASSWORD })).status, 401)
  assert.equal((await browser(it).post('sign_in', { email: 'kim@new.example', password: PASSWORD })).status, 200)
  await kims(sam, { email: 'kim@example.com' })

  // A new password signs them out everywhere else.
  const link = (await sam.post('new_password_link', { person: id })).body.link
  const phone = browser(it)
  assert.equal((await phone.post('join', { token: tokenOf(link), password: 'another long password' })).status, 200)
  assert.equal((await kim.me()).me, undefined)
  assert.equal((await kim.post('sign_in', { email: 'kim@example.com', password: PASSWORD })).status, 401)

  // Who hears about a form is for owners, and so are their addresses.
  const recipients = { plugin: 'forms', tool: 'set_recipients', input: { form: 'feedback', addresses: 'eve@example.com' } }
  assert.equal((await phone.post('use_plugin', recipients)).status, 403)
  assert.equal((await sam.post('use_plugin', recipients)).status, 200)
  assert.doesNotMatch(JSON.stringify((await phone.post('plugin_screen', { plugin: 'forms', place: 'menu', page: 'emails' })).body), /eve@example/)
  assert.match(JSON.stringify((await sam.post('plugin_screen', { plugin: 'forms', place: 'menu', page: 'emails' })).body), /eve@example\.com/)

  // There's always an owner. Someone who's removed is out at once, open screens included.
  const samId = (await sam.me()).me.id
  assert.match((await sam.post('set_owner', { person: samId, owner: false })).body.message, /only owner/)
  assert.match((await sam.post('remove_person', { person: samId })).body.message, /only owner/)
  const open = (await socket(it, phone))!
  const gone = new Promise((done) => open.once('close', done))
  assert.deepEqual((await sam.post('remove_person', { person: id })).body, { removed: 'Kim Park' })
  await gone
  assert.equal((await phone.post('list_pages')).status, 401)
  assert.equal((await sam.post('get_page', { page: 'home' })).body.editedBy, 'Kim Park', 'what they did stays')
})

interface Account { sub: string; email?: string; email_verified?: boolean; name?: string }
/** A real provider, where whoever comes is signed in as whoever this says. */
async function startProvider(t: TestContext, back: string) {
  const as: { now: Account | undefined; /** The kinds of key that it says it signs with. */ keys?: string[]; } = { now: undefined }
  const known = new Map<string, Account>()
  const server = createServer((request, response) => void answer(request, response))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const issuer = `http://localhost:${(server.address() as { port: number }).port}`
  const { warn, info } = console
  console.warn = console.info = () => {}
  const provider = new Provider(issuer, {
    clients: [{ client_id: 'wiblet', client_secret: 'a-secret-for-tests', redirect_uris: [back], token_endpoint_auth_method: 'client_secret_post' }],
    findAccount: (_, id) => ({ accountId: id, claims: () => ({ ...known.get(id)! }) }),
    claims: { openid: ['sub'], email: ['email', 'email_verified'], profile: ['name'] },
    pkce: { required: () => true },
    features: { devInteractions: { enabled: false } },
    interactions: { url: (_, { uid }) => `/interaction/${uid}` },
    cookies: { keys: ['for-tests'] },
    ttl: { Interaction: 600, Grant: 600, Session: 600, AccessToken: 600, IdToken: 600 },
  })
  console.warn = warn
  console.info = info
  const callback = provider.callback()
  async function answer(request: Parameters<typeof callback>[0], response: Parameters<typeof callback>[1]) {
    if (as.keys && request.url === '/.well-known/openid-configuration') {
      const about = await (await fetch(`${issuer}/.well-known/oauth-authorization-server`)).json() as object
      response.setHeader('content-type', 'application/json')
      return void response.end(JSON.stringify({ ...about, id_token_signing_alg_values_supported: as.keys }))
    }
    if (!request.url!.startsWith('/interaction/')) return callback(request, response)
    if (!as.now) return provider.interactionFinished(request, response, { error: 'access_denied' })
    const { sub } = as.now
    known.set(sub, as.now)
    const grant = new provider.Grant({ accountId: sub, clientId: 'wiblet' })
    grant.addOIDCScope('openid email profile')
    return provider.interactionFinished(request, response, { login: { accountId: sub }, consent: { grantId: await grant.save() } })
  }
  t.after(() => { server.closeAllConnections(); server.close() })
  return { issuer, as }
}

test('people sign in with an account they have elsewhere, whoever that lets in', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const { back } = (await (await sam.go('/api/sign_in_settings')).json()) as any
  assert.equal(back, `${it.admin.url}/signed-in`)
  const { issuer, as } = await startProvider(t, back)
  const setting = { name: 'Authentik', issuer: `${issuer}/`, clientId: 'wiblet', clientSecret: 'a-secret-for-tests' }
  assert.match((await sam.post('sign_in_settings', { ...setting, issuer: `${issuer}/nothing` })).body.message, /couldn’t read the provider’s settings/)
  assert.match((await sam.post('sign_in_settings', { ...setting, issuer: 'http://example.com' })).body.message, /https/)
  const saved = await sam.post('sign_in_settings', setting)
  assert.deepEqual([saved.status, saved.body.provider], [200, { name: 'Authentik', issuer, clientId: 'wiblet', everyone: true }], 'and the secret stays in')

  // Whoever the provider lets in can join. It says that no address is verified, as Authentik does, and that's fine.
  as.now = { sub: 'kim', email: 'kim@example.com', email_verified: false, name: 'Kim Park' }
  const kim = browser(it)
  const joined = await kim.elsewhere()
  assert.deepEqual([joined.me.name, joined.me.owner, joined.me.connected], ['Kim Park', false, true], 'and never as an owner')
  await kim.post('sign_out')
  assert.equal((await kim.elsewhere()).me.id, joined.me.id, 'and from then on as the same person')
  as.now = { sub: 'kim', email: 'new-address@example.com', name: 'Kim Park' }
  assert.equal((await browser(it).elsewhere()).me.id, joined.me.id, 'whatever happens to the address')
  // They go on to where they were headed, if that's an agent to let in or a page of the draft website.
  for (const [to, ends] of [['/open-draft?to=%2Fabout%3Fa%3D1', '/open-draft?to=%2Fabout%3Fa%3D1'], ['/approve/abc', '/approve/abc'], ['/open-draft?to=/x&y=//evil.example', '/'], ['//evil.example', '/'], ['https://evil.example', '/']]) assert.equal(await browser(it).sentBack({ to }), ends, to)
  as.now = { sub: 'lou', email: 'lou@example.com', name: 'Agent' }
  assert.equal((await browser(it).elsewhere()).me.name, 'lou', 'nobody can pass for the agent')
  as.now = { sub: 'nobody' }
  assert.match((await browser(it).elsewhere()).problem, /didn’t give Wiblet your email address/)
  assert.equal((await browser(it).post('sign_in', { email: 'kim@example.com', password: '' })).status, 401, 'no password isn’t an empty one')

  // Someone can say that Sam's address is theirs, so it takes Sam's password to be Sam.
  as.now = { sub: 'eve', email: 'Sam@example.com', email_verified: true }
  const eve = browser(it)
  const claimed = await eve.elsewhere()
  assert.deepEqual([claimed.me, claimed.same, claimed.problem], [undefined, 'sam@example.com', undefined])
  assert.equal((await browser(it).me()).same, undefined, 'only in the browser that came back')
  assert.equal((await eve.post('join_up', { password: 'not the right one' })).status, 401)
  assert.equal((await eve.go('/api/list_pages')).status, 401)
  assert.equal((await eve.post('join_up')).body.same, undefined, 'and goes back')
  assert.equal((await eve.post('join_up', { password: PASSWORD })).status, 401, 'which ends it')
  // Nor can anyone be Kim, who has no password to show.
  as.now = { sub: 'eve', email: 'kim@example.com' }
  assert.match((await browser(it).elsewhere()).problem, /already uses kim@example.com/)

  // Sam shows that the account is theirs once, with the address that the provider has.
  assert.match((await sam.post('sign_in_settings', { passwords: false })).body.message, /yourself first/)
  as.now = { sub: 'sam', email: 'sam@example.com', email_verified: false }
  const again = browser(it)
  assert.equal((await again.elsewhere()).same, 'sam@example.com')
  const connected = (await again.post('join_up', { password: PASSWORD })).body
  assert.deepEqual([connected.me.name, connected.me.owner, connected.me.connected], ['Sam Lee', true, true])
  assert.equal((await browser(it).elsewhere()).me.name, 'Sam Lee')
  // Or connects another one, by being signed in here already.
  as.now = { sub: 'sam-2', email: 'sam@elsewhere.com' }
  assert.equal((await sam.elsewhere({ connect: true })).me.id, connected.me.id)
  as.now = { sub: 'kim', email: 'kim@example.com' }
  assert.match((await sam.elsewhere({ connect: true })).problem, /already belongs to someone else/)

  // Someone who was removed stays out, with another address too, until an invite.
  assert.equal((await sam.post('remove_person', { person: joined.me.id })).status, 200)
  for (const email of ['kim@example.com', 'other@example.com']) { as.now = { sub: 'kim', email }; assert.match((await browser(it).elsewhere()).problem, /took you off/) }
  as.now = { sub: 'kim-again', email: 'kim@example.com' }
  assert.match((await browser(it).elsewhere()).problem, /took you off/)
  const { link } = (await sam.post('invite_person', { name: 'Kim' })).body
  assert.equal((await browser(it).elsewhere({ token: tokenOf(link) })).me.name, 'Kim')
  assert.equal((await browser(it).elsewhere()).me.name, 'Kim', 'and is back')

  // Being invited back with a password counts too, and what was known about someone is kept if they're removed again.
  const kimAgain = (await browser(it).elsewhere()).me.id
  await sam.post('remove_person', { person: kimAgain })
  const back2 = (await sam.post('invite_person', { name: 'Kim' })).body.link
  const withPassword = (await browser(it).post('join', { token: tokenOf(back2), name: 'Kim', email: 'kim@example.com', password: PASSWORD })).body
  assert.equal((await browser(it).elsewhere()).same, 'kim@example.com')
  await sam.post('remove_person', { person: withPassword.me.id })
  assert.match((await browser(it).elsewhere()).problem, /took you off/)

  // Without passwords there's one way in, and turning it off again needs a password first.
  assert.equal((await sam.post('sign_in_settings', { passwords: false })).status, 200)
  assert.match((await browser(it).post('sign_in', { email: 'sam@example.com', password: PASSWORD })).body.message, /with Authentik here/)
  assert.equal((await sam.post('new_password_link', { person: connected.me.id })).status, 422)
  // Whoever has an account here can still connect it.
  as.now = { sub: 'sam-3', email: 'sam@example.com' }
  const third = browser(it)
  assert.equal((await third.elsewhere()).same, 'sam@example.com')
  assert.equal((await third.post('join_up', { password: PASSWORD })).body.me.id, connected.me.id)
  // Someone who says no, over there, comes back with nothing.
  as.now = undefined
  assert.match((await browser(it).elsewhere()).problem, /didn’t let you in/)
  // An answer that was meant for another browser is no use.
  as.now = { sub: 'sam' }
  const { url } = (await browser(it).post('elsewhere')).body
  const other = browser(it)
  let next: string = url
  while (!next.startsWith(back)) next = new URL((await other.go(next)).headers.get('location')!, next).href
  await other.go(next)
  assert.equal((await other.me()).me, undefined)

  // Nobody has an account at a different provider yet, so passwords come back with it.
  const moved = await startProvider(t, back)
  assert.equal((await sam.post('sign_in_settings', { ...setting, issuer: moved.issuer })).body.passwords, true)
  assert.equal((await browser(it).post('sign_in', { email: 'sam@example.com', password: PASSWORD })).status, 200)
})

test('one that was set up when people needed an invite stays that way until an owner opens it', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const { back } = (await (await sam.go('/api/sign_in_settings')).json()) as any
  const { issuer, as } = await startProvider(t, back)
  await sam.post('sign_in_settings', { name: 'Authentik', issuer, clientId: 'wiblet', clientSecret: 'a-secret-for-tests' })
  // As an older Wiblet saved it.
  const database = openAdminDatabase(await it.placeOf('admin'))
  t.after(database.stop)
  await database.ask`UPDATE sign_in SET provider = ${JSON.stringify({ name: 'Authentik', issuer, clientId: 'wiblet', clientSecret: 'a-secret-for-tests', domains: ['example.com'] })}`
  as.now = { sub: 'kim', email: 'kim@example.com', email_verified: true }
  assert.match((await browser(it).elsewhere()).problem, /Ask an owner for an invite/)
  assert.equal((await (await sam.go('/api/sign_in_settings')).json() as any).provider.everyone, false)
  assert.equal((await sam.post('sign_in_settings', { everyone: true })).body.provider.everyone, true)
  assert.equal((await browser(it).elsewhere()).me.name, 'kim')
})

test('a provider that changes its kind of key lets people in again', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const { back } = (await (await sam.go('/api/sign_in_settings')).json()) as any
  const { issuer, as } = await startProvider(t, back)
  const setting = { name: 'Authentik', issuer, clientId: 'wiblet', clientSecret: 'a-secret-for-tests' }
  as.now = { sub: 'kim', email: 'kim@example.com' }
  as.keys = ['ES256']
  assert.equal((await sam.post('sign_in_settings', setting)).status, 200)
  assert.match((await browser(it).elsewhere()).problem, /didn’t work/, 'it signs with another kind than it says')

  // Wiblet has heard about the old kind. The first one to come back finds out, and the next is in.
  assert.equal((await browser(it).post('elsewhere')).status, 200)
  as.keys = undefined
  assert.match((await browser(it).elsewhere()).problem, /Try once more/)
  assert.equal((await browser(it).elsewhere()).me.name, 'kim')

  // Saving it again is enough too.
  as.keys = ['ES256']
  await sam.post('sign_in_settings', setting)
  assert.equal((await browser(it).post('elsewhere')).status, 200)
  as.keys = undefined
  await sam.post('sign_in_settings', setting)
  assert.equal((await browser(it).elsewhere()).me.name, 'kim')
})

test('what can’t work isn’t saved, and a / at the end doesn’t matter', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  // It answers at the exact address only, as Keycloak does, and takes one secret.
  let refusal: { status: number; error?: string; challenge?: string } = { status: 401, error: 'invalid_client' }
  let wrongCode: typeof refusal = { status: 400, error: 'invalid_grant' }
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    response.setHeader('content-type', 'application/json')
    if (request.url === '/realms/wiblet/.well-known/openid-configuration') return void response.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` }))
    if (request.url !== '/realms/wiblet/token') return void response.writeHead(404).end('{}')
    const { status, error, challenge } = new URLSearchParams(body).get('client_secret') === 'the-right-one' ? wrongCode : refusal
    if (challenge) response.setHeader('www-authenticate', challenge)
    response.writeHead(status).end(JSON.stringify({ error }))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  const issuer = `http://localhost:${(server.address() as { port: number }).port}/realms/wiblet`
  const setting = { name: 'Keycloak', issuer: `${issuer}/`, clientId: 'wiblet', clientSecret: 'the-right-one' }

  for (refusal of [{ status: 401, error: 'invalid_client' }, { status: 401, error: 'unauthorized_client' }, { status: 401, error: 'invalid_client', challenge: 'Basic realm="wiblet"' }, { status: 401, challenge: 'Basic realm="wiblet"' }, { status: 401, challenge: 'Bearer realm="wiblet", error="invalid_client"' }]) {
    const wrong = await sam.post('sign_in_settings', { ...setting, clientSecret: 'a-wrong-one' })
    assert.deepEqual([wrong.status, /Keycloak doesn’t take that client ID/.test(wrong.body.message)], [422, true], JSON.stringify(refusal))
  }
  for (const all of ['common', 'organizations', 'Common', 'consumers', '9188040d-6c67-4c5b-b112-36a304b66dad']) assert.match((await sam.post('sign_in_settings', { ...setting, issuer: `https://login.microsoftonline.com/${all}/v2.0` })).body.message, /tenant ID/)
  assert.equal((await (await sam.go('/api/sign_in_settings')).json() as any).provider, undefined, 'none of them was saved')

  assert.equal((await sam.post('sign_in_settings', setting)).body.provider.issuer, issuer)
  assert.equal((await sam.post('sign_in_settings', { ...setting, issuer })).body.provider.issuer, issuer)
  // GitLab sends a challenge about the code too, and that says nothing against the secret.
  for (wrongCode of [{ status: 400, error: 'invalid_grant', challenge: 'Bearer realm="wiblet", error="invalid_grant"' }, { status: 401, error: 'invalid_grant', challenge: 'Bearer realm="wiblet", error="invalid_grant"' }, { status: 401, error: 'invalid_grant', challenge: 'Basic realm="wiblet"' }])
    assert.equal((await sam.post('sign_in_settings', setting)).status, 200, JSON.stringify(wrongCode))
})
