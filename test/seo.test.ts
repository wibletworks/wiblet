// What search engines and share previews get.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createElement } from 'react'
import { defineCollection, definePage, defineSite, field, type LayoutProps } from 'wiblet'
import { draw, placeById } from '../packages/wiblet/src/render.ts'
import { shorten } from 'wiblet/content'
import { readHead, seoAdvice, sitemap } from 'wiblet/seo'
import { findProblems, linkIdeas, readPage, type SeoItem } from '../apps/admin/src/seo.ts'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { install } from './install.ts'
import { serve } from './website.ts'

test('each page says what it’s about with nothing filled in, and what people write wins', async (t) => {
  const it = await install(t)
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Salt & "light"' })).body
  assert.equal(post.fields.seo_title.optional, true)
  assert.equal((await it.visit('/sitemap.xml')).html.includes('/blog/'), false, 'a draft isn’t in the sitemap')
  let now = (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'A walk along the harbour, <early>.', body: 'B' } })).body
  assert.deepEqual(now.mustFixToPublish, [], 'none of it has to be filled in')
  now = (await it.call('publish_page', { page: post.id, revision: now.revision })).body
  const plain = (await it.visit(post.path)).html
  assert.match(plain, /<title>Salt &amp; &quot;light&quot; \| Wiblet docs<\/title>/)
  assert.ok(plain.includes('<meta name="description" content="A walk along the harbour, &lt;early&gt;."/>'))
  assert.ok(plain.includes(`<link rel="canonical" href="${it.site.url}${post.path}"/>`))
  assert.ok(plain.includes('<meta property="og:title" content="Salt &amp; &quot;light&quot;"/>'))

  now = (await it.call('save_draft', { page: post.id, revision: now.revision, changes: { seo_title: 'Harbour walk in $& Sydney '.padEnd(70, 'x'), seo_description: 'Short' } })).body
  assert.equal(now.state, 'changed')
  const { seo, html } = (await it.call('preview_page', { page: post.id })).body
  assert.match(seo.title, /^Harbour walk in \$& Sydney/)
  assert.deepEqual(seo.advice.map(({ about }: { about: string }) => about), ['title', 'description', 'picture'])
  assert.ok(!html.slice(html.indexOf('<body')).includes('Harbour walk'), 'it isn’t part of the page itself')
  assert.equal((await it.call('publish_page', { page: post.id, revision: now.revision })).body.state, 'live', 'advice doesn’t stop anyone')
  assert.match((await it.visit(post.path)).html, /<title>Harbour walk in \$&amp; Sydney/)
  assert.match((await it.visit('/sitemap.xml')).html, new RegExp(`<loc>${it.site.url}${post.path}</loc><lastmod>\\d{4}-`))
  assert.ok(!(await it.visit('/sitemap.xml')).html.includes(`<loc>${it.site.url}/</loc>`), 'nor a page that isn’t published')

  now = (await it.call('get_page', { page: post.id })).body
  assert.equal((await it.call('save_draft', { page: post.id, revision: now.revision, changes: { seo_hidden: 'yes' } })).status, 422)
  now = (await it.call('save_draft', { page: post.id, revision: now.revision, changes: { seo_hidden: true } })).body
  await it.call('publish_page', { page: post.id, revision: now.revision })
  const hidden = await it.visit(post.path)
  assert.deepEqual([hidden.status, hidden.html.includes('<meta name="robots" content="noindex"/>'), hidden.html.includes('rel="canonical"')], [200, true, false])
  assert.ok(!(await it.visit('/sitemap.xml')).html.includes(post.path))
  assert.match((await it.visit('/robots.txt')).html, new RegExp(`Disallow: /_wiblet/\\nDisallow: /_plugins/\\n\\nSitemap: ${it.site.url}/sitemap.xml`))
  assert.ok(!(await it.visit('/nowhere')).html.includes('canonical'))
})

