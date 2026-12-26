// Runs only inside guard.py's temporary source join.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { generate, planProject, checkRegistration } from '@wiblet/plugin-kit'
import { installOff, captureStoredPackage } from './internal/plugin/store.mts'
import { declarationReview, offInspection } from './apps/server/src/off-inspection.ts'
import { inspectionNames } from './apps/admin/src/agent-permissions.ts'

const here = process.argv[2]
const { digest } = await import(join(here, 'calendar.mts'))
mkdirSync('store', { mode: 0o700 })
const pin = await installOff('store', 'snapshot', digest)
assert.equal(pin.state, 'off')
const captured = await captureStoredPackage('store', digest)
const files = captured.files
const plugin = declarationReview(captured, 'bookings.calendar')
assert.ok(plugin)
const plan = planProject([files])
const { report } = generate(files)
assert.deepEqual(report.mcp.excluded, [{ id: 'bookings.calendar', reason: 'unsupported' }])
assert.deepEqual(report.mcp.tools, [])
assert.deepEqual(report.mcp.candidates, [])
const selection = { mode: 'granular', stage: 'test', operations: [...inspectionNames], plugin }
let owner = true
let current = true
// Synthetic answers only at the persistence seam. The actual central code checks
// stage, sponsor, selection and the package captured from the ordinary off store.
const host = { transact: run => run(async (sql, args) => {
  if (sql.includes('SELECT r.permissions') && args.join() === 'agent,demo') return JSON.stringify(selection)
  if (sql.includes('jsonb_build_object') && args.join() === 'demo,agent')
    return current ? JSON.stringify({ sponsor: 'owner', selection }) : null
  if (sql.includes('FROM releases.destinations') && args.join() === 'demo,test') return 'test'
  if (sql.includes('hold_delegation') && args.join() === 'agent') return ''
  if (sql.includes('releases.owns') && args.join() === 'demo,test,owner') return 't'
  if (sql.includes('installation.inventory') && args.join() === 'owner') return String(owner)
  throw Error('Unknown host query')
}) }
const inspection = offInspection(host, 'demo', 'agent', 'store')
assert.deepEqual(await inspection.list(), [...inspectionNames])
const find = () => inspection.call({ name: 'core_plugin_operations_find_v1', args: {} })
const actual = await find()
assert.deepEqual(checkRegistration([files], [], plan.lock, actual), { format: 1, compatible: true, registered: false })
assert.equal(actual.operations.length, 1)
assert.equal(actual.operations[0].status, 'off')
assert.throws(() => checkRegistration([files], [], plan.lock, { ...actual, operations: [] }))
owner = false
assert.deepEqual(await inspection.list(), [])
owner = true
current = false
assert.equal((await find()).status, 'denied')
console.log('Central owner, sponsor and exact declaration checked. SDK matched OFF. No executable tools.')

// Separate application-owned registration rehearsal. Never map the read-only
// installed pin to these proposed effects or expose them as installed routes.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { registeredService, resourceInventory, inventory } from './issuer/internal/operations/registration.mts'
const { provision, approve } = await import(join(here, 'stage.mts'))
const { validInput, inventory: proposal } = await import(join(here, '../../docs/plugins/bookings/contract.mts'))
const { query, stageScreen, sample } = await import(join(here, 'calendar.mts'))
const db = new DatabaseSync('guard.sqlite')
provision(db)
const { prepareRegistration, bindStage, sourceRevision } = await import(join(here, 'registered.mts'))
prepareRegistration(db)
import { testOwnerSponsor } from './issuer/apps/server/src/releases/stage-contributors.ts'
db.exec(`INSERT INTO sessions VALUES('reviewer','staff','review-owner','demo','test',1);
  INSERT INTO principals VALUES('review-owner','demo','test',1);
  INSERT INTO owners VALUES('review-owner');
  INSERT INTO rights SELECT 'review-owner',operation,3,1,101 FROM rights WHERE person='p1';
  INSERT INTO delegates VALUES
    ('root-key','review-owner','owner-v1','101',0,'demo',NULL),
    ('parent-key','review-owner','owner-v1','never',0,'demo','root-key'),
    ('review-key','review-owner','owner-v1','never',0,'demo','parent-key');
  CREATE TABLE authority_epochs(owner TEXT,credentials TEXT);
  INSERT INTO authority_epochs VALUES('1','1');`)
