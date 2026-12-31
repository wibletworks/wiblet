import assert from 'node:assert/strict'
import { test } from 'node:test'
import { definePage, defineSite, field, showDate } from 'wiblet'
import { forPage, isSafeHref, numberIn, publishProblems, shapeProblems, tidy } from 'wiblet/content'

const fields = {
  name: field.text({ label: 'Name', max: 5 }),
  more: field.longText({ label: 'More', optional: true }),
  steps: field.list({ label: 'Steps', item: 'step', fields: { words: field.text({ label: 'Words' }), link: field.link({ label: 'Link', optional: true }) } }),
}
const nothing = { entry: () => false, media: () => false }
const good = { name: 'Ana', more: '', steps: [{ words: 'Go', link: { label: '', href: '' } }] }

test('content follows the fields when the code changes', () => {
  assert.deepEqual(tidy(fields, { name: 'Ana', gone: 'x', steps: 'not a list' }, { more: 'Start' }), { name: 'Ana', more: 'Start', steps: [] })
})

test('a draft with the wrong shape is refused, and says where', () => {
  assert.deepEqual(shapeProblems(fields, { name: 'Ana' }), [])
  assert.deepEqual(shapeProblems(fields, { name: 4, nope: '', steps: [{ words: 'Go' }] }).map((one) => one.field), ['name', 'nope', 'steps.0.link'])
  assert.deepEqual(shapeProblems(fields, { constructor: 'x' }).map((one) => one.field), ['constructor'])
  assert.equal(shapeProblems(fields, good, true).length, 0)
})

test('publishing needs required fields, sensible lengths and safe links', () => {
  assert.deepEqual(publishProblems(fields, good, nothing), [])
  const found = publishProblems(fields, { name: 'Anastasia', more: '', steps: [{ words: ' ', link: { label: 'Go', href: 'javascript:alert(1)' } }] }, nothing)
  assert.deepEqual(found.map((one) => [one.field, !!one.blank]), [['name', false], ['steps.0.words', true], ['steps.0.link', false]])
})

test('only addresses that are safe to follow are allowed', () => {
  for (const href of ['https://a.example', '/guides', '#top', 'mailto:a@b.example', '/']) assert.ok(isSafeHref(href), href)
  for (const href of ['javascript:alert(1)', 'data:text/html,x', '//evil.example', 'guides', ' /x', 'https://']) assert.ok(!isSafeHref(href), href)
})

test('a site with two pages at one address doesn’t start', () => {
  const page = definePage({ title: 'A', path: '/', component: () => null })
  assert.throws(() => defineSite({ name: 'x', layout: () => null, pages: { a: page, b: page } }), /Two pages use the path/)
})

test('a field longer than the hard limit is refused, so one draft can’t hold up the draw', () => {
  const only = { body: field.longText({ label: 'Body' }) }
  assert.deepEqual(shapeProblems(only, { body: 'a'.repeat(100000) }), [])
  assert.deepEqual(shapeProblems(only, { body: 'a'.repeat(100001) }).map((one) => one.field), ['body'])
  const two = { link: field.link({ label: 'L' }), photo: field.media({ label: 'P' }) }
  assert.equal(shapeProblems(two, { link: { label: 'a'.repeat(100001), href: '/x' } }).length, 1)
  assert.equal(shapeProblems(two, { photo: { id: '', alt: 'a'.repeat(100001) } }).length, 1)
})

const picked = {
  day: field.date({ label: 'Day' }),
  price: field.number({ label: 'Price', min: 0, max: 100, whole: true }),
  side: field.choice({ label: 'Side', options: { left: 'On the left', right: 'On the right' } }),
  mood: field.choice({ label: 'Mood', options: { loud: 'Loud' }, optional: true }),
}

test('a day, a number and a choice start empty, and a choice that someone has to make starts on the first', () => {
  const start = tidy(picked, {})
  assert.deepEqual(start, { day: '', price: '', side: 'left', mood: '' })
  assert.deepEqual(forPage(picked, start), { day: undefined, price: undefined, side: 'left', mood: undefined })
  assert.deepEqual(tidy(picked, { price: 0 }, { price: 5 }).price, 0)
  assert.deepEqual(tidy(picked, { price: '', day: null }, { price: 5, day: '2027-01-01' }), { ...start }, 'one that was emptied stays empty')
  assert.deepEqual(publishProblems(picked, start, nothing).map((one) => [one.field, one.blank]), [['day', true], ['price', true]])
})

