// Rich text: Markdown in, blocks out, drawn by the website's own components, and changed by several people at once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { createElement as h, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { field, RichText, type Content } from 'wiblet'
import { forPage, mediaIn, publishProblems, tidy } from 'wiblet/content'
import { drawWithFields } from 'wiblet/marks'
import { cleanBlocks, linkWords, readRich, richOf, richTrouble, wordsOf, writeRich, type Block, type Words } from 'wiblet/rich'
import { seoOf } from 'wiblet/seo'
import * as Y from 'yjs'
import { markdownIn, rewriteRich } from '../apps/admin/src/rich.ts'
import { begin, contentOf, read } from '../apps/admin/src/shared.ts'
import { install, keys, openRemembering } from './install.ts'
import { openTab, until } from './tab.ts'

const PICTURE = 'boats-0123456789ab-800x600.jpg'
const WHOLE = `## Heading

Some **bold**, *italic* and \`code\` with a [link](/blog).
On a new line.

- One
- Two
  1. Inside

> Said by someone

![Boats](/media/${PICTURE} "At sunrise")

\`\`\`ts
const a = '<b>'

a * a
\`\`\`

---

| What | Cost |
| :--- | ---: |
| **Hall** hire | $90 a\\|b |
| [Chairs](/chairs) | |

The end.`

/** The same letters each time, in no order anyone would write them. */
function madeUp(seed: number) {
  const one = (most: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % most }
  const BITS = ['a', 'b ', ' c', '*', '**', '_', '`', '``', '#', '# ', '- ', '+ ', '1. ', '> ', '[', ']', '(x)', '![', '<b>', '&amp;', '\\', '\n', '\n\n', '---', '```', 'http://x.y', '|', 'é', '😀', '“', '.', ':', '=', '\t', 'word', 'two words', '[x]: /y', 'snake_case']
  const text = (most = 5) => Array.from({ length: 1 + one(most) }, () => BITS[one(BITS.length)]).join('')
  const words = (): Words[] => Array.from({ length: 1 + one(4) }, () => ({ text: text(3), ...(!one(3) && { bold: true as const }), ...(!one(3) && { italic: true as const }), ...(!one(5) && { code: true as const }), ...(!one(5) && { href: ['/a', 'https://x.y/(z)', '#p', '/q?x=1&y=*2*'][one(4)]! }) }))
  const line = () => text(2).replaceAll('\n', ' ').trim()
  const table = (): Block => { const wide = 1 + one(3); const row = () => Array.from({ length: wide }, () => (one(4) ? words() : [])); return { kind: 'table', align: Array.from({ length: wide }, () => ([null, 'left', 'center', 'right'] as const)[one(4)]!), head: row(), rows: Array.from({ length: one(3) }, row) } }
  const block = (deep: number): Block => {
    const kind = one(deep > 2 ? 5 : 9)
    return kind < 2 ? { kind: 'paragraph', words: words() } : kind === 2 ? { kind: 'heading', level: (2 + one(3)) as 2, id: '', words: words() } : kind === 3 ? { kind: 'code', language: ['', 'ts'][one(2)]!, text: text(6) }
      : kind === 4 ? (one(2) ? { kind: 'line' } : { kind: 'picture', picture: { id: PICTURE, alt: line() }, caption: line() }) : kind === 5 ? { kind: 'quote', blocks: blocks(deep + 1) } : kind === 8 ? table() : { kind: 'list', ordered: !!one(2), start: 1, items: Array.from({ length: 1 + one(3) }, () => blocks(deep + 1)) }
  }
  const blocks = (deep = 0): Block[] => Array.from({ length: 1 + one(3) }, () => block(deep))
  return { text, blocks }
}

test('Markdown and blocks turn into each other, whatever someone writes', () => {
  for (const one of ['**`one` and *two* go together.** Not this.', '**a** **b**']) assert.equal(writeRich(readRich(one)), one)
  assert.equal(writeRich(readRich(WHOLE)), WHOLE)
  const { text, blocks } = madeUp(1)
  for (let count = 0; count < 1500; count++) {
    const given = cleanBlocks(blocks())
    assert.deepEqual(readRich(writeRich(given)), given)
    const once = richOf(text(12)).tidy
    assert.equal(richOf(once).tidy, once)
  }
})

