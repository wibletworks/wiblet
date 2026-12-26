// Offline fixture only. No connection factory, route, provider port or installation activation.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { reopenOff } from '../plugin/store.mts'
import { inventory, resourceInventory, type ResourceScope } from '../operations/registration.mts'
import { withInputSchema, type Binding } from '../operations/catalogue.mts'
import { composeOperations, defineOperation, operationTools } from '../../apps/server/src/mcp/dispatch.ts'
import { digest, query, sample, stageScreen } from './calendar.mts'
import { fields } from './stage.mts'
import { sourceRevision } from './registered.mts'

type Client = { query(sql: string, args?: string[]): Promise<{ rows: Record<string, unknown>[] }> }
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const ddl = readFileSync(new URL('credential.sql', import.meta.url), 'utf8')
const revision = hash(sourceRevision + ddl + readFileSync(import.meta.filename, 'utf8'))
const expected = { id: 'bookings', publisher: 'sample', version: '0.1.0', digest }
const { cursor: _cursor, ...windowFields } = fields['bookings.calendar']
const schema = { type: 'object', additionalProperties: false, properties: { ...windowFields, limit: { const: query.limit } },
  required: Object.keys(windowFields) } as const
const binding: Binding = {
  owner: 'synthetic-stage', id: 'sample.bookings.calendar', kind: 'read', target: 'stage-record', major: 1,
  revision, purpose: 'Read the authorised Test gallery calendar', input: 'calendar.input.v1',
  output: 'calendar.output.v1', errors: 'calendar.errors.v1', checks: ['credential','stage','source','row'],
  preconditions: [], retry: 'read', retention: 'temporary', jobs: 'none', preview: null,
  verify: 'sample.bookings.calendar', reverse: null, guide: 'docs/plugins/bookings/README.md',
}
const bindings = [withInputSchema(binding, schema)]
const [descriptor] = inventory(bindings).descriptors
const principal = { installation: 'scratch', workspace: 'fixture', site: 'demo', stage: 'test',
  sponsor: 'staff1', agent: 'reader', client: 'local-reader', grant: 'calendar-grant' } as const
const scope: ResourceScope = { ...principal, destination: 'local', resource: 'gallery',
  restrictions: hash('s1:r1:summary'), source: { kind: 'plugin', packageDigest: digest, binding: revision } }
const saved = resourceInventory(bindings).review(scope, 'granular', [descriptor], null)
const clock = 'CAST(EXTRACT(EPOCH FROM clock_timestamp()) AS bigint)'
const denied = { status: 'denied' } as const
const roles = {
  member: ['member','m1','mine'], other: ['member','m2','mine'],
  staff: ['staff','staff1','calendar'], reader: ['staff','staff1','delegated-calendar'],
} as const
type Role = keyof typeof roles

// Credentials are generated in memory for this invocation. Only fingerprints enter SQL.
export async function withCredentialFixture<T>(db: Client, store: string,
    run: (host: Awaited<ReturnType<typeof prepare>>) => Promise<T>) {
  let open = true
  const held: Client = { async query(sql, args) {
    if (!open) throw Error('Test transaction closed')
    return db.query(sql, args)
  } }
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL search_path = pg_temp, pg_catalog')
    await db.query("SET LOCAL statement_timeout = '5s'")
    for (const statement of ddl.split(';')) if (statement.trim()) await db.query(statement)
    return await run(await prepare(held, store))
  } finally { open = false; await db.query('ROLLBACK') }
}

