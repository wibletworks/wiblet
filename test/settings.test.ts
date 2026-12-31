// What people set about a page in the admin, in place of in the code: its name, its address, what search engines get, and the options that its code offers.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startHost } from 'wiblet/host'
import { browser } from './browser.ts'
import { freePort, install, keys } from './install.ts'
import { repository } from './repository.ts'

const root = join(import.meta.dirname, '..')

/** The website in test/settings, and a way to change its code. */
async function open(t: TestContext, withForms = false, published?: Parameters<typeof install>[2]) {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-settings-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'test/settings'), folder, { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  if (withForms) { const site = join(folder, 'src/site.tsx'); writeFileSync(site, `import { contact, plugins } from './forms.tsx'\n${readFileSync(site, 'utf8').replace('about, terms }', 'about, terms, contact }, plugins')}`) }
  const it = await install(t, folder, published)
  const page = async (id: string) => (await it.call('get_page', { page: id })).body
  return {
    ...it, page,
    /** The same way that a screen, a program and an agent do it. */
    save: async (id: string, changes: Record<string, unknown>) => { const { status, body } = await it.call('save_draft', { page: id, revision: (await page(id)).revision, changes }); assert.equal(status, 200, JSON.stringify(body)); return body },
    publish: async (id: string) => { const { status, body } = await it.call('publish_page', { page: id, revision: (await page(id)).revision }); assert.equal(status, 200, JSON.stringify(body)); return body },
    preview: async (id: string) => (await it.call('preview_page', { page: id })).body,
    code: async (change: (code: string) => string, name = 'site.tsx') => {
      const file = join(folder, 'src', name)
      const [before] = [readFileSync(file, 'utf8')]
      assert.notEqual(change(before), before)
      writeFileSync(file, change(before))
      await it.site.stop()
      await it.restartSite()
    },
  }
}

