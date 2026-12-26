// Synthetic Test exercise only. No listener, credential input from an operation, or live activation.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { defineOperation, composeOperations, operationTools } from '../../apps/server/src/mcp/dispatch.ts'
import { type Binding, withInputSchema } from '../operations/catalogue.mts'
import { inventory, resourceInventory, type ResourceScope } from '../operations/registration.mts'
import { operationEngine } from '../plugin/operations.mts'
import { reopenOff } from '../plugin/store.mts'
import { withCredentialFixture } from './credential.mts'
import { fields } from './stage.mts'
import { type Proposal, validInput } from '../../docs/plugins/bookings/contract.mts'

type Client = Parameters<typeof withCredentialFixture>[0]
type Request = Proposal['bookings.cancel']['input']
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const pin = Object.freeze({ id: 'bookings', publisher: 'sample', version: '0.3.0',
  digest: 'ecb81c29ef80e8f4c9d08ce9f0ed6e72ad2e022af4530641c325c8900db04d4d' })
const revision = hash(pin.digest + readFileSync(import.meta.filename, 'utf8'))
const actor = { installation: 'scratch', workspace: 'fixture', site: 'demo', stage: 'test',
  sponsor: 'staff1', agent: 'cancel-agent', client: 'test-cancel', grant: 'r1-cancellation' } as const
const scope: ResourceScope = { ...actor, destination: 'local', resource: 'gallery',
  restrictions: hash('r1:confirmed:cancelled'), source: { kind: 'plugin', packageDigest: pin.digest, binding: revision } }
const schema = { type: 'object', additionalProperties: false, properties: fields['bookings.cancel'],
  required: Object.keys(fields['bookings.cancel']) } as const
const binding: Binding = { owner: 'synthetic-stage', id: 'sample.bookings.cancel', major: 1, kind: 'act',
  revision, target: 'stage-record', purpose: 'Cancel one reviewed Test reservation',
  input: 'cancel.input.v1', output: 'cancel.output.v1', errors: 'calendar.errors.v1',
  checks: ['current-sponsor','stage','record','source'], preconditions: ['approval','revision'],
  retry: 'same-key', retention: 'temporary', jobs: 'none', preview: null, reverse: null,
  verify: 'sample.bookings.calendar', guide: 'docs/plugins/bookings/README.md' }
const bindings = [withInputSchema(binding, schema)]
const [descriptor] = inventory(bindings).descriptors
const saved = resourceInventory(bindings).review(scope, 'granular', [descriptor], null)
export const reviewed = Object.freeze({ ref: 'r1', revision: 2, key: 'test-cancel-attempt', plan: 'plan-r1', approval: 'approve-r1' })
const proof = (q: Request) => hash(JSON.stringify([descriptor.fingerprint, q.ref, q.revision, q.key, q.plan, q.approval]))
const denied = { status: 'denied' } as const
class Withdrawn extends Error {}

export async function withActionFixture<T>(db: Client, management: string, stage: string,
    run: (host: Awaited<ReturnType<typeof actions>> & { reads: Reads }) => Promise<T>) {
  return withCredentialFixture(db, management, async reads => {
    const lifetime = { open: true }
    try {
      const calls = await actions(db, management, stage, lifetime, reads)
      return await run({ ...calls, reads })
    } finally { lifetime.open = false }
  })
}

