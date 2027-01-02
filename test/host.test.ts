// A website that's sent its builds: each one has to prove itself before it takes over, and the last ones stay to go back to.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { startHost, testLink, type HostState } from 'wiblet/host'
import { buildSite } from 'wiblet/build'
import { addPackages, freePort, install, openDatabaseFor, plainWebsite, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const key = 'a-key-that-is-long-enough'

/** A small website in a folder of its own, which can be built again and again. */
function website(t: TestContext) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-host-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'site')
  plainWebsite(folder)
  addPackages(folder)
  let count = 0
  const home = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(home, 'utf8')
  return {
    place, home, code,
    /** Builds it with a heading of its own, and packs it. */
    async pack(change: (code: string) => string = (one) => one) {
      writeFileSync(home, change(code))
      const id = `build-${++count}`
      const out = await buildSite({ root: folder, out: join(place, id) })
      const about = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8'))
      writeFileSync(join(out, 'package.json'), JSON.stringify({ ...about, wiblet: { ...about.wiblet, commit: `c${count}`, message: `Change ${count}` } }))
      return { id, file: execFileSync('tar', ['-czf', '-', '-C', out, '.'], { maxBuffer: 100_000_000 }) }
    },
  }
}
const bridge = async (url: string, path: string, options: RequestInit = {}, given = key) => {
  const response = await fetch(`${url}/_wiblet/${path}`, { ...options, headers: { authorization: `Bearer ${given}`, ...options.headers } })
  return { status: response.status, body: await response.json() as HostState & { message?: string; problems?: { path: string }[] } }
}
const put = (url: string, { id, file }: { id: string; file: Uint8Array }) => bridge(url, `build/${id}`, { method: 'PUT', body: new Uint8Array(file) })

test('a build takes over once it has drawn every page, and a broken one never does', async (t) => {
  const it = await install(t)
  const site = website(t)
  const data = join(site.place, 'data')
  let host = await startHost({ key, data, port: 0 })
  t.after(() => host.stop())
  const visit = async () => { const response = await fetch(host.url); return `${response.status} ${await response.text()}` }
  assert.match(await visit(), /^503 .*Nothing here yet/s)
  assert.equal((await bridge(host.url, 'site')).status, 503)
  assert.equal((await bridge(host.url, 'build', {}, 'another-key')).status, 401)

  const first = await site.pack((code) => code.replace('<h1>', '<h1 id="one">'))
  assert.deepEqual((await bridge(host.url, 'build/first', { method: 'PUT', body: 'nonsense' })).status, 422)
  const done = await put(host.url, first)
  assert.equal(done.status, 200, done.body.message)
  assert.deepEqual([done.body.now, done.body.builds.map(({ commit, message }) => [commit, message])], ['build-1', [['c1', 'Change 1']]])

  // Publishing goes through it as before.
  await it.admin.stop()
  it.admin = await it.openAdmin(host.url, undefined, key)
  assert.equal((await it.call('publish_page', { page: 'home', revision: 0 })).body.state, 'live')
  assert.match(await visit(), /^200 .*id="one"/s)

  // Someone keeps loading the page all the way through.
  let watching = true
  const seen: string[] = []
  const watcher = (async () => { while (watching) seen.push((await visit()).slice(0, 3)) })()
  assert.equal((await put(host.url, await site.pack((code) => code.replace('<h1>', '<h1 id="two">')))).status, 200)
  assert.match(await visit(), /id="two"/, 'what was published carries on')
  watching = false
  await watcher
  assert.deepEqual([...new Set(seen)], ['200'])

  const breaks = await put(host.url, await site.pack((code) => code.replace('<h1>{content.heading}', '<h1>{(content.heading as any).nothing.here}')))
  assert.equal(breaks.status, 422)
  assert.match(breaks.body.message!, /can’t draw a page.*\/: Cannot read/s)
  const dead = await site.pack()
  const folder = join(site.place, dead.id)
  writeFileSync(join(folder, 'server.js'), 'throw new Error("It broke at once")')
  const stopped = await put(host.url, { id: dead.id, file: execFileSync('tar', ['-czf', '-', '-C', folder, '.'], { maxBuffer: 100_000_000 }) })
  assert.match(stopped.body.message!, /didn’t start.*It broke at once/s)
  assert.match(await visit(), /id="two"/)
  assert.deepEqual((await bridge(host.url, 'build')).body.builds.map(({ id }) => id), ['build-2', 'build-1'], 'what didn’t work isn’t kept')

  // Back to the one before, which is still there after everything stops.
  assert.equal((await bridge(host.url, 'build/build-1', { method: 'POST' })).body.now, 'build-1')
  assert.match(await visit(), /id="one"/)
  await host.stop()
  host = await startHost({ key, data, port: 0 })
  assert.match(await visit(), /^200 .*id="one"/s)
  assert.equal((await bridge(host.url, 'build/build-9', { method: 'POST' })).status, 422)
  assert.ok(!readdirSync(join(data, 'builds')).some((name) => name.startsWith('.new')))
})