test('the code can say what search engines get, and a layout’s own tags stay', () => {
  const photo = { src: '/harbour.jpg', alt: 'The harbour' }
  const site = defineSite({
    name: 'Site', picture: '/share.png',
    layout: ({ title, path, children }: LayoutProps) => createElement('html', null, createElement('head', null, createElement('title', null, title), path === '/' && createElement('meta', { name: 'description', content: 'From the layout' })), createElement('body', null, children)),
    pages: {
      home: definePage({ title: 'Home', path: '/', fields: { heading: field.text({ label: 'Heading' }), photo: field.media({ label: 'Photo' }) }, start: { heading: 'Hi', photo }, component: ({ content }) => createElement('h1', null, Object.keys(content).join()) }),
      terms: definePage({ title: 'Terms', path: '/terms', seo: { title: 'The terms', hidden: true }, component: () => createElement('p', null, 'Terms') }),
    },
    collections: { people: defineCollection({ title: 'People', item: 'person', path: '/people', fields: { name: field.text({ label: 'Name' }) }, titledBy: 'name', seo: (content) => ({ description: `About ${content.name}` }), component: () => null }) },
  })
  const see = (id: string, content = {}) => { const html = draw(site, placeById(site, id)!, content, {}, undefined, { origin: 'https://example.com' }); return { html, ...readHead(html) } }
  const home = see('home')
  assert.deepEqual([home.title, home.description, home.picture], ['Home', 'From the layout', 'https://example.com/harbour.jpg'])
  assert.ok(home.html.includes('<h1>heading,photo</h1>'), 'the page doesn’t get Wiblet’s own fields')
  assert.equal(home.html.match(/name="description"/g)!.length, 1)
  const terms = see('terms')
  assert.deepEqual([terms.title, terms.hidden, terms.picture], ['The terms', true, 'https://example.com/share.png'])
  assert.deepEqual(seoAdvice(terms).map(({ about }) => about), ['hidden'])
  assert.equal(see('people/ana', { name: 'Ana' }).description, 'About Ana')
  assert.equal(see('people/ana', { name: 'Ana', seo_description: 'Written' }).description, 'Written')
  assert.ok(!sitemap(site, {}, 'https://example.com').includes('/terms'))
  assert.equal(shorten(`${'word '.repeat(40)}`).length < 156, true)
  assert.throws(() => defineSite({ ...site, pages: { one: definePage({ title: 'One', path: '/', fields: { seo_words: field.text({ label: 'Words' }) }, start: { seo_words: '' }, component: () => null }) } }), /needs another name/)
})

test('the live website is read like a search engine would, and only real problems come up', () => {
  const item = (id: string, path: string, title: string, draft = {}): SeoItem => ({ id, path, title, state: 'live', draft, onlySeo: false })
  const items = [item('home', '/', 'Home', { more: { label: 'More', href: '/lost' } }), item('about', '/about', 'About the harbour'), item('news', '/news', 'News'), item('old', '/old-news', 'Old news'), item('down', '/down', 'Down')]
  const page = (title: string, main: string, more = '') => `<html><head><title>${title}</title><meta name="description" content="Words for ${title}"/>${more}</head><body><nav><a href="/about">About</a></nav><main>${main}</main></body></html>`
  const origins = ['http://site']
  const readings = [
    readPage('home', 200, page('Home', '<h1>Hi</h1><p>About the Harbour, and more.</p><a href="/lost">More</a><a class="x" href="http://site/news/?a=1&amp;b=2#c">News</a><a href="https://elsewhere.example/gone">Out</a><a href="mailto:a@b.c">Mail</a><img src="/a.png"/><img src="/b.png" alt=""/>'), '/', origins),
    readPage('about', 200, page('Same', '<h1>About</h1><a href="/moved">Moved</a>'), '/about', origins),
    readPage('news', 200, page('same', '<p>No heading</p>'), '/news', origins),
    readPage('old', 200, page('Same', '<h1>Old</h1>', '<meta name="robots" content="noindex"/>'), '/old-news', origins),
    readPage('down', 500, '', '/down', origins),
  ]
  assert.deepEqual(readings[0]!.links, ['/about', '/lost', '/news'])
  const problems = findProblems(items, readings, [{ from: '/moved', to: '/about' }], new Set(['/lost']))
  assert.deepEqual(problems.map(({ kind, page, field }) => [kind, page, field].filter(Boolean).join(' ')), [
    'failing down', 'broken_link home more', 'same_title about', 'same_title news', 'same_description about', 'same_description news', 'redirected_link about', 'undescribed_picture home', 'no_heading news',
  ], 'a page that’s kept out of search engines isn’t held to the rest')
  assert.deepEqual(linkIdeas(items, readings).map(({ page, words, toPath }) => [page, words, toPath]), [['home', 'About the Harbour', '/about']], 'the menu isn’t a link from the page itself')
  const long = Array.from({ length: 80 }, (_, at) => `word${at}`).join(' ')
  const twins = [readPage('home', 200, page('A', `<h1>A</h1>${long}`), '/', origins), readPage('about', 200, page('B', `<h1>B</h1>${long} more`), '/about', origins), readPage('news', 200, page('C', `<h1>C</h1>${long.replaceAll('word', 'other')}`), '/news', origins)]
  assert.deepEqual(findProblems(items, twins, [], new Set()).filter(({ kind }) => kind === 'almost_the_same').map(({ page, message }) => [page, message]), [['about', 'It says almost the same as Home. Search engines usually show only one of them.']])
})

