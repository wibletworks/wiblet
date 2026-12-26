import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { approve, provision } from './stage.mts'
import { advance, bindStage, prepareRegistration } from './registered.mts'
import { query } from './calendar.mts'

const scope = { site: 'demo', stage: 'test' }
const second = { ...scope, agent: 'agent-two', sponsor: 'p2', preset: 'owner-v1' } as const
function secondOwner(db: DatabaseSync) {
  db.exec(`INSERT INTO sessions VALUES('staff-two','staff','p2','demo','test',1);
    INSERT INTO principals VALUES('p2','demo','test',1);
    INSERT INTO owners VALUES('p2');
    INSERT INTO rights SELECT 'p2',operation,3,1,101 FROM rights WHERE person='p1';
    INSERT INTO delegates VALUES('agent-two','p2','owner-v1','never',0,'demo',NULL)`)
  return bindStage(db, second)
}
function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  provision(db)
  prepareRegistration(db)
  return { db, human: bindStage(db, { ...scope, session: 'staff', realm: 'staff', person: 'p1' }), full: bindStage(db, { ...scope, agent: 'owner-agent', sponsor: 'p1', preset: 'owner-v1' }),
    limited: bindStage(db, { ...scope, agent: 'limited', sponsor: 'p1', preset: 'granular' }), member: bindStage(db, { ...scope, session: 'member', realm: 'member', person: 'm1' }),
    other: bindStage(db, { ...scope, session: 'other', realm: 'member', person: 'm2' }) }
}
const denied = { error: 'denied' }
const hold = { ref: 's1', revision: 1, units: 1, key: 'hold' }
function command(ref: string, key: string) {
  return { ref, key, revision: 1, plan: 'plan-' + key, approval: 'approval-' + key }
}

test('Full Owner has the same five staff operations and ordinary approvals, independent of granular reach', t => {
  const { db, human, full, limited, member } = setup(t)
  const names = ['calendar','capacity','cancel','export','erase'].map(op => 'bookings_' + op + '_v1')
  assert.deepEqual(full.list('MCP').map(row => row.name), names)
  assert.deepEqual(full.list('MCP'), human.list('UI'))
  assert.deepEqual(limited.list('MCP').map(row => row.name), [names[0]])
  assert.deepEqual(member.list('MCP'), [])
  assert.deepEqual(full.list('memberAPI'), [])
  assert.deepEqual(full.mcp('bookings_mine_v1', { limit: 1 }).structuredContent, denied)
  assert.deepEqual(full.mcp('bookings_calendar_v1', query).structuredContent, human.call('API','bookings.calendar',1,query))
  db.exec('UPDATE rights SET delegated=0')
  assert.deepEqual(limited.list('MCP'), [])
  assert.equal(full.list('MCP').length, 5)
  for (const [id, q] of [
    ['bookings.capacity', { ...command('s1','capacity'), capacity: 4 }],
    ['bookings.export', { ...command('r1','export'), columns: ['slot'] as ['slot'] }],
    ['bookings.cancel', command('r1','cancel')],
    ['bookings.erase', command('r2','erase')],
  ] as const) {
    const tool = id.replace('.', '_') + '_v1'
    assert.deepEqual(full.mcp(tool, q).structuredContent, denied)
    assert.deepEqual(human.call('UI', id, 1, q), denied)
    approve(db, id, q)
    assert.deepEqual(limited.mcp(tool, q).structuredContent, denied)
    const result = full.mcp(tool, q).structuredContent
    assert.ok('receipt' in result && !result.replayed)
    if ('download' in result) {
      assert.deepEqual(full.download(result.download), { slot: 's1' })
      assert.deepEqual(human.download(result.download), { slot: 's1' })
      assert.deepEqual(limited.download(result.download), denied)
      assert.deepEqual(member.download(result.download), denied)
    }
    assert.deepEqual(human.call('CLI', id, 1, q), { ...result, replayed: true })
  }
  assert.equal(db.prepare("SELECT count(*) n FROM audit_log WHERE actor='owner-agent' AND principal='p1'").get()!.n, 4)
  assert.equal(db.prepare('SELECT count(*) n FROM events').get()!.n, 4)
  db.exec("DELETE FROM owners; INSERT INTO owners VALUES('p1')")
  assert.deepEqual(full.list('MCP'), [])
  assert.deepEqual(full.mcp('bookings_cancel_v1', command('r1','cancel')).structuredContent, denied)
})