/** Beside the website's page, a plugin that keeps something. */
const COUNTER = (tables: string, more = '') => `
import { definePlugin } from 'wiblet'
export const counter = definePlugin({ name: 'counter', title: 'Counter', tables: [${tables}], routes: { async add(request, { database }) { const rows = await database\`INSERT INTO visits DEFAULT VALUES RETURNING *, (SELECT count(*) FROM visits) AS before\`; return Response.json({ ...rows[0]${more} }) } } })
`
test('what a plugin keeps stays through new builds and going back, and a build that can’t use it isn’t put live', async (t) => {
  const site = website(t)
  const folder = join(site.place, 'site')
  const siteFile = join(folder, 'src/site.tsx')
  writeFileSync(siteFile, `import { counter } from './counter.ts'\n${readFileSync(siteFile, 'utf8').replace('pages: { home },', 'pages: { home },\n  plugins: [counter],')}`)
  const pack = (tables: string, more?: string) => { writeFileSync(join(folder, 'src/counter.ts'), COUNTER(tables, more)); return site.pack() }
  const first = "'CREATE TABLE visits (id int GENERATED ALWAYS AS IDENTITY)'"
  const one = await pack(first)
  const add = async (url: string, headers = {}) => (await fetch(`${url}/_plugins/counter/add`, { headers })).json()

  const none = await startHost({ key, data: join(site.place, 'none'), port: 0, env: { PATH: process.env.PATH } })
  t.after(() => none.stop())
  assert.match((await put(none.url, one)).body.message!, /can’t use the website’s database, so it isn’t live\. This website has no database yet\. Set WIBLET_DATABASE_URL/)

  const env = { PATH: process.env.PATH, WIBLET_DATABASE_URL: await openDatabaseFor(t) }
  const host = await startHost({ key, data: join(site.place, 'data'), port: 0, env })
  t.after(() => host.stop())
  assert.equal((await put(host.url, one)).status, 200)
  assert.deepEqual(await add(host.url), { id: 1, before: 0 })
  assert.equal((await put(host.url, await pack(`${first}, "ALTER TABLE visits ADD COLUMN page text DEFAULT '/'"`))).status, 200)
  assert.deepEqual(await add(host.url), { id: 2, page: '/', before: 1 })
  assert.equal((await bridge(host.url, 'build/build-1', { method: 'POST' })).status, 200)
  assert.deepEqual(await add(host.url), { id: 3, page: '/', before: 2 })
  assert.match((await put(host.url, await pack("'CREATE TABLE visits (id bigint)'"))).body.message!, /Change 1 to the tables of Counter says something else/)
  assert.deepEqual(await add(host.url), { id: 4, page: '/', before: 3 })

  // The draft website can only open its own files, and still gets to a database of its own.
  const test = await startHost({ key, data: join(site.place, 'test'), port: 0, test: 'http://localhost', env: { ...env, WIBLET_DATABASE_URL: await openDatabaseFor(t) } })
  t.after(() => test.stop())
  assert.equal((await put(test.url, one)).status, 200)
  const cookie = (await fetch(testLink(test.url, key), { redirect: 'manual' })).headers.getSetCookie()[0]!.split(';')[0]!
  assert.deepEqual(await add(test.url, { cookie }), { id: 1, before: 0 })
})

