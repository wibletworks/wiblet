// Sections: parts of a page that are built once in code, and that people and agents put together without it.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { createElement } from 'react'
import { definePage, defineSection, defineSite, describeSite, field, Sections, type Fields } from 'wiblet'
import { fit, publishProblems, richIn, shapeProblems, tidy } from 'wiblet/content'
import * as Y from 'yjs'
import { begin, contentOf, everythingIn, moveItem, read, recall, write } from '../apps/admin/src/shared.ts'
import { openTogether } from '../apps/admin/src/together.ts'
import { install } from './install.ts'

const photo = field.media({ label: 'Photo', optional: true })
const hero = defineSection({ title: 'Hero', fields: { heading: field.text({ label: 'Heading' }), photo }, start: { heading: 'Hello' }, component: ({ content }) => createElement('h1', null, content.heading) })
const quote = defineSection({ title: 'Quote', fields: { words: field.richText({ label: 'Words' }) }, component: () => null })
const fields: Fields = { parts: field.sections({ label: 'Parts', max: 3, of: { hero, quote } }) }
const NONE = { id: '', alt: '' }
const has = { entry: () => true, media: () => true }

test('each section has the fields of its own kind', () => {
  const parts = [{ section: 'quote', words: 'So **good**' }, { section: 'gone', words: 'x' }, { words: 'no kind' }, { heading: 'Hi', section: 'hero' }, { section: 'hero' }]
  assert.deepEqual(tidy(fields, { parts }).parts, [{ section: 'quote', words: 'So **good**' }, { section: 'hero', heading: 'Hi', photo: NONE }, { section: 'hero', heading: 'Hello', photo: NONE }], 'what the code doesn’t have isn’t shown, and what’s new starts as the code says')
  assert.deepEqual(shapeProblems(fields, { parts: [{ section: 'hero', heading: 'Hi', photo: NONE }] }), [])
  const wrong = (one: unknown) => shapeProblems(fields, { parts: [one] }).map(({ field, message }) => `${field}: ${message}`).join(' ')
  assert.match(wrong({ section: 'constructor' }), /^parts\.0: "section" has to be one of: hero, quote\.$/)
  assert.match(wrong({ section: 'quote', heading: 'Hi' }), /parts\.0\.heading: There is no field called "heading"\. The fields are: words\. parts\.0\.words: This is missing/)
  assert.match(wrong('hero'), /a list of sections/)
  assert.deepEqual(publishProblems(fields, tidy(fields, { parts: [{ section: 'hero', heading: '' }, { section: 'quote', words: '[a](javascript:b)' }] }), has).map(({ field }) => field), ['parts.0.heading', 'parts.1.words'])
  assert.match(publishProblems(fields, { parts: [] }, has)[0]!.message, /Add at least one section/)
  assert.deepEqual(richIn(fields, { parts: [{ section: 'hero' }, { section: 'quote', words: 'Hi' }] }), { 'parts.1.words': 'Hi' })
  assert.deepEqual(fit(fields.parts!, 'nonsense'), [])
})

