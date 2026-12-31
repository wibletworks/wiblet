// The same field has words in the website’s code and words in Wiblet. Which ones visitors get, and what someone’s asked about it.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startHost } from 'wiblet/host'
import { browser } from './browser.ts'
import sharp from 'sharp'
import { freePort, install, keys } from './install.ts'
import { repository } from './repository.ts'

const root = join(import.meta.dirname, '..')

const STARTS = { heading: 'Welcome', intro: 'We play *every* week.', closing: 'See you there', sign: { label: 'Join', href: '/join' }, quotes: [{ words: 'Loud' }], wide: false }
type Starts = typeof STARTS
/** A website with one page, that starts with these words. */
const site = ({ wide, ...start }: Starts, more = '') => `import { definePage, defineSite, field, RichText } from 'wiblet'
const home = definePage({
  title: 'Home', path: '/',
  fields: { heading: field.text({ label: 'Heading' }), intro: field.richText({ label: 'Intro' }), closing: field.text({ label: 'Last line', optional: true }), sign: field.link({ label: 'Button' }), quotes: field.list({ label: 'Quotes', item: 'quote', fields: { words: field.text({ label: 'Words' }) } })${more ? `, ${more}: field.text({ label: 'More', optional: true })` : ''} },
  options: { wide: field.toggle({ label: 'Wide' }) },
  start: ${JSON.stringify({ ...start, wide })},
  component: ({ content, options }) => <main data-wide={options.wide}><h1>{content.heading}</h1><div id="intro"><RichText content={content.intro} /></div><p id="closing">{content.closing}</p><a href={content.sign.href}>{content.sign.label}</a>{content.quotes.map((one, at) => <q key={at}>{one.words}</q>)}</main>,
})
export default defineSite({ name: 'Two people', layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>, pages: { home } })
`
/** What a page says, field by field. */
const says = (html: string) => {
  const [, wide] = /data-wide="(\w+)"/.exec(html) ?? []
  const text = (what: RegExp) => what.exec(html)?.[1]?.replace(/<[^>]+>/g, '')
  return { heading: text(/<h1>(.*?)<\/h1>/), intro: text(/id="intro">(.*?)<\/div>/), closing: text(/id="closing">(.*?)<\/p>/), sign: text(/(<a .*?)<\/a>/), quotes: [...html.matchAll(/<q>(.*?)<\/q>/g)].map(([, one]) => one).join(), wide }
}

async function open(t: TestContext, published?: Parameters<typeof install>[2], starts = STARTS) {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-words-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'test/settings'), folder, { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  const write = (next: Starts) => { mkdirSync(join(folder, 'src'), { recursive: true }); writeFileSync(join(folder, 'src/site.tsx'), site(next)) }
  write(starts)
  const it = await install(t, folder, published)
  const ask = async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const page = () => ask('get_page', { page: 'home' })
  return {
    it, ask, page,
    now: async (name: string, input: object) => ask(name, { page: 'home', revision: (await page()).revision, ...input }),
    seen: async () => says((await it.visit()).html),
    asked: async () => ((await page()).newInCode ?? []).map(({ field, said }: any) => [field, said]),
    code: async (next: Starts) => { write(next); await it.site.stop(); await it.restartSite() },
  }
}