test('member holds, confirms and cancels only their own records with private replay and current readback', t => {
  const { db, member, other, human } = setup(t)
  assert.deepEqual(member.list('website').map(row => row.id),
    ['bookings.slots','bookings.mine','bookings.hold','bookings.confirm','bookings.cancel-own'])
  const slots = member.call('website','bookings.slots',1,query)
  assert.doesNotMatch(JSON.stringify(slots), /capacity|units|member|remaining|occupancy/)
  assert.deepEqual(human.call('memberAPI','bookings.hold',1,hold), denied)
  const held = member.call('website','bookings.hold',1,hold)
  assert.ok('receipt' in held && held.state === 'held')
  assert.deepEqual(member.call('memberAPI','bookings.hold',1,hold), { ...held, replayed: true })
  assert.deepEqual(other.call('website','bookings.hold',1,hold), { error: 'full' })
  assert.deepEqual(member.call('website','bookings.hold',1,{ ...hold, units: 2 }), { error: 'key-conflict' })
  assert.deepEqual(other.call('website','bookings.slots',1,query), slots)
  const confirm = { ref: held.ref, revision: 1, key: 'confirm' }
  assert.deepEqual(other.call('website','bookings.confirm',1,confirm), denied)
  const confirmed = member.call('website','bookings.confirm',1,confirm)
  assert.ok('receipt' in confirmed && confirmed.state === 'confirmed')
  const cancel = { ref: held.ref, revision: 2, key: 'cancel' }
  assert.deepEqual(other.call('memberAPI','bookings.cancel-own',1,cancel), denied)
  const cancelled = member.call('memberAPI','bookings.cancel-own',1,cancel)
  assert.ok('receipt' in cancelled && cancelled.state === 'cancelled')
  assert.deepEqual(member.call('website','bookings.confirm',1,confirm), { ...confirmed, replayed: true })
  const mine = member.call('website','bookings.mine',1,{ ref: held.ref, limit: 1 })
  assert.ok('rows' in mine && mine.rows[0]!.state === 'cancelled')
  assert.equal(db.prepare('SELECT count(*) n FROM events').get()!.n, 3)
  db.exec("DELETE FROM member_rights WHERE operation='bookings.confirm'")
  assert.deepEqual(member.call('website','bookings.confirm',1,confirm), denied)
  assert.ok('receipt' in other.call('website','bookings.hold',1,hold))
})

test('expiry releases capacity and prevents late confirmation', t => {
  const { db, member, other } = setup(t)
  const held = member.call('website','bookings.hold',1,hold)
  assert.ok('receipt' in held)
  advance(db, 160)
  assert.deepEqual(member.call('website','bookings.confirm',1,{ ref: held.ref, revision: 1, key: 'c' }), { error: 'stale' })
  assert.ok('receipt' in other.call('website','bookings.hold',1,hold))
})

