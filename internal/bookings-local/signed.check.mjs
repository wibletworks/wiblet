// Disposable Test channel only. All identities, keys and decisions die with guard.py.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { planProject, validatePlugins } from '@wiblet/plugin-kit'
import { captureStoredPackage } from './internal/plugin/store.mts'
import { inspectProjectPlugins, readProjectPluginLock } from './internal/plugin/project-lock.mts'
import { heldOwnerSponsor } from './creator/apps/server/src/agent-stage-grants.ts'
import { newPair } from './channel/internal/bridge/link.ts'
import { requestAcquisition } from './channel/tools/plugin-sdk/acquisition.mts'
import { ownerReview, prepareOff } from './channel/tools/plugin-sdk/off-transaction.mts'
import { inspectionFingerprint } from './channel/tools/plugin-sdk/paired-off.mts'
import { issueOwnerChange, receiveOwnerChange } from './channel/tools/plugin-sdk/owner-channel.mts'

const digest = '25829147ca074e39cbeb48828d17ba8752df9aa1137b23bec8f0ebd8578b97e6'
const { files, pin } = await captureStoredPackage('store', digest)
const { lock } = planProject([files])
const { source, id } = lock.plugins[0]
const sourcePin = createHash('sha256').update(JSON.stringify(lock)).digest('hex')
const host = { inspectProjectPlugins, readProjectPluginLock, planProject, isAddress: () => false }
const scope = { site: 'example', stage: 'test', database: randomUUID(), epoch: 3, generation: 1 }
const input = { scope, manifest: JSON.stringify(lock), configuredGit: [], inventory: [],
  captures: [{ id, source, sourcePin, files, origin: 'source' }] }
const repositories = new Map()
const { identity: request } = requestAcquisition(host, input, repositories)
const now = () => Math.floor(Date.now() / 1000)
const issued = now(), installation = randomUUID()
const newJob = () => createHash('sha256').update(JSON.stringify(
  ['wiblet-test-intent/v1', installation, randomUUID(), issued, request])).digest('hex')
let job = newJob()
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const owner = { id: 'creator', current: true, publicKey }
const locked = { input, repositories, owner, now,
  job: { id: job, issued, expires: issued + 300, state: 'pending-owner', request } }
const review = { installation, site: scope.site, owner: owner.id, database: scope.database,
  epoch: scope.epoch, generation: 2, admin: newPair().public, bridge: newPair().public,
  ownerSpki: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
  policy: 1, sourcePin, request, pin, operations: ['bookings.schedule'], expires: locked.job.expires }
const fingerprint = inspectionFingerprint(review)
const binding = { review, job, signal: new AbortController().signal }

