// The website's own API: what its code puts in it, for whom, and nothing else.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createElement } from 'react'
import { defineCollection, definePage, definePlugin, defineSite, field, type Site } from 'wiblet'
import { writePublished } from 'wiblet/published'
import { z } from 'zod'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { serve } from './website.ts'

const KEY = 'a-long-key-that-someone-made-up'
const ID = 'harbour-0123456789ab-1200x600.jpg'
const gear = defineCollection({
  title: 'Gear', item: 'piece of gear', path: '/hire', titledBy: 'name',
  fields: { name: field.text({ label: 'Name' }), about: field.richText({ label: 'About it', optional: true }), price: field.number({ label: 'Price', optional: true }), photo: field.media({ label: 'Photo', optional: true }), parts: field.list({ label: 'Parts', item: 'part', optional: true, fields: { name: field.text({ label: 'Name' }) } }) },
  component: ({ content }) => createElement('h1', null, content.name),
})
const stock = definePlugin({
  name: 'stock', title: 'Stock', settings: { STOCK_KEY: { label: 'a key' } },
  tools: {
    count: { title: 'Count', description: 'How many are left.', level: 'read', public: true, input: { name: { type: 'text', description: 'What' }, day: { type: 'number', description: 'When', optional: true } }, run: (_, { name }) => ({ name, left: 3 }) },
    book: { title: 'Book', description: 'Books one.', level: 'edit', run: ({ settings }, __, by) => ({ by, told: settings.STOCK_KEY }) },
    people: { title: 'People', description: 'Who booked.', level: 'read', run: () => ({ people: ['Sam'] }) },
    fail: { title: 'Fail', description: 'Never works.', level: 'edit', run: () => { throw new Error('No more of the-stock-secret today.') } },
    broken: { title: 'Broken', description: 'Never works.', level: 'read', public: true, run: () => JSON.parse('connect 10.0.0.5') },
    odd: { title: 'Odd', description: 'Gives what JSON can’t hold.', level: 'read', public: true, run: () => ({ many: 5n }) },
    clear: { title: 'Clear', description: 'Throws it all away.', level: 'publish', onlyOwners: true, run: () => ({}) },
  },
})
const make = (api: Site['api'], more: Partial<Site> = {}) => defineSite({
  name: 'The Harbour', layout: ({ children }) => createElement('html', null, createElement('head'), createElement('body', null, children)), collections: { gear }, plugins: [stock], ...(api && { api }),
  pages: { home: definePage({ title: 'Home', path: '/', fields: { heading: field.text({ label: 'Heading' }) }, start: { heading: 'Start' }, component: () => null }), about: definePage({ title: 'About', path: '/about', component: () => null }), plans: definePage({ title: 'Plans', path: '/plans', fields: { heading: field.text({ label: 'Heading' }) }, start: { heading: 'A secret plan' }, component: () => null }) },
  ...more,
})

