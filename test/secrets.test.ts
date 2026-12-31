// Keys and other settings that an owner gives the website from the admin: kept on its own server, used by its code, and never given back.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { defineSite } from 'wiblet'
import { startHost } from 'wiblet/host'
import { hide, isSecretName, openSecrets } from 'wiblet/secrets'
import { startSite } from 'wiblet/site'
import { connectWebsite, isPrivate } from '../apps/admin/src/website.ts'
import { browser } from './browser.ts'
import { freePort, install } from './install.ts'
import { NEEDS, packShop, repository, usesIt } from './repository.ts'

const key = 'a-key-that-is-long-enough'
const SECRET = 'sk_live_4f9a"b/c+d e'

function folder(t: TestContext) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-secrets-')))
  t.after(() => rmSync(place, { recursive: true, force: true, maxRetries: 5 }))
  return place
}
/** Every file in a folder, as one text. */
const everything = (place: string) => readdirSync(place, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(join(one.parentPath, one.name), 'latin1')).join('\n')

test('a secret is kept sealed, and only the key that the website was started with opens it', (t) => {
  const data = folder(t)
  const env: NodeJS.ProcessEnv = { ON_SERVER: 'from the server' }
  const secrets = openSecrets({ data, key, env })
  const keep = (name: string, value: string | undefined, by: string) => secrets.prepare(name, value, by)()
  assert.deepEqual([secrets.values(), secrets.about(['SHOP_KEY'])], [{}, { SHOP_KEY: {} }])
  keep('SHOP_KEY', SECRET, 'Jo')
  keep('OTHER_KEY', 'another one', 'Sam')
  assert.deepEqual(secrets.values(), { SHOP_KEY: SECRET, OTHER_KEY: 'another one' })
  const { SHOP_KEY: about } = secrets.about(['SHOP_KEY'])
  assert.deepEqual([about!.from, about!.by, 'at' in about!], ['admin', 'Jo', true])
  assert.ok(!everything(data).includes('sk_live') && !everything(data).includes(Buffer.from(SECRET).toString('base64')))

  // A copy of the folder is no use without the key.
  const thief = openSecrets({ data, key: 'some-other-key-that-is-long', env: {} })
  assert.deepEqual([thief.values(), thief.about([]).SHOP_KEY!.lost], [{}, true])
  // One can't be passed off as another, or changed.
  const file = JSON.parse(readFileSync(join(data, 'secrets.json'), 'utf8'))
  writeFileSync(join(data, 'secrets.json'), JSON.stringify({ ...file, secrets: { ...file.secrets, SHOP_KEY: file.secrets.OTHER_KEY } }))
  assert.deepEqual(openSecrets({ data, key, env }).values(), { OTHER_KEY: 'another one' })
  writeFileSync(join(data, 'secrets.json'), JSON.stringify(file))

  // The website's own code can write there, so one that makes no sense is passed over.
  for (const wrong of [{}, null, 'no', { at: 'x', by: 'y', sealed: [1, 2, 3] }, { at: 'x', by: 'y', sealed: ['', '', ''] }]) {
    writeFileSync(join(data, 'secrets.json'), JSON.stringify({ ...file, secrets: { ...file.secrets, WRONG_KEY: wrong } }))
    assert.deepEqual([openSecrets({ data, key, env }).values(), !!secrets.about([]).SHOP_KEY], [{ SHOP_KEY: SECRET, OTHER_KEY: 'another one' }, true])
  }
  writeFileSync(join(data, 'secrets.json'), JSON.stringify(file))

  // What's set on the server wins, and comes from there alone.
  env.SHOP_KEY = 'the server’s'
  assert.deepEqual([secrets.values(), secrets.about(['SHOP_KEY', 'ON_SERVER']).SHOP_KEY!.from, secrets.about(['ON_SERVER']).ON_SERVER], [{ OTHER_KEY: 'another one' }, 'server', { from: 'server' }])
  delete env.SHOP_KEY
  keep('SHOP_KEY', undefined, 'Jo')
  assert.deepEqual(secrets.values(), { OTHER_KEY: 'another one' })

  // A file that this Wiblet doesn't know is left alone, and the website goes on without it.
  writeFileSync(join(data, 'secrets.json'), '{"format":9}')
  const later = openSecrets({ data, key, env })
  assert.deepEqual(later.values(), {})
  assert.throws(() => later.prepare('SHOP_KEY', 'x', 'Jo'), /can’t be read/)
  assert.equal(readFileSync(join(data, 'secrets.json'), 'utf8'), '{"format":9}')
})

