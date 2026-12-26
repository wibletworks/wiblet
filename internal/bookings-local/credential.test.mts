import assert from 'node:assert/strict'
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { installOff } from '../plugin/store.mts'
import { pin, reviewed, withActionFixture, proveActionFixture } from './action.mts'
import { digest, query } from './calendar.mts'
import { proveCredentialFixture, withCredentialFixture } from './credential.mts'

// Offline dialect adapter only. PostgreSQL runner accepts a dedicated client after allocation.
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'booking-credential-'))
  const db = new DatabaseSync(':memory:')
  t.after(async () => { db.close(); await rm(root, { recursive: true }) })
  const source = join(root, 'snapshot'), store = join(root, 'store')
  await mkdir(store, { mode: 0o700 })
  await cp(join(import.meta.dirname, 'snapshot'), source, { recursive: true })
  await chmod(source, 0o700)
  await installOff(store, source, digest)
  let withdraw = false, afterAction = false
  const client = { async query(sql: string, args: string[] = []) {
    if (sql.startsWith('SET LOCAL ')) return { rows: [] }
    const text = sql.replace(' ON COMMIT DROP','').replace(/ FOR SHARE( OF a,i,s)?$/, '')
      .replace('CAST(EXTRACT(EPOCH FROM clock_timestamp()) AS bigint)', 'unixepoch()')
    const statement = db.prepare(text.replace(/ FOR UPDATE$/, ''))
    const values = Object.fromEntries(args.map((arg, i) => ['$' + (i + 1), arg]))
    const rows = statement.all(values)
    if (withdraw && sql.includes('FROM booking_summary')) db.exec('UPDATE booking_identity SET active=0')
    if (afterAction && sql.startsWith('INSERT INTO booking_cancel_event')) db.exec('UPDATE booking_cancel_grant SET active=0')
    return { rows }
  } }
  async function actions() {
    const stage = join(root, 'stage'), declaration = join(root, 'cancel')
    await mkdir(stage, { mode: 0o700 })
    await cp(join(import.meta.dirname, 'cancellation'), declaration, { recursive: true })
    await chmod(declaration, 0o700)
    await installOff(store, declaration, pin.digest)
    await installOff(stage, declaration, pin.digest)
    return stage
  }
  return { client, store, db, actions, revokeWrite: () => { afterAction = true }, withdraw: () => { withdraw = true } }
}

const name = 'sample_bookings_calendar_v1'
const denied = { status: 'denied' }
test('temporary credential fingerprints separate member, native and composed MCP access', async t => {
  const { client, store, db } = await fixture(t)
  const closed = await withCredentialFixture(client, store, async host => {
    const { member, other, staff, reader } = host.keys
    assert.equal(host.retained.state, 'off')
    assert.equal(host.retained.digest, digest)
    const stored = JSON.stringify(db.prepare('SELECT * FROM booking_access').all())
    for (const key of Object.values(host.keys)) assert.ok(!stored.includes(key))
    for (const [key, ref] of [[member,'r1'],[other,'r2']]) {
      const result = await host.mine(key)
      assert.ok(result.status === 'ok')
      assert.deepEqual(result.rows.map(row => row.ref), [ref])
    }
    for (const key of [reader,staff,'wrong']) assert.deepEqual(await host.mine(key), denied)
    for (const key of [member,other,reader,'wrong']) assert.equal(await host.native(key), undefined)
    for (const key of [member,other,staff,'wrong']) {
      assert.equal(await host.connect(key), null)
    }
    const tools = await host.connect(reader)
    assert.ok(tools)
    assert.deepEqual((await tools.list()).map(tool => [tool.name,tool.annotations.readOnlyHint]), [[name,true]])
    assert.deepEqual(await tools.call(name, { ...query, provider: 'mail' }), { status: 'invalid' })
    assert.deepEqual(await tools.call('sample_bookings_cancel_v1', query), denied)
    const native = await host.native(staff)
    assert.ok(native)
    assert.deepEqual(native.props.lines.map(line => line.id), ['r1'])
    assert.deepEqual(await tools.call(name, query), { status: 'ok', output: native.result })
    assert.doesNotMatch(JSON.stringify(native.result), /m1|m2|r2|member|capacity|fingerprint/)
    return tools
  })
  assert.deepEqual(await closed.list(), [])
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_temp_master WHERE name LIKE 'booking_%'").get()!.n, 0)
})

