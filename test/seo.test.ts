// What search engines and share previews get.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { defineCollection, definePage, defineSite, field, type LayoutProps } from 'wiblet'
import { draw, placeById } from '../packages/wiblet/src/render.ts'
import { shorten } from 'wiblet/content'
import { readHead, seoAdvice, sitemap } from 'wiblet/seo'
import { findProblems, linkIdeas, readPage, type SeoItem } from '../apps/admin/src/seo.ts'
import { install } from './install.ts'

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
  assert.match((await it.visit('/robots.txt')).html, new RegExp(`Disallow: /_wiblet/\\n\\nSitemap: ${it.site.url}/sitemap.xml`))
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
  const see = (id: string, content = {}) => { const html = draw(site, placeById(site, id)!, content, {}, undefined, 'https://example.com'); return { html, ...readHead(html) } }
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
  assert.equal((await it.call('save_seo', { pages: [{ page: 'signing-in', title: 'X' }] })).status, 422, 'a page that’s in code says where')
})
