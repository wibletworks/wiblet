// A preview runs in its own process, never the one serving visitors, so a draft that loops forever or runs out of memory can't hold up a visit. The host gives each preview a time and memory limit and starts a fresh process after one goes wrong.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { request as ask } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement as h } from 'react'
import { test, type TestContext } from 'node:test'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { startHost } from 'wiblet/host'
import { buildSite } from 'wiblet/build'
import { serve } from './website.ts'
import { addPackages } from './install.ts'

const root = join(import.meta.dirname, '..')
const key = 'a-key-that-is-long-enough'

// The live visitor process must refuse previews itself, as a second line after the host's routing.
test('a website with previews off refuses the preview address', async (t) => {
  const site = { name: 'X', layout: ({ children }: { children: unknown }) => h('html', null, h('body', null, children as never)), pages: { home: { title: 'Home', path: '/', component: () => h('h1', null, 'Hi') } } }
  const data = mkdtempSync(join(tmpdir(), 'wiblet-np-'))
  const website = createWebsite({ load: async () => site as never, key, data, preview: false })
  t.after(() => { website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  const response = await fetch(`${url}/_wiblet/preview`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: {} }) })
  assert.equal(response.status, 404)
  assert.match((await response.json() as { message: string }).message, /own process/)
})

// A site whose home page loops forever or eats memory when its heading is a sentinel, so a draft can turn the page's own code hostile.
function hostileSite(t: TestContext) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-prev-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'site')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  const home = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(home, 'utf8')
  const helper = "function hostile(h: string): string {\n  if (h === 'HANG') { for (;;) {} }\n  if (h === 'GROW') { const big: string[] = []; for (;;) big.push('x'.repeat(1_000_000)) }\n  return h\n}\n"
  writeFileSync(home, helper + code.replace('{content.heading}', '{hostile(content.heading)}'))
  return { place, build: async () => { const out = await buildSite({ root: folder, out: join(place, 'build') }); return execFileSync('tar', ['-czf', '-', '-C', out, '.'], { maxBuffer: 100_000_000 }) } }
}

test('a looping or memory-hungry preview is stopped, and a visit stays quick throughout', async (t) => {
  const site = hostileSite(t)
  const data = join(site.place, 'data')
  const file = await site.build()
  // A short limit and a modest memory cap keep the test quick; the real defaults are larger.
  const host = await startHost({ key, data, port: 0, env: { ...process.env, WIBLET_PREVIEW_TIMEOUT: '1500', WIBLET_PREVIEW_MEMORY: '256', WIBLET_PREVIEW_IDLE: '60000' } })
  t.after(() => host.stop())
  const call = (path: string, options: RequestInit = {}) => fetch(`${host.url}/_wiblet/${path}`, { ...options, headers: { authorization: `Bearer ${key}`, ...options.headers } })
  const whole = (heading: string) => ({ heading, intro: 'An intro', photo: { id: '', alt: '' }, steps: [], seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false })
  const preview = (heading: string) => call('preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: whole(heading) }) })

  assert.equal((await call(`build/first`, { method: 'PUT', body: new Uint8Array(file) })).status, 200)
  const published = await call('publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: 1, page: 'home', content: whole('Welcome'), version: 'v1', publishedAt: '2026-01-01T00:00:00.000Z', by: 'Jo' }) })
  assert.equal(published.status, 200, JSON.stringify(await published.json().catch(() => '')))

  // A visit returns the published page.
  const visit = async () => { const started = performance.now(); const response = await fetch(host.url); await response.text(); return { status: response.status, ms: performance.now() - started } }
  const base = await visit()
  assert.equal(base.status, 200)

  // Plant a preview that loops forever, and hammer the live site while it runs.
  const hostile = preview('HANG')
  const slow: number[] = []
  for (let i = 0; i < 10; i++) { const one = await visit(); assert.equal(one.status, 200, 'the live site keeps answering'); slow.push(one.ms) }
  const worst = Math.max(...slow)
  assert.ok(worst < 1200, `a visit should stay quick while a preview hangs, but one took ${Math.round(worst)}ms`)

  // The hung preview is stopped by the time limit, not left to run.
  const hung = await hostile
  assert.equal(hung.status, 504)
  assert.match((await hung.json() as { message: string }).message, /too long/)

  // A fresh process takes over, so ordinary previews still work.
  const ok = await preview('Hello there')
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json().catch(() => '')))
  const okHtml = (await ok.json() as { html: string }).html
  assert.match(okHtml, /Hello there/)
  // The preview still carries the on-page editing marks, so typing on the page works exactly as before.
  assert.match(okHtml, /data-wiblet-field/)

  // A preview that eats memory crashes only itself; the live site is still quick and previews recover.
  const grow = await preview('GROW')
  assert.notEqual(grow.status, 200)
  const after = await visit()
  assert.equal(after.status, 200)
  assert.ok(after.ms < 1200, `a visit should stay quick after a memory-hungry preview, but took ${Math.round(after.ms)}ms`)
  const again = await preview('All good')
  assert.equal(again.status, 200)
  assert.match((await again.json() as { html: string }).html, /All good/)
})