test('pin, creator, role, session and post-write authority changes fail closed', t => {
  const { db, full, member, limited } = setup(t)
  assert.deepEqual(full.mcp('bookings_calendar_v1', { ...query, actor: 'p1' }).structuredContent, { error: 'invalid' })
  assert.deepEqual(full.mcp('bookings_calendar_v2', query).structuredContent, denied)
  const q = command('r1', 'cancel')
  approve(db, 'bookings.cancel', q)
  db.exec("CREATE TRIGGER revoke AFTER INSERT ON events BEGIN DELETE FROM owners; END")
  assert.deepEqual(full.mcp('bookings_cancel_v1', q).structuredContent, denied)
  assert.equal(db.prepare("SELECT state FROM records WHERE ref='r1'").get()!.state, 'confirmed')
  assert.equal(db.prepare('SELECT used FROM approvals').get()!.used, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM events').get()!.n, 0)
  db.exec("UPDATE delegates SET creator='p2' WHERE actor='owner-agent'; UPDATE selections SET generation=2")
  assert.deepEqual(full.list('MCP'), [])
  assert.deepEqual(limited.list('MCP'), [])
  db.exec("UPDATE registered SET revision='other' WHERE operation='bookings.hold'")
  assert.deepEqual(member.call('website','bookings.hold',1,hold), denied)
  db.exec("UPDATE sessions SET active=0 WHERE handle='member'")
  assert.deepEqual(member.list('website'), [])
})

test('explicit owner lifetime is independent of browser session and never replaces current authority', t => {
  const { db, human, full, limited } = setup(t)
  db.exec("UPDATE sessions SET active=0 WHERE handle='staff'")
  assert.deepEqual(human.list('UI'), [])
  assert.equal(full.list('MCP').length, 5)
  db.exec("UPDATE rights SET expires=500")
  advance(db, 102)
  assert.equal(full.list('MCP').length, 5)
  assert.deepEqual(limited.list('MCP'), [])
  db.exec("UPDATE principals SET active=0")
  assert.deepEqual(full.list('MCP'), [])
})

test('second creator uses ordinary approval on a member reservation and cannot share private export', t => {
  const { db, member, other, full } = setup(t)
  const agent = secondOwner(db)
  const reviewer = bindStage(db, { ...scope, session: 'staff-two', person: 'p2', realm: 'staff' })
  assert.deepEqual(agent.list('MCP'), reviewer.list('UI'))
  const held = member.call('website','bookings.hold',1,hold)
  assert.ok('receipt' in held)
  const confirm = { ref: held.ref, revision: 1, key: 'confirm' }
  const confirmed = member.call('memberAPI','bookings.confirm',1,confirm)
  assert.ok('receipt' in confirmed && confirmed.state === 'confirmed')
  const cancel = { ...command(held.ref, 'release'), revision: 2 }
  assert.throws(() => approve(db, 'bookings.cancel', cancel, 'member'), /refused/)
  approve(db, 'bookings.cancel', cancel, 'staff-two')
  assert.deepEqual(full.mcp('bookings_cancel_v1', cancel).structuredContent, denied)
  const result = agent.mcp('bookings_cancel_v1', cancel).structuredContent
  assert.ok('receipt' in result && 'state' in result && result.state === 'cancelled')
  assert.deepEqual(reviewer.call('API','bookings.cancel',1,cancel), { ...result, replayed: true })
  assert.deepEqual(full.mcp('bookings_cancel_v1', cancel).structuredContent, denied)
  assert.deepEqual(member.call('website','bookings.confirm',1,confirm), { ...confirmed, replayed: true })
  const q = { ref: held.ref, limit: 1 }
  const mine = member.call('website','bookings.mine',1,q)
  assert.ok('rows' in mine && mine.rows[0].state === 'cancelled')
  const theirs = other.call('website','bookings.mine',1,q)
  assert.ok('rows' in theirs && !theirs.rows.length)
  const disclosure = { ...command(held.ref, 'download'), revision: 3, columns: ['state'] as ['state'] }
  approve(db, 'bookings.export', disclosure, 'staff-two')
  const output = agent.mcp('bookings_export_v1', disclosure).structuredContent
  assert.ok('download' in output)
  assert.deepEqual(full.download(output.download), denied)
  db.exec('BEGIN IMMEDIATE')
  assert.deepEqual(agent.download(output.download), { state: 'cancelled' })
  assert.ok(db.isTransaction)
  db.exec('ROLLBACK')
  assert.equal(db.prepare("SELECT count(*) n FROM audit_log WHERE actor='agent-two' AND principal='p2'").get()!.n, 2)
  db.exec("DELETE FROM owners WHERE person='p2'; INSERT INTO owners VALUES('p2')")
  assert.deepEqual(agent.download(output.download), denied)
  assert.equal(full.list('MCP').length, 5)
})

test('session reassignment inside a member write rolls back the complete reservation', t => {
  const { db, member } = setup(t)
  db.exec(`CREATE TRIGGER swap AFTER INSERT ON events BEGIN
    UPDATE sessions SET person='m2' WHERE handle='member'; END`)
  assert.deepEqual(member.call('memberAPI','bookings.hold',1,hold), denied)
  for (const table of ['outcomes','audit_log','events','deadlines'])
    assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get()!.n, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM records').get()!.n, 2)
  db.exec("UPDATE sessions SET person='m2' WHERE handle='member'")
  assert.deepEqual(member.list('website'), [])
})

test('a second active owner cannot adopt another key or rebind a staff session', t => {
  const { db, human, full } = setup(t)
  secondOwner(db)
  for (const patch of [{ sponsor: 'p1' }, { stage: 'dev' }, { site: 'other' }, { preset: 'granular' }] as const)
    assert.deepEqual(bindStage(db, { ...second, ...patch }).list('MCP'), [])
  db.exec("UPDATE delegates SET creator='p2' WHERE actor='owner-agent'; UPDATE sessions SET person='p2' WHERE handle='staff'")
  assert.deepEqual(human.list('UI'), [])
  assert.deepEqual(full.list('MCP'), [])
  assert.deepEqual(bindStage(db, { ...second, agent: 'owner-agent' }).list('MCP'), [])
})

const child = { ...scope, agent: 'child', sponsor: 'p1', preset: 'owner-v1' } as const
function descendants(db: DatabaseSync, parent = 'owner-agent') {
  db.prepare("INSERT INTO delegates VALUES('middle','p1','owner-v1','never',0,'demo',?)").run(parent)
  db.exec(`INSERT INTO delegates VALUES('child','p1','owner-v1','never',0,'demo','middle'),
    ('reader','p1','granular','never',0,'demo','middle');
    INSERT INTO selections SELECT 'reader',operation,revision,generation FROM selections WHERE actor='limited'`)
  return bindStage(db, child)
}

test('each issuer must be a current Full Owner for the same human and site', t => {
  for (const parent of ['agent-two','limited','foreign-key','expired-key','bad-time']) {
    const { db } = setup(t)
    secondOwner(db)
    db.exec(`INSERT INTO delegates VALUES('foreign-key','p1','owner-v1','never',0,'other',NULL),
      ('expired-key','p1','owner-v1','100',0,'demo',NULL),
      ('bad-time','p1','owner-v1','100x',0,'demo',NULL)`)
    const invalid = descendants(db, parent)
    assert.deepEqual(invalid.list('MCP'), [])
    assert.deepEqual(invalid.call('CLI','bookings.calendar',1,query), denied)
  }
  const { db } = setup(t)
  const agent = descendants(db)
  assert.throws(() => db.exec("UPDATE delegates SET issuer='child' WHERE actor='middle'"), /Immutable issuer/)
  assert.throws(() => db.exec("INSERT INTO delegates VALUES('x','p1','owner-v1','never',0,'demo','x')"), /Missing issuer/)
  const reader = bindStage(db, { ...child, agent: 'reader', preset: 'granular' })
  assert.equal(agent.list('MCP').length, 5)
  assert.deepEqual(reader.list('MCP').map(d => d.id), ['bookings.calendar'])
  db.exec("UPDATE rights SET expires=500; UPDATE delegates SET deadline='101' WHERE actor='owner-agent'")
  advance(db, 101)
  assert.deepEqual(agent.list('MCP'), [])
  assert.deepEqual(reader.list('MCP'), [])
})

test('ending an intermediate issuer during a write rolls back approval and effects', t => {
  const { db } = setup(t)
  const agent = descendants(db)
  const q = command('r1', 'ancestor')
  approve(db, 'bookings.cancel', q)
  db.exec(`CREATE TRIGGER withdraw AFTER INSERT ON events BEGIN
    UPDATE delegates SET ended=1 WHERE actor='middle'; END`)
  assert.deepEqual(agent.mcp('bookings_cancel_v1', q).structuredContent, denied)
  assert.equal(db.prepare("SELECT state FROM records WHERE ref='r1'").get()!.state, 'confirmed')
  assert.equal(db.prepare('SELECT used FROM approvals').get()!.used, 0)
  for (const table of ['outcomes','audit_log','events'])
    assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get()!.n, 0)
})