test('a draft website is only for people the admin sends, and shows what isn’t published', async (t) => {
  const site = website(t)
  const host = await startHost({ key, data: join(site.place, 'data'), port: 0, test: 'http://localhost' })
  t.after(() => host.stop())
  assert.equal((await put(host.url, await site.pack())).status, 200)
  const closed = await fetch(host.url)
  assert.deepEqual([closed.status, closed.headers.get('x-robots-tag'), /Sign in to Wiblet/.test(await closed.text())], [403, 'noindex', true])
  assert.equal((await fetch(`${host.url}/_wiblet/open?pass=9999999999999.nonsense`)).status, 403)
  const entered = await fetch(testLink(host.url, key), { redirect: 'manual' })
  assert.equal(entered.status, 303)
  const cookie = entered.headers.getSetCookie()[0]!.split(';')[0]!
  const open = async () => { const response = await fetch(host.url, { headers: { cookie } }); return { status: response.status, tag: response.headers.get('x-robots-tag'), html: await response.text() } }
  const shown = await open()
  assert.deepEqual([shown.status, shown.tag], [200, 'noindex'])
  assert.match(shown.html, /Your website is running/)
  // The pass and what the browser keeps aren't the same thing.
  assert.equal((await fetch(host.url, { headers: { cookie: `wiblet_test=${new URL(testLink(host.url, key)).searchParams.get('pass')}` } })).status, 403)

  const release = { version: 'v1', publishedAt: '2026-01-01T00:00:00.000Z', by: 'Jo', content: { heading: 'The live words', gone: 'A field the new code doesn’t have' } }
  const content = await bridge(host.url, 'content', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, published: { home: release } }) })
  assert.deepEqual([content.status, content.body.problems], [200, []])
  assert.match((await open()).html, /The live words/)
  // A page that's open hears of each change, and says itself whether it's another one now.
  const inTag = (html: string) => / data-wiblet-fresh="([^ "]+) ([^"]+)"/.exec(html)!.slice(1)
  const [was, at] = inTag((await open()).html)
  assert.deepEqual(inTag((await open()).html), [was, at], 'nothing has changed')
  assert.equal((await fetch(`${host.url}/_wiblet/fresh`)).status, 403)
  const heard = (await fetch(`${host.url}/_wiblet/fresh`, { headers: { cookie } })).body!.pipeThrough(new TextDecoderStream()).getReader()
  const hears = async () => /data: (.+)/.exec((await heard.read()).value!)?.[1]
  assert.equal(await hears(), at)
  await bridge(host.url, 'content', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, published: { home: { ...release, version: 'v2', content: { heading: 'Other words' } } } }) })
  const next = await hears()
  const [other, then] = inTag((await open()).html)
  assert.ok(next !== at && next === then && other !== was)
  // It takes a build that breaks, and says so, because looking into that is what it's for.
  const broken = await put(host.url, await site.pack((code) => code.replace('<h1>{content.heading}', '<h1>{(content.heading as any).nothing.here}')))
  assert.deepEqual([broken.status, broken.body.problems!.map(({ path }) => path)], [200, ['/']])
  assert.notEqual(await hears(), next, 'it hears of new code too')
})

