import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { Client as PgClient } from 'pg'
import { installOff } from '../plugin/store.mts'
import { pin, proveActionFixture, reviewed, withActionFixture } from './action.mts'
import { digest } from './calendar.mts'
import { proveCredentialFixture } from './credential.mts'

// The cancellation exercise on a real PostgreSQL, in a container of its own. Needs Docker, and is not part of the ordinary run.
const { Client } = createRequire(new URL('../../apps/server/package.json', import.meta.url))('pg') as { Client: typeof PgClient }
const image = 'postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325'
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000 }).trim()
const admin = randomBytes(24).toString('hex'), limited = randomBytes(24).toString('hex')
const root = await mkdtemp(join(tmpdir(), 'booking-cancellation-'))
after(() => rm(root, { recursive: true, force: true }))
const id = docker('run', '--rm', '--detach', '--pull=never', '--publish', '127.0.0.1::5432', '--env', 'POSTGRES_PASSWORD=' + admin, image)
after(() => { docker('rm', '--force', '--volumes', id) })
const port = Number(docker('port', id, '5432/tcp').split(':').at(-1))
async function connect(user: string, password: string) {
  const db = new Client({ host: '127.0.0.1', port, database: 'postgres', user, password })
  // A connection that the server ends reports it here too.
  db.on('error', () => {})
  await db.connect()
  return db
}
for (let i = 0; ; i++) {
  try {
    const db = await connect('postgres', admin)
    // It owns nothing. All it may do is make temporary tables.
    await db.query(`CREATE ROLE booking_check LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${limited}'`)
    await db.end()
    break
  } catch (error) { if (i === 80) throw error; await delay(250) }
}

