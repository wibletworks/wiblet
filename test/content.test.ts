import assert from 'node:assert/strict'
import { test } from 'node:test'
import { definePage, defineSite, field } from 'wiblet'
import { isSafeHref, publishProblems, shapeProblems, tidy } from 'wiblet/content'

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
