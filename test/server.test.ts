// The admin on a server, where anyone can reach it: behind something that does the HTTPS, and shut to everyone without an account.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { listen } from 'wiblet/http'
import { WebSocket } from 'ws'
import { openLive } from '../apps/admin/src/live.ts'
import type { Problem } from '../apps/admin/src/problem.ts'
import { startAdmin } from '../apps/admin/src/server.ts'
import { connectWebsite } from '../apps/admin/src/website.ts'
import { askDatabase, install, keys, sharedDatabase } from './install.ts'

const root = join(import.meta.dirname, '..')
const ADDRESS = 'https://admin.example.com'
const PASSWORD = 'correct horse battery'

async function openServer(t: TestContext) {
  const it = await install(t)
  const admin = await startAdmin({ port: 0, address: ADDRESS, websiteUrl: it.site.url, websiteAddress: 'https://www.example.com', keys, database: await it.placeOf('server'), media: join(it.folder, 'server'), guides: join(root, 'docs'), screens: join(root, 'apps/admin/dist') })
  t.after(() => admin.stop().catch(() => undefined))
  const jar = new Map<string, string>()
  /** As it comes from what's in front of the admin. */
  const go = (path: string, { body, headers = {}, cookies = jar }: { body?: string | undefined; headers?: Record<string, string>; cookies?: Map<string, string> } = {}) => new Promise<{ status: number; headers: Record<string, string>; set: string[]; text: string; json: () => any }>((done, failed) => {
    const asked = request(admin.url + path, { method: body === undefined ? 'GET' : 'POST', headers: { host: 'admin.example.com', ...(body !== undefined && { 'content-type': 'application/json' }), ...(cookies.size && { cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') }), ...headers } }, async (response) => {
      let text = ''
      for await (const chunk of response) text += chunk
      const set = response.headers['set-cookie'] ?? []
      for (const one of set) { const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(one)!; if (value) cookies.set(name, value); else cookies.delete(name) }
      done({ status: response.statusCode!, headers: response.headers as Record<string, string>, set, text, json: () => JSON.parse(text) })
    })
    asked.on('error', failed)
    asked.end(body)
  })
  const post = (name: string, input: object = {}, more = {}) => go(name.startsWith('/') ? name : `/api/${name}`, { body: JSON.stringify(input), ...more })
  const first = async () => (await post('join', { token: admin.firstLink!.split('#')[1], name: 'Sam Lee', email: 'sam@example.com', password: PASSWORD }))
  return { it, admin, go, post, first }
}

test('an admin on a server is shut until someone opens the link in its log', async (t) => {
  const { it, admin, go, post, first } = await openServer(t)
  assert.match(admin.firstLink!, /^https:\/\/admin\.example\.com\/join#/)
  assert.deepEqual((await go('/api/me')).json(), { signIn: true, passwords: true, onServer: true, nobodyYet: true })
  for (const name of ['list_pages', 'get_page', 'list_people', 'agents', 'sign_in_settings', 'publish_page']) assert.equal((await post(name)).status, 401, name)
  assert.equal((await post('start', { name: 'Eve', email: 'eve@example.com', password: PASSWORD })).status, 403)
  // The key that a local Wiblet has for agents is no use here.
  assert.equal((await post('/mcp', {}, { headers: { authorization: `Bearer ${keys.agent}` } })).status, 401)
  assert.equal((await go('/api/me', { headers: { host: 'localhost:4700' } })).status, 403)
  assert.equal((await go('/health', { headers: { host: '10.0.0.3:4700' } })).status, 200)
  assert.equal((await go('/ready', { headers: { host: '10.0.0.3:4700' } })).status, 200)

  assert.deepEqual((await post('link', { token: admin.firstLink!.split('#')[1] })).json().for, 'first')
  const made = await first()
  assert.deepEqual([made.status, made.json().me.owner], [200, true])
  assert.match(made.set[0]!, /HttpOnly; SameSite=Lax; Secure;/)
  assert.equal((await first()).status, 404, 'it works once')
  const list = (await post('list_pages')).json()
  assert.deepEqual([list.website.url, list.website.on], ['https://www.example.com', true], 'people open the website at its own address')
  assert.match((await post('invite_person', { name: 'Kim' })).json().link, /^https:\/\/admin\.example\.com\/join#/)
  assert.equal((await post('list_pages', {}, { headers: { origin: 'https://evil.example' } })).status, 403)
  assert.equal((await post('list_pages', {}, { headers: { origin: ADDRESS } })).status, 200)

  // Once someone has an account, starting again gives no link.
  await admin.stop()
  const again = await startAdmin({ port: 0, address: ADDRESS, websiteUrl: it.site.url, keys, database: await it.placeOf('server'), media: join(it.folder, 'server'), guides: join(root, 'docs'), screens: join(root, 'apps/admin/dist') })
  assert.equal(again.firstLink, undefined)
  await again.stop()
})

test('live changes and agents work at the server’s own address', async (t) => {
  const { admin, go, post, first } = await openServer(t)
  await first()
  const cookie = async () => { const jar = new Map<string, string>(); await post('sign_in', { email: 'sam@example.com', password: PASSWORD }, { cookies: jar }); return [...jar].map(([name, value]) => `${name}=${value}`).join('; ') }
  const mine = await cookie()
  const open = (headers: Record<string, string>) => new Promise<boolean>((done) => { const one = new WebSocket(`${admin.url.replace('http', 'ws')}/live`, { headers: { host: 'admin.example.com', ...headers } }); one.once('open', () => { one.close(); done(true) }); one.once('error', () => done(false)) })
  assert.deepEqual([await open({ cookie: mine, origin: ADDRESS }), await open({ cookie: mine, origin: 'https://evil.example' }), await open({})], [true, false, false])

  const refused = await post('/mcp')
  assert.match(refused.headers['www-authenticate']!, /resource_metadata="https:\/\/admin\.example\.com\/\.well-known\/oauth-protected-resource\/mcp"/)
  const about = (await go('/.well-known/oauth-authorization-server')).json()
  // Here it can read what an agent says about itself on the web.
  assert.deepEqual([about.issuer, about.token_endpoint, about.client_id_metadata_document_supported], [ADDRESS, `${ADDRESS}/oauth/token`, true])
  const { client_id } = (await post('/oauth/register', { client_name: 'Some web app', redirect_uris: ['https://app.example.com/back'], token_endpoint_auth_method: 'none' })).json()
  const asked = await go(`/oauth/authorize?${new URLSearchParams({ client_id, response_type: 'code', redirect_uri: 'https://app.example.com/back', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256' })}`)
  assert.ok(asked.set.length && asked.set.every((one) => /secure/i.test(one)), asked.set.join('\n'))
  const screen = asked.headers.location!
  assert.deepEqual((await post(screen, {}, { headers: { origin: ADDRESS } })).json(), { name: 'Some web app', backTo: 'app.example.com', here: false, level: 'publish', others: [] })
  const { url } = (await post(screen, { answer: 'yes', name: 'Some web app', level: 'edit' }, { headers: { origin: ADDRESS } })).json()
  const back = new URL((await go(new URL(url).pathname)).headers.location!)
  assert.deepEqual([back.origin, back.searchParams.get('iss')], ['https://app.example.com', ADDRESS])
  const got = (await go('/oauth/token', { body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: 'https://app.example.com/back', client_id, code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } })).json()
  // A server can't see the agent's files, and mustn't show it its own.
  const add = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_media', arguments: { path: '/etc/hostname' } } }, { cookies: new Map(), headers: { authorization: `Bearer ${got.access_token}`, accept: 'application/json, text/event-stream' } })
  assert.match(add.text, /Send the picture’s bytes as data/)
})

test('nobody can fill it up with half-finished sign-ins, or keep it busy with wrong passwords', async (t) => {
  const { it, post, first } = await openServer(t)
  await first()
  const tries = await Promise.all(Array.from({ length: 60 }, (_, index) => post('sign_in', { email: `${index}@example.com`, password: 'not the password' })))
  assert.ok(tries.some(({ status }) => status === 429) && tries.some(({ status }) => status === 401))
  assert.equal((await post('sign_in', { email: 'sam@example.com', password: PASSWORD })).status, 200, 'and it’s over in a moment')
  for (let index = 0; index < 520; index++) assert.equal((await post('/oauth/register', { client_name: `${index}`, redirect_uris: ['http://localhost/back'], token_endpoint_auth_method: 'none' })).status, 201)
  const { url, schema } = await it.placeOf('server')
  const [{ clients }] = await askDatabase<{ clients: number }>(url!, `SELECT count(*)::int AS clients FROM ${schema}.oauth WHERE model = 'Client'`) as [{ clients: number }]
  assert.ok(clients <= 501, String(clients))
})

test('it says what a server still needs, and doesn’t open to other computers by accident', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const run = (env: Record<string, string>) => new Promise<[number | null, string]>((done) => {
    const child = spawn(process.execPath, [join(root, 'apps/admin/src/main.ts')], { env: { PATH: process.env.PATH, WIBLET_ADMIN_PORT: '0', ...env }, stdio: 'pipe' })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { said += text; if (/^Admin/m.test(said)) child.kill('SIGTERM') })
    child.once('close', (code) => done([code, said]))
  })
  assert.match((await run({ HOST: '0.0.0.0', WIBLET_ADMIN_DATA: folder }))[1], /Other computers could open this admin/)
  assert.match((await run({ WIBLET_ADDRESS: 'http://admin.example.com' }))[1], /has to start with https/)
  assert.match((await run({ WIBLET_ADDRESS: ADDRESS }))[1], /WIBLET_SITE_URL[\s\S]*WIBLET_SITE_KEY[\s\S]*WIBLET_DATA[\s\S]*WIBLET_ADMIN_DATABASE_URL/)
  for (const more of [{ WIBLET_ADDRESS: ADDRESS }, {}] as Record<string, string>[]) assert.match((await run({ ...more, WIBLET_ADMIN_DATA: folder, WIBLET_SITE_URL: 'http://www.example.com', WIBLET_SITE_KEY: 'a-key-for-the-test-that-is-long', WIBLET_DATA: folder, WIBLET_ADMIN_DATABASE_URL: 'postgres://localhost:1' }))[1], /WIBLET_SITE_URL has to start with https/)
  const [code, said] = await run({ WIBLET_ADDRESS: ADDRESS, WIBLET_SITE_URL: 'http://localhost:1', WIBLET_SITE_KEY: 'a-key-for-the-test-that-is-long', WIBLET_DATA: folder, WIBLET_ADMIN_DATABASE_URL: await sharedDatabase() })
  assert.equal(code, 0, 'it stops by itself')
  assert.match(said, /https:\/\/admin\.example\.com\/join#[\w-]{43}[\s\S]*Admin {4}https:\/\/admin\.example\.com/)
})

test('what’s in front of the website says something of its own', async (t) => {
  let status = 502
  const front = createServer((_, response) => response.writeHead(status, { 'content-type': 'text/html' }).end('<h1>Bad gateway</h1>'))
  const url = await listen(front, 0)
  t.after(() => front.close())
  const website = connectWebsite(url, 'a-key-for-the-test-that-is-long')
  for (const [code, kind, words] of [[502, 'website_off', /isn’t answering/], [503, 'website_off', /isn’t answering/], [504, 'website_off', /look again in a moment/], [413, 'website_refused', /Raise its limit/], [404, 'website_refused', /can’t read \(404\)/]] as const) {
    status = code
    await assert.rejects(website.describe(), (error: Problem) => error.code === kind && words.test(error.message))
  }
})

test('someone who opens the admin just as it stops doesn’t keep it from stopping', async (t) => {
  const server = createServer()
  let letIn = () => {}
  const live = openLive(server, async () => { await new Promise<void>((done) => { letIn = done }); return { id: '', name: 'You', owner: true } }, () => { throw new Error('Too late') }, async () => {})
  const url = await listen(server, 0)
  const tab = connect(Number(new URL(url).port))
  t.after(() => tab.destroy())
  tab.write('GET /live HTTP/1.1\r\nhost: x\r\nconnection: upgrade\r\nupgrade: websocket\r\nsec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n')
  await new Promise((done) => server.once('upgrade', done))
  live.stop()
  server.closeAllConnections()
  const closed = new Promise((done) => server.close(done))
  letIn()
  await closed
})