test('people and agents change sections at the same time, and one never turns into another kind', () => {
  const doc = new Y.Doc()
  begin(doc, fields, { parts: [{ section: 'hero', heading: 'One', photo: NONE }, { section: 'quote', words: 'Two' }] })
  const now = () => read(contentOf(doc), fields)
  assert.deepEqual(now().content, { parts: [{ section: 'hero', heading: 'One', photo: NONE }, { section: 'quote', words: 'Two' }] })
  const typing = now().texts.get('parts.0.heading')!
  // An agent puts another first, while someone types in what was the first.
  write(contentOf(doc), fields, { parts: [{ section: 'quote', words: 'Zero' }, { section: 'hero', heading: 'One', photo: NONE }, { section: 'quote', words: 'Two' }] })
  typing.insert(3, ' more')
  assert.deepEqual((now().content.parts as any[]).map((one) => one.heading ?? one.words), ['Zero', 'One more', 'Two'])
  const list = now().lists.get('parts')!
  moveItem(list, 1, 0)
  assert.deepEqual((now().content.parts as any[]).map((one) => one.heading ?? one.words), ['One more', 'Zero', 'Two'])
  // The same place with another kind is a new one.
  write(contentOf(doc), fields, { parts: [{ section: 'quote', words: 'New' }] })
  assert.deepEqual(now().content, { parts: [{ section: 'quote', words: 'New' }] })
  // A field of a list can be called "section" too.
  const plain: Fields = { rows: field.list({ label: 'Rows', item: 'row', fields: { section: field.text({ label: 'Section' }), words: field.text({ label: 'Words' }) } }) }
  const other = new Y.Doc()
  begin(other, plain, { rows: [{ section: 'A', words: 'Hello' }] })
  const words = read(contentOf(other), plain).texts.get('rows.0.words')!
  write(contentOf(other), plain, { rows: [{ section: 'B', words: 'Hello' }] })
  words.insert(5, ' there')
  assert.deepEqual(read(contentOf(other), plain).content, { rows: [{ section: 'B', words: 'Hello there' }] })
  assert.deepEqual(read(contentOf(doc), { parts: field.sections({ label: 'Parts', of: { hero } }) }).content, { parts: [] })
  // And the arrows go by what people see.
  const hidden = new Y.Doc()
  begin(hidden, fields, { parts: [{ section: 'hero', heading: 'A', photo: NONE }, { section: 'quote', words: 'Gone' }, { section: 'hero', heading: 'B', photo: NONE }, { section: 'hero', heading: 'C', photo: NONE }] })
  const fewer = { parts: field.sections({ label: 'Parts', of: { hero } }) }
  const order = (from: number, to: number) => { moveItem(read(contentOf(hidden), fewer).lists.get('parts')!, from, to); return (read(contentOf(hidden), fewer).content.parts as any[]).map(({ heading }) => heading).join('') }
  assert.deepEqual([order(0, 1), order(1, 0), order(0, 2), order(2, 1), order(1, 2)], ['BAC', 'ABC', 'BCA', 'BAC', 'BCA'])
})

test('what the code has no place for stays in the draft until another version of the code has it', () => {
  const link = field.link({ label: 'Link' })
  const newer: Fields = {
    title: field.text({ label: 'Title' }), intro: field.richText({ label: 'Intro' }), size: field.choice({ label: 'Size', options: { s: 'Small', l: 'Large' } }), many: field.number({ label: 'Many' }), link, photo,
    rows: field.list({ label: 'Rows', item: 'row', fields: { name: field.text({ label: 'Name' }), link } }), parts: field.sections({ label: 'Parts', of: { hero, quote } }),
  }
  const older: Fields = { title: newer.title!, rows: field.list({ label: 'Rows', item: 'row', fields: { name: field.text({ label: 'Name' }) } }), parts: field.sections({ label: 'Parts', of: { hero } }) }
  const says = {
    title: 'One', intro: 'Some **bold** words\n\n- and a list', size: 'l', many: 4.5, link: { label: 'Go', href: '/go' }, photo: { id: 'boat-0123456789ab-10x10.png', alt: 'A boat' },
    rows: [{ name: 'A', link: { label: 'a', href: '/a' } }, { name: 'B', link: { label: 'b', href: '/b' } }],
    parts: [{ section: 'quote', words: 'First *words*' }, { section: 'hero', heading: 'A', photo: NONE }, { section: 'quote', words: 'Last' }],
  }
  for (const start of ['a draft', 'only what’s live', 'a draft that nobody opened'] as const) {
    let [draft, document]: [any, Uint8Array | undefined] = [start === 'only what’s live' ? undefined : { content: says, revision: 1 }, undefined]
    const store = { website: () => undefined, draft: () => draft, live: () => ({ content: says }), document: () => document, saveDraft: (_: string, one: any) => { draft = JSON.parse(JSON.stringify(one)) }, saveDocument: (_: string, state: Uint8Array) => { document = state } } as never
    const now = (fields: Fields) => tidy(fields, (draft ?? { content: says }).content, {})
    let together = openTogether(store, () => {})
    if (start === 'a draft') together.change('page', newer, () => now(newer), 1, { title: 'One' }, 'Jo')
    // An older version of the code, where someone goes on working. The admin starts again in between.
    together.change('page', older, () => now(older), draft?.revision ?? 0, { title: 'Two' }, 'Jo')
    together.stop()
    together = openTogether(store, () => {})
    together.change('page', older, () => now(older), draft.revision, { rows: [{ name: 'B' }, { name: 'A' }, { name: 'C' }], parts: [{ section: 'hero', heading: 'Z', photo: NONE }] }, 'Jo')
    assert.deepEqual(now(older), { title: 'Two', rows: [{ name: 'B' }, { name: 'A' }, { name: 'C' }], parts: [{ section: 'hero', heading: 'Z', photo: NONE }] })
    // And back.
    const back = { ...says, title: 'Two', rows: [says.rows[1], says.rows[0], { name: 'C', link: { label: '', href: '' } }], parts: [says.parts[0], { section: 'hero', heading: 'Z', photo: NONE }, says.parts[2]] }
    assert.deepEqual(now(newer), back, start)
    together.remember('page', newer, () => now(newer))
    const doc = new Y.Doc()
    Y.applyUpdate(doc, document!)
    assert.deepEqual(read(contentOf(doc), newer).content, back, start)
    assert.deepEqual(everythingIn(contentOf(doc), {}), back, 'it can be read without any fields')
    together.stop()
  }
})

