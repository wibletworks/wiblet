// The Google Search Console plugin, with a stand-in for Google and made-up numbers. Nothing here reaches Google.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Block } from 'wiblet'
import { searchConsole } from 'wiblet/search-console'
import { lastDay, madeUpGoogle, madeUpKey } from './google.ts'
import { openWebsite, serve } from './website.ts'

async function open(t: TestContext, { sites, address = 'https://harbour.example', key = madeUpKey }: { sites?: string[]; address?: string; key?: string } = {}) {
  const google = madeUpGoogle('harbour.example', sites)
  const site = await openWebsite(t, [searchConsole({ api: await serve(t, google.answer) })], { GOOGLE_SEARCH_KEY: key }, { address })
  const table = (blocks: Block[], after: string) => { const at = blocks.findIndex((one) => one.kind === 'heading' && one.text === after); return blocks.slice(at).find((one) => one.kind === 'table')!.rows.map((one) => one.cells) }
  return { ...google, ...site, table }
}

test('it finds the website’s property and shows what Google knows', async (t) => {
  const { asked, screen, tool, table } = await open(t, { sites: ['https://other.example/', 'sc-domain:harbour.example'] })
  const { blocks } = (await screen('google-search', 'seo')).body as { blocks: Block[] }
  const numbers = blocks.find((one) => one.kind === 'numbers')!.items
  assert.deepEqual(numbers.map((one) => one.label), ['Clicks', 'Times shown', 'Average position'])
  assert.deepEqual([numbers[0]!.value, numbers[0]!.note], ['644', '28% more than the 28 days before'])
  const chart = blocks.find((one) => one.kind === 'chart')!.points
  assert.deepEqual([chart.length, chart.at(-1)!.at], [28, lastDay()], 'it ends on the last day that Google has counted')
  assert.deepEqual(table(blocks, 'Pages losing visitors'), [['/hire', '180', '90']], 'not one that lost a few')
  assert.deepEqual(table(blocks, 'Shown often, seldom opened'), [['/bar', '1,900', '14', '4.8']])
  assert.deepEqual(table(blocks, 'Pages gaining visitors'), [['/news', '12', '40']])
  assert.deepEqual(table(blocks, 'Close to the first page'), [['wedding venue by the water', '/hire', '12.4', '700']])
  assert.deepEqual(table(blocks, 'Two pages for the same search'), [['bar menu', { text: '/', page: 'home' }, '/bar']], 'a page that Wiblet has opens in the editor')
  assert.ok(asked.slice(1).every((one) => one.path === '/webmasters/v3/sites/sc-domain:harbour.example/searchAnalytics/query' && !one.body.dimensionFilterGroups))

  const before = asked.length
  assert.match(JSON.stringify((await screen('google-search', 'seo', { show: 'searches' })).body), /hall hire harbour/)
  assert.equal(asked.length, before, 'without asking Google the same again')
  assert.match(JSON.stringify((await screen('google-search', 'page', { page: 'home', path: '/' })).body), /wedding venue by the water/)
  assert.deepEqual(asked.at(-1)!.body.dimensionFilterGroups, [{ filters: [{ dimension: 'page', operator: 'equals', expression: 'https://harbour.example/' }] }])
  assert.equal((await tool('google-search', 'overview')).body.answer.total.clicks, 644)
  assert.equal((await tool('google-search', 'page', { path: '/' })).body.answer.before.clicks, 180)
})

test('it asks Google which pages it has, and keeps the answers', async (t) => {
  const { screen, tool, asked } = await open(t)
  assert.match(JSON.stringify((await screen('google-search', 'seo', { show: 'index' })).body), /Asking Google about 1 more page/)
  for (let tries = 0; !(await tool('google-search', 'index')).body.answer.pages.length; tries++) { assert.ok(tries < 100); await new Promise((done) => setTimeout(done, 20)) }
  assert.match(JSON.stringify((await screen('google-search', 'seo', { show: 'index' })).body), /Google can show every page.*Submitted and indexed/)
  assert.deepEqual((await tool('google-search', 'check_index')).body.answer, { asking: 0 }, 'it was asked a moment ago')
  assert.equal(asked.filter((one) => one.path.includes('urlInspection')).length, 1)
})