test('a field nobody changed says what the code says, and one that someone changed stays, with a choice', async (t) => {
  const { it, ask, page, now, seen, asked, code } = await open(t)
  await now('save_draft', { changes: { heading: 'Ours', sign: { label: 'Ours', href: '/ours' }, quotes: [{ words: 'Ours' }] } })
  await now('publish_page', {})
  assert.deepEqual(await seen(), { heading: 'Ours', intro: 'We play every week.', closing: 'See you there', sign: 'Ours', quotes: 'Ours', wide: 'false' })
  assert.deepEqual(await asked(), [])

  const second = { heading: 'Come in', intro: 'We play *twice* a week.', closing: 'Bye', sign: { label: 'Join us', href: '/join' }, quotes: [{ words: 'Very loud' }, { words: 'Loud' }], wide: true }
  await code(second)
  assert.deepEqual(await seen(), { heading: 'Ours', intro: 'We play twice a week.', closing: 'Bye', sign: 'Ours', quotes: 'Ours', wide: 'true' })
  let home = await page()
  assert.deepEqual([home.state, home.draft.closing, home.mustFixToPublish], ['live', 'Bye', []], 'it leaves nothing to publish')
  assert.deepEqual(await asked(), [['heading', 'Come in'], ['sign', 'Join us (/join)'], ['quotes', '2 quotes']])
  const { asks, changes } = await ask('waiting_changes')
  assert.deepEqual(asks.map(({ title, label, ours, code }: any) => [title, label, ours, code]), [['Home', 'Heading', 'Ours', 'Come in'], ['Home', 'Button', 'Ours (/ours)', 'Join us (/join)'], ['Home', 'Quotes', '1 quote', '2 quotes']])
  assert.deepEqual(changes, [])
  assert.equal((await ask('list_pages')).waiting, 3)

  // Keeping ours is over and done with, until the code says something else again.
  await now('choose_words', { field: 'heading', keep: 'ours' })
  assert.deepEqual((await asked()).map(([field]: string[]) => field), ['sign', 'quotes'])
  assert.equal((await page()).state, 'live')
  // An agent does the same, and the code’s words are a draft like any other.
  const client = new Client({ name: 'test-agent', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${it.admin.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${keys.agent}` } } }) as Parameters<Client['connect']>[0])
  t.after(() => client.close())
  const use = async (name: string, input: object) => { const answer = await client.callTool({ name, arguments: { ...input } }) as { isError?: boolean; content: { text: string }[] }; assert.ok(!answer.isError, answer.content[0]!.text); return JSON.parse(answer.content[0]!.text) }
  home = await use('get_page', { page: 'home' })
  assert.deepEqual(home.newInCode.map(({ field, words }: any) => [field, words]), [['sign', second.sign], ['quotes', second.quotes]])
  home = await use('choose_words', { page: 'home', revision: home.revision, field: 'quotes', keep: 'code' })
  assert.deepEqual([home.state, home.draft.quotes, home.newInCode.length], ['changed', second.quotes, 1])
  assert.equal((await seen()).quotes, 'Ours')
  // Discarding that has it asked again, and an earlier version puts back whose words they were.
  await now('discard_draft', {})
  assert.deepEqual([(await page()).draft.quotes, (await asked()).map(([field]: string[]) => field)], [[{ words: 'Ours' }], ['heading', 'sign', 'quotes']])
  await now('choose_words', { field: 'heading', keep: 'ours' })
  await now('choose_words', { field: 'quotes', keep: 'code' })
  await now('publish_page', {})
  assert.equal((await seen()).quotes, 'Very loud,Loud')

  await code({ ...second, heading: 'Come on in', quotes: [{ words: 'Quiet' }] })
  assert.deepEqual([(await seen()).quotes, (await seen()).heading], ['Quiet', 'Ours'], 'the quotes go along with the code again')
  assert.deepEqual(await asked(), [['heading', 'Come on in'], ['sign', 'Join us (/join)']], 'the heading is asked about once more')
  // Whoever types the code’s own words has the field go along with it too.
  await now('save_draft', { changes: { heading: 'Come on in' } })
  await now('publish_page', {})
  await code({ ...second, heading: 'Last one' })
  assert.equal((await seen()).heading, 'Last one')

  const { versions } = await ask('page_history', { page: 'home' })
  const back = await now('restore_version', { version: versions.at(-1).version })
  assert.deepEqual([back.draft.heading, back.draft.quotes, back.draft.closing], ['Ours', [{ words: 'Ours' }], 'See you there'], 'an earlier version says what it said then')
  assert.equal((await it.call('choose_words', { page: 'home', revision: back.revision, field: 'nothing', keep: 'ours' })).status, 404)
})

test('content from before Wiblet kept whose words those are stays as visitors see it', async (t) => {
  const { it, ask, page, now, seen, asked, code } = await open(t, { home: { version: 'old', by: 'Jo', publishedAt: '2026-12-30T00:00:00.000Z', content: { heading: 'Written here', intro: STARTS.intro, closing: '', sign: STARTS.sign, quotes: STARTS.quotes } } })
  const before = await seen()
  assert.deepEqual([before.heading, before.intro, before.closing], ['Written here', 'We play every week.', ''])
  assert.deepEqual([(await page()).state, (await ask('waiting_changes')).changes, await asked()], ['live', [], []])
  // The admin notes it a moment later, behind whoever looked.
  await now('save_draft', { changes: { wide: true } })
  await now('discard_draft', {})
  assert.deepEqual([(await page()).state, await seen()], ['live', before])
  const { versions } = await ask('page_history', { page: 'home' })
  assert.deepEqual(versions.map(({ version }: any) => version), ['old'], 'it’s still the same version')

  await code({ ...STARTS, heading: 'New', intro: 'New', closing: 'New' })
  const after = await seen()
  assert.deepEqual([after.heading, after.intro, after.closing], ['Written here', 'New', ''], 'what says the same as the code goes along with it')
  assert.deepEqual(await asked(), [['heading', 'New'], ['closing', 'New']])
  assert.equal((await it.visit()).status, 200)
})

test('a picture that the code starts with is the library’s, and another one in the code takes its place', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-words-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'test/settings'), folder, { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  const write = async (name: string, background: string) => {
    await sharp({ create: { width: 900, height: 600, channels: 3, background } }).png().toFile(join(folder, `src/${name}.png`))
    writeFileSync(join(folder, 'src/site.tsx'), `import { definePage, defineSite, field } from 'wiblet'
import photo from './${name}.png'
const home = definePage({ title: 'Home', path: '/', fields: { photo: field.media({ label: 'Photo' }), words: field.text({ label: 'Words' }) }, start: { photo: { src: photo, alt: '${name}' }, words: 'Hello' }, component: ({ content }) => <main><img {...content.photo} /><p>{content.words}</p></main> })
export default defineSite({ name: 'Two people', layout: ({ children }) => <html lang="en"><body>{children}</body></html>, pages: { home } })
`)
  }
  await write('sea', '#246a73')
  const it = await install(t, folder)
  const page = async () => (await it.call('get_page', { page: 'home' })).body
  await it.call('publish_page', { page: 'home', revision: (await page()).revision })
  const { draft: { photo } } = await page()
  const seen = async () => /<img[^>]*src="([^"]+)"/.exec((await it.visit()).html)?.[1]
  assert.equal(await seen(), `/media/${photo.id}`)
  await write('sun', '#e0a030')
  await it.site.stop()
  await it.restartSite()
  assert.match((await seen())!, /sun/, 'the new one shows at once')
  const now = await page()
  assert.match(now.draft.photo.id, /^sun-/)
  assert.deepEqual([now.state, now.newInCode], ['live', undefined])
  for (let tries = 0; await seen() !== `/media/${now.draft.photo.id}`; tries++) { assert.ok(tries < 100, 'and it’s the library’s a moment later'); await new Promise((done) => setTimeout(done, 30)) }
  assert.equal((await it.visit(`/media/${now.draft.photo.id}`)).status, 200)
})

test('on a server, an edit that’s only in a draft leaves visitors with the words they have', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const push = (message: string, starts: Starts, more?: string) => { writeFileSync(join(repo.folder, 'src/site.tsx'), site(starts, more)); return repo.commit(message) }
  push('Begin', STARTS)
  const key = 'a-website-key-for-tests-0123456789'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const page = () => ask('get_page', { page: 'home' })
  const now = async (name: string, input: object = {}) => ask(name, { page: 'home', revision: (await page()).revision, ...input })
  const seen = async () => says(await (await fetch(live.url)).text())
  const asked = async () => (await ask('waiting_changes')).asks.map(({ field }: any) => field)
  const settled = async () => { let last = await ask('waiting_changes'); while (last.publishing) last = await ask('waiting_changes'); assert.deepEqual([last.last?.failed, last.last?.left], [undefined, []]); return last }
  /** Puts the code in Wiblet live, with none of the drafts. */
  const codeOnly = async () => { const { code } = await ask('waiting_changes'); await ask('publish_changes', { build: code.build, pages: [] }); return settled() }
  const bringIn = async () => { await ask('build_now'); await it.admin.deploys!.idle() }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  const first = await ask('waiting_changes')
  await ask('publish_changes', { build: first.code.build, pages: first.changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  await settled()
  await now('save_draft', { changes: { heading: 'Ours' } })
  await now('publish_page')
  await now('save_draft', { changes: { intro: 'Not yet', wide: true } })

  const second = { ...STARTS, heading: 'Come in', intro: 'New intro', closing: 'Bye', quotes: [{ words: 'New' }] }
  const commit = push('New words', second)
  await bringIn()
  let waits = await ask('waiting_changes')
  assert.deepEqual(waits.asks.map(({ field, ours, code }: any) => [field, ours, code]), [['heading', 'Ours', 'Come in'], ['intro', 'Not yet', 'New intro']])
  assert.deepEqual(waits.code.says.map(({ title, fields }: any) => [title, fields]), [['Home', ['Last line', 'Quotes']]])
  const before = await seen()
  assert.deepEqual([before.heading, before.intro, before.closing], ['Ours', 'We play every week.', 'See you there'], 'bringing code in changes nothing for visitors')

  await codeOnly()
  assert.deepEqual(await seen(), { heading: 'Ours', intro: 'We play every week.', closing: 'Bye', sign: 'Join', quotes: 'New', wide: 'false' })
  assert.deepEqual([(await page()).draft.intro, await asked()], ['Not yet', ['heading', 'intro']], 'the draft and the choice wait')

  // Whoever takes the code’s words publishes them when they like.
  await now('choose_words', { field: 'intro', keep: 'code' })
  await now('choose_words', { field: 'heading', keep: 'ours' })
  waits = await ask('waiting_changes')
  assert.deepEqual([waits.asks, waits.changes[0].fields.map(({ field, live, draft }: any) => [field, live, draft])], [[], [['intro', 'We play every week.', 'New intro'], ['wide', 'Off', 'On']]])
  assert.equal((await seen()).intro, 'We play every week.')
  await now('publish_page')
  assert.equal((await seen()).intro, 'New intro')

  // The code comes to say what someone chose meanwhile, and that’s still theirs.
  const third = { ...second, heading: 'Third', intro: 'Third', wide: true }
  push('A third time', third)
  await bringIn()
  // An edit that goes live by itself, before the code does, takes none of the code’s new words with it.
  await now('save_draft', { changes: { closing: 'Ta' } })
  await now('publish_page')
  assert.deepEqual([(await seen()).intro, (await seen()).closing], ['New intro', 'Ta'])
  await codeOnly()
  assert.deepEqual(await seen(), { heading: 'Ours', intro: 'Third', closing: 'Ta', sign: 'Join', quotes: 'New', wide: 'true' })
  assert.deepEqual(await asked(), ['heading'])
  push('A fourth time', { ...third, wide: false })
  await bringIn()
  await codeOnly()
  assert.equal((await seen()).wide, 'true', 'someone turned it on')

  // One undo takes the code back, and every word that someone wrote stays.
  await ask('undo_publish', { publish: (await ask('waiting_changes')).last.id })
  await settledOr()
  assert.deepEqual([(await seen()).heading, (await seen()).intro], ['Ours', 'Third'])
  // Going back to an older build by hand holds to the same rule.
  await now('save_draft', { changes: { quotes: [{ words: 'Mine' }] } })
  const { builds } = await ask('deploys')
  await ask('put_live', { build: builds.find((one: any) => one.commit === commit).id })
  const back = await seen()
  assert.deepEqual([back.heading, back.intro, back.closing, back.quotes], ['Ours', 'New intro', 'Ta', 'New'])
  assert.deepEqual((await page()).draft.quotes, [{ words: 'Mine' }])

  async function settledOr() { while ((await ask('waiting_changes')).publishing) await new Promise((done) => setTimeout(done, 20)) }
})

test('what’s set about the whole website goes by the same rule', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-words-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'test/settings'), folder, { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  mkdirSync(join(folder, 'src'), { recursive: true })
  const write = (footer: string, strap: string) => writeFileSync(join(folder, 'src/site.tsx'), `import { defineCollection, definePage, defineShared, defineSite, field, useShared } from 'wiblet'
const shared = defineShared({ fields: { footer: field.text({ label: 'Footer' }), strap: field.text({ label: 'Strap' }) }, start: { footer: ${JSON.stringify(footer)}, strap: ${JSON.stringify(strap)} } })
const Foot = () => { const { footer, strap } = useShared(shared); return <footer>{footer}, {strap}</footer> }
const home = definePage({ title: 'Home', path: '/', component: () => <h1>Home</h1> })
const news = defineCollection({ title: 'News', path: '/news', fields: { heading: field.text({ label: 'Heading' }) }, start: { heading: '' }, component: ({ content }) => <h1>{content.heading}</h1> })
export default defineSite({ name: 'Two people', shared, layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}<Foot /></body></html>, pages: { home }, collections: { news } })
`)
  write('Est. 1990', 'Loud')
  const it = await install(t, folder)
  const ask = async (name: string, input: object = {}) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const part = () => ask('get_page', { page: '_site' })
  const now = async (name: string, input: object = {}) => ask(name, { page: '_site', revision: (await part()).revision, ...input })
  const seen = async () => /<footer>(.*?)<\/footer>/.exec((await it.visit()).html)?.[1]!.replaceAll('<!-- -->', '')
  await now('save_draft', { changes: { footer: 'Ours' } })
  await now('publish_page')
  assert.equal(await seen(), 'Ours, Loud')
  await now('save_draft', { changes: { strap: 'Not yet' } })

  write('Est. 2020', 'Louder')
  await it.site.stop()
  await it.restartSite()
  assert.deepEqual([(await part()).newInCode.map(({ field, said }: any) => [field, said]), (await ask('waiting_changes')).asks.map(({ id, title, field }: any) => [id, title, field])], [[['footer', 'Est. 2020'], ['strap', 'Louder']], [['_site', 'Settings for the website', 'footer'], ['_site', 'Settings for the website', 'strap']]])
  assert.match((await seen())!, /^Ours, /)
  await now('choose_words', { field: 'footer', keep: 'code' })
  await now('choose_words', { field: 'strap', keep: 'ours' })
  await now('publish_page')
  assert.equal(await seen(), 'Est. 2020, Not yet')
  assert.equal((await part()).newInCode, undefined)
})
