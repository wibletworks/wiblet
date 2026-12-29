// What search engines and share previews get.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { defineCollection, definePage, defineSite, field, type LayoutProps } from 'wiblet'
import { draw, placeById } from '../packages/wiblet/src/render.ts'
import { readHead, seoAdvice, shorten, sitemap } from 'wiblet/seo'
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