test('what’s wrong comes in words that say what to do', async (t) => {
  const wrong = async (site: Awaited<ReturnType<typeof open>>, says: RegExp) => { const { status, body } = await site.screen('google-search', 'seo'); assert.notEqual(status, 200); assert.match(body.message, says) }
  // The address to add can be copied as it is, wherever it's said.
  const address = 'wiblet@made-up.iam.gserviceaccount.com'
  const added: string[] = []
  const fresh = await open(t, { sites: added })
  for (const place of ['seo', 'page'] as const) {
    const { blocks: [notice, details] } = (await fresh.screen('google-search', place, { path: '/' })).body as { blocks: Block[] }
    assert.match(JSON.stringify(notice), /doesn’t show this key a property for harbour\.example.*Users and permissions.*some hours.*isn’t valid/)
    assert.deepEqual(details, { kind: 'details', items: [{ label: 'Address to add', value: address, copy: true }] })
  }
  assert.ok((await fresh.tool('google-search', 'overview')).body.message.endsWith(` ${address}`))
  added.push('sc-domain:harbour.example')
  assert.match(JSON.stringify((await fresh.screen('google-search', 'seo')).body), /Clicks/, 'and it works as soon as Google lets the key in')
  const shut = await open(t)
  shut.says.refuse = { status: 403, message: 'User does not have sufficient permission' }
  assert.match(JSON.stringify((await shut.screen('google-search', 'seo')).body), /won’t let this key see that.*change it to Full/)
  await wrong(await open(t, { key: 'nonsense' }), /isn’t a service account’s key/)
  const off = await open(t)
  off.says.refuse = { status: 403, message: 'Google Search Console API has not been used in project 1 before or it is disabled.' }
  await wrong(off, /API is off\. Turn it on/)
  off.says.refuse = { status: 429, message: 'Quota exceeded' }
  await wrong(off, /asked too much/)
  delete off.says.refuse
  assert.equal((await off.screen('google-search', 'seo')).status, 200, 'and trouble isn’t remembered')

  // A website on part of a domain only counts its own pages.
  const part = await open(t, { address: 'https://docs.harbour.example' })
  await part.screen('google-search', 'seo')
  assert.deepEqual(part.asked[1]!.body.dimensionFilterGroups, [{ filters: [{ dimension: 'page', operator: 'contains', expression: '://docs.harbour.example/' }] }])

  const unset = await openWebsite(t, [searchConsole()], {})
  assert.match(JSON.stringify((await unset.screen('google-search', 'seo')).body), /which pages Google has/)
  assert.deepEqual((await unset.screen('google-search', 'page', { path: '/' })).body.blocks, [])
})

test('a dashboard can look at some of Google’s days, and at the ones before them', async (t) => {
  const { ask, asked } = await open(t)
  const data = async (name: string, input: object = {}) => { const { status, body } = await ask({ plugin: 'google-search', data: name, input }); return status === 200 ? body.answer : body.message }
  const day = (ago: number) => new Date(Date.parse(lastDay()) - ago * 86_400_000).toISOString().slice(0, 10)
  assert.deepEqual(await data('clicks'), { value: 644, note: '28% more than the 28 days before' })
  assert.deepEqual(await data('clicks', { days: 7 }), { value: 161, note: 'last 7 days' })
  const { points } = await data('clicks_each_day', { days: 14, before: 14 })
  assert.deepEqual([points.length, points[0].at, points.at(-1).at], [14, day(27), day(14)])
  await data('searches', { days: 7, before: 7 })
  assert.deepEqual([asked.at(-1)!.body.startDate, asked.at(-1)!.body.endDate], [day(13), day(7)])
  const before = asked.length
  assert.match(await data('pages', { days: 365, before: 365 }), /only goes back 480 days, and 365 days with before 365 needs 730/)
  assert.equal(asked.length, before, 'without asking Google')
})