async function agent(t: TestContext, url: string) {
  const client = new Client({ name: 'test-agent', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${keys.agent}` } } }) as Parameters<Client['connect']>[0])
  t.after(() => client.close())
  return async (name: string, input: Record<string, unknown> = {}) => { const answer = await client.callTool({ name, arguments: input }) as { isError?: boolean; content: { text: string }[] }; assert.ok(!answer.isError, answer.content[0]!.text); return JSON.parse(answer.content[0]!.text) }
}

/** Each setting, two values for it, and what the drawn page has with one of them. */
const SETTINGS: [page: string, field: string, values: [unknown, unknown], shows: (html: string, value: any, seo: any) => unknown][] = [
  ['about', 'page_title', ['About us', 'Who we are'], (html, value) => html.includes(`<title>${value} | Two people</title>`)],
  ['about', 'page_address', ['/about-us', '/who/we-are'], (_, value, seo) => seo.address.endsWith(value)],
  ['about', 'seo_title', ['Two people and a van', 'A van'], (_, value, seo) => seo.title === value],
  ['about', 'seo_description', ['We move things.', 'We carry things.'], (_, value, seo) => seo.description === value],
  ['about', 'seo_hidden', [true, false], (_, value, seo) => seo.hidden === value],
  ['about', 'wide', [true, false], (html, value) => html.includes(`data-wide="${value}"`)],
  ['about', 'side', ['right', 'left'], (html, value) => html.includes(`data-side="${value}"`)],
  ['about', 'tone', ['ink', 'sea'], (html, value) => html.includes(`data-tone="${value}"`)],
  ['about', 'columns', [3, 4], (html, value) => html.includes(`data-columns="${value}"`)],
  ['about', 'banner', ['Closed on Monday', 'Open again'], (html, value) => html.includes(value)],
  ['home', 'page_title', ['Start', 'Welcome'], (html, value) => html.includes(`<title>${value} | Two people</title>`)],
  ['home', 'news', [false, true], (html, value) => html.includes('id="news"') === value],
  ['posts/first', 'big', [false, true], (html, value) => html.includes(`data-big="${value}"`)],
  ['posts/first', 'seo_hidden', [true, false], (_, value, seo) => seo.hidden === value],
  ['_site', 'site_name', ['Three people', 'Two and a half people'], (html, value) => html.includes(`<title>Home | ${value}</title>`)],
  ['_site', 'site_phone', ['+61 2 5550 1234', '+61 2 5550 4321'], (html, value) => html.includes(`"telephone":"${value}"`)],
  ['_site', 'site_email', ['hello@example.com', 'hi@example.com'], (html, value) => html.includes(`"email":"${value}"`)],
  ['_site', 'site_profiles', [[{ address: 'https://social.example/two' }], [{ address: 'https://social.example/people' }]], (html, value) => html.includes(`"sameAs":["${value[0].address}"]`)],
  ['_site', 'site_titles', ['{page} at {site}', '{page} | {site}'], (html) => html.includes('<title>Two and a half people</title>')],
  ['_site', 'site_hidden', [true, false], (_, value, seo) => seo.hidden === value],
  ['_site', 'menu', [[{ link: { label: 'Us', href: '/about' } }], [{ link: { label: 'Terms', href: '/terms' } }, { link: { label: 'Us', href: '/about' } }]], (html, value) => value.every(({ link }: any) => new RegExp(`<a[^>]* href="${link.href}"[^>]*>${link.label}</a>`).test(html))],
  ['_site', 'footer', ['Made by three people.', 'Made by hand.'], (html, value) => html.includes(value)],
  ['_site', 'accent', ['ink', 'sea'], (html, value) => html.includes(`data-accent="${value}"`)],
  ['_posts', 'page_title', ['Stories', 'News'], () => true],
  ['_posts', 'page_address', ['/stories', '/latest'], (html, value, seo) => seo.address.includes(`${value}/`) && html.includes(`id="news-link" href="${value}"`)],
  ['_posts', 'big', [false, true], (html) => /data-big="(true|false)"/.test(html)],
  ['_posts', 'seo_hidden', [true, false], (_, __, seo) => typeof seo.hidden === 'boolean'],
  ['_forms.hire', 'title', ['Get a quote', 'Hire our van'], () => true],
  ['_forms.hire', 'ask_name', ['Who are you?', 'What do we call you?'], (html, value) => new RegExp(`<label[^>]* data-wiblet-field="ask_name" data-wiblet-words="0-${value.length}">${value.replace('?', '\\?')}</label>`).test(html)],
  ['_forms.hire', 'help_name', ['As you’d like to be called.', 'First names are fine.'], (html, value) => html.includes(`>${value}</p>`)],
  ['_forms.hire', 'choices_what', [[{ choice: 'A house' }], [{ choice: 'A flat' }, { choice: 'An office' }]], (html, value) => html.match(/<option/g)!.length === value.length + 1 && value.every(({ choice }: any) => new RegExp(`<option[^>]*>${choice}</option>`).test(html))],
  ['_forms.hire', 'ask_news', ['Write to me now and then', 'Keep me posted'], (html, value) => html.includes(`>${value}</label>`)],
  ['_forms.hire', 'button', ['Ask us', 'Get a price'], (html, value) => new RegExp(`<button[^>]*>${value}</button>`).test(html)],
  ['_forms.hire', 'thanks', ['We’ll ring you.', 'We’ll write back.'], () => true],
  // Nobody has put this one on a page, so it's drawn by itself.
  ['_forms.later', 'ask_when', ['Which day?', 'What day suits you?'], (html, value) => html.includes(`>${value}</label>`)],
]

test('each setting is read and changed over the API and over MCP, and shows in the admin and on the draft', async (t) => {
  const it = await open(t, true)
  const use = await agent(t, it.admin.url)
  assert.equal((await it.call('create_entry', { collection: 'posts', title: 'First' })).body.id, 'posts/first')
  for (const [page, field, [first, second], shows] of SETTINGS) {
    const about = (await it.page(page)).fields[field]
    assert.ok(about?.label, `${page} says what ${field} is`)
    const saved = await it.save(page, { [field]: first })
    assert.deepEqual([saved.draft[field], (await use('get_page', { page })).draft[field]], [first, first], `${field} over the API`)
    let drawn = await it.preview(page)
    assert.ok(shows(drawn.html, first, drawn.seo), `${field} on the draft, over the API`)
    const mine = await use('save_draft', { page, revision: saved.revision, changes: { [field]: second } })
    assert.deepEqual([mine.draft[field], (await it.page(page)).draft[field]], [second, second], `${field} over MCP`)
    drawn = await it.preview(page)
    assert.ok(shows(drawn.html, second, drawn.seo), `${field} on the draft, over MCP`)
  }
  // Each picture comes from the library.
  const picture = (await it.call('add_media', { path: join(root, 'test/example/src/pages/editor.jpg'), name: 'van.jpg' })).body
  await it.save('about', { seo_picture: { id: picture.id, alt: '' } })
  assert.match((await it.preview('about')).seo.picture, new RegExp(picture.id))
  await it.save('_site', { site_icon: { id: picture.id, alt: '' }, site_picture: { id: picture.id, alt: '' } })
  const { html: withIcon, seo } = await it.preview('_site')
  assert.match(withIcon, new RegExp(`<link rel="icon" href="[^"]*${picture.id}"`))
  assert.equal(withIcon.match(/rel="icon"/g)!.length, 1, 'in place of the one in the code')
  assert.match(seo.picture, new RegExp(picture.id))
  await it.save('_posts', { seo_picture: { id: picture.id, alt: '' } })
  assert.match((await it.preview('_posts')).seo.picture, new RegExp(picture.id))
  // Nothing of this has reached a visitor.
  const { html, status } = await it.visit('/about')
  assert.equal(status, 200)
  assert.match(html, /<title>About \| Two people<\/title>/)
  assert.doesNotMatch(html, /Open again/)

  const bad = await it.call('save_draft', { page: 'about', revision: (await it.page('about')).revision, changes: { tone: 'pink', columns: 'many' } })
  assert.deepEqual([bad.status, bad.body.problems.map((one: { field: string }) => one.field)], [422, ['tone', 'columns']])
})