// The assembler validates ordered effective lifetimes. Translate only its two storage
// reads, using synthetic epochs and the same SQLite writer lock as the service.
async function fromIssuer(tx, scope) {
  const { site, stage, agent } = scope
  const sponsor = await testOwnerSponsor(async (sql, args) => {
    assert.ok(tx.isTransaction)
    if (sql.includes('SELECT d.sponsor FROM drafts.delegations')) {
      assert.deepEqual(args, [agent, site])
      return tx.prepare("SELECT creator FROM delegates WHERE actor=? AND site=? AND preset='owner-v1' AND site='demo'")
        .get(agent, site)?.creator
    }
    assert.equal(sql, 'SELECT held_owner_chain($1,$2,$3) WHERE installation.site()=$1')
    const [place, human, actor] = args
    assert.equal(place, site)
    assert.equal(actor, agent)
    if (!tx.prepare('SELECT 1 FROM owners WHERE person=?').get(human)) return null
    const rows = tx.prepare(`WITH RECURSIVE chain AS (
      SELECT * FROM delegates WHERE actor=?
      UNION SELECT d.* FROM chain c JOIN delegates d ON d.actor=c.issuer
    ) SELECT * FROM chain`).all(actor)
    const links = []
    let issuer = null, ceiling = Infinity
    while (links.length < rows.length) {
      const row = rows.find(d => d.issuer === issuer)
      if (!row || row.site !== place || row.creator !== human || row.ended || row.preset !== 'owner-v1') return null
      if (row.deadline !== 'never') ceiling = Math.min(ceiling, Number(row.deadline))
      links.push({ agent: row.actor, issuer, expires: ceiling === Infinity ? 'never' : ceiling })
      issuer = row.actor
    }
    const epochs = tx.prepare('SELECT owner,credentials,tick AS at FROM authority_epochs CROSS JOIN clock').get()
    return JSON.stringify({ ...epochs, links })
  }, site, agent)
  if (!sponsor || sponsor !== scope.sponsor) return
  return bindStage(tx, { site, stage, agent, sponsor, preset: 'owner-v1' })
}
const hash = data => createHash('sha256').update(data).digest('hex')
const revision = hash(JSON.stringify([sourceRevision, hash(readFileSync(join(here, 'guard.check.mjs')))]))
const effects = { calendar: 'read', capacity: 'act', cancel: 'act', export: 'export', erase: 'remove' }
const bindings = Object.entries(effects).map(([key, kind]) => ({
  owner: 'synthetic-stage', id: 'sample.bookings.' + key, revision, major: 1, kind,
  purpose: proposal['bookings.' + key].label, target: 'stage-record',
  input: key + '.input.v1', output: key + '.output.v1', errors: 'calendar.errors.v1',
  checks: ['current-sponsor', 'current-staff', 'current-operation'],
  preconditions: kind === 'read' ? [] : ['approved-input', 'revision'],
  retry: kind === 'read' ? 'read' : 'same-key', retention: 'temporary rehearsal',
  jobs: 'none', preview: null, reverse: null, verify: 'sample.bookings.calendar', guide: 'docs/plugins/bookings/README.md',
}))
const registry = resourceInventory(bindings)
const principal = { installation: 'scratch', workspace: 'example', destination: 'local',
  site: 'demo', stage: 'test', sponsor: 'review-owner', agent: 'review-key', resource: 'gallery',
  restrictions: hash('single synthetic gallery'), source: { kind: 'plugin', packageDigest: revision, binding: 'synthetic-stage' } }