async function open(t: TestContext, api: Site['api'], env: NodeJS.ProcessEnv = { WEBSITE_API_KEY: KEY, STOCK_KEY: 'the-stock-secret' }) {
  const data = mkdtempSync(join(tmpdir(), 'wiblet-api-'))
  const release = (publishedAt: string, content: object, more: object = {}) => ({ version: publishedAt, by: 'Sam Lee', publishedAt, content: content as Record<string, unknown>, ...more })
  writePublished(data, {
    home: release('2026-12-01T00:00:00.000Z', { heading: 'Welcome' }),
    'gear/sm58': release('2026-12-05T00:00:00.000Z', { name: 'Shure SM58', about: 'A **vocal** microphone.', price: 12, photo: { id: ID, alt: 'A microphone' }, parts: [{ name: 'Clip' }] }, { firstPublishedAt: '2026-12-02T00:00:00.000Z', slug: 'shure-sm58' }),
    'gear/di': release('2026-12-03T00:00:00.000Z', { name: 'DI box' }),
    'gear/hush': release('2026-12-04T00:00:00.000Z', { name: 'Hidden', seo_hidden: true }),
  })
  const site = make(api)
  const website = createWebsite({ load: async () => site, key: 'key', data, env, address: 'https://harbour.example' })
  t.after(async () => { await website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  return async (path: string, { key, scheme = 'Bearer ', body, method = body === undefined ? 'GET' : 'POST' }: { key?: string; scheme?: string; body?: unknown; method?: string } = {}) => {
    const response = await fetch(url + path, { method, headers: { ...(key && { authorization: `${scheme}${key}` }), ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
    const text = await response.text()
    return { status: response.status, headers: response.headers, body: (response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as any }
  }
}

test('a website has no API until its code says so', async (t) => {
  const ask = await open(t, undefined)
  for (const path of ['/api', '/api/pages', '/api/gear', '/api/stock/book']) { const { status, body } = await ask(path, { key: KEY }); assert.equal(status, 404, path); assert.match(body, /<html/) }
})

test('anyone gets what’s published and open, and the key opens the rest', async (t) => {
  const ask = await open(t, { gear: 'anyone', pages: 'key', 'stock/count': 'anyone', 'stock/book': 'key', 'stock/fail': 'key', 'stock/broken': 'anyone', 'stock/odd': 'anyone' })
  const { status, body, headers } = await ask('/api/gear')
  assert.deepEqual([status, headers.get('access-control-allow-origin'), body.total, body.after], [200, '*', 2, undefined])
  assert.deepEqual(body.entries.map(({ slug }: any) => slug), ['di', 'shure-sm58'], 'the one that was there first comes last, though it changed since')
  const { content, ...about } = body.entries[1]
  assert.deepEqual(about, { id: 'gear/sm58', slug: 'shure-sm58', title: 'Shure SM58', path: '/hire/shure-sm58', url: 'https://harbour.example/hire/shure-sm58', publishedAt: '2026-12-05T00:00:00.000Z', firstPublishedAt: '2026-12-02T00:00:00.000Z' })
  assert.deepEqual([content.name, content.about, content.price, content.parts, content.photo.src, content.photo.alt], ['Shure SM58', 'A **vocal** microphone.', 12, [{ name: 'Clip' }], `https://harbour.example/media/${ID}`, 'A microphone'])
  assert.ok(!('seo_title' in content) && !JSON.stringify(body).includes('Sam Lee'), 'nobody hears who wrote it')
  assert.deepEqual([(await ask('/api/gear/shure-sm58')).body.id, (await ask('/api/gear/sm58')).status, (await ask('/api/gear/hush')).status, (await ask('/api/gear/nothing')).status], ['gear/sm58', 404, 200, 404])

  // One at a time.
  const first = (await ask('/api/gear?limit=1')).body
  assert.deepEqual([first.entries.length, first.total, first.after], [1, 2, 'di'])
  assert.deepEqual((await ask(`/api/gear?limit=1&after=${first.after}`)).body.entries.map(({ slug }: any) => slug), ['shure-sm58'])
  for (const query of ['limit=0', 'limit=101', 'limit=x', 'after=gone']) assert.equal((await ask(`/api/gear?${query}`)).status, 422, query)

  // The key opens the pages, and shows what's kept out of search engines.
  assert.equal((await ask('/api/pages')).status, 401)
  assert.equal((await ask('/api/pages')).headers.get('access-control-allow-origin'), null)
  assert.equal((await ask('/api/gear', { key: 'wrong' })).status, 401, 'a wrong key is never quietly ignored')
  assert.deepEqual((await ask('/api/pages', { key: KEY })).body.pages.map(({ id }: any) => id), ['home', 'about'], 'not the one that isn’t published')
  assert.deepEqual((await ask('/api/pages/home', { key: KEY })).body.content, { heading: 'Welcome' })
  for (const id of ['plans', 'constructor', '__proto__']) assert.equal((await ask(`/api/pages/${id}`, { key: KEY })).status, 404, id)
  assert.equal((await ask('/api/gear', { key: KEY })).body.total, 3)
  assert.equal((await ask('/api/pages', { scheme: 'bearer  ', key: KEY })).status, 200)
  assert.equal((await ask('/api/gear', { scheme: 'Basic ', key: 'c2FtOnBhc3M=' })).status, 200, 'a password on a server in front has nothing to do with it')

  // A plugin's tools, with what they're sent checked first and no secret in what comes back.
  assert.deepEqual((await ask('/api/stock/count', { body: { name: 'sm58' } })).body, { name: 'sm58', left: 3 })
  for (const [sent, words] of [[{}, /“name” is missing/], [{ name: 5 }, /“name” has to be text/], [{ name: 'a', other: 1 }, /no “other”/]] as const) { const { status, body } = await ask('/api/stock/count', { body: sent }); assert.equal(status, 422); assert.match(body.message, words) }
  assert.deepEqual([(await ask('/api/stock/count', { body: '{' })).status, (await ask('/api/stock/count', { body: [] })).status, (await ask('/api/stock/count', { body: `"${'x'.repeat(1_000_001)}"` })).status, (await ask('/api/stock/count')).status], [400, 400, 413, 405])
  assert.equal((await ask('/api/stock/book', { body: {} })).status, 401)
  const booked = (await ask('/api/stock/book', { body: {}, key: KEY })).body
  assert.equal(booked.by, 'The website’s API')
  assert.ok(!JSON.stringify(booked).includes('the-stock-secret'), JSON.stringify(booked))
  const failed = await ask('/api/stock/fail', { body: {}, key: KEY })
  assert.deepEqual([failed.status, failed.body.message.includes('the-stock-secret'), /^No more of/.test(failed.body.message)], [422, false, true])
  for (const path of ['/api/stock/clear', '/api/stock/nothing', '/api/plugins', '/api/constructor', '/api/gear/a/b']) assert.equal((await ask(path, { key: KEY })).status, 404, path)

  // What went wrong inside stays inside, unless the key came with it.
  for (const name of ['broken', 'odd']) { const { status, body, headers } = await ask(`/api/stock/${name}`, { body: {} }); assert.deepEqual([status, body.message, headers.get('access-control-allow-origin')], [500, 'That didn’t work. The website’s log says why.', '*']) }
  assert.match((await ask('/api/stock/broken', { body: {}, key: KEY })).body.message, /10\.0\.0/)

  // A browser on another website may ask for what's open, and not for the rest.
  assert.equal((await ask('/api/stock/count', { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), '*')
  assert.equal((await ask('/api/stock/book', { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), null)
  assert.deepEqual([(await ask('/api/gear', { method: 'DELETE' })).status, (await ask('/api/gear', { body: {} })).status], [405, 405])
})

test('it says what’s in it, and that’s how it is', async (t) => {
  const ask = await open(t, { gear: 'anyone', pages: 'key', 'stock/count': 'anyone', 'stock/book': 'key' })
  const open_ = (await ask('/api')).body
  assert.deepEqual(Object.keys(open_.paths), ['/api/gear', '/api/gear/{slug}', '/api/stock/count'])
  const all = (await ask('/api', { key: KEY })).body
  assert.deepEqual(Object.keys(all.paths), ['/api/gear', '/api/gear/{slug}', '/api/pages', '/api/pages/home', '/api/pages/about', '/api/stock/count', '/api/stock/book'])
  const strict = (_: string, one: any) => (one?.type === 'object' && one.properties ? { ...one, additionalProperties: false } : one)
  for (const [path, real] of [['/api/gear'], ['/api/gear/{slug}', '/api/gear/shure-sm58'], ['/api/pages'], ['/api/pages/home'], ['/api/pages/about']] as const) {
    const { schema } = all.paths[path].get.responses[200].content['application/json']
    const { error } = z.fromJSONSchema(JSON.parse(JSON.stringify(schema), strict)).safeParse((await ask(real ?? path, { key: KEY })).body)
    assert.equal(error?.message, undefined, path)
  }
  const bare = JSON.stringify((await (await open(t, { pages: 'anyone' }))('/api')).body)
  assert.ok(bare.includes('/api/pages/home') && !/plans/i.test(bare), 'nobody hears of a page that isn’t published')
  const shut = await open(t, { pages: 'key' }, {})
  assert.deepEqual([(await shut('/api')).status, (await shut('/api/pages', { key: '' })).status, (await shut('/api/pages', { key: 'x' })).status], [401, 401, 401], 'with no key set, nobody has it')
  const short = await open(t, { pages: 'key' }, { WEBSITE_API_KEY: 'short' })
  assert.equal((await short('/api/pages', { key: 'short' })).status, 401)
})

test('the site’s code is told what can’t be in it', () => {
  assert.equal(make({ pages: 'anyone' }).settings, undefined, 'what anyone may ask for needs no key')
  const settings = make({ pages: 'key' }).settings!
  assert.deepEqual([settings.WEBSITE_API_KEY!.optional, make(undefined).settings], [true, undefined])
  assert.throws(() => make({ gigs: 'anyone' }), /“gigs”, which isn’t there\. It can have: pages, gear, stock\/count/)
  assert.throws(() => make({ 'stock/clear': 'key' }), /only for the website’s owners/)
  assert.throws(() => make({ 'stock/book': 'anyone' }), /needs 'key'/)
  assert.throws(() => make({ 'stock/people': 'anyone' }), /may give what isn’t for visitors/)
  assert.throws(() => make({ gear: 'everyone' as never }), /It can be 'anyone' or 'key'/)
  assert.throws(() => make({ gear: 'key' }, { pages: { docs: definePage({ title: 'API', path: '/api', component: () => null }) } }), /The path \/api is where the site’s api is/)
})