test('a field that’s another kind for a while says what it said before once it’s back', () => {
  const [text, link] = [field.text({ label: 'A' }), field.link({ label: 'A' })]
  const rows = field.list({ label: 'A', item: 'row', fields: { a: text } })
  const size = (options: Record<string, string>) => field.choice({ label: 'A', options })
  for (const [name, newer, older, value, instead] of [
    ['a link', link, text, { label: 'Go', href: '/go' }, ''], ['a text', text, rows, 'Words', []], ['a list', rows, text, [{ a: 'One' }], ''], ['a word as a number', text, field.number({ label: 'A' }), 'Four', ''],
    ['a choice', size({ s: 'S', xl: 'XL' }), size({ s: 'S' }), 'xl', 's'], ['a field in a list', field.list({ label: 'A', item: 'row', fields: { a: link } }), rows, [{ a: { label: 'Go', href: '/go' } }], [{ a: '' }]],
  ] as const) {
    let [draft, document]: [any, Uint8Array | undefined] = [{ content: { one: value, title: 'T' }, revision: 1 }, undefined]
    const store = { website: () => undefined, draft: () => draft, live: () => undefined, document: () => document, saveDraft: (_: string, one: any) => { draft = JSON.parse(JSON.stringify(one)) }, saveDocument: (_: string, state: Uint8Array) => { document = state } } as never
    const together = openTogether(store, () => {})
    const its = (one: Fields[string]): Fields => ({ one, title: text })
    const now = (one: Fields[string]) => recall(its(one), draft.content, {})
    const edit = (one: Fields[string], changes: object) => { together.change('page', its(one), () => now(one), draft.revision, { ...changes }, 'Jo') }
    edit(newer, { title: 'U' })
    edit(older, { title: 'V' })
    edit(older, { title: 'W' })
    assert.deepEqual(now(older), { one: instead, title: 'W' }, name)
    assert.deepEqual(now(newer), { one: value, title: 'W' }, name)
    edit(newer, { title: 'X' })
    assert.deepEqual(now(newer), { one: value, title: 'X' }, name)
    // What someone writes meanwhile is theirs in the other kind, and neither takes the other's place.
    if (name === 'a link') {
      edit(text, { one: 'Typed' })
      assert.deepEqual([now(text).one, now(link).one], ['Typed', value])
      edit(link, { title: 'Y' })
      assert.deepEqual([now(text).one, now(link).one], ['Typed', value])
    }
    together.stop()
  }
})