type Reads = Parameters<Parameters<typeof withCredentialFixture>[2]>[0]
async function actions(db: Client, management: string, stage: string, lifetime: { open: boolean }, reads: Reads) {
  const staff = reads.keys.staff
  if (realpathSync(management) === realpathSync(stage)) throw Error('Separate stores required')
  const writer = randomBytes(32).toString('base64url')
  async function source() {
    const [admin, bridge] = await Promise.all([reopenOff(management, pin), reopenOff(stage, pin)])
    if (!isDeepStrictEqual(admin.files, bridge.files)) throw Error('Source changed')
    return operationEngine({ site: actor.site, stage: actor.stage, pin }, [bridge.files], [])
  }
  const engine = await source()
  await db.query(`CREATE TEMP TABLE booking_cancel_grant (
    fingerprint text PRIMARY KEY, actor text, client_id text, grant_id text, operation_pin text, active integer
  ) ON COMMIT DROP`)
  await db.query(`CREATE TEMP TABLE booking_cancel_review (
    proof text PRIMARY KEY, receipt text UNIQUE, performed_by text
  ) ON COMMIT DROP`)
  await db.query(`CREATE TEMP TABLE booking_cancel_event (receipt text PRIMARY KEY, operation text) ON COMMIT DROP`)
  for (const [key, id] of [[staff,actor.sponsor], [writer,actor.agent]]) {
    await db.query('INSERT INTO booking_cancel_grant VALUES($1,$2,$3,$4,$5,1)',
      [hash(key), id, actor.client, actor.grant, descriptor.fingerprint])
  }
  // The test host alone seeds a separately reviewed exact request.
  await db.query('INSERT INTO booking_cancel_review(proof) VALUES($1)', [proof(reviewed)])

  async function current(key: string, id: string, q?: Request) {
    if (!lifetime.open || typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) return false
    try { await source(); if (!await reads.native(staff)) return false } catch { return false }
    const { rows } = await db.query(`SELECT g.actor FROM booking_cancel_grant g
      JOIN booking_cancel_grant sponsor ON sponsor.fingerprint=$1 AND sponsor.actor='staff1'
        AND sponsor.operation_pin=g.operation_pin AND sponsor.active=1
      JOIN booking_access a ON a.fingerprint=$1 JOIN booking_identity i
      ON i.person=a.person AND i.realm=a.realm AND i.epoch=a.epoch
      JOIN booking_source s ON s.site=a.site AND s.stage=a.stage AND s.generation=a.generation
      WHERE g.fingerprint=$2 AND g.actor=$3 AND g.client_id=$4 AND g.grant_id=$5
      AND g.operation_pin=$6 AND g.active=1 AND a.person='staff1' AND a.realm='staff'
      AND a.permission='calendar' AND a.active=1 AND i.active=1
      AND a.expires>CAST(EXTRACT(EPOCH FROM clock_timestamp()) AS bigint)
      AND s.site='demo' AND s.stage='test' AND s.generation=3 AND s.policy='offline'
      AND s.enabled=1 AND s.provider_count=0 FOR SHARE`,
      [hash(staff), hash(key), id, actor.client, actor.grant, descriptor.fingerprint])
    if (rows.length !== 1 || !lifetime.open) return false
    if (!q) return true
    const approval = await db.query(`SELECT h.proof FROM booking_cancel_review h JOIN booking_summary r ON r.ref=$2
      WHERE h.proof=$1 AND r.site='demo' AND r.stage='test' AND r.generation=3 AND r.slot='s1'
      AND (h.receipt IS NOT NULL OR (r.state='confirmed' AND r.revision=$3)) FOR UPDATE`, [proof(q), q.ref, String(q.revision)])
    return approval.rows.length === 1
  }
  let busy = false
  async function held<R>(work: () => Promise<R>) {
    if (!lifetime.open || busy) throw Error('Test transaction unavailable')
    busy = true
    try {
      await db.query('SAVEPOINT credential_action')
      try {
        const result = await work()
        await db.query('RELEASE SAVEPOINT credential_action')
        return result
      } catch (error) {
        await db.query('ROLLBACK TO SAVEPOINT credential_action')
        await db.query('RELEASE SAVEPOINT credential_action')
        throw error
      }
    } finally { busy = false }
  }
  async function cancel(id: string, q: Request) {
    const plan = engine.plan({ site: actor.site, stage: actor.stage, pin, enabled: true, operation: 'bookings.cancel',
      kind: 'person', actor: actor.sponsor, rights: ['handle'], table: 'reservations',
      rows: new Set(['r1']), columns: ['state'], view: 'standard' },
      JSON.stringify({ operation: 'bookings.cancel', input: { ref: q.ref, version: q.revision, key: q.key, state: 'cancelled' } }))
    if (plan.kind !== 'change' || plan.target !== 'reservations' || plan.patch?.[0] !== 'state' ||
        plan.patch[1] !== 'cancelled') throw Error('Unexpected operation plan')
    const prior = (await db.query('SELECT receipt FROM booking_cancel_review WHERE proof=$1 FOR UPDATE', [proof(q)])).rows[0]
    if (typeof prior?.receipt === 'string') return { receipt: prior.receipt, replayed: true, ref: q.ref, revision: q.revision + 1 }
    const changed = await db.query(`UPDATE booking_summary SET state=$1,revision=revision+1
      WHERE site='demo' AND stage='test' AND generation=3 AND ref=$2 AND slot='s1'
      AND revision=$3 AND state='confirmed' RETURNING revision`, [plan.patch[1], plan.ref, String(plan.version)])
    if (changed.rows.length !== 1) throw Error('Reservation changed')
    const receipt = randomUUID()
    const spent = await db.query(`UPDATE booking_cancel_review SET receipt=$1,performed_by=$2
      WHERE proof=$3 AND receipt IS NULL RETURNING proof`, [receipt, id, proof(q)])
    if (spent.rows.length !== 1) throw Error('Approval unavailable')
    await db.query("INSERT INTO booking_cancel_event VALUES($1,'bookings.cancel')", [receipt])
    return { receipt, replayed: false, ref: q.ref, revision: q.revision + 1 }
  }
  async function connect(key: string) {
    const op = defineOperation({
      binding, inputSchema: schema,
      decode: raw => validInput('bookings.cancel', raw) ? raw as Request : undefined,
      async hold(_principal, _descriptor, target, use) {
        return held(() => use({ transaction: db, scope, saved, grant: actor.grant, client: actor.client, now: Date.now,
          allowed: async d => d.fingerprint === descriptor.fingerprint &&
            current(key, actor.agent, target.action === 'call' ? target.input : undefined) }))
      },
      run: async (_db, _scope, q) => cancel(actor.agent, q), project: result => result,
    })
    return operationTools(composeOperations([op], []), async () => await current(key, actor.agent) ? actor : null)
      .resolve({ creatorId: actor.sponsor, grantId: actor.grant, clientId: actor.client })
  }
  return { writer, connect, async nativeCancel(key: string, raw: unknown) {
    const q = structuredClone(raw) as Request
    try {
      return await held(async () => {
        if (!validInput('bookings.cancel', q) || !await current(key, actor.sponsor, q)) return denied
        const output = await cancel(actor.sponsor, q)
        if (!await current(key, actor.sponsor, q)) throw new Withdrawn()
        return { status: 'ok' as const, output }
      })
    } catch (error) { return error instanceof Withdrawn ? denied : { status: 'unavailable' } as const }
  } }
}

