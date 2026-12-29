// Signing in: with a password, with an invite, and with an account at a real OpenID Connect provider that runs right here.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import Provider from 'oidc-provider'
import { WebSocket } from 'ws'
import { install } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>
const PASSWORD = 'correct horse battery'

/** Someone's browser, with cookies of its own. */
function browser(it: Install) {
  const jars = new Map<string, Map<string, string>>()
  const go = async (address: string, options: RequestInit = {}): Promise<Response> => {
    const url = new URL(address, it.admin.url)
    const jar = jars.get(url.host) ?? new Map<string, string>()
    jars.set(url.host, jar)
    const response = await fetch(url, { redirect: 'manual', ...options, headers: { ...options.headers, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } })
    for (const one of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(one)!
      if (value && !/max-age=0|expires=Thu, 01 Jan 1970/i.test(one)) jar.set(name, value); else jar.delete(name)
    }
    return response
  }
  const post = async (name: string, input: object = {}, headers: Record<string, string> = {}) => {
    const response = await go(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(input) })
    return { status: response.status, body: await response.json() as any }
  }
  return {
    go, post,
    cookies: () => jars.get(new URL(it.admin.url).host) ?? new Map<string, string>(),
    me: async () => (await go('/api/me')).json() as Promise<any>,
    /** Follows every step to the provider and back. */
    elsewhere: async (why: object = {}) => {
      const { status, body } = await post('elsewhere', why)
      assert.equal(status, 200, body.message)
      // The provider asks who it is each time.
      jars.delete(new URL(body.url).host)
      let next: string | null = body.url
      while (next && new URL(next, it.admin.url).pathname !== '/') { const from: string = new URL(next, it.admin.url).href; const response = await go(from); const to = response.headers.get('location'); next = to && new URL(to, from).href }
      return (await go('/api/me')).json() as Promise<any>
    },
  }
}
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
  assert.deepEqual(await stranger.me(), { signIn: false, passwords: true, me: { id: '', name: 'You', owner: true, connected: false } })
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
  assert.equal((await agent(it, 'invite_person', { name: 'Eve' })).problem, 'not_allowed')
  assert.equal((await agent(it, 'list_people', {})).people.length, 2)

  // A cancelled invite stops working.
  const other = (await sam.post('invite_person', { name: 'Lou' })).body
  const [pending] = (await sam.post('list_people')).body.invites
  await sam.post('cancel_invite', { invite: pending.id })
  assert.equal((await browser(it).post('link', { token: tokenOf(other.link) })).status, 404)

  // A new password signs them out everywhere else.
  const { id } = (await kim.me()).me
  const link = (await sam.post('new_password_link', { person: id })).body.link
  const phone = browser(it)
  assert.equal((await phone.post('join', { token: tokenOf(link), password: 'another long password' })).status, 200)
  assert.equal((await kim.me()).me, undefined)
  assert.equal((await kim.post('sign_in', { email: 'kim@example.com', password: PASSWORD })).status, 401)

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
  const as: { now: Account | undefined } = { now: undefined }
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

test('people sign in with an account they have elsewhere, but only the ones who may', async (t) => {
  const it = await install(t)
  const sam = await owner(it)
  const { back } = (await (await sam.go('/api/sign_in_settings')).json()) as any
  assert.equal(back, `${it.admin.url}/signed-in`)
  const { issuer, as } = await startProvider(t, back)
  const setting = { name: 'Authentik', issuer: `${issuer}/`, clientId: 'wiblet', clientSecret: 'a-secret-for-tests', domains: '' }
  assert.match((await sam.post('sign_in_settings', { ...setting, issuer: `${issuer}/nothing` })).body.message, /couldn’t read the provider’s settings/)
  assert.match((await sam.post('sign_in_settings', { ...setting, issuer: 'http://example.com' })).body.message, /https/)
  const saved = await sam.post('sign_in_settings', setting)
  assert.deepEqual([saved.status, saved.body.provider], [200, { name: 'Authentik', issuer, clientId: 'wiblet', domains: '' }], 'and the secret stays in')

  // The provider knows them, and Wiblet doesn't.
  as.now = { sub: 'kim', email: 'kim@example.com', email_verified: true, name: 'Kim Park' }
  const kim = browser(it)
  const refused = await kim.elsewhere()
  assert.deepEqual([refused.me, /Ask an owner for an invite/.test(refused.problem)], [undefined, true])
  assert.equal((await kim.me()).problem, undefined, 'said once')
  const { link } = (await sam.post('invite_person', { name: 'Kim' })).body
  assert.deepEqual([(await kim.elsewhere({ token: tokenOf(link) })).me.name, (await kim.me()).me.connected], ['Kim Park', true])
  await kim.post('sign_out')
  assert.equal((await kim.elsewhere()).me.name, 'Kim Park', 'and from then on by itself')
  assert.equal((await browser(it).post('sign_in', { email: 'kim@example.com', password: '' })).status, 401, 'no password isn’t an empty one')

  // Someone can say that Sam's address is theirs. Only a provider that has checked it is believed.
  as.now = { sub: 'eve', email: 'sam@example.com', email_verified: false }
  const eve = browser(it)
  const claimed = await eve.elsewhere()
  assert.deepEqual([claimed.me, /isn’t verified/.test(claimed.problem)], [undefined, true])
  as.now = { sub: 'eve', email: 'sam@example.com' }
  assert.equal((await eve.elsewhere()).me, undefined)

  // Sam connects an account whose address Wiblet can't trust, by being signed in here already.
  assert.match((await sam.post('sign_in_settings', { passwords: false })).body.message, /yourself first/)
  as.now = { sub: 'sam', email: 'sam@elsewhere.com', email_verified: false }
  const connected = await sam.elsewhere({ connect: true })
  assert.deepEqual([connected.me.name, connected.me.connected], ['Sam Lee', true])
  as.now = { sub: 'kim', email: 'kim@example.com', email_verified: true }
  assert.match((await sam.elsewhere({ connect: true })).problem, /already belongs to someone else/)

  // A rule lets in everyone with a checked address at one place, and nobody whose address only looks like it.
  await sam.post('sign_in_settings', { ...setting, clientSecret: '', domains: '@Example.com' })
  as.now = { sub: 'lou', email: 'lou@example.com', email_verified: true, name: 'Agent' }
  assert.equal((await browser(it).elsewhere()).me.name, 'lou', 'nobody can pass for the agent')
  for (const [sub, email, email_verified] of [['a', 'a@notexample.com', true], ['b', 'b@example.com.evil.com', true], ['c', 'c@example.com', false]] as const) { as.now = { sub, email, email_verified }; assert.equal((await browser(it).elsewhere()).me, undefined, email) }

  // Without passwords there's one way in, and turning it off again needs a password first.
  assert.equal((await sam.post('sign_in_settings', { passwords: false })).status, 200)
  assert.match((await browser(it).post('sign_in', { email: 'sam@example.com', password: PASSWORD })).body.message, /with Authentik here/)
  assert.equal((await sam.post('new_password_link', { person: connected.me.id })).status, 422)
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