test('a competing issuer withdrawal fences approved writes, receipts and downloads across reopen', t => {
  const dir = mkdtempSync(join(tmpdir(), 'bookings-issuer-'))
  const path = join(dir, 'test.sqlite')
  const writer = new DatabaseSync(path)
  const revoker = new DatabaseSync(path)
  t.after(() => { if (writer.isOpen) writer.close(); revoker.close(); rmSync(dir, { recursive: true }) })
  provision(writer)
  prepareRegistration(writer)
  const agent = descendants(writer)
  const disclosure = { ...command('r1','private'), columns: ['state'] as ['state'] }
  approve(writer, 'bookings.export', disclosure)
  const output = agent.mcp('bookings_export_v1', disclosure).structuredContent
  assert.ok('download' in output)
  assert.deepEqual(agent.download(output.download), { state: 'confirmed' })
  const q = command('r1', 'late')
  approve(writer, 'bookings.cancel', q)
  revoker.exec("BEGIN IMMEDIATE; UPDATE delegates SET ended=1 WHERE actor='owner-agent'")
  const busy = { error: 'unavailable' }
  assert.deepEqual(agent.list('MCP'), [])
  assert.deepEqual(agent.mcp('bookings_cancel_v1', q).structuredContent, busy)
  assert.deepEqual(agent.call('CLI','bookings.cancel',1,q), busy)
  assert.deepEqual(agent.download(output.download), busy)
  const staff = bindStage(writer, { ...scope, session: 'staff', person: 'p1', realm: 'staff' })
  for (const surface of ['UI','API'] as const) assert.deepEqual(staff.call(surface,'bookings.cancel',1,q), busy)
  const member = bindStage(writer, { ...scope, session: 'member', person: 'm1', realm: 'member' })
  for (const surface of ['website','memberAPI'] as const) assert.deepEqual(member.call(surface,'bookings.hold',1,hold), busy)
  revoker.exec('COMMIT')
  assert.deepEqual(agent.mcp('bookings_cancel_v1', q).structuredContent, denied)
  writer.close()
  const reopened = new DatabaseSync(path)
  try {
    const resumed = bindStage(reopened, child)
    assert.deepEqual(resumed.list('MCP'), [])
    assert.deepEqual(resumed.download(output.download), denied)
    assert.deepEqual(resumed.mcp('bookings_export_v1', disclosure).structuredContent, denied)
    assert.equal(reopened.prepare("SELECT used FROM approvals WHERE plan='plan-late'").get()!.used, 0)
    assert.equal(reopened.prepare("SELECT state FROM records WHERE ref='r1'").get()!.state, 'confirmed')
    assert.equal(reopened.prepare('SELECT count(*) n FROM events').get()!.n, 1)
  } finally { reopened.close() }
})