const saved = registry.review(principal, 'full', inventory(bindings).descriptors, null)
assert.ok(saved)
let context = principal
let withdrawAfterRun = false
const hold = async run => {
  db.exec('BEGIN IMMEDIATE')
  let checks = 0
  try {
    const reply = await run({ transaction: db, scope: context, saved, now: () => 100,
      allowed: async descriptor => {
        checks++
        const name = descriptor.name.slice('sample_'.length)
        return owner && current && !(withdrawAfterRun && checks > 1) &&
          !!(await fromIssuer(db, context))?.list('MCP').some(tool => tool.name === name)
      } })
    db.exec('COMMIT')
    return reply
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
  }
}
current = true
let calendar
const readScreen = async () => {
  const read = await calendar.call(hold, query)
  const page = sample()
  page.person = page.grant.person = principal.sponsor
  return read.status === 'ok' ? stageScreen(page, read.output) : undefined
}
for (const binding of bindings) {
  const id = binding.id.slice('sample.'.length)
  const key = id.split('.')[1]
  const registered = registeredService(binding, {
    decode: value => validInput(id, value) ? value : undefined,
    run: async (tx, scope, body) => (await fromIssuer(tx, scope))?.call('MCP', id, 1, body) ?? { error: 'denied' },
    project: output => 'error' in output ? { error: output.error } : output,
  })
  // Keep the host's final authority check for definite domain responses.
  // A failed projection would instead signal uncertain execution to the host.
  const service = {
    discover: registered.discover,
    async call(transaction, input) {
      const reply = await registered.call(transaction, input)
      if (reply.status !== 'ok' || !('error' in reply.output)) return reply
      const error = reply.output.error
      if (error === "outcome-unknown") return { status: "unknown" }
      return { status: ['denied', 'invalid', 'stale', 'full', 'key-conflict'].includes(error) ? error : 'unavailable' }
    },
  }
  if (key === 'calendar') calendar = service
  assert.equal((await service.discover(hold)).name, binding.id.replaceAll('.', '_') + '_v1')
  const body = key === 'calendar' ? query : {
    ref: key === 'capacity' ? 's1' : key === 'erase' ? 'r2' : 'r1',
    revision: key === 'export' ? 2 : 1, key, plan: 'plan-' + key, approval: 'approval-' + key,
    ...(key === 'capacity' ? { capacity: 4 } : key === 'export' ? { columns: ['state'] } : {}),
  }
  if (key !== 'calendar') {
    const snapshot = () => ['slots', 'records', 'approvals', 'outcomes', 'events', 'downloads', 'audit_log']
      .map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())
    const initial = snapshot()
    assert.deepEqual(await service.call(hold, body), { status: 'denied' })
    assert.deepEqual(snapshot(), initial)
    approve(db, id, body, 'reviewer')
    const reviewed = snapshot()
    assert.deepEqual(await service.call(hold, { ...body, approval: 'other' }), { status: 'denied' })
    assert.deepEqual(snapshot(), reviewed)
  }
  for (const patch of [{ agent: 'other' }, { sponsor: 'other' }, { stage: 'dev' }, { site: 'other' },
    { restrictions: hash('expanded') }, { source: { ...principal.source, packageDigest: hash('different') } }, { source: { ...principal.source, binding: 'other' } }]) {
    context = { ...principal, ...patch }
    assert.equal(await service.discover(hold), undefined)
    assert.equal((await service.call(hold, body)).status, 'denied')
  }
  context = principal
  const before = db.prepare('SELECT count(*) n FROM events').get().n
  withdrawAfterRun = true
  assert.equal((await service.call(hold, body)).status, 'denied')
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, before)
  withdrawAfterRun = false
  if (key === 'capacity') {
    const lost = async run => {
      await hold(run)
      throw Error('acknowledgement lost after commit')
    }
    assert.deepEqual(await service.call(lost, body), { status: 'unknown' })
    assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, before + 1)
  }
  const result = await service.call(hold, body)
  assert.equal(result.status, 'ok')
  if (key === 'calendar' || key === 'cancel') {
    const view = await readScreen()
    assert.deepEqual(view.props.lines.map(line => line.id), ['r1'])
    assert.equal(view.props.lines[0].state, key === 'calendar' ? 'confirmed' : 'cancelled')
    assert.doesNotMatch(JSON.stringify(view.result), /r2|member|capacity/)
  }
  if (key !== 'calendar') {
    assert.equal(result.output.replayed, key === 'capacity')
    assert.deepEqual((await service.call(hold, body)).output, { ...result.output, replayed: true })
  }
}
assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 4)
assert.equal(db.prepare('SELECT count(*) n FROM approvals WHERE used=1').get().n, 4)
assert.equal(db.prepare("SELECT count(*) n FROM audit_log WHERE actor='review-key' AND principal='review-owner'").get().n, 4)
db.exec("UPDATE delegates SET deadline='100' WHERE actor='root-key'")
db.exec('BEGIN IMMEDIATE')
try { assert.equal(await fromIssuer(db, principal), undefined) }
finally { db.exec('ROLLBACK') }
assert.equal(await readScreen(), undefined)
db.exec("UPDATE delegates SET deadline='101' WHERE actor='root-key'")
assert.ok(await readScreen())
db.exec("DELETE FROM owners WHERE person='review-owner'")
assert.equal(await readScreen(), undefined)
current = false
assert.equal(await readScreen(), undefined)
db.close()
console.log('Five isolated central registrations. Four writes, post-check rollback and exact replay. Source', revision)