test('longer text that a field already has becomes rich text with every word still there', () => {
  const fields = { body: field.richText({ label: 'Body' }) }
  const old = 'Hi <b>there</b> & you\nSecond line\n\n    Four spaces\n\nTitle\n---\n\n2 * 3 * 4 = 24, snake_case_name\n\n[1]: a note\n\n![chart](https://elsewhere.example/chart.png)'
  const { body } = tidy(fields, { body: old }) as { body: string }
  assert.equal(wordsOf(richOf(body).blocks), 'Hi <b>there</b> & you\nSecond line\n\nFour spaces\n\nTitle\n\n2 * 3 * 4 = 24, snake_case_name\n\n[1]: a note\n\n![chart](https://elsewhere.example/chart.png)')
  assert.deepEqual(tidy(fields, { body }), { body }, 'and it stays the same from then on')
  assert.deepEqual(readRich('# Big\n\n## Small').map((one) => one.kind === 'heading' && [one.level, one.id]), [[2, 'big'], [3, 'small']], 'the page has its own title')
  assert.deepEqual(readRich('## What’s live\n\n## What\'s live').map((one) => one.kind === 'heading' && one.id), ['whats-live', 'whats-live-2'])
})

const fields = { body: field.richText({ label: 'Body' }) }
const show = (component: ComponentType<{ content: any }>, body: string) => drawWithFields(fields, (change) => renderToStaticMarkup(h(component, { content: change(forPage(fields, { body })) })))
// React asks for a picture early, in the page's head if there is one.
const plain = (html: string) => html.replace(/^<link rel="preload"[^>]*>/, '').replaceAll(/ data-wiblet-(rich|field)="[^"]*"/g, '')

test('the website’s code decides how each part looks', () => {
  assert.equal(plain(show(({ content }) => h(RichText, { content: content.body, className: 'prose' }), WHOLE)), `<div class="prose"><h2 id="heading">Heading</h2><p>Some <strong>bold</strong>, <em>italic</em> and <code>code</code> with a <a href="/blog">link</a>.<br/>On a new line.</p><ul><li>One</li><li>Two<ol><li>Inside</li></ol></li></ul><blockquote><p>Said by someone</p></blockquote><figure><img src="/media/${PICTURE}" srcSet="/media/boats-0123456789ab-800x600.480.jpg 480w, /media/${PICTURE} 800w" alt="Boats" width="800" height="600"/><figcaption>At sunrise</figcaption></figure><pre><code class="language-ts">const a = &#x27;&lt;b&gt;&#x27;\n\na * a</code></pre><hr/><table><thead><tr><th style="text-align:left">What</th><th style="text-align:right">Cost</th></tr></thead><tbody><tr><td style="text-align:left"><strong>Hall</strong> hire</td><td style="text-align:right">$90 a|b</td></tr><tr><td style="text-align:left"><a href="/chairs">Chairs</a></td><td style="text-align:right"></td></tr></tbody></table><p>The end.</p></div>`)
  const components = { h2: ({ id, children }: any) => h('h2', { id, className: 'big' }, h('i', null, '§'), children), pre: ({ children }: any) => h('pre', { dangerouslySetInnerHTML: { __html: children.replace(/<b>/, '[b]') } }), a: () => { throw new Error('needs a real address') } }
  const Page = ({ content }: any) => h('main', null, h('nav', null, content.body.blocks.filter((one: Block) => one.kind === 'heading').map((one: any) => h('a', { key: one.id, href: `#${one.id}` }, one.words[0].text))), h(RichText, { content: content.body, components: { ...components, a: undefined as never } }))
  const html = show(Page, '## One\n\nWords')
  assert.match(plain(html), /<nav><a href="#one">One<\/a><\/nav><div><h2 id="one" class="big"><i>§<\/i>One<\/h2><p>Words<\/p><\/div>/)
  const scrolls = ({ children }: any) => h('div', { className: 'wide' }, h('table', null, children))
  assert.match(show(({ content }) => h(RichText, { content: content.body, components: { table: scrolls } }), '| a |\n| - |\n| b |'), /<div class="wide"><table><thead><tr><th>a<\/th><\/tr><\/thead><tbody><tr><td>b<\/td><\/tr><\/tbody><\/table><\/div>/)
  const samples = (given: string) => JSON.parse(/data-wiblet-rich="([^"]*)"/.exec(given)![1]!.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
  assert.match(html, /<div data-wiblet-rich="[^"]+" data-wiblet-field="body">/)
  assert.equal(samples(html).h2, '<h2 id="" class="big"><i>§</i>\u2061</h2>', 'the editor draws what’s typed with the same components')
  assert.equal(samples(show(({ content }) => h(RichText, { content: content.body, components: { a: components.a } }), 'Words')).a, undefined)
  assert.match(show(({ content }) => h(RichText, { content: { ...content.body, blocks: content.body.blocks.slice(0, 1) } }), 'One\n\nTwo'), /<div data-wiblet-rich="" data-wiblet-field="body"><p>One<\/p><\/div>/, 'part of it isn’t somewhere to type')
  assert.equal(plain(show(({ content }) => h(RichText, { content: content.body }), '[Press](javascript:alert)')), '<div><p>Press</p></div>')
})

