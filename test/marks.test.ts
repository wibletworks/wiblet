// Which field each part of a page came from, worked out without the page's code helping.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { field, showDate, type Content } from 'wiblet'
import { drawWithFields } from 'wiblet/marks'

const fields = {
  heading: field.text({ label: 'Heading' }), body: field.longText({ label: 'Body' }), kind: field.text({ label: 'Kind' }), note: field.text({ label: 'Note' }),
  link: field.link({ label: 'Link' }), photo: field.media({ label: 'Photo' }),
  steps: field.list({ label: 'Steps', item: 'step', fields: { words: field.text({ label: 'Words' }) } }),
}
const content: Content = {
  heading: ' Rock & <roll> ', body: 'One\n\nTwo\n\nThree', kind: 'big', note: '', link: { label: 'Go', href: '/go' },
  photo: { src: '/media/x.jpg', alt: 'A "photo"', width: 1, height: 1 }, steps: [{ words: 'First' }, { words: 'Second' }],
}
/** Draws it, checks that nothing but the attributes changed, and gives each element that has one, or that can be typed in. */
function look(component: ComponentType<{ content: any }>, typed = false) {
  const draw = (change: (given: Content) => Content) => '<!doctype html>' + renderToStaticMarkup(h(component, { content: change(content) }))
  const html = drawWithFields(fields, draw)
  assert.equal(html.replaceAll(/ data-wiblet-(field|words)="[^"]*"/g, ''), draw((given) => given))
  assert.doesNotMatch(html, /[\u200b\u200c\u2062-\u2064]/)
  if (typed) return [...html.matchAll(/<(\w+)[^>]* data-wiblet-words="([^"]*)">([^<]*)/g)].map(([, ...parts]) => parts.join(' '))
  return [...html.matchAll(/<(\w+)[^>]* data-wiblet-field="([^"]*)"(?: data-wiblet-words="[^"]*")?\/?>([^<]*)/g)].map(([, tag, names, words]) => `${tag} ${names} ${words}`.trim())
}

test('words, links, pictures, lists and split text all lead back to their field', () => {
  assert.deepEqual(look(({ content }) => h('main', null,
    h('h1', null, content.heading.trim()), content.note && h('p', null, content.note), h('img', content.photo), h('hr'),
    h('div', null, content.body.split('\n\n').map((one: string, key: number) => h('p', { key }, one))), h('p', null, 'Not a field'),
    h('a', { href: content.link.href }, h('b', null, content.link.label), ' now'),
    h('ol', null, content.steps.map((one: any, key: number) => h('li', { key }, `${key + 1}. `, one.words))),
  )), ['h1 heading Rock &amp; &lt;roll&gt;', 'img photo', 'p body One', 'p body Two', 'p body Three', 'b link Go', 'li steps.0.words 1. First', 'li steps.1.words 2. Second'])
})

test('two fields in one element are both named, and a field shown twice is found twice', () => {
  assert.deepEqual(look(({ content }) => h('div', { title: content.heading }, h('p', null, content.link.label, ' ', content.kind), h('p', null, content.kind))), ['div heading', 'p link kind Go big', 'p kind big'])
})

test('a field that the page’s code makes decisions with is left alone, and the others still work', () => {
  assert.deepEqual(look(({ content }) => h('div', null, content.kind === 'big' ? h('h1', null, content.heading.trim()) : h('h6', null, 'small'), h('p', null, content.body.slice(0, 5)))), ['h1 heading Rock &amp; &lt;roll&gt;'])
  assert.deepEqual(look(({ content }) => { if (content.kind !== 'big') throw new Error('no'); return h('p', null, content.link.label) }), ['p link Go'])
})

test('scripts, styles and comments are never touched', () => {
  assert.deepEqual(look(({ content }) => h('div', null, h('script', { type: 'application/ld+json', dangerouslySetInnerHTML: { __html: JSON.stringify({ name: content.kind, a: '<b>' }) } }), h('style', null, 'a>b{}'), h('i', null, content.kind))), ['i kind big'])
})

test('only words that show just as they are saved, and on their own, can be typed in', () => {
  assert.deepEqual(look(({ content }) => h('div', null,
    h('h1', null, content.heading.trim()), content.body.split('\n\n').map((one: string, key: number) => h('p', { key }, one)),
    h('a', { href: content.link.href }, h('b', null, content.link.label), ' now'), h('i', null, `${content.kind}!`), h('p', null, content.kind, content.link.label), h('b', null, content.kind),
  ), true), ['h1 1-14 Rock &amp; &lt;roll&gt;', 'p 0-3 One', 'p 5-8 Two', 'p 10-15 Three', 'b 0-2 Go', 'b 0-3 big'])
  const loud = ({ content }: { content: any }) => h('h1', null, content.body.toUpperCase())
  assert.deepEqual([look(loud).length, look(loud, true).length], [1, 0], 'words the code changes are found, but not typed in')
})

test('a field padded with spaces is marked quickly, not in seconds', () => {
  const only = { body: field.longText({ label: 'Body' }) }
  const padded = ` x${' '.repeat(99000)}y`
  const draw = (change: (given: Content) => Content) => '<!doctype html>' + renderToStaticMarkup(h('p', null, (change({ body: padded }) as any).body))
  const started = performance.now()
  const html = drawWithFields(only, draw)
  const ms = performance.now() - started
  assert.ok(ms < 1500, `marking took ${Math.round(ms)}ms, so the trim is backtracking`)
  assert.equal(html.replaceAll(/ data-wiblet-(field|words)="[^"]*"/g, ''), draw((given) => given))
  assert.match(html, /data-wiblet-field="body"/)
})

test('a field too long to mark is still shown, not processed', () => {
  const only = { body: field.longText({ label: 'Body' }) }
  const huge = 'a'.repeat(200000)
  const draw = (change: (given: Content) => Content) => renderToStaticMarkup(h('p', null, (change({ body: huge }) as any).body))
  const started = performance.now()
  const html = drawWithFields(only, draw)
  assert.ok(performance.now() - started < 1500)
  assert.doesNotMatch(html, /data-wiblet-field/)
  assert.ok(html.includes('a'.repeat(50)))
})

test('a day that’s written out leads back to its field, and a number or a choice is left to the form', () => {
  const some = { day: field.date({ label: 'Day' }), none: field.date({ label: 'None' }), price: field.number({ label: 'Price' }), side: field.choice({ label: 'Side', options: { left: 'Left' } }) }
  const saved: Content = { day: '2026-12-30', none: undefined, price: 12, side: 'left' }
  const page = (words: (content: any) => string) => drawWithFields(some, (change) => { const content: any = change(saved); return renderToStaticMarkup(h('main', { className: content.side }, h('p', null, words(content)), h('i', null, content.price.toFixed(2)))) })
  assert.equal(page(({ day, none }) => showDate(day, 'en-AU') + showDate(none)), '<main class="left"><p data-wiblet-field="day">30 December 2026</p><i>12.00</i></main>')
  // Code that works the day out by itself still gets the real page.
  assert.equal(page(({ day }) => new Date(day).toISOString()), '<main class="left"><p>2026-12-30T00:00:00.000Z</p><i>12.00</i></main>')
})