test('a check follows what’s published, says what’s new, and remembers what nobody minds', async (t) => {
  const it = await install(t)
  const write = async (page: string, changes: object) => { const { revision } = (await it.call('get_page', { page })).body; const saved = (await it.call('save_draft', { page, revision, changes })).body; assert.equal((await it.call('publish_page', { page, revision: saved.revision })).status, 200) }
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Opening night' })).body
  await write(post.id, { summary: 'What happened on the first night of the whole run.', body: 'B' })
  await write('home', { start: { label: 'Read', href: '/blog/opening' }, note: 'It began with Opening night.' })
  const report = (await it.call('check_site')).body
  const broken = report.problems.find((one: { kind: string }) => one.kind === 'broken_link')
  assert.deepEqual([broken.page, broken.link, broken.field, broken.isNew], ['home', '/blog/opening', 'start', false])
  assert.deepEqual(report.ideas.map(({ page, to }: Record<string, string>) => [page, to]), [['home', post.id]])
  assert.deepEqual((await it.call('list_redirects')).body.missing, [], 'looking for what’s broken isn’t a visitor')
  await it.call('ignore_problem', { key: broken.key, ignored: true })

  // A second post with the same description is new.
  const other = (await it.call('create_entry', { collection: 'posts', title: 'Closing night' })).body
  await write(other.id, { summary: 'What happened on the first night of the whole run.', body: 'B' })
  const next = (await it.call('check_site')).body
  assert.deepEqual(next.problems.filter((one: { isNew: boolean }) => one.isNew).map(({ kind, page }: Record<string, string>) => `${kind} ${page}`).sort(), [`same_description ${other.id}`, `same_description ${post.id}`])
  assert.equal(next.problems.find((one: { key: string }) => one.key === broken.key).ignored, true)

  // Several at once, in the drafts.
  const saved = (await it.call('save_seo', { pages: [{ page: other.id, description: 'How the last night of the run went, from the stalls.' }, { page: 'home', title: 'Start here' }] })).body
  assert.deepEqual(saved.pages.filter((one: { state: string }) => one.state === 'changed').map(({ id, onlySeo, written }: any) => [id, onlySeo, written.title]), [['home', true, 'Start here'], [other.id, true, '']])
  assert.ok(!(await it.visit()).html.includes('Start here'))
  // A page whose words are in the code too.
  const guide = (await it.call('save_seo', { pages: [{ page: 'signing-in', title: 'How to sign in' }] })).body.pages.find((one: { id: string }) => one.id === 'signing-in')
  assert.deepEqual([guide.state, guide.onlySeo, guide.written.title], ['changed', true, 'How to sign in'])
})

test('a post says that it’s an article, where it is and when it changed, and the code can say what else something is', async (t) => {
  const data = (html: string) => JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)?.[1] ?? '{"@graph":[]}')['@graph'] as Record<string, any>[]
  const it = await install(t)
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Fun </script><b>' })).body
  const saved = (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'What happened.', body: 'B' } })).body
  await it.call('publish_page', { page: post.id, revision: saved.revision })
  await it.call('publish_page', { page: 'home', revision: 0 })
  const page = (await it.visit(post.path)).html
  assert.equal(page.match(/<\/script>/g)!.length, 1)
  const [article, crumbs] = data(page)
  assert.deepEqual([article!['@type'], article!.headline, article!.description, article!.publisher.name, article!.datePublished], ['Article', 'Fun </script><b>', 'What happened.', 'Wiblet docs', article!.dateModified])
  assert.deepEqual(crumbs!.itemListElement.map(({ name, item }: Record<string, string>) => [name, item!.replace(it.site.url, '')]), [['Home', '/'], ['Blog', '/blog'], ['Fun </script><b>', post.path]])
  assert.deepEqual(data((await it.visit()).html).map((one) => one['@type']), ['WebSite', 'Organization'])
  assert.deepEqual(data((await it.visit('/nowhere')).html), [])

  const layout = ({ children }: LayoutProps) => createElement('html', null, createElement('head'), createElement('body', null, children))
  const site = defineSite({
    name: 'Venue', layout, structured: { '@type': 'LocalBusiness', telephone: '123' }, pages: { home: definePage({ title: 'Home', path: '/', component: () => null }) },
    collections: {
      shows: defineCollection({ title: 'Shows', item: 'show', path: '/shows', fields: { name: field.text({ label: 'Name' }) }, titledBy: 'name', seo: (content) => ({ structured: { '@type': 'Event', name: content.name } }), component: () => null }),
      people: defineCollection({ title: 'People', item: 'person', path: '/people', fields: { name: field.text({ label: 'Name' }) }, titledBy: 'name', component: () => null }),
    },
  })
  const kinds = (id: string) => data(draw(site, placeById(site, id)!, { name: 'N' }, { [id]: { version: '1', publishedAt: '2026-01-01', by: '', content: {} } }, undefined, { origin: 'https://x.example' })).map((one) => one['@type'])
  assert.deepEqual([kinds('home'), kinds('shows/n'), kinds('people/n')], [['WebSite', 'LocalBusiness'], ['Event', 'BreadcrumbList'], ['BreadcrumbList']], 'nothing is guessed about a person')
})