// Future allocated proof. Uses the same outer rollback as the credential reader.
export async function proveActionFixture(client: Client, management: string, stage: string) {
  return withActionFixture(client, management, stage, async ({ reads, connect, writer, nativeCancel }) => {
    const tools = await connect(writer)
    if (!tools || await connect(reads.keys.reader) || await connect(reads.keys.member) ||
        (await tools.list()).length !== 1) throw Error('Unexpected capability')
    const reject = await tools.call(descriptor.name, { ...reviewed, approval: 'other' })
    if (reject.status !== 'denied') throw Error('Unapproved cancellation')
    const response = await tools.call(descriptor.name, reviewed)
    const retry = await nativeCancel(reads.keys.staff, reviewed)
    if (retry.status !== 'ok' || !retry.output.replayed || response.status !== 'ok' ||
        !isDeepStrictEqual(response.output, { ...retry.output, replayed: false })) throw Error('Receipt mismatch')
    const own = await reads.mine(reads.keys.member)
    const view = await reads.native(reads.keys.staff)
    if (own.status !== 'ok' || own.rows[0]?.state !== 'cancelled' || view?.props.lines[0]?.state !== 'cancelled')
      throw Error('Incorrect current state')
    const events = await client.query('SELECT receipt FROM booking_cancel_event')
    if (events.rows.length !== 1 || events.rows[0].receipt !== retry.output.receipt) throw Error('Event mismatch')
    await client.query("UPDATE booking_cancel_grant SET active=0 WHERE actor='staff1'")
    if ((await tools.call(descriptor.name, reviewed)).status !== 'denied') throw Error('Replay after withdrawal')
    return { operation: descriptor.name, source: pin.digest, revision, state: 'off', events: 1 }
  })
}