test('a page whose words are in the code has a draft, a history and an undo for its settings', async (t) => {
  const it = await open(t)
  const states = async () => Object.fromEntries((await it.call('list_pages')).body.pages.map(({ id, state }: any) => [id, state]))
  assert.deepEqual(await states(), { home: 'not_published', about: 'live', terms: 'live' })
  await it.save('about', { banner: 'Closed on Monday', page_title: 'About us' })
  assert.deepEqual(await states(), { home: 'not_published', about: 'changed', terms: 'live' })
  const waiting = (await it.call('waiting_changes')).body.changes.find((one: any) => one.id === 'about')
  assert.deepEqual([waiting.kind, waiting.title, waiting.fields.map(({ label, live, draft }: any) => [label, live, draft])], ['changed', 'About us', [['Line at the top', '', 'Closed on Monday'], ['Page name', 'About', 'About us']]])

  await it.call('publish_changes', { pages: [{ page: 'about', revision: waiting.revision }] })
  assert.match((await it.visit('/about')).html, /<title>About us \| Two people<\/title>.*Closed on Monday/)
  assert.equal((await it.call('page_history', { page: 'about' })).body.versions.length, 1)

  // Undoing the first one gives visitors what the code says, and keeps the page.
  await it.call('undo_publish', { publish: (await it.call('waiting_changes')).body.last.id })
  const after = await it.visit('/about')
  assert.equal(after.status, 200)
  assert.match(after.html, /<title>About \| Two people<\/title>/)
  assert.doesNotMatch(after.html, /Closed/)
  assert.equal((await it.page('about')).draft.banner, 'Closed on Monday')

  await it.publish('about')
  await it.save('about', { banner: 'Open' })
  const { discarded, draft } = (await it.call('discard_draft', { page: 'about', revision: (await it.page('about')).revision })).body
  assert.deepEqual([discarded.banner, draft.banner], ['Open', 'Closed on Monday'])

  const down = await it.call('take_down_page', { page: 'about' })
  assert.equal(down.status, 422)
  assert.match(down.body.message, /as long as its code is/)
})

test('the code’s value is only what a setting starts with', async (t) => {
  const it = await open(t)
  await it.save('about', { page_title: 'About us', columns: 3 })
  await it.publish('about')
  await it.code((code) => code.replace("title: 'About', path", "title: 'The team', path").replace('columns: 2, tone', "columns: 1, side: 'right', tone"))
  let { html } = await it.visit('/about')
  assert.match(html, /<title>About us \| Two people<\/title>/, 'someone set this')
  assert.match(html, /data-side="right"[^>]*data-columns="3"/, 'nobody set the side, so it goes along with the code')
  let page = await it.page('about')
  assert.deepEqual([page.state, page.draft.page_title, page.draft.side, page.draft.columns, page.fields.page_title.start], ['live', 'About us', 'right', 3, 'The team'])

  // Sending the start goes back to the code, for good.
  await it.save('about', { page_title: page.fields.page_title.start, columns: page.fields.columns.start })
  await it.publish('about')
  await it.code((code) => code.replace("title: 'The team', path", "title: 'Our team', path").replace('columns: 1,', 'columns: 4,'))
  html = (await it.visit('/about')).html
  assert.match(html, /<title>Our team \| Two people<\/title>/)
  assert.match(html, /data-columns="4"/)
  page = await it.page('about')
  assert.deepEqual([page.state, page.draft.page_title, page.draft.columns], ['live', 'Our team', 4])

  // What someone chose stays chosen, also when the code says the same for a while.
  await it.save('about', { columns: 2 })
  await it.publish('about')
  await it.code((code) => code.replace('columns: 4,', 'columns: 2,'))
  await it.save('about', { banner: 'Hello' })
  await it.publish('about')
  await it.code((code) => code.replace('columns: 2,', 'columns: 1,'))
  assert.match((await it.visit('/about')).html, /data-columns="2"/)
})

