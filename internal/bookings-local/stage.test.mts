import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { approve, discover, download, execute, invoke, mine, provision } from './stage.mts'
import { query } from './calendar.mts'

function stage(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'calendar-stage-'))
  const path = join(dir, 'stage.sqlite')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(dir, { recursive: true }) })
  provision(db)
  return { db, reopen() { db.close(); db = new DatabaseSync(path); return db } }
}
const command = (ref: string, key: string) => ({ ref, key, revision: 1, plan: 'p-' + key, approval: 'a-' + key })
const cancel = command('r1', 'cancel')
const denied = { error: 'denied' }
test('five tools use the same scoped read and durable reviewed writes across surfaces', t => {
  const f = stage(t)
  const { db } = f
  assert.deepEqual(discover(db, 'staff').map(t => t.name), [
    'bookings_calendar_v1','bookings_capacity_v1','bookings_cancel_v1','bookings_export_v1','bookings_erase_v1',
  ])
  const calendar = invoke(db, 'staff', 'bookings_calendar_v1', query).structuredContent
  assert.equal(calendar.rows.length, 2)
  assert.doesNotMatch(JSON.stringify(calendar), /member|capacity|units|eligible/)
  for (const surface of ['UI','API','CLI'] as const)
    assert.deepEqual(execute(db, 'staff', surface, 'bookings.calendar', 1, query), calendar)
  for (const [id, input] of [
    ['bookings.capacity', { ...command('s1', 'resize'), capacity: 4 }],
    ['bookings.export', { ...command('r1', 'export'), columns: ['slot','state'] as ('slot'|'state')[] }],
    ['bookings.cancel', cancel],
    ['bookings.erase', command('r2', 'erase')],
  ] as const) {
    const tool = id.replace('.', '_') + '_v1'
    assert.deepEqual(invoke(db, 'staff', tool, input).structuredContent, denied)
    approve(db, id, input)
    const response = invoke(db, 'staff', tool, input)
    assert.equal(response.isError, false)
    const result = response.structuredContent
    assert.equal(result.replayed, false)
    if (id === 'bookings.export') {
      assert.deepEqual(download(db, 'staff', result.download), { slot: 's1', state: 'confirmed' })
      assert.deepEqual(download(db, 'member', result.download), denied)
      db.exec("UPDATE rights SET delegated=0 WHERE operation='bookings.export'")
      assert.deepEqual(download(db, 'staff', result.download), denied)
      db.exec("UPDATE rights SET delegated=1 WHERE operation='bookings.export'")
    }
    for (const surface of ['UI','API','CLI'] as const)
      assert.deepEqual(execute(db, 'staff', surface, id, 1, input), { ...result, replayed: true })
  }
  const restored = f.reopen()
  assert.equal(invoke(restored, 'staff', 'bookings_cancel_v1', cancel).structuredContent.replayed, true)
  assert.equal(restored.prepare('SELECT count(*) n FROM events').get()!.n, 4)
  assert.deepEqual(JSON.parse(JSON.stringify(mine(restored, 'member'))), [{ ref: 'r1', revision: 2, slot: 's1', state: 'cancelled' }])
  assert.deepEqual(mine(restored, 'other'), [])
  assert.deepEqual(mine(restored, 'staff'), denied)
})

test('wrong stage, realm, version, actor fields and revoked rights never grant access', t => {
  const { db } = stage(t)
  approve(db, 'bookings.cancel', cancel)
  for (const handle of ['foreign','member','other','absent']) {
    assert.deepEqual(discover(db, handle), [])
    assert.deepEqual(invoke(db, handle, 'bookings_cancel_v1', cancel).structuredContent, denied)
  }
  assert.deepEqual(invoke(db, 'staff', 'bookings_cancel_v2', cancel).structuredContent, denied)
  assert.deepEqual(invoke(db, 'staff', 'bookings_cancel_v1', { ...cancel, ref: 'r2' }).structuredContent, denied)
  assert.deepEqual(invoke(db, 'staff', 'bookings_cancel_v1', { ...cancel, actor: 'staff' }).structuredContent, { error: 'invalid' })
  db.exec("DELETE FROM rights WHERE operation='bookings.cancel'")
  assert.deepEqual(invoke(db, 'staff', 'bookings_cancel_v1', cancel).structuredContent, denied)
  assert.equal(discover(db, 'staff').length, 4)
  db.exec("UPDATE binding SET generation=4")
  assert.deepEqual(discover(db, 'staff'), [])
  assert.deepEqual(mine(db, 'member'), denied)
  assert.equal(db.prepare('SELECT count(*) n FROM events').get()!.n, 0)
})

test('capacity, retention and revision guards prevent partial actions', t => {
  const { db } = stage(t)
  for (const [id, q, error] of [
    ['bookings.capacity', { ...command('s1','too-small'), capacity: 1 }, 'full'],
    ['bookings.erase', command('r1','erase'), 'denied'],
    ['bookings.cancel', { ...cancel, revision: 2 }, 'stale'],
  ] as const) {
    approve(db, id, q)
    assert.deepEqual(invoke(db, 'staff', id.replace('.', '_') + '_v1', q).structuredContent, { error })
  }
  assert.equal(db.prepare('SELECT count(*) n FROM outcomes').get()!.n, 0)
  assert.equal(db.prepare('SELECT sum(used) n FROM approvals').get()!.n, 0)
})