test('expiry, withdrawal, provider policy and source mismatch hide discovery and deny calls', async t => {
  const { client, store, db } = await fixture(t)
  await withCredentialFixture(client, store, async host => {
    const tools = await host.connect(host.keys.reader)
    assert.ok(tools)
    for (const patch of [
      'booking_access SET expires=0', "booking_access SET agent='different'",
      "booking_access SET grant_id='other'", "booking_access SET client_id='other'",
      "booking_access SET operation_pin='changed'", 'booking_identity SET epoch=2',
      'booking_source SET provider_count=1', "booking_source SET policy='send'",
      'booking_source SET enabled=0', 'booking_source SET generation=4',
      "booking_source SET stage='dev'", "booking_source SET digest='other'",
    ]) {
      const current = await host.connect(host.keys.reader)
      assert.ok(current)
      db.exec('SAVEPOINT drift; UPDATE ' + patch)
      assert.deepEqual(await current.list(), [], patch)
      assert.deepEqual(await current.call(name, query), denied, patch)
      db.exec('ROLLBACK TO drift; RELEASE drift')
      assert.deepEqual(await current.list(), [], 'closed connection must not revive')
    }
    const file = join(store, 'off-' + digest, 'use.md')
    await chmod(file, 0o600)
    await writeFile(file, 'changed test bytes')
    assert.deepEqual(await tools.list(), [])
    assert.equal(await host.native(host.keys.staff), undefined)
    assert.deepEqual(await host.mine(host.keys.member), denied)
  })
})

test('withdrawal after a read discards the result and fixture failure rolls back', async t => {
  const { client, store, db, withdraw } = await fixture(t)
  await assert.rejects(withCredentialFixture(client, store, async host => {
    withdraw()
    const tools = await host.connect(host.keys.reader)
    assert.ok(tools)
    assert.deepEqual(await tools.call(name, query), denied)
    db.exec('UPDATE booking_identity SET active=1')
    assert.equal(await host.native(host.keys.staff), undefined)
    db.exec('UPDATE booking_identity SET active=1')
    assert.deepEqual(await host.mine(host.keys.member), denied)
    throw Error('fixture failure')
  }), /fixture failure/)
  assert.equal(db.isTransaction, false)
})

test('allocated proof entry returns only public evidence after rollback', async t => {
  const { client, store, db } = await fixture(t)
  const result = await proveCredentialFixture(client, store)
  assert.match(result.revision, /^[a-f0-9]{64}$/)
  assert.deepEqual(result, { source: digest, state: 'off', operation: name, revision: result.revision })
  assert.equal(db.isTransaction, false)
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_temp_master WHERE name LIKE 'booking_%'").get()!.n, 0)
  console.log('Offline credential source', result.revision)
})