test('a page moves in the admin, and its old address leads to the new one', async (t) => {
  const it = await open(t)
  await it.publish('home')
  await it.save('about', { page_address: '/who-we-are' })
  assert.match((await it.visit()).html, /id="about" href="\/about"/)
  await it.publish('about')
  const moved = await fetch(`${it.site.url}/about`, { redirect: 'manual' })
  assert.deepEqual([moved.status, new URL(moved.headers.get('location')!, it.site.url).pathname], [301, '/who-we-are'])
  assert.match((await it.visit('/who-we-are')).html, /Who we are/)
  assert.match((await it.visit()).html, /id="about" href="\/who-we-are"/, 'links that use useAddress go along')
  assert.match((await it.visit('/sitemap.xml')).html, /\/who-we-are</)
  const { pages } = (await it.call('list_pages')).body
  assert.deepEqual(pages.map(({ path, url }: any) => [path, new URL(url).pathname]), [['/', '/'], ['/who-we-are', '/who-we-are'], ['/terms', '/terms']])
  assert.ok((await it.call('list_redirects')).body.redirects.some((one: any) => one.from === '/about' && one.to === '/who-we-are'))

  // Two pages are never at one address, whichever way someone tries.
  const wrong = async (page: string, page_address: string) => (await it.save(page, { page_address })).mustFixToPublish.map((one: any) => one.message).join()
  assert.match(await wrong('terms', '/who-we-are'), /“About” is at \/who-we-are already/)
  const refused = await it.call('publish_page', { page: 'terms', revision: (await it.page('terms')).revision })
  assert.equal(refused.status, 422)
  await it.call('create_entry', { collection: 'posts', title: 'First' })
  assert.match(await wrong('terms', '/news/first'), /“First” is at/)
  for (const [address, why] of [['terms', /Start the address with \//], ['/', /home page/], ['/a b', /space/], ['/media/x', /Wiblet needs/], ['/terms/', /nothing after/]] as const) assert.match(await wrong('terms', address), why)
  assert.equal(await wrong('terms', '/small-print'), '')
  assert.equal((await it.page('home')).fields.page_address, undefined, 'the home page stays where it is')
  // The old address is free for another page, and then it's that page's.
  await it.save('terms', { page_address: '/about' })
  await it.publish('terms')
  assert.match((await it.visit('/about')).html, /The small print/)
})

test('what the code keeps out of search is what the box starts with, and content from before this keeps to that', async (t) => {
  // Published by an older Wiblet, whose box said nothing about what the code did.
  const old = { version: 'old', by: 'Jo', publishedAt: '2026-12-30T00:00:00.000Z', content: { heading: 'Hello', seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false } }
  const it = await open(t, false, { home: old })
  const noindex = async (path: string) => /<meta name="robots" content="noindex/.test((await it.visit(path)).html)
  assert.deepEqual([await noindex('/'), await noindex('/about'), await noindex('/terms')], [false, false, true])
  assert.equal((await it.page('home')).state, 'live', 'nothing waits because of an update')
  assert.equal((await it.page('terms')).draft.seo_hidden, true)
  await it.call('save_seo', { pages: [{ page: 'terms', hidden: false }, { page: 'home', hidden: true }] })
  await it.publish('terms')
  await it.publish('home')
  assert.deepEqual([await noindex('/'), await noindex('/terms')], [true, false])
  await it.code((code) => code.replace("path: '/',\n", "path: '/', seo: { hidden: true },\n"))
  assert.equal((await it.page('home')).state, 'live')
})

test('the website’s own API gives the options beside the content', async (t) => {
  const it = await open(t)
  await it.call('create_entry', { collection: 'posts', title: 'First' })
  await it.publish('posts/first')
  const about = await (await fetch(`${it.site.url}/api/pages/about`)).json() as any
  assert.deepEqual([about.title, about.content, about.options], ['About', {}, { wide: false, side: 'left', tone: 'sea', columns: 2, banner: '' }])
  const { entries } = await (await fetch(`${it.site.url}/api/posts`)).json() as any
  assert.deepEqual(entries.map((one: any) => [one.content, one.options]), [[{ title: 'First', body: '' }, { big: true }]])
})

test('on a server, settings show on the draft website first, and code that goes live changes only what nobody set', async (t) => {
  const it = await install(t)
  const repo = repository(t)
  cpSync(join(root, 'test/settings/src/site.tsx'), join(repo.folder, 'src/site.tsx'))
  const site = (change: (code: string) => string) => { const file = join(repo.folder, 'src/site.tsx'); const before = readFileSync(file, 'utf8'); assert.notEqual(change(before), before); writeFileSync(file, change(before)) }
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  repo.commit('Begin')
  const key = 'a-website-key-for-tests-0123456789'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const [me, tester] = [browser(it), browser(it)]
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const page = (id: string) => ask('get_page', { page: id })
  const save = async (id: string, changes: object) => ask('save_draft', { page: id, revision: (await page(id)).revision, changes })
  const everything = async () => { const { code, changes } = await ask('waiting_changes'); return { ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) } }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  await tester.go((await ask('deploys')).test.link)
  /** The draft website follows a moment later. */
  const drafted = async (path: string, what: RegExp) => { for (let tries = 0; ; tries++) { const answer = await tester.go(`http://localhost:${testPort}${path}`); const says = `${answer.status} ${await answer.text()}`; if (what.test(says)) return; assert.ok(tries < 100, says); await new Promise((done) => setTimeout(done, 30)) } }
  const visitors = async (path: string) => { const answer = await fetch(live.url + path); return `${answer.status} ${new URL(answer.url).pathname} ${await answer.text()}` }

  // Before any code is live, a page that's only code waits for it, and what someone set goes along.
  assert.deepEqual((await ask('waiting_changes')).changes.map(({ id }: any) => id), ['home'])
  await save('about', { page_title: 'About us', banner: 'Closed on Monday' })
  const first = (await ask('waiting_changes')).changes.find(({ id }: any) => id === 'about')
  assert.deepEqual([first.kind, first.needsCode, first.problems], ['new', 'all', []])
  const begun = await ask('publish_changes', await everything())
  assert.deepEqual([begun.last?.failed, begun.last?.left], [undefined, []])
  assert.match(await visitors('/about'), /^200 .*<title>About us \| Two people<\/title>.*Closed on Monday/)
  assert.deepEqual((await ask('waiting_changes')).changes, [])

  // The draft website has it at its new address, and visitors still at the old one.
  await save('about', { page_address: '/about-us', tone: 'ink' })
  await drafted('/about-us', /^200 .*data-tone="ink"/)
  assert.match(await visitors('/about'), /^200 \/about .*data-tone="sea"/)
  assert.match(await visitors('/about-us'), /^404/)
  const moved = await ask('publish_changes', await everything())
  assert.deepEqual([moved.last.pages.map(({ id }: any) => id), moved.last.left], [['about'], []])
  assert.match(await visitors('/about'), /^200 \/about-us .*data-tone="ink"/)

  // Newer code starts two settings with something else. Someone set one of them.
  site((code) => code.replace("tone: 'sea'", "tone: 'sea', side: 'right'").replace("title: 'About', path: '/about'", "title: 'The team', path: '/team'"))
  repo.commit('Start with something else')
  await ask('build_now')
  await it.admin.deploys!.idle()
  let now = await page('about')
  assert.deepEqual([now.state, now.draft.side, now.draft.page_title, now.path], ['live', 'right', 'About us', '/about-us'], 'code by itself leaves nothing to publish on a page')
  // What someone changes meanwhile goes live by itself, without the rest of the new code.
  await save('about', { banner: 'Open' })
  await ask('publish_page', { page: 'about', revision: (await page('about')).revision })
  assert.match(await visitors('/about-us'), /data-side="left".*Open/)
  const waits = await ask('waiting_changes')
  assert.deepEqual([waits.code.takesOff, waits.changes], [[], []], 'the page stays at the address that someone gave it')
  await ask('publish_changes', await everything())
  assert.match(await visitors('/about-us'), /^200 .*<title>About us \| Two people<\/title>.*data-side="right".*data-tone="ink".*Open/)
  // Back to what the code says now.
  now = await page('about')
  await save('about', { page_address: now.fields.page_address.start, page_title: now.fields.page_title.start })
  await ask('publish_page', { page: 'about', revision: (await page('about')).revision })
  assert.match(await visitors('/about-us'), /^200 \/team .*<title>The team \| Two people/)
})

test('the website’s own settings are published once for every page, and undone the same way', async (t) => {
  const it = await open(t)
  await it.publish('home')
  const { parts } = (await it.call('list_pages')).body
  assert.deepEqual(parts.map(({ id, title, state }: any) => [id, title, state]), [['_site', 'Settings for the website', 'live'], ['_posts', 'Settings for Posts', 'live']])
  const start = await it.visit('/about')
  assert.match(start.html, /<title>About \| Two people<\/title>.*href="\/about">About us.*Made by two people\./)
  assert.match((await it.visit('/nowhere')).html, /<h1 class="missing">Nothing here\.<\/h1>/)

  await it.save('_site', { site_name: 'Three people', footer: 'Made by three people.', missing: 'That page is gone.', site_titles: '{page} at {site}' })
  assert.equal((await it.visit('/about')).html, start.html, 'a draft until it’s published')
  const waits = (await it.call('waiting_changes')).body
  assert.deepEqual(waits.changes.map(({ id, title, kind, fields }: any) => [id, title, kind, fields.length]), [['_site', 'Settings for the website', 'changed', 4]])
  await it.call('publish_changes', { pages: waits.changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  assert.match((await it.visit('/about')).html, /<title>About at Three people<\/title>.*Made by three people\./)
  assert.match((await it.visit()).html, /<title>Three people<\/title>/, 'the home page has the website’s name')
  assert.match((await it.visit('/nowhere')).html, /That page is gone\./)
  assert.equal((await it.call('list_pages')).body.website.name, 'Three people')
  await it.call('undo_publish', { publish: (await it.call('waiting_changes')).body.last.id })
  assert.equal((await it.visit('/about')).html, start.html)

  // Newer code changes what nobody set, here too.
  await it.save('_site', { footer: 'Ours.', site_name: 'Two people', site_titles: '', missing: 'Nothing here.' })
  await it.publish('_site')
  await it.code((code) => code.replace("footer: 'Made by two people.', missing: 'Nothing here.'", "footer: 'Made by us.', missing: 'Not here.'").replace("name: 'Two people'", "name: 'Us two'"))
  assert.match((await it.visit('/nowhere')).html, /\| Us two<.*Not here\..*Ours\./)

  const fix = (await it.save('_site', { site_titles: 'Us', site_name: '', site_profiles: [{ address: 'instagram' }] })).mustFixToPublish
  assert.deepEqual(fix.map((one: any) => one.field), ['site_name', 'site_titles', 'site_profiles.0.address'])
  assert.equal((await it.call('take_down_page', { page: '_site' })).status, 422)
})

test('the whole website stays out of search while someone says so, and is still there', async (t) => {
  const it = await open(t)
  await it.publish('home')
  assert.match((await it.visit('/sitemap.xml')).html, /<loc>/)
  assert.ok((await it.page('_site')).fields.site_hidden.sure, 'it says what that does before it’s switched on')
  await it.save('_site', { site_hidden: true })
  await it.publish('_site')
  for (const path of ['/', '/about']) assert.match((await it.visit(path)).html, /<meta name="robots" content="noindex"/)
  assert.doesNotMatch((await it.visit('/sitemap.xml')).html, /<loc>/)
  assert.equal((await (await fetch(`${it.site.url}/api/pages`)).json() as any).pages.length, 2, 'programs that read the website still can')
  await it.save('_site', { site_hidden: false })
  await it.publish('_site')
  assert.doesNotMatch((await it.visit('/about')).html, /noindex/)
})

test('a collection’s entries go along with what’s set for all of them, unless someone chose something else', async (t) => {
  const it = await open(t)
  await it.publish('home')
  for (const title of ['First', 'Second']) { const { id } = (await it.call('create_entry', { collection: 'posts', title })).body; await it.publish(id) }
  await it.save('_posts', { big: false, seo_hidden: true, page_address: '/stories' })
  assert.match((await it.visit()).html, /data-big="true">First/)
  await it.publish('_posts')
  await it.save('posts/second', { big: true })
  await it.publish('posts/second')
  const { html } = await it.visit()
  assert.match(html, /data-big="false">First/)
  assert.match(html, /data-big="true">Second/)
  assert.match((await it.visit('/stories/first')).html, /noindex/)
  const moved = await fetch(`${it.site.url}/news/first`, { redirect: 'manual' })
  assert.deepEqual([moved.status, new URL(moved.headers.get('location')!, it.site.url).pathname], [301, '/stories/first'])
  const { entries } = (await it.call('list_entries', { collection: 'posts' })).body
  assert.deepEqual(entries.map(({ path, state }: any) => [path, state]), [['/stories/second', 'live'], ['/stories/first', 'live']])
  assert.equal((await it.call('create_entry', { collection: 'posts', title: 'Third' })).body.draft.big, false, 'a new one starts like that')
  // It can't go where a page would be in the way.
  await it.save('about', { page_address: '/people/first' })
  await it.publish('about')
  assert.match((await it.save('_posts', { page_address: '/people' })).mustFixToPublish[0].message, /“About” is at \/people already/)
})

test('a form is shown on the page that has it, even if no page was drawn before', async (t) => {
  const it = await install(t)
  const { html } = (await it.call('preview_page', { page: '_forms.feedback' })).body
  assert.match(html, /<title>Building a website \| .*<form[^>]*id="form-feedback"/s)
  assert.match(html, /data-wiblet-field="button"/)
})

test('a form says what people wrote, on the page, in its answers and in its emails', async (t) => {
  const it = await open(t, true)
  assert.equal((await it.page('_forms.hire')).title, 'The form “Hire us”')
  const send = (values: Record<string, string>) => fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', headers: { origin: it.site.url }, body: new URLSearchParams({ _form: 'hire', _page: '/contact', _at: '1', _more: '', name: 'Ana', what: 'A move', ...values }) })
  assert.equal((await send({})).status, 303)
  await it.save('_forms.hire', { title: 'Get a quote', ask_name: 'Who are you?', choices_what: [{ choice: 'A house' }, { choice: 'An office' }], button: 'Ask us', thanks: 'We’ll ring you.' })
  assert.match((await it.visit('/contact')).html, /Your name.*A clear-out.*<button type="submit">Send<\/button>/, 'visitors see none of it yet')
  await it.publish('_forms.hire')
  const { html } = await it.visit('/contact')
  assert.match(html, /Who are you\?.*An office.*<button type="submit">Ask us<\/button>/)
  assert.doesNotMatch(html, /A clear-out|data-wiblet/)
  assert.match((await it.visit('/contact?sent=hire')).html, /We’ll ring you\./)
  // It only takes what it offers now.
  assert.match(await (await send({ what: 'A move' })).text(), /Choose one from the list/)
  assert.equal((await send({ what: 'An office' })).status, 303)
  const tool = async (name: string, input: object) => (await it.call('use_plugin', { plugin: 'forms', tool: name, input })).body
  const { title, choices } = await tool('results', { form: 'hire' })
  assert.deepEqual([title, choices[0].label, choices[0].picked], ['Get a quote', 'What for?', [{ choice: 'A house', answers: 0 }, { choice: 'An office', answers: 1 }, { choice: 'Something the form no longer offers', answers: 1 }]])
  assert.match((await tool('export_answers', { form: 'hire' })).file.text, /"Who are you\?","What for\?"/)
  assert.equal((await it.page('_forms.hire')).title, 'The form “Get a quote”')

  // An empty question can't go live, and undo brings back the last words.
  const { revision } = await it.save('_forms.hire', { ask_name: '' })
  assert.equal((await it.call('publish_page', { page: '_forms.hire', revision })).status, 422)
  await it.code((code) => code.replace("label: 'What for?'", "label: 'What is it for?'").replace("label: 'Your name'", "label: 'Your full name'"), 'forms.tsx')
  const now = await it.page('_forms.hire')
  assert.deepEqual([now.draft.ask_what, now.fields.ask_name.start], ['What is it for?', 'Your full name'], 'what nobody changed goes along with the code')
  assert.match((await it.visit('/contact')).html, /Who are you\?.*What is it for\?/)
})
