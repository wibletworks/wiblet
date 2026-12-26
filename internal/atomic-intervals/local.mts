import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type TestContext } from 'node:test'
import { capability, type Claim, type Operations, type Slot } from '../../docs/plugins/atomic-intervals/contract.mts'

// Single synthetic resource. The two adjacent intervals each overlap the third.
const slots: Slot[] = [
  { ref: 'left', revision: 1, start: 0, end: 5 },
  { ref: 'right', revision: 1, start: 5, end: 10 },
  { ref: 'both', revision: 1, start: 0, end: 10 },
]
export const scope = { site: 'demo', stage: 'test', publisher: 'sample', plugin: 'equipment',
  version: '1.0.0', digest: 'a'.repeat(64), resource: 'room', generation: 3,
  capability: capability.capability as string, major: 1, operation: 'equipment.take', action: 'claim' }
export const actor = { site: 'demo', stage: 'test', realm: 'member', id: 'm1', active: true }
export const grant = { ...scope, ownerApproved: true, expires: 101, revoked: false }
export const readGrant = { ...grant, operation: 'equipment.times', action: 'read' }
export const request = { ref: 'left', revision: 1, units: 1, key: 'attempt' }
type Access = { actor: typeof actor; grant: typeof grant; right: string }
export const writer = { actor, grant, right: 'equipment.take' }
export const reader = { actor, grant: readGrant, right: 'equipment.times' }

// All authority here is supplied by the test harness. None is part of the SDK input.
function allowed(access: Access, action: keyof Operations) {
  const expected = action === 'read' ? readGrant : grant
  const { actor: a, grant: g } = access
  return a.active === true && a.realm === 'member' && a.site === scope.site && a.stage === scope.stage &&
    typeof a.id === "string" && /^[a-z0-9-]{1,64}$/.test(a.id) && access.right === expected.operation && g.ownerApproved === true &&
    g.revoked === false && Number.isSafeInteger(g.expires) && g.expires > 100 &&
    Object.keys(scope).every(k => g[k as keyof typeof scope] === expected[k as keyof typeof scope])
}
function valid(q: Claim) {
  return q && Object.getPrototypeOf(q) === Object.prototype &&
    Reflect.ownKeys(q).length === 4 && ['key', 'ref', 'revision', 'units'].every(k => Object.hasOwn(q, k)) &&
    [q.key, q.ref].every(x => typeof x === 'string' && /^[a-z0-9-]{1,64}$/.test(x)) &&
    [q.revision, q.units].every(x => Number.isSafeInteger(x) && x > 0)
}
export function fixture(t: TestContext, capacity = 1) {
  const folder = mkdtempSync(join(tmpdir(), 'interval-example-'))
  const path = join(folder, 'test.sqlite')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(folder, { recursive: true }) })
  db.exec(`CREATE TABLE authority(generation INTEGER);
           INSERT INTO authority VALUES(3);
           CREATE TABLE attempts(member TEXT, token TEXT, fingerprint TEXT, receipt TEXT UNIQUE,
             PRIMARY KEY(member,token));
           CREATE TABLE allocations(receipt TEXT PRIMARY KEY, lo INTEGER, hi INTEGER, units INTEGER);
           CREATE TABLE audit(receipt TEXT PRIMARY KEY);
           CREATE TABLE outbox(receipt TEXT PRIMARY KEY);`)
  function bind(access: Access, fault?: 'before' | 'after') {
    return bindLocal(db, capacity, () => {}, access, fault)
  }
  return { bind, path, folder, db: () => db, reopen() { db.close(); db = new DatabaseSync(path) },
    counts() { return ['attempts', 'allocations', 'audit', 'outbox'].map(table =>
      db.prepare('SELECT count(*) AS n FROM ' + table).get()!.n) } }
}

function enabled(db: DatabaseSync) {
  return db.prepare('SELECT generation FROM authority').get()?.generation === scope.generation
}

export function bindLocal(db: DatabaseSync, capacity: number,
    checkpoint: (point: 'before' | 'after') => void,
    access: Access, fault?: 'before' | 'after'): Operations {
    return {
      read(ref) {
        const slot = slots.find(s => s.ref === ref)
        return allowed(access, 'read') && enabled(db) && slot ? { ...slot } : { error: 'denied' }
      },
      claim(q) {
        if (!allowed(access, 'claim')) return { error: 'denied' }
        if (!valid(q)) return { error: 'invalid' }
        db.exec('BEGIN IMMEDIATE')
        try {
          if (!allowed(access, 'claim') || !enabled(db)) return { error: 'denied' }
          const member = access.actor.id
          const fingerprint = JSON.stringify([q.ref, q.revision, q.units])
          const old = db.prepare('SELECT fingerprint,receipt FROM attempts WHERE member=? AND token=?')
            .get(member, q.key)
          if (old) return old.fingerprint === fingerprint
            ? { receipt: String(old.receipt), replayed: true } : { error: 'key-conflict' }
          const slot = slots.find(s => s.ref === q.ref)
          if (!slot) return { error: 'denied' }
          if (slot.revision !== q.revision) return { error: 'stale' }
          const { start, end } = slot
          // Peak use can increase only at the left boundary or an allocation start.
          const peak = db.prepare(`WITH points(p) AS (
            SELECT ? UNION SELECT lo FROM allocations WHERE lo > ? AND lo < ?
          ) SELECT MAX((SELECT COALESCE(SUM(units),0) FROM allocations
            WHERE lo <= p AND p < hi)) AS n FROM points`).get(start, start, end)!
          if (q.units > capacity - Number(peak.n)) return { error: 'full' }
          const receipt = randomUUID()
          db.prepare('INSERT INTO attempts VALUES(?,?,?,?)').run(member, q.key, fingerprint, receipt)
          db.prepare('INSERT INTO allocations VALUES(?,?,?,?)').run(receipt, start, end, q.units)
          if (fault === 'before') throw new Error('injected interruption')
          db.prepare('INSERT INTO audit VALUES(?)').run(receipt)
          db.prepare('INSERT INTO outbox VALUES(?)').run(receipt)
          checkpoint('before')
          db.exec('COMMIT')
          checkpoint('after')
          return fault === 'after' ? { error: 'outcome-unknown' } : { receipt, replayed: false }
        } finally {
          if (db.isTransaction) db.exec('ROLLBACK')
        }
      },
    }
  }