async function prepare(db: Client, store: string) {
  const reopened = async () => {
    const source = await reopenOff(store, expected)
    return source.state === 'off' && source.pin.digest === digest && source
  }
  const retained = await reopened()
  if (!retained) throw Error('Missing reviewed Test source')
  await db.query("INSERT INTO booking_source VALUES('demo','test',$1,3,0,'offline',1)", [digest])
  const keys = {} as Record<Role, string>
  for (const role of Object.keys(roles) as Role[]) {
    const [realm, person, permission] = roles[role]
    const key = randomBytes(32).toString('base64url')
    keys[role] = key
    const delegated = role === 'reader'
    await db.query(`INSERT INTO booking_access VALUES($1,$2,$3,1,'demo','test',3,$4,
      $5,$6,$7,$8,${clock}+300,1)`, [hash(key), realm, person, permission,
      delegated ? principal.agent : '', delegated ? principal.client : '', delegated ? principal.grant : '',
      delegated ? descriptor.fingerprint : revision])
  }
  async function verify(key: string, permission: 'mine' | 'calendar' | 'delegated-calendar') {
    if (typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) return
    const delegated = permission === 'delegated-calendar'
    const result = await db.query(`SELECT a.person FROM booking_access a
      JOIN booking_identity i ON i.realm=a.realm AND i.person=a.person AND i.epoch=a.epoch
      JOIN booking_source s ON s.site=a.site AND s.stage=a.stage AND s.generation=a.generation
      WHERE a.fingerprint=$1 AND a.permission=$2 AND a.realm=$3 AND a.active=1 AND i.active=1
      AND a.agent=$4 AND a.client_id=$5 AND a.grant_id=$6 AND a.operation_pin=$7
      AND s.digest=$8 AND s.site='demo' AND s.stage='test' AND s.generation=3
      AND s.enabled=1 AND s.provider_count=0 AND s.policy='offline' AND a.expires>${clock}
      FOR SHARE OF a,i,s`, [hash(key), permission, permission === 'mine' ? 'member' : 'staff',
      delegated ? principal.agent : '', delegated ? principal.client : '', delegated ? principal.grant : '',
      delegated ? descriptor.fingerprint : revision, digest])
    const person = result.rows[0]?.person
    if (typeof person !== 'string' || !person || (permission !== 'mine' && person !== principal.sponsor)) return
    try { if (await reopened()) return person } catch { return }
  }
  async function read(member?: string) {
    const { rows } = await db.query(`SELECT ref,slot,state,revision FROM booking_summary
      WHERE site='demo' AND stage='test' AND generation=3 AND ${member ? 'member=$1' : "slot='s1' AND ref='r1'"}
      ORDER BY ref LIMIT 10 FOR SHARE`, member ? [member] : [])
    return rows.map((row): { ref: string, slot: string, revision: number,
        state: 'held' | 'confirmed' | 'cancelled' | 'expired' } => {
      if (typeof row.ref !== 'string' || typeof row.slot !== 'string' || !Number.isSafeInteger(row.revision) ||
          !(row.state === 'held' || row.state === 'confirmed' || row.state === 'cancelled' || row.state === 'expired'))
        throw Error('Invalid Test projection')
      return { ref: row.ref, slot: row.slot, revision: Number(row.revision), state: row.state }
    })
  }
  async function calendar() {
    return { stage: 'test', asOf: query.from, rows: await read(), slots: [{ ref: 's1', entry: query.entry,
      revision: 1, start: '2030-01-01T09:00:00.000Z', end: '2030-01-01T10:00:00.000Z', zone: 'UTC' }] }
  }
  async function connect(key: string) {
    const op = defineOperation({
      binding, inputSchema: schema,
      decode: value => isDeepStrictEqual(value, query) ? query : undefined,
      async hold(_p, _descriptor, _target, use) {
        return use({ transaction: db, scope, saved, grant: principal.grant, client: principal.client,
          now: Date.now, allowed: async d => d.fingerprint === descriptor.fingerprint &&
            await verify(key, 'delegated-calendar') === principal.sponsor })
      },
      run: calendar, project: result => result,
    })
    const transport = operationTools(composeOperations([op], []), async () => {
      try {
        return await verify(key, 'delegated-calendar') === principal.sponsor ? principal : null
      } catch { return null }
    })
    return transport.resolve({ creatorId: principal.sponsor, clientId: principal.client, grantId: principal.grant })
  }
  return Object.freeze({
    keys: Object.freeze(keys), retained: Object.freeze({ ...retained.pin, state: retained.state }), connect,
    async mine(key: string) {
      const person = await verify(key, 'mine')
      if (!person) return denied
      const rows = await read(person)
      return await verify(key, 'mine') === person ? { status: 'ok' as const, rows } : denied
    },
    async native(key: string) {
      if (!await verify(key, 'calendar')) return
      const data = await calendar()
      return await verify(key, 'calendar') ? stageScreen(sample(), data) : undefined
    },
  })
}

// Called by the allocation owner with an idle dedicated disposable client and private Test store.
// There is intentionally no default connection, environment lookup or service launcher.
export async function proveCredentialFixture(client: Client, store: string) {
  const name = descriptor.name
  function requireCheck(ok: unknown): asserts ok {
    if (!ok) throw Error('Credential fixture failed')
  }
  return withCredentialFixture(client, store, async host => {
    const { reader, staff, member, other } = host.keys
    requireCheck(host.retained.state === 'off' && host.retained.digest === digest)
    const tools = await host.connect(reader)
    requireCheck(tools && await host.connect(member) === null && await host.connect(staff) === null)
    const list = await tools.list()
    requireCheck(list.length === 1 && list[0].name === name && list[0].annotations.readOnlyHint)
    const page = await host.native(staff)
    const response = await tools.call(name, query)
    requireCheck(page && response.status === 'ok' && isDeepStrictEqual(page.result, response.output))
    requireCheck(page.props.lines.length === 1 && page.props.lines[0].id === 'r1')
    requireCheck(!await host.native(reader) && (await host.mine(staff)).status === 'denied')
    for (const [key, ref] of [[member,'r1'], [other,'r2']]) {
      const mine = await host.mine(key)
      requireCheck(mine.status === 'ok' && mine.rows.length === 1 && mine.rows[0].ref === ref)
    }
    await client.query("UPDATE booking_identity SET epoch=2 WHERE realm='member' AND person='m1'")
    requireCheck((await host.mine(member)).status === 'denied' && (await host.mine(other)).status === 'ok')
    await client.query('UPDATE booking_source SET provider_count=1')
    requireCheck((await tools.call(name, query)).status === 'denied' && !await host.native(staff))
    await client.query('UPDATE booking_source SET provider_count=0')
    requireCheck(!(await tools.list()).length)
    const fresh = await host.connect(reader)
    requireCheck(fresh)
    await client.query("UPDATE booking_access SET expires=0 WHERE permission='delegated-calendar'")
    requireCheck((await fresh.call(name, query)).status === 'denied')
    return { source: host.retained.digest, state: host.retained.state, operation: name, revision }
  })
}