test('the code is told what a section can’t be', () => {
  const make = (parts: any) => defineSite({ name: 'S', layout: ({ children }) => createElement('html', null, children), pages: { home: definePage({ title: 'Home', path: '/', fields: { parts }, start: { parts: [] } as never, component: ({ content }: any) => createElement(Sections, { of: content.parts }) }) } })
  assert.throws(() => defineSection({ title: 'Odd', fields: { section: field.text({ label: 'A' }) }, component: () => null }), /called “section”, which needs another name/)
  assert.throws(() => defineSection({ title: 'Odd', fields: { more: field.sections({ label: 'A', of: { hero } }) }, component: () => null }), /can’t have sections of its own/)
  assert.throws(() => defineSection({ title: 'Odd', fields: { photo }, start: { photo: { src: '/a.png', alt: 'A' } }, component: () => null }), /can’t start with a picture/)
  assert.throws(() => make(field.sections({ label: 'Parts', of: {} })), /needs at least one kind of section/)
  assert.throws(() => make(field.sections({ label: 'Parts', of: { odd: defineSection({ title: 'Odd', fields: { size: field.choice({ label: 'Size', options: {} as Record<string, string> }) }, component: () => null }) } })), /The field "size" of page "home" needs options/)
  const said = describeSite(make(field.sections({ label: 'Parts', of: { hero } })))
  assert.deepEqual(Object.keys((said.pages[0]!.fields.parts as any).of.hero), ['title', 'fields', 'start'])
})

test('an agent builds a page from sections, and visitors, search engines and the API get it', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const ask = async (name: string, input: object) => { const { status, body } = await it.call(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const page = await ask('get_page', { page: 'visit' })
  assert.deepEqual(page.draft.parts, [{ section: 'hero', heading: 'Come and see us', photo: NONE }])
  assert.deepEqual([page.fields.parts.of.faq.title, page.fields.parts.of.hero.start], ['Questions', { heading: 'Say what this is' }])
  const parts = [{ section: 'hero', heading: 'Visit us', photo: NONE }, { section: 'faq', intro: 'Ask *away*.', questions: [{ question: 'Is there parking?', answer: 'Yes, behind the hall.', more: 'Or take the train.' }] }]
  const wrong = await it.call('save_draft', { page: 'visit', revision: page.revision, changes: { parts: [{ section: 'video' }] } })
  assert.deepEqual([wrong.status, wrong.body.problems[0].message], [422, '"section" has to be one of: hero, faq.'])
  await ask('save_draft', { page: 'visit', revision: page.revision, changes: { parts } })

  // Each part of it can be clicked and typed in on the page.
  const { html } = await ask('preview_page', { page: 'visit' })
  assert.match(html, /<h1 data-wiblet-field="parts\.0\.heading" data-wiblet-words="0-8">Visit us<\/h1>/)
  assert.match(html, /<dt data-wiblet-field="parts\.1\.questions\.0\.question"[^>]*>Is there parking\?/)
  assert.match(html, /data-wiblet-field="parts\.1\.intro"/)

  const linked = await ask('link_words', { page: 'visit', field: 'parts.1.questions.0.more', words: 'the train', to: '/trains' })
  assert.equal(linked.draft.parts[1].questions[0].more, 'Or take [the train](/trains).')

  await ask('publish_page', { page: 'visit', revision: linked.revision })
  const live = (await it.visit('/visit')).html
  assert.ok(live.indexOf('Visit us') < live.indexOf('Is there parking?') && live.includes('<em>away</em>'))
  assert.match(live, /<meta name="description" content="Ask away\."/)
  const after = await ask('get_page', { page: 'visit' })
  await ask('publish_page', { page: 'visit', revision: (await ask('save_draft', { page: 'visit', revision: after.revision, changes: { parts: parts.toReversed() } })).revision })
  const turned = (await it.visit('/visit')).html
  assert.ok(turned.indexOf('Visit us') > turned.indexOf('Is there parking?'))
})
