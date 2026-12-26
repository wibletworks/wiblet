import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { once } from 'node:events'
import { approve, provision, replaceWebsiteSessions } from './stage.mts'
import { bindStage, prepareRegistration } from './registered.mts'
import { query, sample } from './calendar.mts'

const scope = { site: 'demo', stage: 'test' }
const identity = { ...scope, realm: 'member', person: 'm1', session: 'member' } as const
const other = { ...identity, person: 'm2', session: 'other' }
const staff = { ...scope, realm: 'staff', person: 'p1', session: 'staff' } as const
const agent = { ...scope, agent: 'owner-agent', sponsor: 'p1', preset: 'owner-v1' } as const
const left = { ref: 's1', units: 1, revision: 1, key: 'left' }
const middle = { ...left, ref: 's2', units: 2, key: 'middle' }
const right = { ...left, ref: 's3', units: 3, key: 'right' }
const denied = { error: 'denied' }

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'bookings-window-'))
  const path = join(dir, 'test.sqlite')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(dir, { recursive: true }) })
  provision(db)
  prepareRegistration(db)
  return { path, db, reopen() { db.close(); db = new DatabaseSync(path); return db } }
}

if (!isMainThread) {
  const db = new DatabaseSync(workerData.path, { timeout: 5000 })
  const member = bindStage(db, workerData.identity)
  parentPort!.once('message', () => {
    const result = member.call('website', 'bookings.hold', 1, workerData.claim)
    db.close()
    parentPort!.postMessage(result)
  })
  parentPort!.postMessage('ready')
} else {
  test('adjacent reservations share a boundary and an overlapping claim uses peak load', t => {
    const { db } = fixture(t)
    const member = bindStage(db, identity)
    const slots = member.call('website', 'bookings.slots', 1, query)
    assert.ok('rows' in slots && slots.rows.length === 3)
    assert.equal(slots.rows[0].end, slots.rows[2].start)
    assert.doesNotMatch(JSON.stringify(slots), /capacity|member|units|remaining/i)
    assert.ok('receipt' in member.call('website', 'bookings.hold', 1, left))
    assert.ok('receipt' in member.call('website', 'bookings.hold', 1, right))
    assert.deepEqual(member.call('website', 'bookings.hold', 1, middle), { error: 'full' })
    const held = member.call('website', 'bookings.hold', 1, { ...middle, units: 1 })
    assert.ok('receipt' in held)
    assert.deepEqual(member.call('memberAPI', 'bookings.slots', 1, query), slots)
    const human = bindStage(db, staff), full = bindStage(db, agent)
    const page = sample()
    page.person = page.grant.person = staff.person
    page.slots = ['s2']
    page.rows = [held.ref]
    const view = human.calendarView(page)
    assert.deepEqual(view?.props.lines.map(row => row.id), [held.ref])
    assert.deepEqual(view?.result.slots, [slots.rows[1]])
    assert.equal(member.calendarView(page), undefined)
    assert.equal(human.calendarView({ ...page, person: 'p2' }), undefined)
    const calendar = full.mcp('bookings_calendar_v1', query).structuredContent
    assert.deepEqual(calendar, human.call('UI', 'bookings.calendar', 1, query))
    assert.doesNotMatch(JSON.stringify(calendar), /member|capacity|units|remaining/i)
    const cancel = { ref: held.ref, revision: 1, key: 'release', plan: 'p', approval: 'a' }
    approve(db, 'bookings.cancel', cancel)
    assert.ok('receipt' in full.mcp('bookings_cancel_v1', cancel).structuredContent)
    assert.equal(human.calendarView(page)?.props.lines[0].state, 'cancelled')
    db.exec("DELETE FROM rights WHERE operation='bookings.calendar'")
    assert.equal(human.calendarView(page), undefined)
    assert.deepEqual(full.list('MCP'), [])
  })

  test('verified account recovery replaces sessions and retains only the same member’s history', t => {
    const f = fixture(t)
    const original = bindStage(f.db, identity)
    const held = original.call('website', 'bookings.hold', 1, middle)
    assert.ok('receipt' in held)
    const account = { ...scope, member: 'm1', epoch: 1 }
    for (const patch of [{ stage: 'dev' }, { site: 'other' }, { member: 'p1' }, { epoch: 2 }])
      assert.equal(replaceWebsiteSessions(f.db, { ...account, ...patch }), undefined)
    const session = replaceWebsiteSessions(f.db, account)
    assert.ok(session)
    assert.equal(replaceWebsiteSessions(f.db, account), undefined)
    f.db.exec("UPDATE sessions SET active=1 WHERE handle='member'")
    assert.deepEqual(original.list('website'), [])
    assert.deepEqual(original.call('website', 'bookings.hold', 1, middle), denied)
    const db = f.reopen()
    const recovered = bindStage(db, { ...identity, session })
    assert.deepEqual(recovered.call('memberAPI', 'bookings.hold', 1, middle), { ...held, replayed: true })
    assert.deepEqual(recovered.list('MCP'), [])
    const confirm = { ref: held.ref, revision: 1, key: 'confirm' }
    assert.deepEqual(bindStage(db, other).call('website', 'bookings.confirm', 1, confirm), denied)
    assert.ok('receipt' in recovered.call('website', 'bookings.confirm', 1, confirm))
    db.exec("UPDATE website_accounts SET active=0 WHERE member='m1'")
    assert.deepEqual(recovered.call('website', 'bookings.confirm', 1, confirm), denied)
    assert.equal(bindStage(db, staff).list('UI').length, 5)
  })

  test('two independent website writers compete across distinct overlapping slots and replay after reopen', async t => {
    const f = fixture(t)
    const attempts = [{ identity, claim: middle }, { identity: other, claim: right }]
    const workers = attempts.map(a => new Worker(new URL(import.meta.url), { workerData: { path: f.path, ...a } }))
    t.after(async () => { await Promise.all(workers.map(w => w.terminate())) })
    const exits = workers.map(w => once(w, 'exit'))
    const ready = await Promise.all(workers.map(w => once(w, 'message')))
    assert.deepEqual(ready, [['ready'], ['ready']])
    const results = workers.map(w => once(w, 'message'))
    for (const worker of workers) worker.postMessage('start')
    const responses = (await Promise.all(results)).map(([result]) => result)
    assert.deepEqual(await Promise.all(exits), [[0], [0]])
    const db = f.reopen()
    assert.equal(responses.filter(r => r.receipt).length, 1)
    assert.equal(responses.filter(r => r.error === 'full').length, 1)
    attempts.forEach(({ identity, claim }, i) => {
      const retry = bindStage(db, identity).call('memberAPI', 'bookings.hold', 1, claim)
      assert.deepEqual(retry, responses[i].receipt ? { ...responses[i], replayed: true } : { error: 'full' })
    })
    for (const table of ['events','deadlines','outcomes','audit_log'])
      assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get()!.n, 1)
  })
}

