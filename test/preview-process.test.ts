// A preview runs in its own process, never the one serving visitors, so a draft that loops forever or runs out of memory can't hold up a visit. The host gives each preview a time and memory limit and stops the process whenever a preview is stuck or abandoned — whoever gives up first, the admin or the host — so a wedged process is never reused and never left behind.
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createElement as h } from 'react'
import { definePage, defineSite } from 'wiblet'
import { startHost } from 'wiblet/host'
import { buildSite } from 'wiblet/build'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { serve } from './website.ts'
import { addPackages } from './install.ts'

const root = join(import.meta.dirname, '..')
const key = 'a-key-that-is-long-enough'
const delay = (ms: number) => new Promise((done) => setTimeout(done, ms))

// The live visitor process must refuse previews itself, as a second line after the host's routing.
test('a website with previews off refuses the preview address', async (t) => {
  const site = defineSite({ name: 'X', layout: ({ children }) => h('html', null, h('body', null, children)), pages: { home: definePage({ title: 'Home', path: '/', component: () => h('h1', null, 'Hi') }) } })
  const data = mkdtempSync(join(tmpdir(), 'wiblet-np-'))
  const website = createWebsite({ load: async () => site, key, data, preview: false })
  t.after(() => { website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  const response = await fetch(`${url}/_wiblet/preview`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: {} }) })
  assert.equal(response.status, 404)
  assert.match((await response.json() as { message: string }).message, /own process/)
})

// A build whose home page loops forever or eats memory when its heading is a sentinel, built once and reused.
let builtTar: Uint8Array | undefined
async function buildHostile() {
  if (builtTar) return builtTar
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-prevbuild-')))
  const folder = join(place, 'site')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  const home = join(folder, 'src/pages/home.tsx')
  const helper = "function hostile(h: string): string {\n  if (h === 'HANG') { for (;;) {} }\n  if (h === 'GROW') { const big: string[] = []; for (;;) big.push('x'.repeat(1_000_000)) }\n  return h\n}\n"
  writeFileSync(home, helper + readFileSync(home, 'utf8').replace('{content.heading}', '{hostile(content.heading)}'))
  const out = await buildSite({ root: folder, out: join(place, 'build') })
  builtTar = execFileSync('tar', ['-czf', '-', '-C', out, '.'], { maxBuffer: 100_000_000 })
  return builtTar
}

const whole = (heading: string) => ({ heading, intro: 'An intro', photo: { id: '', alt: '' }, steps: [], seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false })

async function startFor(t: TestContext, { timeout = 1500 }: { timeout?: number } = {}) {
  const file = await buildHostile()
  const data = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-prev-')))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const host = await startHost({ key, data, port: 0, env: { ...process.env, WIBLET_PREVIEW_TIMEOUT: String(timeout), WIBLET_PREVIEW_MEMORY: '256', WIBLET_PREVIEW_IDLE: '60000' } })
  let stopped = false
  const stop = async () => { if (!stopped) { stopped = true; await host.stop() } }
  t.after(stop)
  const call = (path: string, options: RequestInit = {}) => fetch(`${host.url}/_wiblet/${path}`, { ...options, headers: { authorization: `Bearer ${key}`, ...options.headers } })
  const preview = (heading: string, signal?: AbortSignal) => call('preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: whole(heading) }), signal })
  assert.equal((await call('build/first', { method: 'PUT', body: new Uint8Array(file) })).status, 200)
  assert.equal((await call('publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: whole('Welcome'), version: 'v1', publishedAt: '2026-01-01T00:00:00.000Z', by: 'Jo' }) })).status, 200)
  const visit = async () => { const at = performance.now(); const response = await fetch(host.url); await response.text(); return { status: response.status, ms: performance.now() - at } }
  return { host, preview, visit, data, stop }
}

test('a looping preview is stopped by the time limit while visits stay quick', async (t) => {
  const { preview, visit } = await startFor(t, { timeout: 1500 })
  assert.equal((await visit()).status, 200)
  const hang = preview('HANG')
  const seen: number[] = []
  for (let i = 0; i < 8; i++) { const one = await visit(); assert.equal(one.status, 200, 'the live site keeps answering'); seen.push(one.ms) }
  assert.ok(Math.max(...seen) < 1200, `a visit should stay quick while a preview hangs, but one took ${Math.round(Math.max(...seen))}ms`)
  assert.equal((await hang).status, 504)
})

// The regression: when the admin's own wait ends first and it disconnects, the stuck process must still be stopped, not left to wedge later previews.
test('when the admin gives up first, the stuck preview is still stopped', async (t) => {
  const { preview } = await startFor(t, { timeout: 5000 })
  const stop = new AbortController()
  const hang = preview('HANG', stop.signal).then(() => 'answered').catch((error: Error) => error.name)
  await delay(500)
  stop.abort()
  assert.equal(await hang, 'AbortError')
  // If the stuck process were left running, this would reuse it and wait out the 5s limit.
  const started = performance.now()
  const ok = await preview('Back to normal')
  assert.equal(ok.status, 200, 'a fresh preview works right after the admin gave up on a stuck one')
  assert.ok(performance.now() - started < 4000, 'the new preview did not wait on the old stuck process')
  assert.match((await ok.json() as { html: string }).html, /Back to normal/)
})

test('several stuck previews at once are all stopped, then previews recover', async (t) => {
  const { preview } = await startFor(t, { timeout: 2500 })
  const many = await Promise.all([0, 1, 2].map(() => preview('HANG').then((response) => response.status).catch(() => 0)))
  for (const status of many) assert.notEqual(status, 200, 'every stuck preview is ended, none hangs for good')
  const ok = await preview('Recovered')
  assert.equal(ok.status, 200)
  assert.match((await ok.json() as { html: string }).html, /Recovered/)
})

test('no preview process is left running after the host stops', async (t) => {
  const { preview, data, stop } = await startFor(t, { timeout: 60_000 })
  void preview('HANG').catch(() => {})
  await delay(800)
  const running = () => execSync('ps -eo args').toString().split('\n').filter((line) => line.includes(data) && line.includes('server.js'))
  assert.ok(running().length >= 1, 'the website process was running before the host stopped')
  await stop()
  await delay(500)
  assert.deepEqual(running(), [], 'no website or preview process is left for this site after the host stops')
})

test('a memory-hungry preview crashes only itself, and previews recover', async (t) => {
  const { preview, visit } = await startFor(t, { timeout: 5000 })
  const grow = await preview('GROW')
  assert.notEqual(grow.status, 200)
  assert.ok((await visit()).ms < 1200, 'a visit stays quick after a memory-hungry preview')
  assert.equal((await preview('All good')).status, 200)
})