test('pictures, search and publishing understand it', () => {
  assert.deepEqual(mediaIn({ body: WHOLE, more: [{ text: 'x /media/not-one.jpg' }] }), [PICTURE])
  const seo = seoOf({ fields }, { body: WHOLE })
  assert.deepEqual([seo.description, seo.picture?.src], ['Some bold, italic and code with a link. On a new line. Inside Said by someone The end.'.replace('Inside', 'One Two Inside'), `/media/${PICTURE}`])
  const check = (body: string, media = true) => publishProblems(fields, { body }, { entry: () => true, media: () => media }).map(({ message }) => message)
  assert.deepEqual([check(WHOLE), check(''), check('[x](elsewhere)')], [[], ['Fill this in.'], ['A link goes to “elsewhere”. Start the address with https://, or with / for a page on this website.']])
  assert.match(check(WHOLE, false)[0]!, /isn’t in the media library/)
  assert.match(check(`![](/media/${PICTURE})`)[0]!, /Say what each picture shows/)
  assert.deepEqual([linkWords('## Hall hire\n\nAsk about *hall hire* or hall hire.', 'Hall hire', '/hire'), linkWords('[Hall hire](/x)', 'hall hire', '/hire')], ['## Hall hire\n\nAsk about [*hall hire*](/hire) or hall hire.', undefined])
  assert.deepEqual([richTrouble(WHOLE), richTrouble('a <b>c</b>').length, richTrouble('| a | b |\n|---|---|\n| 1 | 2 |').length, richTrouble('![x](https://x.y/z.png)').length], [[], 2, 0, 1])
})

test('a rewrite changes only what’s different, and what others type at the same time stays', () => {
  const { blocks } = madeUp(2)
  for (let count = 0; count < 300; count++) {
    const [first, second, third] = [writeRich(blocks()), writeRich(blocks()), writeRich(blocks())]
    const [one, two] = [new Y.Doc(), new Y.Doc()]
    const [a, b] = [one.getXmlFragment('x'), two.getXmlFragment('x')]
    rewriteRich(a, first)
    assert.equal(markdownIn(a), first)
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one))
    rewriteRich(a, second)
    rewriteRich(b, third)
    assert.deepEqual([markdownIn(a), markdownIn(b)], [second, third])
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two))
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one))
    assert.equal(markdownIn(a), markdownIn(b))
  }
  const doc = new Y.Doc()
  const text = doc.getXmlFragment('x')
  rewriteRich(text, 'First\n\nThe second one\n\nLast')
  const kept = text.toArray()
  rewriteRich(text, 'New\n\nFirst\n\nThe **second** one here\n\nLast')
  assert.deepEqual([text.get(1), text.get(2), text.get(3)], kept)
})