if (isMainThread) test('calendar and member pages bound results and reject foreign continuations after reopen', t => {
  const f = fixture(t)
  const member = bindStage(f.db, identity), full = bindStage(f.db, agent)
  const refs = ['r1']
  for (let i = 0; i < 11; i++) {
    const held = member.call('website', 'bookings.hold', 1, { ...left, key: 'h' + i })
    assert.ok('receipt' in held)
    refs.push(held.ref)
    assert.ok('receipt' in member.call('website', 'bookings.cancel-own', 1,
      { ref: held.ref, revision: 1, key: 'c' + i }))
  }
  const cal = full.mcp('bookings_calendar_v1', query).structuredContent
  const mine = member.call('website', 'bookings.mine', 1, { limit: 10 })
  assert.ok('next' in cal && cal.next && 'next' in mine && mine.next)
  assert.equal(cal.rows.length, 10)
  assert.equal(mine.rows.length, 10)
  const page = sample()
  page.person = page.grant.person = staff.person
  page.rows = refs.slice(1)
  const view = bindStage(f.db, staff).calendarView(page)
  assert.ok(view?.result.next)
  assert.deepEqual(view.props.lines.map(r => r.id), refs.slice(1,11))
  assert.ok('receipt' in member.call('website','bookings.hold',1,{ ...left, key: 'later' }))
  const db = f.reopen()
  const human = bindStage(db, staff), resumed = bindStage(db, identity), reader = bindStage(db, agent)
  const more = reader.mcp('bookings_calendar_v1', { ...query, cursor: cal.next }).structuredContent
  const own = resumed.call('memberAPI','bookings.mine',1,{ limit: 10, cursor: mine.next })
  assert.ok('rows' in more && !more.next && 'rows' in own && !own.next)
  assert.deepEqual([...cal.rows,...more.rows].map(row => row.ref), ['r1','r2',...refs.slice(1)])
  assert.deepEqual([...mine.rows,...own.rows].map(row => row.ref), refs)
  assert.deepEqual(human.calendarView(page, view.result.next)?.props.lines.map(r => r.id), refs.slice(11))
  assert.equal(human.calendarView({ ...page, rows: refs }, view.result.next), undefined)
  const invalid = { error: 'invalid' }
  for (const cursor of [mine.next, cal.next + 'x', 'unknown', view.result.next])
    assert.deepEqual(reader.mcp('bookings_calendar_v1', { ...query, cursor }).structuredContent, invalid)
  assert.deepEqual(human.call('API','bookings.calendar',1,{ ...query, cursor: cal.next }), invalid)
  assert.deepEqual(bindStage(db, other).call('website','bookings.mine',1,{ limit: 10, cursor: mine.next }), invalid)
  for (const patch of [{ limit: 11 }, { ref: 'r1' }, { cursor: cal.next }, { cursor: mine.next.slice(1) }])
    assert.deepEqual(resumed.call('memberAPI','bookings.mine',1,{ limit: 10, cursor: mine.next, ...patch }), invalid)
  db.exec("DELETE FROM member_rights WHERE operation='bookings.mine'; DELETE FROM owners")
  assert.deepEqual(resumed.call('website','bookings.mine',1,{ limit: 10, cursor: mine.next }), denied)
  assert.deepEqual(reader.mcp('bookings_calendar_v1', { ...query, cursor: cal.next }).structuredContent, denied)
})
