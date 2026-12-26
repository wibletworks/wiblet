import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory, requires, validInput, type Proposal } from './contract.mts'

// Separate task inventories, intentionally independent of the proposal.
const website = ['slots', 'mine', 'hold', 'confirm', 'cancel-own']
const operations = ['calendar', 'capacity', 'cancel', 'export', 'erase']
test('staff tasks map one-to-one across proposed adapters, members stay separate', () => {
  const ids = Object.keys(inventory)
  assert.deepEqual(ids, [...website, ...operations].map(name => 'bookings.' + name))
  for (const [id, { realm, major, status }] of Object.entries(inventory)) {
    assert.equal(major, 1)
    assert.equal(status, 'proposed')
    assert.equal(realm, website.includes(id.slice(9)) ? 'member' : 'staff')
  }
  for (const surface of ['website', 'memberAPI', 'UI', 'API', 'CLI', 'MCP']) {
    assert.deepEqual(Object.entries(inventory).filter(([, row]) => row.surfaces.some(name => name === surface))
      .map(([id]) => id), (['website', 'memberAPI'].includes(surface) ? website : operations).map(name => 'bookings.' + name), surface)
  }
})

const request: Proposal['bookings.confirm']['input'] = { ref: 'r1', revision: 1, key: 'k1' }
const confirmed: Proposal['bookings.confirm']['result'] =
  { ref: 'r1', revision: 2, receipt: 'c1', replayed: false, state: 'confirmed' }
const cancelled: Proposal['bookings.cancel-own']['result'] =
  { ref: 'r1', revision: 3, receipt: 'c2', replayed: false, state: 'cancelled' }

// Check supplied observations only. Neither a store nor a simulated account service.
const account = { realm: 'member', site: 'a', stage: 'test', id: 'm1', active: true, right: 'own-confirm' }
function acceptsReplay(actor: typeof account, input: typeof request) {
  return validInput('bookings.confirm', input) && Object.keys(account).every(k => actor[k as keyof typeof account] === account[k as keyof typeof account])
    && input.key === request.key && input.ref === request.ref && input.revision === request.revision
}

test('same scoped request only, including after loss of acknowledgement', () => {
  assert.ok(acceptsReplay({ ...account }, { ...request }))
  for (const change of [{ realm: 'staff' }, { site: 'b' }, { stage: 'dev' }, { id: 'm2' },
    { active: false }, { right: 'read' }]) {
    assert.equal(acceptsReplay({ ...account, ...change }, request), false)
  }
  for (const change of [{ ref: 'r2' }, { revision: 2 }, { key: 'k2' }]) {
    assert.equal(acceptsReplay(account, { ...request, ...change }), false)
  }
})

type Observation = { receipt: string; revision: number; state: string; emitted: number }
function checkHistory(history: Observation[]) {
  const seen = new Map<string, Observation>()
  let current = 'held'
  let revision = 1
  for (const row of history) {
    const first = seen.get(row.receipt)
    if (first) {
      assert.deepEqual(row, { ...first, emitted: 0 })
      continue
    }
    assert.equal(row.revision, ++revision)
    assert.equal(row.emitted, 1)
    assert.ok((current === 'held' && ['confirmed', 'expired', 'cancelled'].includes(row.state))
      || (current === 'confirmed' && row.state === 'cancelled'))
    seen.set(row.receipt, row)
    current = row.state
  }
  return current
}
test('confirmation and cancellation receipts do not repeat effects or revive a booking', () => {
  const c = { ...confirmed, emitted: 1 }
  const x = { ...cancelled, emitted: 1 }
  assert.equal(checkHistory([c, x, { ...x, emitted: 0 }, { ...c, emitted: 0 }]), 'cancelled')
  assert.throws(() => checkHistory([c, c]))
  assert.throws(() => checkHistory([c, x, { ...c, receipt: 'new', revision: 4 }]))
  assert.throws(() => checkHistory([{ ...c, state: 'expired' }, { ...x, state: 'confirmed' }]))
  assert.throws(() => checkHistory([{ ...c, state: 'enquiry' }]))
})

test('two valid requests for the last place, both possible commit orders', () => {
  function checkRace(winners: string[], full: string[]) {
    assert.deepEqual([...winners, ...full].sort(), ['m1', 'm2'])
    assert.equal(winners.length, 1)
  }
  checkRace(['m1'], ['m2'])
  checkRace(['m2'], ['m1'])
  assert.throws(() => checkRace(['m1', 'm2'], []))
  assert.throws(() => checkRace(['m1'], ['m1']))
})

