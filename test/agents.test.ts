// Agents that sign in with OAuth, as a real MCP client does it, and tokens beside them.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { browser } from './browser.ts'
import { install, keys } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>
type Browser = ReturnType<typeof browser>
const PASSWORD = 'correct horse battery'
const BACK = 'http://localhost:51234/callback'

/** An agent on someone's computer. It opens a browser when it has to sign in. */
function agent(it: Install, { name = 'Test agent', url, scope }: { name?: string; url?: string; scope?: string } = {}) {
  let verifier = ''
  let sent: URL | undefined
  const kept: { client?: OAuthClientInformationMixed | undefined; tokens?: OAuthTokens | undefined } = {}
  const authProvider: OAuthClientProvider = {
    redirectUrl: BACK,
    ...(url && { clientMetadataUrl: url }),
    clientMetadata: { client_name: name, redirect_uris: [BACK], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(scope && { scope }) },
    state: () => 'a-state',
    clientInformation: () => kept.client, saveClientInformation: (client) => { kept.client = client },
    tokens: () => kept.tokens, saveTokens: (tokens) => { kept.tokens = tokens },
    redirectToAuthorization: (to) => { sent = to },
    saveCodeVerifier: (one) => { verifier = one }, codeVerifier: () => verifier,
    invalidateCredentials: () => { delete kept.tokens },
  }
  const address = new URL(`${it.admin.url}/mcp`)
  const connect = async () => {
    const client = new Client({ name, version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(address, { authProvider }) as Parameters<Client['connect']>[0])
    return client
  }
  return {
    kept, connect,
    /** Gives the address of the screen where someone says yes or no. */
    async ask(where: Browser) {
      sent = undefined
      await assert.rejects(connect(), /Unauthorized/)
      const response = await where.go(sent!.href)
      const to = response.headers.get('location')
      assert.match(to ?? await response.text(), /^\/approve\//)
      return to!
    },
    /** The browser has come back. */
    async finish(where: Browser, to: string) {
      const back = new URL((await where.go(to)).headers.get('location')!)
      assert.equal(back.origin + back.pathname, BACK)
      assert.deepEqual([back.searchParams.get('state'), back.searchParams.get('iss')], ['a-state', it.admin.url])
      const code = back.searchParams.get('code')
      if (!code) return back.searchParams.get('error')
      await new StreamableHTTPClientTransport(address, { authProvider }).finishAuth(code)
      return undefined
    },
  }
}
const answer = async (it: Install, where: Browser, screen: string, given: object, origin = it.admin.url) => {
  const response = await where.go(screen, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(given) })
  return { status: response.status, body: await response.json() as any }
}
const use = async (client: Client, name: string, input: Record<string, unknown> = {}) => JSON.parse((await client.callTool({ name, arguments: input }) as { content: { text: string }[] }).content[0]!.text)
const close = (t: TestContext, client: Client) => { t.after(() => client.close()); return client }
const post = (it: Install, token: string) => fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })

test('an agent signs in, does what it was let in for, and is gone once it’s removed', async (t) => {
  const it = await install(t)
  const me = browser(it)
  const one = agent(it, { name: 'Codex' })
  const screen = await one.ask(me)
  assert.deepEqual((await answer(it, me, screen, {})).body, { name: 'Codex', backTo: 'localhost:51234', here: true, level: 'publish', others: [] })

  // Only the browser that it opened can answer, and only from Wiblet's own page.
  assert.equal((await answer(it, browser(it), screen, { answer: 'yes', name: 'Codex', level: 'publish' })).status, 404)
  assert.equal((await answer(it, me, screen, { answer: 'yes', name: 'Codex', level: 'publish' }, 'http://localhost:1')).status, 403)
  const { status, body } = await answer(it, me, screen, { answer: 'yes', name: 'My Codex', level: 'edit' })
  assert.equal(status, 200, body.message)
  assert.equal(await one.finish(me, body.url), undefined)
  assert.equal(one.kept.tokens!.scope, 'read edit')

  const client = close(t, await one.connect())
  const tools = (await client.listTools()).tools.map(({ name }) => name)
  assert.ok(tools.includes('save_draft') && !tools.includes('publish_page') && !tools.includes('take_down_page'))
  const { revision } = await use(client, 'get_page', { page: 'home' })
  assert.equal((await use(client, 'save_draft', { page: 'home', revision, changes: { heading: 'By an agent' } })).editedBy, 'My Codex')

  // It gets a new token by itself when the last one runs out, and each one works once.
  const before = one.kept.tokens!
  one.kept.tokens = { ...before, access_token: 'too-old' }
  close(t, await one.connect())
  assert.notEqual(one.kept.tokens.access_token, 'too-old')
  assert.notEqual(one.kept.tokens.refresh_token, before.refresh_token)

  const { agents } = (await (await me.go('/api/agents')).json()) as any
  assert.deepEqual(agents.map(({ name, level, kind, lastUsed }: any) => [name, level, kind, !!lastUsed]).sort(), [['Agent', 'publish', 'token', false], ['My Codex', 'edit', 'signed_in', true]])

  // It can have another name, and do more or less, without connecting again. An agent can't do that itself.
  const { id } = agents.find(({ name }: any) => name === 'My Codex')
  const change = async (name: string, level: string) => (await me.post('agents', { change: id, name, level })).body.agents.find((each: any) => each.id === id)
  assert.equal((await change('Codex at work', 'publish')).name, 'Codex at work')
  assert.ok((await client.listTools()).tools.some(({ name }) => name === 'publish_page'))
  const again = await use(client, 'get_page', { page: 'home' })
  assert.equal((await use(client, 'save_draft', { page: 'home', revision: again.revision, changes: { note: 'By the same one' } })).editedBy, 'Codex at work')
  assert.equal((await change('Codex at work', 'read')).level, 'read')
  assert.match((await client.callTool({ name: 'save_draft', arguments: { page: 'home', revision: 0, changes: {} } }).catch((error) => error.message) as any).content?.[0]?.text ?? 'refused', /refused|not found|only look/)
  assert.equal((await me.post('agents', { change: id, name: ' ', level: 'read' })).status, 422)
  assert.equal((await me.post('agents', { change: 'nobody', name: 'X', level: 'read' })).status, 404)
  assert.equal((await fetch(`${it.admin.url}/api/agents`, { method: 'POST', headers: { authorization: `Bearer ${one.kept.tokens.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ change: id, name: 'Me', level: 'publish' }) })).status, 404)

  const left = await me.post('agents', { remove: id })
  assert.equal(left.body.agents.length, 1)
  assert.equal((await post(it, one.kept.tokens.access_token)).status, 401)
  const refresh = await fetch(`${it.admin.url}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: one.kept.tokens.refresh_token!, client_id: one.kept.client!.client_id }) })
  assert.deepEqual([refresh.status, (await refresh.json() as any).error], [400, 'invalid_grant'])
})

test('what an agent can use once works once, even many times at the same moment', async (t) => {
  const it = await install(t)
  const me = browser(it)
  const one = agent(it)
  const screen = await one.ask(me)
  await one.finish(me, (await answer(it, me, screen, { answer: 'yes', name: 'Codex', level: 'read' })).body.url)
  const again = () => fetch(`${it.admin.url}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: one.kept.tokens!.refresh_token!, client_id: one.kept.client!.client_id }) }).then(({ status }) => status)
  const all = await Promise.all(Array.from({ length: 10 }, again))
  assert.deepEqual([all.filter((status) => status === 200).length, all.filter((status) => status === 400).length], [1, 9])
})

test('an agent that describes itself at a web address is let in from any port, and no goes back to it', async (t) => {
  const it = await install(t)
  const url = 'https://agent.example/oauth/client.json'
  const real = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...given: Parameters<typeof fetch>) => (String(given[0]) === url
    // This is how Claude Code describes itself: no port, and nothing about what kind of app it is.
    ? Response.json({ client_id: url, client_name: 'Claude Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' })
    // Wiblet on this computer doesn't say that it can read one, so that everything works without the internet.
    : String(given[0]).endsWith('/.well-known/oauth-authorization-server') ? Response.json({ ...await (await real(...given)).json() as object, client_id_metadata_document_supported: true }) : real(...given)))
  const me = browser(it)
  const one = agent(it, { url })
  const screen = await one.ask(me)
  assert.equal(one.kept.client!.client_id, url)
  assert.deepEqual((await answer(it, me, screen, {})).body, { name: 'Claude Code', from: 'agent.example', backTo: 'localhost:51234', here: true, level: 'publish', others: [] })
  assert.equal(await one.finish(me, (await answer(it, me, screen, { answer: 'no' })).body.url), 'access_denied')
  assert.equal(await one.finish(me, (await answer(it, me, await one.ask(me), { answer: 'yes', name: 'Claude Code', level: 'publish' })).body.url), undefined)
  assert.ok((await close(t, await one.connect()).listTools()).tools.some(({ name }) => name === 'publish_page'))

  // The same one signs in again, and takes its own place.
  const again = agent(it, { name: 'Claude Code (wiblet)' })
  const next = await again.ask(me)
  const asks = (await answer(it, me, next, {})).body
  assert.deepEqual([asks.name, asks.others], ['Claude Code', ['Claude Code']])
  await again.finish(me, (await answer(it, me, next, { answer: 'yes', name: asks.name, level: 'publish' })).body.url)
  assert.equal((await post(it, one.kept.tokens!.access_token)).status, 401)
  assert.equal((await post(it, again.kept.tokens!.access_token)).status, 200)
})

test('an agent finds its way from nothing, and gets no more than it asked for', async (t) => {
  const it = await install(t)
  const refused = await fetch(`${it.admin.url}/mcp`, { method: 'POST' })
  assert.equal(refused.headers.get('www-authenticate'), `Bearer resource_metadata="${it.admin.url}/.well-known/oauth-protected-resource/mcp", scope="read edit publish"`)
  assert.match((await post(it, 'wrong')).headers.get('www-authenticate')!, /error="invalid_token"/)
  const about = await (await fetch(`${it.admin.url}/.well-known/oauth-authorization-server`)).json() as any
  assert.deepEqual([about.issuer, about.code_challenge_methods_supported, about.client_id_metadata_document_supported, !!about.registration_endpoint, about.authorization_response_iss_parameter_supported], [it.admin.url, ['S256'], undefined, true, true])
  assert.equal((await fetch(`${it.admin.url}/.well-known/something-else`)).status, 404)

  const me = browser(it)
  const one = agent(it, { name: 'Reader' })
  await one.ask(me)
  const ask = (change: Record<string, string>) => me.go(`/oauth/authorize?${new URLSearchParams({ client_id: one.kept.client!.client_id, response_type: 'code', redirect_uri: BACK, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', ...change })}`)
  const reading = (await ask({ scope: 'read openid' })).headers.get('location')!
  assert.equal((await answer(it, me, reading, {})).body.level, 'read')
  assert.equal((await answer(it, me, reading, { answer: 'yes', name: 'Reader', level: 'publish' })).status, 422)
  assert.match((await ask({ resource: 'https://example.com/mcp' })).headers.get('location')!, /error=invalid_target/)
  // An address that it never gave is never gone to.
  const elsewhere = await ask({ redirect_uri: 'https://evil.example/callback' })
  assert.deepEqual([elsewhere.status, elsewhere.headers.get('location')], [400, null])
  assert.match(await elsewhere.text(), /That agent can’t connect/)
})

test('agents and tokens belong to people once they sign in', async (t) => {
  const it = await install(t)
  const sam = browser(it)
  // This one is from before anyone signed in.
  const { token } = (await sam.post('agents', { name: 'Nightly check', level: 'read' })).body
  assert.equal((await post(it, token)).status, 200)
  assert.equal((await sam.post('agents', { name: 'Nightly check' })).status, 422)
  await sam.post('start', { name: 'Sam Lee', email: 'sam@example.com', password: PASSWORD })
  const invite = (await sam.post('invite_person', { name: 'Kim Park' })).body.link
  const kim = browser(it)

  // Nobody can let an agent in without signing in first.
  const one = agent(it, { name: 'Codex' })
  const screen = await one.ask(kim)
  assert.equal((await answer(it, kim, screen, { answer: 'yes', name: 'Codex', level: 'publish' })).status, 401)
  assert.equal((await kim.go('/api/agents')).status, 401)
  await kim.post('join', { token: invite.split('#')[1], name: 'Kim Park', email: 'kim@example.com', password: PASSWORD })
  await one.finish(kim, (await answer(it, kim, screen, { answer: 'yes', name: 'Codex', level: 'publish' })).body.url)
  const client = close(t, await one.connect())
  const { revision } = await use(client, 'get_page', { page: 'home' })
  assert.equal((await use(client, 'save_draft', { page: 'home', revision, changes: { heading: 'By Codex' } })).editedBy, 'Codex for Kim Park')
  assert.match((await client.callTool({ name: 'invite_person', arguments: { name: 'Eve' } }) as { content: { text: string }[] }).content[0]!.text, /not found/, 'not even an owner’s agent')

  // Someone sees and removes their own. An owner sees everyone's.
  const mine = async (who: Browser) => ((await (await who.go('/api/agents')).json()) as any).agents
  assert.deepEqual((await mine(kim)).map(({ name }: any) => name), ['Codex'])
  assert.deepEqual((await mine(sam)).map(({ name, person }: any) => [name, person.name]).sort(), [['Agent', 'Sam Lee'], ['Codex', 'Kim Park'], ['Nightly check', 'Sam Lee']])
  const nightly = (await mine(sam)).find(({ name }: any) => name === 'Nightly check')
  assert.equal((await kim.post('agents', { remove: nightly.id })).status, 404)
  assert.ok(!JSON.stringify(await mine(sam)).includes(token), 'a token is only shown once')

  // An owner can hold back someone else's, and only whoever it works for can let it do more.
  const codex = (await mine(kim))[0]
  assert.equal((await kim.post('agents', { change: nightly.id, name: 'Mine now', level: 'read' })).status, 404)
  assert.equal((await sam.post('agents', { change: codex.id, name: 'Codex', level: 'edit' })).status, 200)
  const more = await sam.post('agents', { change: codex.id, name: 'Codex', level: 'publish' })
  assert.deepEqual([more.status, more.body.message], [403, 'Only Kim Park can let it do more. You can let it do less.'])
  assert.equal((await kim.post('agents', { change: codex.id, name: 'Kim’s Codex', level: 'publish' })).status, 200)
  // What it did before is still its, and so it is once Kim has another name.
  const did = async (by: string) => (await sam.post('list_changes', { by })).body.changes.map(({ by, id }: any) => [by, id])
  assert.deepEqual([await did('Codex for Kim Park'), await did('Kim’s Codex for Kim Park')], [[], [['Kim’s Codex for Kim Park', 'home']]])
  assert.equal((await kim.post('change_person', { person: (await kim.me()).me.id, name: 'Kim Lee' })).body.name, 'Kim Lee')
  assert.deepEqual(await did('Kim’s Codex for Kim Lee'), [['Kim’s Codex for Kim Lee', 'home']])
  // Another one that takes the old name starts with nothing.
  await kim.post('agents', { name: 'Codex', level: 'publish' })
  assert.deepEqual(await did('Codex for Kim Lee'), [])

  // What someone connected goes when they do.
  await sam.post('remove_person', { person: (await kim.me()).me.id })
  assert.equal((await post(it, one.kept.tokens!.access_token)).status, 401)
  assert.equal((await post(it, token)).status, 200)
})

test('the key from an older Wiblet works until it’s removed, and doesn’t come back', async (t) => {
  const it = await install(t)
  assert.equal((await post(it, keys.agent)).status, 200)
  const me = browser(it)
  const [old] = ((await (await me.go('/api/agents')).json()) as any).agents
  await me.post('agents', { remove: old.id })
  assert.equal((await post(it, keys.agent)).status, 401)
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url)
  assert.equal((await post(it, keys.agent)).status, 401)
})