const store = join(root, 'store'), stage = join(root, 'stage')
for (const folder of [store, stage]) await mkdir(folder, { mode: 0o700 })
for (const [name, hash, targets] of [['snapshot', digest, [store]], ['cancellation', pin.digest, [store, stage]]] as const) {
  const copy = join(root, name)
  await cp(join(import.meta.dirname, name), copy, { recursive: true })
  await chmod(copy, 0o700)
  for (const target of targets) await installOff(target, copy, hash)
}
async function session<T>(run: (db: PgClient) => Promise<T>) {
  const db = await connect('booking_check', limited)
  try { return await run(db) } finally { await db.end().catch(() => {}) }
}
const left = async (db: PgClient) => (await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relname LIKE 'booking%'")).rows[0].n

test('the read and the cancellation run on PostgreSQL and leave nothing behind', () => session(async db => {
  assert.equal((await proveCredentialFixture(db as never, store)).state, 'off')
  const result = await proveActionFixture(db as never, store, stage)
  assert.deepEqual([result.operation, result.state, result.events], ['sample_bookings_cancel_v1', 'off', 1])
  assert.equal(await left(db), 0)
}))

const name = 'sample_bookings_cancel_v1'
type Query = Parameters<typeof withActionFixture>[0]['query']
/** What one attempt leaves in the same transaction: the reservation, spent approvals and events. */
const state = async (db: PgClient) => {
  const row = (await db.query("SELECT state,revision FROM booking_summary WHERE ref='r1'")).rows[0]
  const { rows: [count] } = await db.query(`SELECT (SELECT count(*)::int FROM booking_cancel_review WHERE receipt IS NOT NULL) AS spent,
    (SELECT count(*)::int FROM booking_cancel_event) AS events`)
  return [row.state, row.revision, count.spent, count.events]
}
const before = ['confirmed', 2, 0, 0], cancelled = ['cancelled', 3, 1, 1]

test('anything other than the reviewed request changes nothing', () => session(db => withActionFixture(db as never, store, stage, async host => {
  const tools = await host.connect(host.writer)
  assert.ok(tools)
  for (const change of [{ approval: 'other' }, { ref: 'r2' }, { revision: 1 }, { revision: 3 }, { key: 'another' }, { plan: 'other' }]) {
    assert.equal((await tools.call(name, { ...reviewed, ...change })).status, 'denied', JSON.stringify(change))
    assert.equal((await host.nativeCancel(host.reads.keys.staff, { ...reviewed, ...change })).status, 'denied')
  }
  for (const key of [host.reads.keys.member, host.reads.keys.other, host.reads.keys.reader])
    assert.equal((await host.nativeCancel(key, reviewed)).status, 'denied')
  assert.deepEqual(await state(db), before)
  assert.equal((await tools.call(name, reviewed)).status, 'ok')
  assert.deepEqual(await state(db), cancelled)
})))

for (const [what, sql] of [
  ['the sponsor losing the right', "UPDATE booking_cancel_grant SET active=0 WHERE actor='staff1'"],
  ['the account changing', "UPDATE booking_identity SET epoch=2 WHERE person='staff1'"],
  ['a statement failing', "INSERT INTO booking_cancel_event SELECT receipt,operation FROM booking_cancel_event"],
] as const) test(`${what} after the change undoes the whole cancellation`, () => session(async db => {
  let once = true
  const query = (async (text: string, args?: string[]) => {
    const result = await db.query(text, args)
    if (once && text.startsWith('INSERT INTO booking_cancel_event')) { once = false; await db.query(sql) }
    return result
  }) as Query
  await withActionFixture({ query }, store, stage, async host => {
    const tools = await host.connect(host.writer)
    assert.ok(tools)
    const { status } = await tools.call(name, reviewed)
    assert.notEqual(status, 'ok')
    assert.equal(once, false, 'the change had been made')
    // The loss was made inside the same step, so it is undone too, and the same request can then succeed once.
    assert.deepEqual(await state(db), before)
    assert.equal((await tools.call(name, reviewed)).status, 'ok')
    assert.deepEqual(await state(db), cancelled)
  })
  assert.equal(await left(db), 0)
}))

test('a lost connection keeps nothing', async () => {
  await assert.rejects(session(db => withActionFixture(db as never, store, stage, async host => {
    const { rows: [{ pid }] } = await db.query('SELECT pg_backend_pid() AS pid')
    assert.equal((await host.nativeCancel(host.reads.keys.staff, reviewed)).status, 'ok')
    const other = await connect('postgres', admin)
    await other.query('SELECT pg_terminate_backend($1)', [pid]); await other.end()
    await db.query('SELECT 1')
  })))
  await session(async db => assert.equal(await left(db), 0))
})

// The same SQL and locks on tables that stay, so that two connections meet at one reservation. Only what makes and ends the
// temporary ones is replaced: the tables and their rows are there already, and an attempt that isn't refused is committed.
const seeded = ['booking_source', 'booking_identity', 'booking_summary', 'booking_cancel_review']
async function shared(db: PgClient) {
  await db.query('DROP SCHEMA IF EXISTS shared CASCADE; CREATE SCHEMA shared AUTHORIZATION booking_check')
  const first = await connect('booking_check', limited)
  try { await withActionFixture(kept(first, true), store, stage, async () => {}) } finally { await first.end() }
}
function kept(db: PgClient, making = false, end = 'COMMIT') {
  return { query: (async (text: string, args?: string[]) => {
    const sql = text.trim(), table = /^INSERT INTO (\w+)/.exec(sql)?.[1]
    if (sql === 'ROLLBACK') return db.query(end)
    if (sql.startsWith('SET LOCAL search_path')) return db.query('SET LOCAL search_path = shared, pg_catalog')
    if (/CREATE TEMP TABLE/.test(sql)) return making ? db.query(sql.replace('CREATE TEMP TABLE', 'CREATE TABLE').replace(/ON COMMIT DROP$/, '')) : { rows: [] }
    if (!making && seeded.includes(table!)) return { rows: [] }
    return db.query(text, args)
  }) as Query }
}
const waiting = async (db: PgClient, pid: number) => {
  for (let i = 0; i < 40; i++) {
    if ((await db.query("SELECT wait_event_type AS w FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0]?.w === 'Lock') return
    await delay(50)
  }
  throw Error('Nothing waited')
}
const pidOf = async (db: PgClient) => (await db.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number
async function meeting(run: (watcher: PgClient, one: PgClient, two: PgClient) => Promise<void>) {
  const all = [await connect('postgres', admin), await connect('booking_check', limited), await connect('booking_check', limited)] as const
  try { await shared(all[0]); await all[0].query('SET search_path = shared, pg_catalog'); await run(...all) } finally { for (const db of all) await db.end() }
}

for (const end of ['COMMIT', 'ROLLBACK']) test(`two people cancelling at once make one cancellation when the first ends in ${end}`, () => meeting(async (watcher, one, two) => {
  let second: Promise<{ status: string, output?: unknown }> | undefined
  const first = await withActionFixture(kept(one, false, end), store, stage, async host => {
    const answer = await host.nativeCancel(host.reads.keys.staff, reviewed)
    assert.equal(answer.status, 'ok')
    const pid = await pidOf(two)
    // The staff member's agent, on another connection, with the same reviewed request.
    second = withActionFixture(kept(two), store, stage, async other => (await other.connect(other.writer))!.call(name, reviewed))
    await waiting(watcher, pid)
    return answer.status === 'ok' && answer.output
  })
  const answer = await second!
  assert.equal(answer.status, 'ok')
  const output = answer.output as { receipt: string, replayed: boolean }
  assert.equal(output.replayed, end === 'COMMIT')
  assert.equal(first && output.receipt === first.receipt, end === 'COMMIT', 'the same receipt only when the first was kept')
  assert.deepEqual(await state(watcher), cancelled)
}))

test('taking the right away waits for a cancellation under way, and stops the next one', () => meeting(async (watcher, one, two) => {
  let taken: Promise<unknown> | undefined
  await withActionFixture(kept(one), store, stage, async host => {
    assert.equal((await host.nativeCancel(host.reads.keys.staff, reviewed)).status, 'ok')
    const pid = await pidOf(two)
    taken = two.query("UPDATE shared.booking_identity SET active=0 WHERE person='staff1'")
    await waiting(watcher, pid)
  })
  await taken
  assert.deepEqual(await state(watcher), cancelled)
  await withActionFixture(kept(one), store, stage, async host =>
    assert.notEqual((await host.nativeCancel(host.reads.keys.staff, reviewed)).status, 'ok', 'not even the earlier receipt'))
}))
