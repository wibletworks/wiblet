// What goes live with the ticks that someone made, and what waits because of them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChangeWaiting, Waiting } from '../apps/admin/src/publishing.ts'
import { CODE, pick, pickAll, type Picks } from '../apps/admin/ui/picks.ts'

const change = (id: string, more: Partial<ChangeWaiting> = {}): ChangeWaiting => ({ id, title: id, path: `/${id}`, kind: 'changed', revision: 1, fields: [], problems: [], needs: [], ...more })
const shows = (id: string) => ({ needs: [{ id, title: id }] })
const code = { build: 'b', commit: '1234567890', message: 'Add the team page' } as Waiting['code']
const now = { code, changes: [
  change('home'), change('team', { kind: 'new', needsCode: 'all' }), change('about', { needsCode: 'some' }),
  change('list', shows('post')), change('post', { kind: 'new' }), change('sam', shows('team')),
  change('broken', { problems: [{ field: 'title', message: 'Say what it is', label: 'Title' }] }), change('old', { kind: 'back' }),
] }
const said = (picks: Picks, from: Pick<Waiting, 'changes' | 'code'> = now) => { const { takesCode, going } = pick(from, picks); return [takesCode, going.map(({ id }) => id).join(' ')] }

test('a page that needs the code can’t go without it, and gets its tick back with it', () => {
  assert.deepEqual(said({ chosen: {} }), [true, 'home team about list post sam'])
  const without = pick(now, { chosen: { [CODE]: false } })
  assert.deepEqual([without.takesCode, without.going.map(({ id }) => id)], [false, ['home', 'about', 'list', 'post']])
  assert.deepEqual([without.blocked('team'), without.blocked('sam'), without.blocked('home')], [true, true, false])
  assert.equal(without.why('team'), 'It needs the code “Add the team page”, which isn’t ticked')
  assert.equal(without.why('sam'), 'It shows “team”, which needs the code')
  assert.deepEqual(without.needCode.map(({ id }) => id), ['team', 'sam'])
  // Not even if someone ticked it before.
  assert.deepEqual(said({ chosen: { [CODE]: false, team: true, sam: true } }), [false, 'home about list post'])
  assert.deepEqual(said({ chosen: without.tick(CODE, true) }), [true, 'home team about list post sam'])
  assert.deepEqual(said({ chosen: { ...without.tick(CODE, true), team: false } }), [true, 'home about list post'], 'one that someone unticked themselves stays so')
})

test('selecting and deselecting everything takes the code along, and nothing that has to be fixed first', () => {
  const [all, none] = [pickAll('all'), pickAll('none')]
  assert.deepEqual(said(all), [true, 'home team about list post sam old'])
  assert.deepEqual(said(none), [false, ''])
  // What comes in afterwards goes by the same, so nobody publishes what they haven't seen.
  const later = { ...now, changes: [...now.changes, change('new-one')] }
  assert.deepEqual(said(none, later), [false, ''])
  assert.deepEqual(said({ ...none, chosen: pick(now, none).tick('home', true) }, later), [false, 'home'])
  // One that shows another brings it along, or nobody could tick either after Deselect all.
  assert.equal(pick(now, none).blocked('list'), false)
  assert.deepEqual(said({ ...none, chosen: pick(now, none).tick('list', true) }), [false, 'list post'])
  const circle = { changes: [change('a', shows('b')), change('b', shows('a'))] }
  assert.deepEqual(said({ ...none, chosen: pick(circle, none).tick('a', true) }, circle), [false, 'a b'])
  assert.equal(pick(now, { chosen: { post: false } }).why('list'), 'It shows “post”, which isn’t ticked. Tick this to take both')
  assert.equal(pick({ changes: [change('a', shows('broken')), now.changes[6]!] }, { chosen: {} }).why('a'), 'It shows “broken”, which can’t go yet')
})

test('the pages can all be ticked or unticked while the code stays as it is', () => {
  assert.deepEqual(said(pickAll('none', { takesCode: true })), [true, ''])
  assert.deepEqual(said(pickAll('all', { takesCode: false })), [false, 'home about list post old'])
  assert.deepEqual(said(pickAll('all', { takesCode: true })), [true, 'home team about list post sam old'])
})

test('without anyone ticking, code that fails stays, and code that goes back goes alone', () => {
  const stuck = { ...now, code: { ...code!, problems: [{ path: '/', message: 'No' }] } }
  assert.deepEqual(said({ chosen: {} }, stuck), [false, 'home about list post'])
  assert.deepEqual(said(pickAll('all'), stuck)[0], true)
  const back = { ...now, code: { ...code!, goesBack: [] } }
  assert.deepEqual(said({ chosen: {} }, back), [true, ''])
  assert.deepEqual(said({ chosen: {}, only: ['home'] }), [false, 'home'])
  assert.deepEqual(said({ chosen: {}, only: ['team'] }), [true, 'team'])
  const { code: _, ...noCode } = now
  assert.deepEqual([said({ chosen: {} }, noCode), pick(noCode, { chosen: {} }).why('team')], [[false, 'home about list post'], 'It needs code that isn’t live yet'])
})