test('only names that change nothing about how the server runs can be set', () => {
  for (const name of ['RESEND_API_KEY', 'SHOP_URL', 'PGP_KEY', 'LDAP_PASSWORD', 'HOSTED_BY', 'PATHS', 'GIT_TOKEN', 'NPM_TOKEN']) assert.ok(isSecretName(name), name)
  for (const name of ['NODE_OPTIONS', 'WIBLET_SITE_KEY', 'WIBLET_DATABASE_URL', 'PGHOST', 'LD_PRELOAD', 'PATH', 'HOST', 'HTTPS_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'GCONV_PATH', 'http_proxy', 'a', '__proto__', 'A B', '']) assert.ok(!isSecretName(name), name)
  assert.throws(() => defineSite({ name: 'One', layout: () => null, pages: {}, settings: { NODE_OPTIONS: { label: 'no' } } }), /The site has a setting called "NODE_OPTIONS"/)
  assert.equal(hide(`a ${SECRET} b ${encodeURIComponent(SECRET)} c ${JSON.stringify(SECRET)}`, { SHOP_KEY: SECRET, SHORT: 'a' }), 'a [SHOP_KEY] b [SHOP_KEY] c "[SHOP_KEY]"')
  assert.equal(hide('<b>x&amp;y&quot;12345</b>', { SHOP_KEY: 'x&y"12345' }), '<b>[SHOP_KEY]</b>', 'the way React writes it')
  assert.equal(hide('one-key-12345 and one-key-1', { SHORT_KEY: 'one-key-1', LONG_KEY: 'one-key-12345' }), '[LONG_KEY] and [SHORT_KEY]')
  assert.equal(hide("'a line of a long key\\n' +\n 'another line of the key'", { SHOP_KEY: 'a line of a long key\nanother line of the key' }), "'[SHOP_KEY]\\n' +\n '[SHOP_KEY]'")
})

test('a secret is only sent where nobody on the way can read it', async () => {
  for (const address of ['https://www.example.com', 'http://localhost:4800', 'http://127.0.0.1:4800', 'http://[::1]:4800', 'http://website:4800']) assert.ok(isPrivate(address), address)
  for (const address of ['http://www.example.com', 'http://10.0.0.5:4800', 'http://203.0.113.9', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://3405803785']) assert.ok(!isPrivate(address), address)
  await assert.rejects(connectWebsite('http://www.example.com', key).setSecret('SHOP_KEY', SECRET, 'Jo'), /others on the way could read this/)
})

test('the website starts again with a new secret, and keeps the old one if it doesn’t work', async (t) => {
  const place = folder(t)
  const file = await packShop(place)
  const said: string[] = []
  for (const stream of [process.stdout, process.stderr]) { const { write } = stream; stream.write = ((words: string | Uint8Array, ...rest: []) => { said.push(String(words)); return write.call(stream, words, ...rest) }) as typeof stream.write; t.after(() => { stream.write = write }) }

  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH }
  const data = join(place, 'data')
  const start = (key: string) => startHost({ key, data, port: 0, env })
  let host = await start(key)
  t.after(() => host.stop())
  let website = connectWebsite(host.url, key)
  const page = async () => /<h1>(.*?)<\/h1>/.exec((await website.visit('/')).html)?.[1]
  // It can be set before there's any code.
  await website.setSecret('SHOP_KEY', 'first-key', 'Jo')
  await website.sendBuild('one', new Blob([file]).stream(), file.length)
  await website.publish('home', { version: '1', publishedAt: new Date().toISOString(), by: 'Jo', content: { heading: 'Hello', intro: 'Hi', photo: { id: '', alt: '' }, steps: [], seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false } })
  assert.equal(await page(), 'A shop with a key of 9')
  const { site: about } = await website.describe()
  assert.deepEqual(about.settings, [{ name: 'SHOP_KEY', label: 'the shop’s key', set: true }, { name: 'SHOP_NAME', label: 'what the shop is called', optional: true, plain: true, set: false }])

  // Nobody waits while it changes, and nothing says what it is.
  let failed = 0
  const visitors = setInterval(() => void website.visit('/').then(({ status }) => { if (status !== 200) failed++ }), 20)
  await website.setSecret('SHOP_KEY', ` ${SECRET}\n`, 'Sam')
  await website.setSecret('SHOP_NAME', 'The corner shop', 'Sam')
  clearInterval(visitors)
  assert.deepEqual([await page(), failed], [`The corner shop with a key of ${SECRET.length}`, 0])
  const states = (await website.secrets(['SHOP_KEY', 'NOT_SET']))!.secrets
  assert.deepEqual([states.SHOP_KEY!.by, states.NOT_SET], ['Sam', {}])
  assert.ok(!JSON.stringify([states, await website.describe()]).includes('sk_live'))

  // One that breaks a page is never kept, and the message leaves it out. One that a page would show is stopped too.
  for (const [value, message] of [['bad-key-12345', /With it, the website can’t draw a page[^]*\/: The shop said no to \[SHOP_KEY\]/], ['show-key-12345', /would show visitors the value of SHOP_KEY/], ['show&pass"word-12345', /would show visitors/]] as const) {
    await assert.rejects(website.setSecret('SHOP_KEY', value, 'Jo'), (error: Error) => message.test(error.message) && !error.message.includes(value))
    assert.equal(await page(), `The corner shop with a key of ${SECRET.length}`)
  }
  await website.setSecret('SHOP_KEY', 'log-key-12345', 'Jo')
  assert.equal(await page(), 'The corner shop with a key of 13')
  assert.ok(said.join('').includes('My key is [SHOP_KEY]') && !said.join('').includes('log-key-12345'))
  for (const [name, value, message] of [['NODE_OPTIONS', '--inspect', /can’t be set from the admin/], ['SHOP_KEY', '  ', /can’t be kept/], ['SHOP_KEY', 'a\0b', /can’t be kept/], ['SHOP_KEY', 'x'.repeat(70_000), /can’t be kept/], ['SHOP_KEY', '字'.repeat(30_000), /can’t be kept/], ['SHOP_KEY', 'half \ud83d', /can’t be kept/]] as const) await assert.rejects(website.setSecret(name, value, 'Jo'), message)
  assert.equal((await fetch(`${host.url}/_wiblet/secrets`)).status, 401)
  assert.equal((await fetch(`${host.url}/_wiblet/secrets/SHOP_KEY`, { method: 'POST', headers: { authorization: 'Bearer nope' }, body: '{"value":"x"}' })).status, 401)
  assert.equal((await fetch(`${host.url}/_wiblet/secrets/SHOP_KEY`, { headers: { authorization: `Bearer ${key}` } })).status, 404, 'there’s no way to ask for one')

  // It's there after a restart, and the server's own setting wins.
  await website.setSecret('SHOP_KEY', null, 'Jo')
  assert.equal(await page(), 'The corner shop with no key')
  await website.setSecret('SHOP_KEY', 'last-key', 'Jo')
  await host.stop()
  env.SHOP_NAME = 'The server’s shop'
  host = await start(key)
  website = connectWebsite(host.url, key)
  assert.equal(await page(), 'The server’s shop with a key of 8')
  await assert.rejects(website.setSecret('SHOP_NAME', 'Mine', 'Jo'), /set in the server’s own settings, and those win/)

  // With another key for the website, they're gone, and it still runs.
  await host.stop()
  const other = 'another-key-that-is-long'
  host = await start(other)
  website = connectWebsite(host.url, other)
  assert.equal(await page(), 'The server’s shop with no key')
  assert.equal((await website.secrets([]))!.secrets.SHOP_KEY!.lost, true)
  await website.setSecret('SHOP_KEY', 'once-more', 'Jo')
  assert.equal(await page(), 'The server’s shop with a key of 9')
  assert.ok(!everything(join(data, 'builds')).includes('once-more'))

  // If the disk is full, the website stays as it was.
  mkdirSync(join(data, 'secrets.json.next'))
  await assert.rejects(website.setSecret('SHOP_KEY', 'not-kept', 'Jo'), /couldn’t save it/)
  assert.equal(await page(), 'The server’s shop with a key of 9')
  rmSync(join(data, 'secrets.json.next'), { recursive: true })

  // Code that needs two before it starts can be given one after the other, and pages that were broken already can stay so.
  const needy = await packShop(join(place, 'needy'), (code) => `if (!process.env.WIBLET_TRY && (!process.env.SHOP_KEY || !process.env.OTHER_KEY)) throw new Error('Two keys, please')\n${code}`)
  await assert.rejects(website.sendBuild('two', new Blob([needy]).stream(), needy.length), /Two keys, please/)
  await website.setSecret('OTHER_KEY', 'the-other-one', 'Jo')
  await website.sendBuild('two', new Blob([needy]).stream(), needy.length)
  await host.stop()
  host = await start(key)
  website = connectWebsite(host.url, key)
  assert.equal((await website.visit('/')).status, 503, 'the key changed back, so both are gone')
  assert.match((await website.setSecret('OTHER_KEY', 'the-other-one', 'Jo'))[0]!.message, /didn’t start[^]*Two keys, please/)
  assert.deepEqual(await website.setSecret('SHOP_KEY', 'and-this-one', 'Jo'), [])
  assert.equal(await page(), 'The server’s shop with a key of 12')
})

test('an owner sets one for test and another for live, and nobody else can', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  const site = join(repo.folder, 'src/site.tsx')
  writeFileSync(site, readFileSync(site, 'utf8').replace('pages: { home }', `${NEEDS}pages: { home }`))
  repo.commit('Open a shop', (code) => usesIt(code).replace("' with no key'", "(() => { throw new Error('No key') })()"))
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0, env: { PATH: process.env.PATH } })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()

  // The draft website runs, and says what it misses.
  let list = await ask('list_secrets')
  assert.deepEqual(list.secrets.map(({ name, for: whose, test, live }: any) => ({ name, whose, test, live })), [{ name: 'SHOP_KEY', whose: ['The website’s code'], test: {}, live: {} }, { name: 'SHOP_NAME', whose: ['The website’s code'], test: {}, live: {} }])
  let [build] = (await ask('deploys')).builds
  assert.deepEqual(build.problems.map(({ message }: any) => message), ['No key'])
  list = await ask('set_secret', { name: 'SHOP_KEY', where: 'test', value: 'test-key-123' })
  assert.deepEqual([list.secrets[0].test.by, list.secrets[0].live], ['Jo', {}]);
  [build] = (await ask('deploys')).builds
  assert.equal(build.problems, undefined, 'the page works on test now')

  // Live has its own, and going live needs it.
  await ask('set_secret', { name: 'SHOP_KEY', where: 'live', value: SECRET })
  await ask('put_live', { build: build.id })
  // The draft is drawn, and the publish is tried, with the test value.
  assert.match((await ask('preview_page', { page: 'home' })).html, /with a key of (<!-- -->)?12/)
  await ask('publish_page', { page: 'home', revision: 0 })
  assert.match(await (await fetch(live.url)).text(), new RegExp(`with a key of ${SECRET.length}<`))
  // A new test value reaches drafts at once.
  await ask('set_secret', { name: 'SHOP_KEY', where: 'test', value: 'test-key-12345' })
  assert.match((await ask('preview_page', { page: 'home' })).html, /with a key of (<!-- -->)?14/)

  // The admin keeps no copy of the live one, and nobody hears either.
  assert.ok(!everything(join(repo.place, 'server')).includes('sk_live') && !everything(join(repo.place, 'server')).includes('test-key-123'))
  const answers = JSON.stringify([await ask('list_secrets'), await ask('list_pages'), await ask('deploys')])
  assert.ok(!answers.includes('sk_live') && !answers.includes('test-key'))

  // Only an owner sets one: not another person, and not an agent, which can still see what's missing.
  const { token } = (await me.post('agents', { name: 'Builder', level: 'publish' })).body
  const agent = (name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${token}` })
  assert.equal((await agent('list_secrets')).body.secrets[1].name, 'SHOP_NAME')
  assert.deepEqual([(await agent('set_secret', { name: 'SHOP_KEY', where: 'live', value: 'mine' })).status, (await agent('remove_secret', { name: 'SHOP_KEY', where: 'live' })).status], [403, 403])
  const mcp = await (await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).json() as any
  const tools = mcp.result.tools.map(({ name }: any) => name)
  assert.deepEqual([tools.includes('list_secrets'), tools.includes('set_secret'), tools.includes('remove_secret')], [true, false, false])
  const sam = browser(it)
  await sam.post('join', { token: (await ask('invite_person', { name: 'Sam' })).link.split('#')[1], name: 'Sam', email: 'sam@example.com', password: 'correct horse battery' })
  assert.equal((await sam.post('set_secret', { name: 'SHOP_KEY', where: 'live', value: 'mine' })).status, 403)
  assert.match((await me.post('set_secret', { name: 'OTHER_KEY', where: 'live', value: 'x' })).body.message, /Nothing on the website asks for OTHER_KEY/)
  assert.match((await ask('remove_secret', { name: 'SHOP_KEY', where: 'test' })).secrets[0].test.from ?? 'gone', /gone/)
})

/** A small website that runs from its code, with an admin. */
async function atHome(t: TestContext, dotEnv?: string, more = (code: string) => code) {
  const root = folder(t)
  mkdirSync(join(root, 'src'))
  symlinkSync(join(import.meta.dirname, '../node_modules'), join(root, 'node_modules'))
  writeFileSync(join(root, 'package.json'), '{"name":"shop","type":"module"}')
  writeFileSync(join(root, 'src/site.tsx'), more(`import { definePage, defineSite, field } from 'wiblet'
import { shop } from './shop.ts'
const settings = { SHOP_KEY: { label: 'the shop’s key' }, SHOP_CITY: { label: 'where it is', optional: true, public: true } }
const page = definePage({ title: 'Home', path: '/', fields: { title: field.text({ label: 'Title' }) }, start: { title: 'Hello' }, component: ({ content }) => <h1>{content.title} {shop} {process.env.SHOP_CITY ?? 'nowhere'}</h1> })
export default defineSite({ name: 'Shop', layout: ({ children }) => <html><head><title>Shop</title></head><body>{children}</body></html>, pages: { home: page }, settings })
`))
  // It's read as the code starts, and not when a page is drawn.
  writeFileSync(join(root, 'src/shop.ts'), `const key = process.env.SHOP_KEY
if (key === 'bad-key-12345') throw new Error('The shop said no to ' + key)
export const shop = key ? 'has a key of ' + key.length : 'has none'
`)
  if (dotEnv) writeFileSync(join(root, '.env'), dotEnv)
  const it = await install(t)
  await it.admin.stop()
  const open = async () => { const site = await startSite({ root, port: 0, key }); t.after(site.stop); return site }
  const site = await open()
  it.admin = await it.openAdmin(site.url, undefined, key)
  const page = async () => /<h1[^>]*>(.*?)<\/h1>/s.exec(await (await fetch(site.url)).text())?.[1]?.replaceAll(/<!--.*?-->/g, '')
  const list = async () => Object.fromEntries((await it.call('list_secrets')).body.secrets.map((one: any) => [one.name, one.live]))
  return { it, root, site, open, page, list, set: (name: string, value: string) => it.call('set_secret', { name, where: 'live', value }) }
}

test('on your own computer, a secret from the admin works at once and stays there', async (t) => {
  const { it, root, site, open, page, list, set } = await atHome(t)
  const said: string[] = []
  const { error } = console
  console.error = (...words) => { said.push(words.join(' ')) }
  t.after(() => { console.error = error })
  assert.equal(await page(), 'Hello has none nowhere')
  assert.deepEqual(await list(), { SHOP_KEY: {}, SHOP_CITY: {} })
  assert.equal((await set('SHOP_KEY', 'good-key-12345')).status, 200)
  assert.equal(await page(), 'Hello has a key of 14 nowhere')
  assert.deepEqual([(await list()).SHOP_KEY.from, (await list()).SHOP_KEY.by], ['admin', 'You'])
  assert.ok(!everything(join(root, '.wiblet')).includes('good-key') && !JSON.stringify((await it.call('list_secrets')).body).includes('good-key'))
  // Nobody gets at them without the key, and no agent can set one.
  assert.equal((await fetch(`${site.url}/_wiblet/secrets?names=SHOP_KEY`)).status, 401)
  assert.equal((await fetch(`${site.url}/_wiblet/secrets/SHOP_KEY`, { method: 'POST', body: '{"value":"x"}' })).status, 401)
  assert.equal((await fetch(`${site.url}/.wiblet/secrets.json`)).status, 403)

  // The code may not run with it. It stays, so whoever builds the website can see why, and can still take it back.
  const bad = await set('SHOP_KEY', 'bad-key-12345')
  assert.deepEqual([bad.status, bad.body.problems], [200, [{ path: '', message: 'The shop said no to [SHOP_KEY]' }]])
  // Nobody reads it anywhere else either.
  const [pages, stuck] = [await it.call('list_pages'), (await it.call('list_secrets')).body]
  const wrong = await (await fetch(site.url)).text()
  assert.match(pages.body.website.message + wrong + stuck.trouble, /no to \[SHOP_KEY\].*no to \[SHOP_KEY\].*no to \[SHOP_KEY\]/s)
  assert.doesNotMatch(JSON.stringify(pages.body) + wrong + JSON.stringify(stuck) + said.join(''), /key-12345/)
  assert.deepEqual([stuck.canSet, stuck.folder], [true, root])
  const gone = await it.call('remove_secret', { name: 'SHOP_KEY', where: 'live' })
  assert.deepEqual([gone.status, gone.body.problems, await page()], [200, [], 'Hello has none nowhere'])
  assert.equal((await set('NODE_OPTIONS', 'x')).status, 404)

  // It's still there after a restart, and nothing of it is left in the environment before that.
  await set('SHOP_KEY', 'good-key-12345')
  await site.stop()
  assert.equal(process.env.SHOP_KEY, undefined)
  const again = await open()
  assert.match(await (await fetch(again.url)).text(), /has a key of 14/)

  // A file from a newer Wiblet is left alone, and the owner hears why nothing changed.
  await again.stop()
  writeFileSync(join(root, '.wiblet/secrets.json'), '{"format":9}')
  const odd = connectWebsite((await open()).url, key)
  await assert.rejects(odd.setSecret('SHOP_KEY', 'good-key-12345', 'You'), /Nothing was changed, because secrets\.json in the website’s \.wiblet folder can’t be read/)
})

test('a .env still works and wins, and taking a line out of it works at once', async (t) => {
  process.env.SHOP_CITY = 'Sydney'
  t.after(() => { delete process.env.SHOP_CITY })
  const { it, root, site, page, list, set } = await atHome(t, 'SHOP_KEY=from-the-file\nSHOP_CITY=Springfield\nWIBLET_SOMETHING=1\n')
  assert.equal(await page(), 'Hello has a key of 13 Sydney')
  assert.deepEqual(await list(), { SHOP_KEY: { from: 'server', in: '.env' }, SHOP_CITY: { from: 'server', in: 'terminal' } })
  const [file, terminal] = [await set('SHOP_KEY', 'mine-is-longer-1'), await set('SHOP_CITY', 'Perth')]
  assert.deepEqual([file.status, file.body.message, terminal.body.message], [422, 'SHOP_KEY is set in the website’s .env, and that wins. Take it out there first.', 'SHOP_CITY is set in the terminal that the website was started from, and that wins. Take it out there first.'])
  const write = (words: string, at: number) => { writeFileSync(join(root, '.env'), words); utimesSync(join(root, '.env'), at, at) }
  write('OTHER=1\n', 1000)
  assert.equal(await page(), 'Hello has none Sydney')
  assert.equal((await set('SHOP_KEY', 'mine-is-longer-1')).status, 200)
  assert.equal(await page(), 'Hello has a key of 16 Sydney')
  // Put back in the file, it wins again, and the admin says that there are two.
  write('SHOP_KEY=from-the-file\n', 2000)
  assert.equal(await page(), 'Hello has a key of 13 Sydney')
  const { from, in: where, by } = (await list()).SHOP_KEY
  assert.deepEqual([from, where, by], ['server', '.env', 'You'])
  // The website still follows its code.
  writeFileSync(join(root, 'src/shop.ts'), "export const shop = 'is open'\n")
  for (let tries = 0; tries < 50 && await page() !== 'Hello is open Sydney'; tries++) await new Promise((done) => setTimeout(done, 100))
  assert.equal(await page(), 'Hello is open Sydney')
  await site.stop()
  assert.deepEqual([process.env.SHOP_KEY, process.env.WIBLET_SOMETHING, process.env.SHOP_CITY], [undefined, undefined, 'Sydney'])
  await it.admin.stop()
})

test('a plugin’s keys and settings are its own, on its page and for agents', async (t) => {
  // The website's code uses the email key too, and one plugin says that another's number is a secret.
  const { it, root, page } = await atHome(t, 'POSTHOG_PROJECT_ID=4321\n', (code) => `import { email } from 'wiblet/email'
import { posthog } from 'wiblet/posthog'
${code.replace('settings })', "settings: { ...settings, RESEND_API_KEY: { label: 'the same key' } }, plugins: [email({ from: 'hello@example.com' }), posthog({ region: 'eu' })] })")}`)
  const list = async (plugin?: string, headers = {}) => (await it.call('list_plugin_settings', plugin ? { plugin } : {}, headers)).body
  const all = await list()
  assert.deepEqual(all.plugins.map(({ plugin, settings }: any) => [plugin, settings.map(({ name }: any) => name)]), [['email', ['RESEND_API_KEY']], ['posthog', ['POSTHOG_PROJECT_KEY', 'POSTHOG_PERSONAL_KEY', 'POSTHOG_PROJECT_ID']]], 'only what’s on the website')
  const [resend] = (await list('email')).plugins[0].settings
  assert.deepEqual([resend.title, resend.link, resend.for, resend.plain, resend.live], ['Resend API key', 'https://resend.com/api-keys', ['The website’s code', 'Email'], undefined, {}])
  // Secrets only has what the code asks for by itself, and says where the shared one is.
  const secrets = async () => (await it.call('list_secrets')).body
  assert.deepEqual([(await secrets()).secrets.map(({ name }: any) => name), (await secrets()).elsewhere], [['SHOP_KEY', 'SHOP_CITY'], [{ name: 'RESEND_API_KEY', plugin: 'email', title: 'Email' }]])

  const change = (input: object, headers = {}) => it.call('change_plugin_setting', { where: 'live', ...input }, headers)
  const set = await change({ plugin: 'email', name: 'RESEND_API_KEY', value: 're_not_for_anyone' })
  assert.deepEqual([set.status, set.body.plugins[0].settings[0].live.from, set.body.plugins[0].settings[0].says], [200, 'admin', undefined])
  assert.equal((await change({ plugin: 'email', name: 'SHOP_KEY', value: 'x' })).body.message, 'Email has no setting called SHOP_KEY. list_plugin_settings has the ones there are.')
  assert.equal((await change({ plugin: 'shop', name: 'SHOP_KEY', value: 'x' })).status, 404)
  // One that isn't on the website has nothing to set.
  assert.deepEqual([(await change({ plugin: 'google-search', name: 'GOOGLE_SEARCH_KEY', value: 'x' })).status, (await it.call('list_plugin_settings', { plugin: 'google-search' })).status], [404, 404])

  // What isn't a secret can be read, and .env still wins.
  const number = async (headers = {}) => (await list('posthog', headers)).plugins[0].settings[2]
  assert.deepEqual([(await number()).plain, (await number()).says, (await number()).live.in], [true, { live: '4321' }, '.env'])
  assert.match((await change({ plugin: 'posthog', name: 'POSTHOG_PROJECT_ID', value: '99' })).body.message, /\.env/)
  const agentOf = async (level: string) => ({ authorization: `Bearer ${(await it.call('agents', { name: `A ${level} agent`, level })).body.token}` })
  const [reader, publisher] = [await agentOf('read'), await agentOf('publish')]
  assert.equal((await number(reader)).says.live, '4321')
  assert.equal((await change({ plugin: 'posthog', name: 'POSTHOG_PROJECT_KEY', value: 'phc_theirs' }, reader)).status, 403)
  const theirs = await change({ plugin: 'posthog', name: 'POSTHOG_PROJECT_KEY', value: 'phc_theirs' }, publisher)
  assert.deepEqual([theirs.status, theirs.body.plugins[0].settings[0].says.live], [200, 'phc_theirs'])
  // A key never reaches one, and it can't set or remove one.
  for (const [plugin, name] of [['email', 'RESEND_API_KEY'], ['posthog', 'POSTHOG_PERSONAL_KEY']]) for (const value of ['mine', null]) {
    const no = await change({ plugin, name, value }, publisher)
    assert.deepEqual([no.status, /is a key, and an agent never handles one/.test(no.body.message)], [403, true])
  }
  const told = JSON.stringify([await list(undefined, publisher), (await it.call('list_secrets', {}, publisher)).body, (await it.call('list_pages', {}, publisher)).body])
  assert.ok(told.includes('phc_theirs') && !told.includes('re_not_for') )
  assert.ok(await page())
  assert.ok(!everything(join(root, '.wiblet')).includes('re_not_for'))
  assert.equal((await change({ plugin: 'posthog', name: 'POSTHOG_PROJECT_KEY', value: null })).body.plugins[0].settings[0].live.from, undefined)

  // Taken out of the code, its key is kept in case it comes back, and an owner can take that out too.
  const code = join(root, 'src/site.tsx')
  writeFileSync(code, readFileSync(code, 'utf8').replace(", RESEND_API_KEY: { label: 'the same key' }", '').replace("email({ from: 'hello@example.com' }), ", ''))
  // The website sees its new code a moment later.
  for (let tries = 0; (await list()).plugins.length > 1; tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 30)) }
  assert.deepEqual((await list()).plugins.map(({ plugin }: any) => plugin), ['posthog'])
  const left = (await secrets()).secrets.at(-1)
  assert.deepEqual([left.name, left.for, left.label, left.live.from], ['RESEND_API_KEY', [], 'Email isn’t on the website now. It’s kept in case it comes back', 'admin'])
  assert.equal((await it.call('remove_secret', { name: 'RESEND_API_KEY', where: 'live' })).status, 200)
  assert.ok(!(await secrets()).secrets.some(({ name }: any) => name === 'RESEND_API_KEY'))
})
