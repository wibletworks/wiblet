// A public website must not trust the Host header a request carries. With no address set, an attacker could otherwise point the page's canonical link and the sitemap at their own domain.
import assert from 'node:assert/strict'
import { request as ask } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createElement as h } from 'react'
import { definePage, defineSite } from 'wiblet'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { serve } from './website.ts'

const site = defineSite({
  name: 'Harbour',
  layout: ({ children }) => h('html', { lang: 'en' }, h('head', null, h('title', null, 'Harbour')), h('body', null, children)),
  // No fields, so it's public like the code and shows without publishing.
  pages: { home: definePage({ title: 'Home', path: '/', component: () => h('h1', null, 'Hello') }) },
})

async function boot(t: TestContext, more: Partial<Parameters<typeof createWebsite>[0]> = {}) {
  const data = mkdtempSync(join(tmpdir(), 'wiblet-host-'))
  const website = createWebsite({ load: async () => site, key: 'a-key-that-is-long-enough', data, ...more })
  t.after(() => { website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  return (path: string, host: string) => new Promise<{ status: number; body: string }>((done) => {
    const r = ask({ host: '127.0.0.1', port: Number(new URL(url).port), path, method: 'GET', headers: { host }, agent: false }, (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => done({ status: x.statusCode!, body: b })) })
    r.end()
  })
}

test('with no address set, a request’s Host is not trusted for canonical or the sitemap', async (t) => {
  const get = await boot(t)
  const home = await get('/', 'evil.example.com')
  assert.doesNotMatch(home.body, /evil\.example\.com/, 'the Host must not reach the page')
  assert.doesNotMatch(home.body, /rel="canonical"/, 'no trusted address means no canonical, rather than an attacker’s')
  const sitemap = await get('/sitemap.xml', 'evil.example.com')
  assert.doesNotMatch(sitemap.body, /evil\.example\.com/)
  assert.match(sitemap.body, /<urlset/)
  const robots = await get('/robots.txt', 'evil.example.com')
  assert.doesNotMatch(robots.body, /Sitemap:/)
})

test('a configured address pins canonical and the sitemap, whatever Host is sent', async (t) => {
  const get = await boot(t, { address: 'https://real.example' })
  const home = await get('/', 'evil.example.com')
  assert.match(home.body, /rel="canonical" href="https:\/\/real\.example\/"/)
  assert.doesNotMatch(home.body, /evil\.example\.com/)
  const sitemap = await get('/sitemap.xml', 'evil.example.com')
  assert.match(sitemap.body, /<loc>https:\/\/real\.example\/<\/loc>/)
})

test('a loopback Host is trusted, so local use with no address still works', async (t) => {
  const get = await boot(t)
  const home = await get('/', 'localhost:4800')
  assert.match(home.body, /rel="canonical" href="http:\/\/localhost:4800\/"/)
})

test('on the person’s own computer the request address is trusted even for a made-up Host', async (t) => {
  const get = await boot(t, { local: true })
  const home = await get('/', 'my-box.example')
  assert.match(home.body, /rel="canonical" href="http:\/\/my-box\.example\/"/)
})
