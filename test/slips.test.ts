// What Wiblet says about code that works, but that people or agents can't use well.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { slipsAt, slipsIn } from '../packages/wiblet/src/slips.ts'

const said = (code: string, more: Record<string, string> = {}) => slipsIn({ 'src/a.tsx': code, ...more }).map(({ file, line, message }) => `${file}:${line} ${message}`)
const page = (fields: string, body = '<h1>{content.title}</h1>') => `import { definePage, field } from 'wiblet'\nexport const a = definePage({\n  title: 'A', path: '/a',\n  fields: { ${fields} },\n  start: {},\n  component: ({ content }) => ${body},\n})`

test('the starter, the guides’ website and the plain one have none', () => {
  for (const folder of ['packages/wiblet/template', 'sites/docs', 'test/bare']) assert.deepEqual(slipsAt(join(import.meta.dirname, '..', folder)), [], folder)
})

test('fields with numbers in their names should be a list', () => {
  const [one, ...others] = said(page(`service1: field.text({ label: 'A service' }), service2: field.text({ label: 'Another' }), service3: field.text({ label: 'And another' })`))
  assert.match(one!, /^src\/a\.tsx:4 service1, service2 and service3 are the same thing with numbers\. .*field\.list/)
  assert.deepEqual(others, [])
  assert.deepEqual(said(page(`line1: field.text({ label: 'Street' }), h1: field.text({ label: 'Heading' }), photo2: field.media({ label: 'Second photo' })`)), [], 'one by itself, or of different kinds, is only a name')
})

test('a label is for people', () => {
  assert.match(said(page(`heroTitle: field.text({ label: 'heroTitle' })`))[0]!, /label of heroTitle is its name in the code/)
  assert.match(said(page(`title: field.text({ label: ' ' })`))[0]!, /label of title is empty/)
  assert.deepEqual(said(page(`title: field.text({ label: 'Title' })`)), [])
})

test('a picture and a link have fields of their own', () => {
  assert.match(said(page(`heroImage: field.text({ label: 'Picture' })`))[0]!, /field\.media/)
  assert.match(said(page(`buttonHref: field.text({ label: 'Where it goes' })`))[0]!, /field\.link/)
  assert.deepEqual(said(page(`photo: field.media({ label: 'Photo' }), button: field.link({ label: 'Button' }), photographer: field.text({ label: 'Who took it' }), videoUrl: field.text({ label: 'Video' })`)), [])
})

test('a setting that nobody is asked for', () => {
  assert.match(said(`export const key = process.env.SHOP_KEY`)[0]!, /^src\/a\.tsx:1 Nobody is asked for SHOP_KEY/)
  assert.match(said(`export const key = process.env['SHOP_KEY']`)[0]!, /SHOP_KEY/)
  assert.deepEqual(said(`export const key = process.env.SHOP_KEY`, { 'src/b.ts': `definePlugin({ name: 'shop', settings: { SHOP_KEY: { label: 'a key' } } })` }), [])
  assert.deepEqual(said(`export const live = process.env.NODE_ENV === 'production'`), [])
})

test('code that would only run in a browser', () => {
  assert.match(said(page('', '<button onClick={() => {}}>More</button>'))[0]!, /onClick never runs/)
  assert.match(said(`import { useState, useEffect, type ReactNode } from 'react'`)[0]!, /useState and useEffect do nothing here/)
  assert.deepEqual(said(`import { createContext, useContext, useId } from 'react'\nexport const Row = () => <Pick onPick={() => 1} />`), [], 'context works on the server, and a component may call what it takes anything')
})

test('a plugin whose screens agents can’t use', () => {
  assert.match(said(`export const shop = () => definePlugin({ name: 'shop', screens: { menu() { return [] } } })`)[0]!, /The plugin shop has a screen and no tools/)
  assert.deepEqual(said(`export const shop = () => definePlugin({ name: 'shop', screens: { menu() { return [] } }, tools })\nexport const other = (more) => definePlugin({ name: 'other', screens, ...more })`), [])
})

test('a link to a page that people can move', () => {
  assert.match(said(page('', '<a href="/a">A</a>'))[0]!, /This link has \/a in it.*useAddress/)
  assert.deepEqual(said(page('', '<p><a href="/">Home</a><a href="/feed.xml">Feed</a><a href="https://example.com/a">Elsewhere</a></p>')), [])
})

test('half-written code says nothing', () => assert.deepEqual(said('export const a = definePage({ fields: { a1: field.text({ label: "'), []))