test('a draft website sends whoever it doesn’t know to sign in, and back to the page they wanted', async (t) => {
  const site = website(t)
  const known = new Set(['sam'])
  let off = false
  const host = await startHost({ key, data: join(site.place, 'data'), port: 0, test: 'http://localhost', door: { address: 'https://admin.example.com/open-draft', knows: async (who) => { if (off) throw new Error('No database'); return known.has(who) } } })
  t.after(() => host.stop())
  assert.equal((await put(host.url, await site.pack())).status, 200)
  const go = async (path: string, headers: Record<string, string> = {}, method = 'GET') => { const response = await fetch(host.url + path, { redirect: 'manual', method, headers: { accept: 'text/html,*/*', ...headers } }); return { status: response.status, to: response.headers.get('location'), tag: response.headers.get('x-robots-tag'), cookie: response.headers.getSetCookie()[0]?.split(';')[0] } }
  const door = (path: string) => `https://admin.example.com/open-draft?to=${encodeURIComponent(path)}`
  assert.deepEqual(await go('/about?a=1&b=2'), { status: 303, to: door('/about?a=1&b=2'), tag: 'noindex', cookie: undefined })
  assert.equal((await go('/', { 'sec-fetch-dest': 'document' }, 'HEAD')).status, 303)
  // Only someone who opens a page is sent on. A picture, a form, a program and a frame hear that they can't come in.
  for (const [headers, method] of [[{ 'sec-fetch-dest': 'image' }, 'GET'], [{ 'sec-fetch-dest': 'iframe' }, 'GET'], [{ accept: '*/*' }, 'GET'], [{ accept: 'application/json' }, 'GET'], [{}, 'POST']] as const) assert.deepEqual([(await go('/', headers, method)).status, method], [403, method], JSON.stringify(headers))
  // The admin's own way in, for pictures in the code, doesn't change.
  assert.equal((await go('/', { authorization: `Bearer ${key}` })).status, 200)
  assert.equal((await go('/_wiblet/site', { authorization: 'Bearer wrong' })).status, 401)

  const linkTo = (who: string, to?: string) => testLink('', key, who, to)
  const entered = await go(linkTo('sam', '/about?a=1&b=2'))
  assert.deepEqual([entered.status, entered.to], [303, '/about?a=1&b=2'])
  const cookie = entered.cookie!
  assert.equal((await go('/', { cookie })).status, 200)
  // It only ever leads to a page here.
  for (const to of ['https://evil.example/x', '//evil.example', '/\\evil.example', '/\t/evil.example', '/.//evil.example', 'javascript:alert(1)']) assert.match((await go(`${linkTo('sam')}&to=${encodeURIComponent(to)}`)).to!, /^\/(?![/\\])/, to)
  // One that has run out, that was made for someone else or that the door doesn't know goes back to the door, with the page.
  assert.equal((await go(`${linkTo('kim')}&to=%2Fabout`)).to, door('/about'))
  assert.equal((await go(linkTo('kim').replace(/kim$/, 'sam'))).to, door('/'))
  assert.equal((await go('/', { cookie: cookie.replace(/sam$/, 'kim') })).status, 303)
  known.delete('sam')
  assert.equal((await go('/about', { cookie })).to, door('/about'))
  // Nobody is turned away because the admin can't look them up.
  off = true
  assert.deepEqual([(await go('/', { cookie })).status, (await go('/')).status], [503, 303])
})

test('the website goes when its host is killed, and doesn’t carry on unseen', async (t) => {
  const site = website(t)
  const port = await freePort()
  const host = await startAlone(t, [join(root, 'packages/wiblet/src/host.ts')], { WIBLET_SITE_KEY: key, WIBLET_DATA: join(site.place, 'data'), PORT: String(port) })
  const build = await site.pack(() => "import { definePage } from 'wiblet'\nexport default definePage({ title: 'Home', path: '/', component: () => <h1 id={`p${process.pid}`}>Hello</h1> })\n")
  const sent = await put(host.url, build)
  assert.equal(sent.status, 200, sent.body.message)
  const pid = Number(/id="p(\d+)"/.exec(await (await fetch(host.url)).text())![1])
  const there = () => { try { process.kill(pid, 0); return true } catch { return false } }
  assert.ok(there())
  host.kill()
  for (let tries = 0; there(); tries++) { assert.ok(tries < 100, 'it’s still running'); await new Promise((done) => setTimeout(done, 50)) }
})