test('only a real day, a real number and one of the choices can be saved', () => {
  for (const good of [{ day: '2028-02-29' }, { day: '' }, { day: null }, { price: -4.5 }, { price: 0 }, { price: '' }, { price: null }, { side: 'right' }, { mood: '' }]) assert.deepEqual(shapeProblems(picked, good), [], JSON.stringify(good))
  for (const bad of [{ day: '2027-02-29' }, { day: '30/12/2026' }, { day: '2026-12-30T10:00' }, { day: '0026-12-30' }, { day: 20261230 }, { price: '12' }, { price: NaN }, { price: Infinity }, { side: '' }, { side: 'up' }, { side: 'constructor' }, { side: 'On the left' }]) assert.equal(shapeProblems(picked, bad).length, 1, JSON.stringify(bad))
  assert.match(shapeProblems(picked, { side: 'up' })[0]!.message, /one of: left, right\.$/)
  const messages = (price: number) => publishProblems(picked, { ...tidy(picked, { day: '2026-12-30' }), price }, nothing).map((one) => one.message)
  assert.deepEqual([messages(0), messages(100)], [[], []])
  assert.deepEqual([messages(-1), messages(101), messages(1.5)].map(([one]) => one), ['The lowest this can be is 0.', 'The highest this can be is 100.', 'This has to be a whole number.'])
})

test('content fits when a field changes to another kind, or a choice goes', () => {
  assert.deepEqual(tidy(picked, { day: ' 2026-12-30 ', price: '1,200', side: 'right', mood: 'gone' }), { day: '2026-12-30', price: 1200, side: 'right', mood: '' })
  assert.deepEqual(tidy(picked, { day: 'Soon', price: 'Free', side: 'gone' }, { price: 5, side: 'right' }), { day: '', price: 5, side: 'right', mood: '' })
  assert.deepEqual(tidy({ price: field.text({ label: 'Price' }) }, { price: 12 }), { price: '12' })
})

test('what someone types is only a number when it’s written like one', () => {
  assert.deepEqual(['12', ' 4.5 ', '-3', '.5', '4.', '1,200', '1,234,567.8'].map(numberIn), [12, 4.5, -3, 0.5, 4, 1200, 1234567.8])
  assert.deepEqual(['', '-', '1,2', '12a', '1e5', '0x10', '1 2', '12,00', '.'].map(numberIn), Array(9).fill(undefined))
})

test('a day is written out the same wherever the server is', () => {
  assert.equal(showDate('2026-12-30', 'en-AU'), '30 December 2026')
  assert.equal(showDate('2026-01-01', 'en-AU', { weekday: 'long', month: 'short', day: 'numeric' }), 'Thursday 1 Jan')
  assert.deepEqual([showDate(undefined), showDate('')], ['', ''])
})

test('the website’s code knows what each of these can be', () => {
  definePage({
    title: 'A', path: '/', fields: picked, start: { day: '2026-12-30', side: 'right' },
    component: ({ content }) => {
      const day: string | undefined = content.day
      const price: number | undefined = content.price
      const side: 'left' | 'right' = content.side
      const mood: 'loud' | undefined = content.mood
      // @ts-expect-error There may be no price yet.
      const wrong: number = content.price
      return [day, price, side, mood, wrong].length as never
    },
  })
  // It knows as much when they're written inside the page.
  definePage({
    title: 'B', path: '/b', fields: { side: field.choice({ label: 'Side', options: { left: 'Left', right: 'Right' } }) }, start: {},
    component: ({ content }) => { const side: 'left' | 'right' = content.side; return side },
  })
  // @ts-expect-error A day is written the other way around.
  definePage({ title: 'A', path: '/', fields: picked, start: { day: '30/12/2026' }, component: () => null })
  // @ts-expect-error That isn't one of the choices.
  definePage({ title: 'A', path: '/', fields: picked, start: { side: 'up' }, component: () => null })
  const empty = definePage({ title: 'A', path: '/', fields: { side: field.choice({ label: 'Side', options: {} }) }, start: {}, component: () => null })
  assert.throws(() => defineSite({ name: 'x', layout: () => null, pages: { a: empty } }), /needs options/)
})