const windowPage = { limit: 10, entry: 'gallery', from: '2030-01-01T00:00:00.000Z',
  until: '2030-01-02T00:00:00.000Z' }
const reviewed = { ...request, plan: 'p1', approval: 'a1' }
test('all proposed inputs are closed and versioned against a required public dependency', () => {
  assert.deepEqual(requires, { capability: 'storage.atomic-intervals', major: 1, required: true })
  const samples = {
    'bookings.slots': windowPage,
    'bookings.mine': { limit: 1, ref: 'r1' },
    'bookings.hold': { ...request, units: 1 },
    'bookings.confirm': request,
    'bookings.cancel-own': request,
    'bookings.calendar': windowPage,
    'bookings.capacity': { ...reviewed, capacity: 2 },
    'bookings.cancel': reviewed,
    'bookings.export': { ...reviewed, columns: ['ref'] },
    'bookings.erase': reviewed,
  } satisfies { [K in keyof Proposal]: Proposal[K]['input'] }
  for (const [id, sample] of Object.entries(samples)) {
    assert.ok(validInput(id, sample), id)
    for (const field of ['actor', 'stage', 'rights', 'member', 'pin', 'unknown']) {
      assert.equal(validInput(id, { ...sample, [field]: 'x' }), false, id)
    }
    for (const v of [0, -1, 1.2, Number.MAX_SAFE_INTEGER + 1, '1', null]) {
      for (const field of ['units', 'revision', 'capacity', 'limit']) {
        if (field in sample) assert.equal(validInput(id, { ...sample, [field]: v }), false)
      }
    }
  }
  assert.equal(validInput('constructor', {}), false)
  assert.equal(validInput('bookings.calendar', { ...windowPage, until: windowPage.from }), false)
  assert.equal(validInput('bookings.export', { ...reviewed, columns: ['member'] }), false)
  assert.equal(validInput('bookings.cancel', request), false)
  assert.equal(validInput('bookings.mine', { limit: 51 }), false)
})

const snapshot = { stage: 'test', asOf: '2030-01-01T00:00:00.000Z' }
test('calendar can show an approved schedule without exposing hidden bookings or occupancy', () => {
  const slot = { ref: 's1', revision: 5, entry: 'gallery', start: windowPage.from,
    end: windowPage.until, zone: 'UTC' }
  const restricted: Proposal['bookings.calendar']['result'] = { ...snapshot, slots: [slot], rows: [] }
  const approved: Proposal['bookings.calendar']['result'] =
    { ...restricted, slots: [{ ...slot, capacity: 3 }] }
  assert.equal(approved.slots[0]!.capacity, 3)
  assert.deepEqual(Object.keys(restricted).sort(), ['asOf', 'rows', 'slots', 'stage'])
  assert.deepEqual(Object.keys(restricted.slots[0]!).sort(), ['end', 'entry', 'ref', 'revision', 'start', 'zone'])
})

test('a historical confirmation cannot stand in for a fresh authorised mine read', () => {
  const historical = { ...confirmed, replayed: true }
  function readback(result: Proposal['bookings.mine']['result']) {
    if ('error' in result || result.stage !== account.stage || result.asOf !== snapshot.asOf) return 'unknown'
    return result.rows.find(row => row.ref === historical.ref && row.revision >= historical.revision)?.state ?? 'unknown'
  }
  const current = { ...snapshot, rows: [{ ref: 'r1', revision: 3, state: 'cancelled', slot: 's1' }] } as const
  assert.equal(historical.state, 'confirmed')
  assert.equal(readback({ ...current, rows: [...current.rows] }), 'cancelled')
  assert.equal(readback({ ...snapshot, asOf: '2029-12-31T23:59:00.000Z', rows: [...current.rows] }), 'unknown')
  assert.equal(readback({ ...snapshot, rows: [{ ...current.rows[0], revision: 1 }] }), 'unknown')
  assert.equal(readback({ ...snapshot, rows: [] }), 'unknown')
  assert.equal(readback({ error: 'denied' }), 'unknown')
  assert.equal(readback({ error: 'unavailable' }), 'unknown')
  assert.equal(readback({ ...snapshot, stage: 'dev', rows: [...current.rows] }), 'unknown')
})