// The physical database is private to this run. The SDK never receives a caller-supplied path.
const path = 'signed.sqlite'
let db = new DatabaseSync(path)
db.exec(`
  CREATE TABLE authority(creator TEXT, still_owner INT, decision TEXT);
  INSERT INTO authority VALUES('creator',1,'pending');
  CREATE TABLE delegates(agent TEXT PRIMARY KEY, creator TEXT, preset TEXT, deadline TEXT);
  INSERT INTO delegates VALUES('full','creator','owner-v1','never'),
    ('limited','creator','granular','never'), ('ended','creator','owner-v1','ended');
  CREATE TRIGGER end_owner_grants AFTER UPDATE OF still_owner ON authority
    WHEN NEW.still_owner=0 BEGIN
      UPDATE delegates SET deadline='ended' WHERE creator=OLD.creator AND preset='owner-v1';
      UPDATE authority SET decision='pending';
    END;
  CREATE TABLE receipt(job TEXT PRIMARY KEY, fingerprint TEXT, digest TEXT, generation INT, state TEXT);
  CREATE TABLE package(path TEXT PRIMARY KEY, bytes BLOB);
  CREATE TABLE withdrawal(job TEXT PRIMARY KEY);
`)
// Translate just the pinned sponsor queries to this synthetic persistence boundary.
// No-expiry is explicit and only applies to delegation, never to owner proofs.
async function sponsor(agent) {
  let held = false
  return heldOwnerSponsor(async (sql, args) => {
    if (sql === 'SELECT hold_delegation($1)') {
      assert.deepEqual(args, [agent])
      assert.ok(db.isTransaction)
      held = true
      return
    }
    assert.ok(held && sql.includes('r.owner_v1') && sql.includes('releases.owns'))
    assert.deepEqual(args, [scope.site, agent])
    return db.prepare(`SELECT d.creator FROM delegates d JOIN authority a ON a.creator=d.creator
      WHERE d.agent=? AND d.preset='owner-v1' AND d.deadline='never' AND a.still_owner=1`).get(agent)?.creator
  }, scope.site, agent)
}
async function transaction(run) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = await run()
    db.exec('COMMIT')
    return result
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
  }
}
const current = () => db.prepare('SELECT * FROM authority').get()
const receipt = () => db.prepare('SELECT * FROM receipt WHERE job=? AND fingerprint=?').get(job, fingerprint)
const count = () => db.prepare('SELECT count(*) n FROM package').get().n
function loseCreator() {
  // A real competing writer, without the owner key or a channel proof.
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    import {DatabaseSync} from 'node:sqlite'
    const db = new DatabaseSync('signed.sqlite')
    try {
      db.exec('PRAGMA busy_timeout=0; UPDATE authority SET still_owner=0')
      console.log('revoked')
    } catch (e) {
      if (e.errcode !== 5) throw e
      console.log('busy')
    } finally { db.close() }
  `], { encoding: 'utf8' }).trim()
}

await transaction(async () => {
  assert.equal(await sponsor('full'), 'creator')
  for (const agent of ['limited', 'ended', 'missing']) assert.equal(await sponsor(agent), null)
})
const decision = action => ({ stage: 'test', action, fingerprint, job, epoch: review.epoch })
const session = { id: 'test-session', actor: owner.id, name: 'Example' }
let approval
let lastMessage
async function issue(action, mode = 'normal') {
  const issuer = { ...binding,
    auth: {
      current: async () => session, site: async () => scope.site,
      held: () => ({ transact: run => run(async (sql, args) => {
        assert.equal(sql, 'SELECT installation.off_pending($1,$2,$3,$4)')
        assert.deepEqual(args, [session.id, owner.id, scope.site, request])
        return installation
      }) }),
    },
    heldDecision: async () => {
      const a = current()
      if (a.creator === owner.id && a.still_owner === 1 && a.decision === action) return decision(action)
    },
    signOwner: async bytes => sign(null, bytes, privateKey),
    sendOnce: async message => {
      lastMessage = structuredClone(message)
      if (mode === 'race') assert.equal(loseCreator(), 'revoked')
      const reply = await receiveOwnerChange({ ...binding, commit: commitChange }, message)
      if (mode === 'lost') throw Error('acknowledgement lost')
      return reply
    },
  }
  return issueOwnerChange(issuer, action)
}
async function commitChange(message) {
  return transaction(async () => {
    const a = current()
    if (a.creator !== owner.id || a.still_owner !== 1 || a.decision !== message.action ||
        message.job !== job || message.fingerprint !== fingerprint || now() >= review.expires) return false
    if (db.prepare('SELECT 1 FROM withdrawal WHERE job=?').get(job)) return false
    if (message.action === 'withdraw-off') {
      db.prepare('INSERT INTO withdrawal VALUES(?)').run(job)
      return true
    }
    if (receipt() || !approval) return false
    const write = prepareOff(host, locked, approval)
    assert.equal(write.additions.length, 1)
    const [addition] = write.additions
    assert.equal(addition.record.digest, digest)
    assert.equal(addition.record.state, 'off')
    assert.equal(write.nextGeneration, review.generation)
    assert.equal(loseCreator(), 'busy')
    for (const [name, bytes] of addition.files) db.prepare('INSERT INTO package VALUES(?,?)').run(name, bytes)
    db.prepare('INSERT INTO receipt VALUES(?,?,?,?,?)').run(job, fingerprint, digest, write.nextGeneration, 'off')
    if (now() >= write.expires) throw Error('approval expired')
    return true
  })
}

// Full Owner cannot substitute for the separate ordinary human decision.
assert.equal(await issue('install-off'), 'unavailable')
db.exec("UPDATE authority SET decision='install-off'")
assert.equal(await issue('install-off'), 'reconcile')
assert.equal(receipt(), undefined)
approval = sign(null, ownerReview(host, locked).message, privateKey).toString('hex')
assert.equal(await issue('install-off', 'race'), 'reconcile')
assert.equal(count(), 0)
assert.equal(receipt(), undefined)
await transaction(async () => assert.equal(await sponsor('full'), null))
// Restore the test owner for a new human review only. Do not resurrect the ended key.
const earlier = lastMessage
assert.equal(current().decision, 'pending')
assert.equal(db.prepare("SELECT deadline FROM delegates WHERE agent='limited'").get().deadline, 'never')
db.exec('UPDATE authority SET still_owner=1')
await transaction(async () => assert.equal(await sponsor('full'), null))
assert.equal(await issue('install-off'), 'unavailable')
job = newJob()
locked.job.id = binding.job = job
db.exec("UPDATE authority SET decision='install-off'")
assert.equal(await receiveOwnerChange({ ...binding, commit: commitChange }, earlier), null)
assert.equal(await issue('install-off'), 'reconcile') // prior job signature
assert.equal(receipt(), undefined)
assert.equal(count(), 0)
approval = sign(null, ownerReview(host, locked).message, privateKey).toString('hex')
assert.equal(await issue('install-off', 'lost'), 'reconcile')
db.close()
db = new DatabaseSync(path)
assert.deepEqual({ ...receipt() }, { job, fingerprint, digest, generation: 2, state: 'off' })
const saved = new Map(db.prepare('SELECT path,bytes FROM package').all().map(row => [row.path, row.bytes]))
assert.deepEqual(validatePlugins([saved]), [pin])
assert.equal(await receiveOwnerChange({ ...binding, commit: commitChange }, lastMessage), null)
assert.equal(count(), files.size)
db.exec("UPDATE authority SET decision='withdraw-off'")
assert.equal(await issue('withdraw-off'), 'committed')
db.exec("UPDATE authority SET decision='install-off'")
assert.equal(await issue('install-off'), 'reconcile')
assert.equal(db.prepare('SELECT count(*) n FROM receipt').get().n, 1)
assert.equal(db.prepare('SELECT count(*) n FROM withdrawal').get().n, 1)
db.close()
console.log('Test OFF channel: creator race refused, competing writer busy, lost reply recovered one receipt, withdrawal fenced.')