test('search engines are told about each change once an owner says so', async (t) => {
  // A stand-in, so nothing here reaches a real search engine.
  const told: any[] = []
  let status = 200
  const engine = createServer(async (request, response) => { let body = ''; for await (const one of request) body += one; told.push(JSON.parse(body)); response.writeHead(status).end() })
  await new Promise<void>((done) => engine.listen(0, '127.0.0.1', done))
  t.after(() => engine.close())
  const it = await install(t)
  assert.equal((await it.call('seo_report')).body.telling, undefined, 'a website on this computer is no use to them')
  assert.equal((await it.call('tell_search_engines', { on: true })).status, 422)
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url, undefined, undefined, undefined, { websiteAddress: 'https://www.example.com', indexNow: `http://127.0.0.1:${(engine.address() as AddressInfo).port}/` })
  assert.equal((await it.call('seo_report')).body.telling.on, false)
  await it.call('publish_page', { page: 'home', revision: 0 })
  await new Promise((done) => setTimeout(done, 4300))
  assert.equal(told.length, 0, 'it’s off until someone turns it on')
  await it.call('tell_search_engines', { on: true })
  status = 403
  const post = (await it.call('create_entry', { collection: 'posts', title: 'One' })).body
  const saved = (await it.call('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'S', body: 'B' } })).body
  await it.call('publish_page', { page: post.id, revision: saved.revision })
  await it.call('move_entry', { entry: post.id, slug: 'two' })
  await new Promise((done) => setTimeout(done, 4500))
  assert.deepEqual([told.length, told[0].host, told[0].urlList], [1, 'www.example.com', ['https://www.example.com/blog/one', 'https://www.example.com/blog/two']])
  assert.equal((await it.visit(new URL(told[0].keyLocation).pathname)).html, told[0].key)
  assert.match((await it.call('seo_report')).body.telling.last.trouble, /couldn’t read the file .* https:\/\/www\.example\.com\/[0-9a-f]{32}\.txt$/)
})

test('content that breaks a page’s SEO never goes live, and one odd link doesn’t stop the check', async (t) => {
  const fields = { when: field.text({ label: 'When' }) }
  const site = defineSite({ name: 'X', layout: ({ children }) => createElement('html', null, createElement('head'), createElement('body', null, children)), pages: {
    home: definePage({ title: 'Home', path: '/', fields, start: { when: 'Now' }, component: ({ content }) => createElement('p', null, content.when) }),
    event: definePage({ title: 'Event', path: '/event', fields, start: { when: 'Now' }, component: ({ content }) => createElement('p', null, content.when), seo: ({ when }) => ({ description: new Date(when).toISOString() }) }),
  } })
  const data = mkdtempSync(join(tmpdir(), 'wiblet-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const website = createWebsite({ load: async () => site, key: 'key', data })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  const publish = async (id: string, when: string) => (await fetch(`${url}/_wiblet/publish`, { method: 'POST', headers: { authorization: 'Bearer key' }, body: JSON.stringify({ bridge: 1, page: id, version: '1', publishedAt: new Date().toISOString(), by: 'Jo', content: { when, seo_title: '', seo_description: '', seo_picture: { id: '', alt: '' }, seo_hidden: false } }) })).json() as Promise<{ message?: string; version?: string; problems?: unknown }>
  assert.deepEqual(await publish('home', 'Now'), { version: '1' })
  assert.match((await publish('event', 'next Friday')).message!, /failed with this content: Invalid time/)
  assert.match(await (await fetch(`${url}/sitemap.xml`)).text(), /<loc>http:\/\/localhost[^<]*|<loc>http:\/\/127/)
  assert.deepEqual(readPage('home', 200, '<body><a href="/50%-off">Sale</a><a href="/caf%C3%A9">Café</a></body>', '/', ['https://x.example']).links, ['/50%-off', '/café'])
})