const agent = (url: string, name: string, args: object) => fetch(`${url}/mcp`, {
  method: 'POST', headers: { authorization: `Bearer ${keys.agent}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
}).then(async (response) => { const { result } = await response.json() as any; return { failed: !!result.isError, body: JSON.parse(result.content[0].text) } })

test('an agent and a person write one post at the same time, and it goes live', async (t) => {
  const it = await install(t)
  const use = (name: string, args: object) => agent(it.admin.url, name, args)
  const post = (await use('create_entry', { collection: 'posts', title: 'Hall hire' })).body
  const wrong = await it.call('save_draft', { page: post.id, revision: post.revision, changes: { body: '<table></table>' } })
  assert.deepEqual([wrong.status, wrong.body.problems[0].field, /Use Markdown/.test(wrong.body.problems[0].message)], [422, 'body', true])
  const first = (await use('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'S', body: '# Big\n\nOne\n\n* Two' } })).body
  assert.equal(first.draft.body, '## Big\n\nOne\n\n- Two')

  // Someone types in the first paragraph while the agent, who hasn't seen that, changes the list.
  const tab = await openTab(t, it, post.id)
  const shared = tab.draft.view.rich.get('body')!
  const typed = ((shared.get(1) as Y.XmlElement).get(0) as Y.XmlText)
  tab.draft.doc.transact(() => typed.insert(3, ' by hand', { strong: {} }), 'mine')
  await until('it’s saved', async () => /by hand/.test((await use('get_page', { page: post.id })).body.draft.body))
  await use('save_draft', { page: post.id, revision: first.revision, changes: { body: '## Big\n\nOne\n\n- Two\n- Three from an agent' } })
  await until('both', () => tab.says().body === '## Big\n\nOne **by hand**\n\n- Two\n- Three from an agent')
  assert.deepEqual(tab.draft.others.map(({ name, cursor }) => [name, cursor?.path, cursor?.index]), [['Agent', 'body', 'BigOne by handTwoThree from an agent'.length]])

  const now = (await use('get_page', { page: post.id })).body
  assert.equal((await use('publish_page', { page: post.id, revision: now.revision })).body.state, 'live')
  const { html } = await it.visit('/blog/hall-hire')
  assert.match(html, /<div class="prose"><h2 id="big">Big<\/h2><p>One <strong>by hand<\/strong><\/p><ul><li>Two<\/li><li>Three from an agent<\/li><\/ul><\/div>/)
  assert.doesNotMatch(html, /data-wiblet/)
  assert.match(html, /<meta name="description" content="S"/)
})

test('a paragraph that someone has only just started isn’t taken away by an agent', async (t) => {
  const it = await install(t)
  const { id, revision } = (await it.call('create_entry', { collection: 'posts', title: 'Started' })).body
  await it.call('save_draft', { page: id, revision, changes: { summary: 'S', body: 'First\n\nLast' } })
  const tab = await openTab(t, it, id)
  const shared = tab.draft.view.rich.get('body')!
  const started = new Y.XmlElement('paragraph')
  tab.draft.doc.transact(() => shared.insert(1, [started]), 'mine')
  const seen = (await it.call('get_page', { page: id })).body
  assert.equal(seen.draft.body, 'First\n\nLast', 'nothing is in it yet')
  tab.draft.doc.transact(() => started.insert(0, [new Y.XmlText('Typed since')]), 'mine')
  await until('it’s saved', async () => /Typed since/.test((await it.call('get_page', { page: id })).body.draft.body))
  await it.call('save_draft', { page: id, revision: seen.revision, changes: { body: 'First\n\nLast, by an agent' } })
  await until('both', () => tab.says().body === 'First\n\nTyped since\n\nLast, by an agent')
})

test('an agent hears about what rich text can’t hold, but only what it adds', async (t) => {
  assert.deepEqual(richTrouble('## A\n\nOne\n\n- [x](/y)'), [])
  for (const words of ['<!-- note -->', '[a][1]\n\n[1]: /x', 'Title\n=====', `| a |\n| - |\n| ![x](/media/${PICTURE}) |`]) assert.equal(richTrouble(words).length, 1, words)
  const it = await install(t)
  const { id } = (await it.call('create_entry', { collection: 'posts', title: 'Old words' })).body
  const old = 'Some <b>old</b> words'
  const tab = await openTab(t, it, id)
  tab.draft.doc.transact(() => rewriteRich(tab.draft.view.rich.get('body')!, old), 'mine')
  await until('it’s saved', async () => (await it.call('get_page', { page: id })).body.draft.body.includes('old'))
  const now = (await it.call('get_page', { page: id })).body
  assert.equal((await it.call('save_draft', { page: id, revision: now.revision, changes: { body: `${now.draft.body}\n\nMore` } })).status, 200, 'the HTML was there already')
})

test('nothing harmful gets out of it, whoever wrote it', async (t) => {
  const bad = '[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](data:text/html,<script>alert(1)</script>) [d](vbscript:x) <javascript:alert(1)> [e](//evil.example "x\" onclick=\"alert(1)") <img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n```"><script>alert(1)</script>\nx\n```\n\n![" onerror="alert(1)](/media/' + PICTURE + ' "<b>")'
  const safe = (html: string) => { const { document } = new JSDOM(html).window; for (const one of document.querySelectorAll('*')) { assert.ok(!['SCRIPT', 'IFRAME'].includes(one.tagName) || one.getAttribute('type') === 'application/ld+json', one.outerHTML); for (const { name, value } of one.attributes) assert.ok(!/^on/.test(name) && !/^\s*(javascript|data|vbscript):/i.test(value), `${name}=${value}`) } return document }
  const body = forPage({ body: field.richText({ label: 'Body' }) }, { body: bad }).body
  safe(renderToStaticMarkup(h(RichText, { content: body as never })))

  // An agent is told, and a screen that sends what it likes to the shared draft gets no further.
  const it = await install(t)
  const { id, revision } = (await it.call('create_entry', { collection: 'posts', title: 'Bad' })).body
  assert.equal((await it.call('save_draft', { page: id, revision, changes: { body: bad } })).status, 422)
  const tab = await openTab(t, it, id)
  const shared = tab.draft.view.rich.get('body')!
  tab.draft.doc.transact(() => {
    const paragraph = new Y.XmlElement('paragraph'), words = new Y.XmlText(), script = new Y.XmlElement('script'), picture = new Y.XmlElement('picture'), code = new Y.XmlElement('code_block')
    words.insert(0, 'Press', { link: { href: 'javascript:alert(1)' }, onclick: { onclick: 'alert(1)' } })
    script.insert(0, [new Y.XmlText('alert(1)')])
    picture.setAttribute('id', '"><script>alert(1)</script>')
    picture.setAttribute('onerror', 'alert(1)')
    code.setAttribute('language', '"><script>')
    code.insert(0, [new Y.XmlText('</code><script>alert(1)</script>')])
    paragraph.insert(0, [words])
    shared.insert(0, [paragraph, script, picture, code])
  }, 'mine')
  await until('it’s saved', async () => /Press/.test((await it.call('get_page', { page: id })).body.draft.body))
  const { html } = (await it.call('preview_page', { page: id })).body
  assert.equal(safe(html).querySelector('.prose a'), null)
  const now = (await it.call('get_page', { page: id })).body
  const { status, body: { problems } } = await it.call('publish_page', { page: id, revision: now.revision })
  assert.deepEqual([status, problems.some((one: any) => one.field === 'body')], [422, true])
})

test('text that’s made to be slow or too deep is still only words', () => {
  const start = performance.now()
  for (const words of [`**a${' '.repeat(50_000)}b**`, `a${' '.repeat(50_000)}b`, '> '.repeat(5_000) + 'deep', Array.from({ length: 100 }, (_, at) => `${'  '.repeat(at)}- item ${at}`).join('\n'), 'a\n'.repeat(5_000), `${'|'.repeat(20_000)}\n${'|-'.repeat(20_000)}x`]) {
    const { blocks, tidy } = richOf(words)
    assert.ok(blocks.length && wordsOf(blocks).length)
    assert.equal(richOf(tidy).tidy, tidy)
    richTrouble(words)
    renderToStaticMarkup(h(RichText, { content: forPage({ body: field.richText({ label: 'Body' }) }, { body: words }).body as never }))
  }
  assert.ok(performance.now() - start < 8000, `${performance.now() - start} ms`)
})

test('an idea for a link can be done in one step', async (t) => {
  const it = await install(t)
  const publish = async (title: string, body: string) => {
    const { id, revision } = (await it.call('create_entry', { collection: 'posts', title })).body
    const saved = (await it.call('save_draft', { page: id, revision, changes: { summary: title, body } })).body
    assert.equal((await it.call('publish_page', { page: id, revision: saved.revision })).status, 200)
  }
  await publish('Hiring the hall', 'All about it.')
  await publish('News', 'Read about hiring the hall, and see [this](/nowhere).')
  const report = (await it.call('check_site')).body
  assert.deepEqual(report.ideas.map(({ page, field, words, toPath }: any) => [page, field, words, toPath]), [['posts/news', 'body', 'hiring the hall', '/blog/hiring-the-hall']])
  assert.deepEqual(report.problems.filter((one: any) => one.link === '/nowhere').map(({ page, field }: any) => [page, field]), [['posts/news', 'body']])
  const [idea] = report.ideas
  const linked = await agent(it.admin.url, 'link_words', { page: idea.page, field: idea.field, words: idea.words, to: idea.toPath })
  assert.equal(linked.body.draft.body, 'Read about [hiring the hall](/blog/hiring-the-hall), and see [this](/nowhere).')
  assert.deepEqual((await it.call('seo_report')).body.ideas, [])
  assert.match((await it.call('link_words', { page: idea.page, field: 'body', words: 'hiring the hall', to: '/x' })).body.message, /link already/)
})

test('a draft from before a field was added to the code can be typed in there', async (t) => {
  const { openTogether } = await import('../apps/admin/src/together.ts')
  const { read, contentOf } = await import('../apps/admin/src/shared.ts')
  const { store } = await openRemembering(t)
  const together = openTogether(store, () => {})
  t.after(() => together.stop())
  const old = { title: field.text({ label: 'Title' }), body: field.longText({ label: 'Body' }) }
  let says: Content = { title: 'T', body: 'One\n\n**Two**' }
  together.replace('p', old, () => says, says, 'You')
  const next = { ...old, body: field.richText({ label: 'Body' }), extra: field.richText({ label: 'Extra', optional: true }), note: field.text({ label: 'Note', optional: true }) }
  says = tidy(next, store.draft('p')!.content)
  together.remember('p', next, () => says)
  const doc = new Y.Doc()
  Y.applyUpdate(doc, store.document('p')!)
  const view = read(contentOf(doc), next)
  assert.deepEqual([view.content, view.missing, [...view.rich.keys()], [...view.texts.keys()]], [{ title: 'T', body: 'One\n\n**Two**', extra: '', note: '' }, [], ['body', 'extra'], ['title', 'note']])
})

test('a draft with rich text that’s opened again from the same content is the very same draft', () => {
  const both = { ...fields, points: field.list({ label: 'Points', item: 'point', fields }) }
  const content = { body: WHOLE, points: [{ body: 'One **bold**' }, { body: 'Two' }] }
  const [one, two] = [new Y.Doc(), new Y.Doc()]
  begin(one, both, content)
  begin(two, both, content)
  const says = read(contentOf(one), both).content
  Y.applyUpdate(one, Y.encodeStateAsUpdate(two))
  assert.deepEqual(read(contentOf(one), both).content, says, 'nothing is there twice')
  assert.match(says.body as string, /At sunrise/)
})