const cancelName = 'sample_bookings_cancel_v1'
test('independent action approval and credentials drive one scoped cancellation across both OFF copies', async t => {
  const f = await fixture(t)
  const stage = await f.actions()
  const old = await withActionFixture(f.client, f.store, stage, async ({ reads, writer, connect, nativeCancel }) => {
    const { member, staff, reader } = reads.keys
    for (const deniedKey of Object.values(reads.keys)) assert.equal(await connect(deniedKey), null)
    for (const deniedKey of [member,reader,writer]) assert.deepEqual(await nativeCancel(deniedKey, reviewed), denied)
    const agent = await connect(writer)
    assert.ok(agent)
    assert.deepEqual((await agent.list()).map(op => op.name), [cancelName])
    assert.deepEqual(await agent.call(cancelName, { ...reviewed, stage: 'test' }), { status: 'invalid' })
    for (const patch of [{ ref: 'r2' }, { revision: 1 }, { key: 'changed' }, { plan: 'other' }, { approval: 'other' }])
      assert.deepEqual(await agent.call(cancelName, { ...reviewed, ...patch }), denied)
    f.db.exec("UPDATE booking_source SET provider_count=1")
    assert.deepEqual(await nativeCancel(staff, reviewed), denied)
    f.db.exec("UPDATE booking_source SET provider_count=0")
    assert.equal((await reads.native(staff))?.props.lines[0].state, 'confirmed')
    const result = await agent.call(cancelName, reviewed)
    assert.ok(result.status === 'ok' && result.output && typeof result.output === 'object')
    const retry = await nativeCancel(staff, reviewed)
    assert.deepEqual(retry, { status: 'ok', output: { ...result.output, replayed: true } })
    assert.equal((await reads.native(staff))?.props.lines[0].state, 'cancelled')
    const mine = await reads.mine(member)
    assert.ok(mine.status === 'ok' && mine.rows[0].state === 'cancelled' && mine.rows[0].revision === 3)
    assert.equal(f.db.prepare('SELECT count(*) n FROM booking_cancel_event').get()!.n, 1)
    assert.equal(f.db.prepare('SELECT performed_by FROM booking_cancel_review').get()!.performed_by, 'cancel-agent')
    const guide = join(stage, 'off-' + pin.digest, 'use.md')
    await chmod(guide, 0o600)
    await writeFile(guide, 'changed Test copy')
    assert.deepEqual(await agent.call(cancelName, reviewed), denied)
    assert.deepEqual(await nativeCancel(staff, reviewed), denied)
    return agent
  })
  assert.deepEqual(await old.list(), [])
  assert.equal(f.db.prepare("SELECT count(*) n FROM sqlite_temp_master WHERE name LIKE 'booking_%'").get()!.n, 0)
})

test('post-effect credential withdrawal restores reservation, receipt and event on either surface', async t => {
  const f = await fixture(t)
  await withActionFixture(f.client, f.store, await f.actions(), async ({ reads, writer, connect, nativeCancel }) => {
    const agent = await connect(writer)
    assert.ok(agent)
    f.revokeWrite()
    assert.deepEqual(await agent.call(cancelName, reviewed), denied)
    assert.deepEqual(await nativeCancel(reads.keys.staff, reviewed), denied)
    assert.equal(f.db.prepare("SELECT state FROM booking_summary WHERE ref='r1'").get()!.state, 'confirmed')
    assert.equal(f.db.prepare('SELECT receipt FROM booking_cancel_review').get()!.receipt, null)
    assert.equal(f.db.prepare('SELECT count(*) n FROM booking_cancel_event').get()!.n, 0)
  })
})

test('withdrawing sponsor handling rights ends delegation even with active calendar access', async t => {
  const f = await fixture(t)
  const stage = await f.actions()
  await assert.rejects(withActionFixture(f.client, f.store, f.store, async () => {}), /Separate stores/)
  await withActionFixture(f.client, f.store, stage, async ({ reads, writer, connect, nativeCancel }) => {
    const agent = await connect(writer)
    assert.ok(agent)
    f.db.exec("UPDATE booking_cancel_grant SET active=0 WHERE actor='staff1'")
    assert.ok(await reads.native(reads.keys.staff))
    assert.deepEqual(await agent.list(), [])
    assert.deepEqual(await agent.call(cancelName, reviewed), denied)
    assert.deepEqual(await nativeCancel(reads.keys.staff, reviewed), denied)
    f.db.exec("UPDATE booking_cancel_grant SET active=1")
    assert.deepEqual(await agent.list(), [])
    assert.equal(f.db.prepare('SELECT count(*) n FROM booking_cancel_event').get()!.n, 0)
  })
  const evidence = await proveActionFixture(f.client, f.store, stage)
  assert.equal(evidence.source, pin.digest)
  assert.equal(evidence.state, 'off')
  assert.equal(evidence.events, 1)
  assert.equal(f.db.prepare("SELECT count(*) n FROM sqlite_temp_master WHERE name LIKE 'booking_%'").get()!.n, 0)
  console.log('Offline cancellation revision', evidence.revision)
})