/** A build that's only what the host needs of one, and slow or broken where a test says. */
function tiny(place: string, id: string, { start = '', check = 0 }: { start?: string; check?: number } = {}) {
  const folder = join(place, `tiny-${id}`)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ type: 'module', wiblet: { builtAt: new Date().toISOString() } }))
  writeFileSync(join(folder, 'server.js'), `import { createServer } from 'node:http'
${start}
const server = createServer((request, response) => {
  if (request.url === '/crash') process.exit(3)
  if (request.url === '/_wiblet/check') setTimeout(() => response.end('{"problems":[]}'), ${check}); else response.end('{"id":"${id}"}')
}).listen(0, '127.0.0.1', () => console.log('Website  http://localhost:' + server.address().port))
process.on('SIGTERM', () => process.exit())`)
  return { id, file: execFileSync('tar', ['-czf', '-', '-C', folder, '.']) }
}
const pause = (time: number) => new Promise((done) => setTimeout(done, time))

test('no request and no slow or broken build can hold up the website', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-host-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const data = join(place, 'data')
  let host = await startHost({ key, data, port: 0 })
  t.after(() => host.stop())
  const shown = async () => (await fetch(host.url)).text()
  assert.equal((await put(host.url, tiny(place, 'one', { start: 'await new Promise((done) => setTimeout(done, 400))' }))).status, 200)

  // Node would throw on passing this on.
  const socket = connect(Number(new URL(host.url).port), '127.0.0.1')
  socket.write('GET / HTTP/1.1\r\nHost: x\r\nTrailer: X-A\r\nConnection: close\r\n\r\n')
  assert.match(await new Promise<string>((done) => { let said = ''; socket.on('data', (words) => { said += words }).on('close', () => done(said)) }), /200 OK/)

  // The admin asks while a build is slow, and stops waiting.
  const slow = put(host.url, tiny(place, 'two', { check: 800 }))
  await pause(300)
  await assert.rejects(fetch(`${host.url}/_wiblet/site`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(100) }))
  assert.equal((await slow).body.now, 'two')
  assert.equal((await put(host.url, tiny(place, 'three'))).body.now, 'three', 'the next one still gets through')

  // The website stops by itself while a new build is being looked at. Whichever starts last, the new one stays.
  assert.equal((await bridge(host.url, 'build/one', { method: 'POST' })).status, 200)
  const next = put(host.url, tiny(place, 'four', { check: 500 }))
  await pause(300)
  await fetch(`${host.url}/crash`).catch(() => {})
  assert.equal((await next).body.now, 'four')
  await pause(900)
  assert.match(await shown(), /four/)
  assert.equal(readFileSync(join(data, 'builds/now'), 'utf8'), 'four')

  // What was running can't start any more, so only a new build helps.
  await host.stop()
  writeFileSync(join(data, 'builds/four/server.js'), 'throw new Error("A setting is gone")')
  host = await startHost({ key, data, port: 0 })
  assert.equal((await fetch(host.url)).status, 503)
  assert.equal((await put(host.url, tiny(place, 'five'))).body.now, 'five')
  assert.match(await shown(), /five/)
})

test('a host that’s stopped while it tries a new build leaves nothing running, and keeps the one before', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-host-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const data = join(place, 'data')
  let host = await startHost({ key, data, port: 0 })
  t.after(() => host.stop())
  assert.equal((await put(host.url, tiny(place, 'one'))).status, 200)
  // Each one says which process it is, as soon as it begins.
  const says = (id: string) => `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(join(place, `${id}.pid`))}, String(process.pid))\n`
  for (const [id, slow] of Object.entries({ two: { start: `${says('two')}await new Promise((done) => setTimeout(done, 5000))` }, three: { start: says('three'), check: 5000 }, four: { start: says('four'), check: 5000 } })) {
    const asked = put(host.url, tiny(place, id, slow)).catch(() => undefined)
    let pid = 0
    while (!pid) { try { pid = Number(readFileSync(join(place, `${id}.pid`), 'utf8')) } catch {} await pause(20) }
    if (id !== 'four') await pause(300)
    const from = Date.now()
    await host.stop()
    assert.ok(Date.now() - from < 3000, `${id} held up stopping`)
    await asked
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, `${id} still runs`)
    assert.equal(readFileSync(join(data, 'builds/now'), 'utf8'), 'one')
    host = await startHost({ key, data, port: 0 })
    assert.match(await (await fetch(host.url)).text(), /one/)
  }
})
