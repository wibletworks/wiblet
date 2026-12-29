// A published website refuses by default to be shown inside another site's frame, which stops click-through (clickjacking) tricks. A site that wants to be embedded names the origins that may.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createElement as h } from 'react'
import { definePage, defineSite } from 'wiblet'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { serve } from './website.ts'

async function boot(t: TestContext, embed?: readonly string[]) {
  const data = mkdtempSync(join(tmpdir(), 'wiblet-frame-'))
  // No fields, so the page is public from its code without publishing.
  const site = defineSite({ name: 'Harbour', embed, layout: ({ children }) => h('html', { lang: 'en' }, h('head', null, h('title', null, 'Harbour')), h('body', null, children)), pages: { home: definePage({ title: 'Home', path: '/', component: () => h('h1', null, 'Hello') }) } })
  const website = createWebsite({ load: async () => site, key: 'a-key-that-is-long-enough', data })
  t.after(() => { website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  return (path = '/') => fetch(url + path)
}

test('by default a page may not be framed by any other site', async (t) => {
  const get = await boot(t)
  const page = await get('/')
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('content-security-policy'), "frame-ancestors 'none'")
  assert.equal(page.headers.get('x-frame-options'), 'DENY')
})

test('a site can name the origins that may embed it', async (t) => {
  const get = await boot(t, ['https://partner.example'])
  const page = await get('/')
  assert.equal(page.headers.get('content-security-policy'), 'frame-ancestors https://partner.example')
  // No X-Frame-Options, so it doesn't override the allow-list for older browsers.
  assert.equal(page.headers.get('x-frame-options'), null)
})

test('the not-found page is protected too', async (t) => {
  const get = await boot(t)
  const page = await get('/nothing-here')
  assert.equal(page.status, 404)
  assert.equal(page.headers.get('content-security-policy'), "frame-ancestors 'none'")
})
