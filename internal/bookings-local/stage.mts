// Disposable conformance model. No installation, listener, authentication or live activation.
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { inventory, validInput, type Proposal } from '../../docs/plugins/bookings/contract.mts'
import { summaries, type Projection } from './pages.mts'
import { digest, query } from './calendar.mts'

export type Staff = 'bookings.calendar' | 'bookings.capacity' | 'bookings.cancel' | 'bookings.export' | 'bookings.erase'
type Write = Exclude<Staff, 'bookings.calendar'>
type Input = Proposal[Write]['input']
type Surface = 'UI' | 'API' | 'CLI' | 'MCP'
const operations: Staff[] = ['bookings.calendar', 'bookings.capacity', 'bookings.cancel', 'bookings.export', 'bookings.erase']
const token = { type: 'string', pattern: '^[A-Za-z0-9._~-]{1,256}$' }
const positive = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const common = { ref: token, revision: positive, key: token, plan: token, approval: token }
export const fields = {
  'bookings.calendar': { entry: { const: query.entry }, from: { const: query.from }, until: { const: query.until },
    cursor: token, limit: { type: 'integer', minimum: 10, maximum: 50 } },
  'bookings.capacity': { ...common, capacity: positive },
  'bookings.cancel': common,
  'bookings.export': { ...common, columns: { type: 'array', minItems: 1, uniqueItems: true,
    items: { enum: ['ref', 'revision', 'slot', 'state'] } } },
  'bookings.erase': common,
}
function name(id: Staff) { return id.replace('.', '_') + '_v' + inventory[id].major }
function canonical(value: object) {
  return JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
}

// One fixed stage and principal scope. Opaque session handles are synthetic host fixtures.
export function provision(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE binding(site TEXT,stage TEXT,pin TEXT,generation INTEGER);
    CREATE TABLE sessions(handle TEXT PRIMARY KEY,realm TEXT,person TEXT,site TEXT,stage TEXT,active INTEGER);
    CREATE TABLE rights(person TEXT,operation TEXT,generation INTEGER,delegated INTEGER,expires INTEGER,
      PRIMARY KEY(person,operation));
    CREATE TABLE website_accounts(site TEXT,stage TEXT,member TEXT,epoch INTEGER,active INTEGER,
      PRIMARY KEY(site,stage,member));
    CREATE TABLE website_sessions(handle TEXT PRIMARY KEY,site TEXT,stage TEXT,member TEXT,epoch INTEGER);
    CREATE TABLE resources(ref TEXT PRIMARY KEY,capacity INTEGER NOT NULL CHECK(capacity>0));
    CREATE TABLE slots(ref TEXT PRIMARY KEY,revision INTEGER,capacity INTEGER,resource TEXT NOT NULL REFERENCES resources(ref),
      start INTEGER NOT NULL,finish INTEGER NOT NULL CHECK(start<finish));
    CREATE TABLE records(ref TEXT PRIMARY KEY,revision INTEGER,slot TEXT,state TEXT,member TEXT,units INTEGER,eligible INTEGER);
    CREATE TABLE paging(secret BLOB NOT NULL);
    INSERT INTO paging VALUES(randomblob(32));
    CREATE TABLE record_order(seq INTEGER PRIMARY KEY AUTOINCREMENT,ref TEXT UNIQUE NOT NULL);
    CREATE TRIGGER track_order AFTER INSERT ON records BEGIN INSERT INTO record_order(ref) VALUES(NEW.ref); END;
    CREATE TABLE approvals(plan TEXT PRIMARY KEY,approval TEXT,person TEXT,operation TEXT,input TEXT,generation INTEGER,
      expires INTEGER,used INTEGER);
    CREATE TABLE outcomes(person TEXT,operation TEXT,token TEXT,input TEXT,result TEXT,PRIMARY KEY(person,operation,token));
    CREATE TABLE events(receipt TEXT PRIMARY KEY,operation TEXT);
    CREATE TABLE downloads(handle TEXT PRIMARY KEY,person TEXT,body TEXT,expires INTEGER);
    INSERT INTO sessions VALUES ('staff','staff','p1','demo','test',1), ('member','member','m1','demo','test',1),
      ('other','member','m2','demo','test',1), ('foreign','staff','p1','demo','dev',1);
    INSERT INTO website_accounts SELECT site,stage,person,1,1 FROM sessions WHERE realm='member';
    INSERT INTO website_sessions SELECT handle,site,stage,person,1 FROM sessions WHERE realm='member';
    INSERT INTO resources VALUES('gallery',4);
    INSERT INTO slots VALUES ('s1',1,3,'gallery',540,600), ('s2',1,3,'gallery',570,630), ('s3',1,3,'gallery',600,660);
    INSERT INTO records VALUES ('r1',1,'s1','confirmed','m1',2,0), ('r2',1,'s1','expired','m2',1,1);
  `)
  db.prepare('INSERT INTO binding VALUES (?,?,?,3)').run('demo', 'test', digest)
  for (const id of operations) db.prepare('INSERT INTO rights VALUES(?,?,3,1,101)').run('p1', id)
}

// Only the separate test owner uses this helper. No tool creates its own approval.
export function approve(db: DatabaseSync, id: Write, input: Input, session = 'staff') {
  const person = allowed(db, session, id, 'API')
  if (!person) throw Error('Approval refused')
  db.prepare('INSERT INTO approvals VALUES(?,?,?,?,?,3,101,0)')
    .run(input.plan, input.approval, person, id, canonical(input))
}

export function current(db: DatabaseSync, handle: string, realm: 'member' | 'staff') {
  if (realm === 'member') {
    return db.prepare(`SELECT s.person FROM sessions s JOIN binding b USING(site,stage)
      JOIN website_sessions w USING(handle,site,stage)
      JOIN website_accounts a USING(site,stage,member,epoch)
      WHERE s.handle=? AND s.realm='member' AND s.person=w.member AND s.active=1 AND a.active=1
        AND s.site='demo' AND s.stage='test' AND b.pin=? AND b.generation=3`).get(handle, digest)?.person
  }
  return db.prepare(`SELECT person FROM sessions JOIN binding USING(site,stage)
    WHERE handle=? AND active=1 AND realm=? AND site='demo' AND stage='test' AND pin=? AND generation=3`)
    .get(handle, realm, digest)?.person
}
// The synthetic website host supplies an independently verified account after recovery.
// This lifecycle operation is never registered for staff, plugins, agents or website visitors.
export function replaceWebsiteSessions(db: DatabaseSync, account: { site: string, stage: string, member: string, epoch: number }) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const { site, stage, member, epoch } = account
    if (site !== 'demo' || stage !== 'test' || !Number.isSafeInteger(epoch) || epoch < 1 ||
        epoch >= Number.MAX_SAFE_INTEGER) return
    const changed = db.prepare(`UPDATE website_accounts SET epoch=epoch+1
      WHERE site=? AND stage=? AND member=? AND epoch=? AND active=1`).run(site, stage, member, epoch)
    if (!changed.changes) return
    const handle = randomUUID()
    db.prepare("UPDATE sessions SET active=0 WHERE site=? AND stage=? AND person=? AND realm='member'")
      .run(site, stage, member)
    db.prepare("INSERT INTO sessions VALUES(?,'member',?,?,?,1)").run(handle, member, site, stage)
    db.prepare('INSERT INTO website_sessions VALUES(?,?,?,?,?)').run(handle, site, stage, member, epoch + 1)
    if (current(db, handle, 'member') !== member) return
    db.exec('COMMIT')
    return handle
  } finally { if (db.isTransaction) db.exec('ROLLBACK') }
}

export function schedule(db: DatabaseSync) {
  const instant = (minute: number) => new Date(Date.parse(query.from) + minute * 60000).toISOString()
  return db.prepare('SELECT ref,revision,start,finish FROM slots WHERE resource=? ORDER BY start,ref').all(query.entry)
    .map(row => ({ ref: String(row.ref), revision: Number(row.revision), entry: query.entry,
      start: instant(Number(row.start)), end: instant(Number(row.finish)), zone: 'UTC' }))
}

// A new claim changes the peak only at its own start or at an existing start inside it.
// Measure concurrent units, not the sum of all reservations touching the candidate.
export function fits(db: DatabaseSync, ref: string, units: number) {
  const load = db.prepare(`WITH target AS (
      SELECT s.*,r.capacity AS pool FROM slots s JOIN resources r ON r.ref=s.resource
      WHERE s.ref=? AND s.resource=?
    ), active AS (
      SELECT r.units,r.slot,s.start,s.finish FROM records r JOIN slots s ON s.ref=r.slot JOIN target t
      ON t.resource=s.resource AND s.start<t.finish AND t.start<s.finish WHERE r.state IN ('held','confirmed')
    ), points AS (SELECT start FROM target UNION SELECT start FROM active WHERE start>=(SELECT start FROM target))
    SELECT capacity - (SELECT coalesce(sum(units),0) FROM active WHERE slot=target.ref) AS available,
      pool - (SELECT max((SELECT coalesce(sum(units),0) FROM active a WHERE a.start<=p.start AND p.start<a.finish))
        FROM points p) AS shared FROM target`).get(ref, query.entry)
  return !!load && units <= Number(load.available) && units <= Number(load.shared)
}

// Host-only sponsor reference, resolved separately from a human browser session.
type StaffSubject = string | { sponsor: string }
export function allowed(db: DatabaseSync, handle: StaffSubject, id: Staff, surface: Surface, at = 100) {
  const person = typeof handle === 'string' ? current(db, handle, 'staff') :
    db.prepare(`SELECT person FROM principals JOIN binding USING(site,stage)
      WHERE person=? AND active=1 AND site='demo' AND stage='test' AND pin=? AND generation=3`)
      .get(handle.sponsor, digest)?.person
  if (typeof person !== 'string' || !operations.includes(id) || !inventory[id].surfaces.some(value => value === surface)) return
  for (const op of new Set(['bookings.calendar', id])) {
    const right = db.prepare('SELECT delegated FROM rights WHERE person=? AND operation=? AND generation=3 AND expires>?')
      .get(person, op, at)
    if (!right || ((surface === 'CLI' || surface === 'MCP') && right.delegated !== 1)) return
  }
  return person
}
const denied = { error: 'denied' } as const
export function mine(db: DatabaseSync, handle: string) {
  const member = current(db, handle, 'member')
  return typeof member === 'string' ? db.prepare('SELECT ref,revision,slot,state FROM records WHERE member=?').all(member) : denied
}
export function discover(db: DatabaseSync, handle: string) {
  return operations.filter(id => allowed(db, handle, id, 'MCP')).map(id => ({
    name: name(id), description: inventory[id].label, inputSchema: {
      type: 'object', additionalProperties: false, properties: structuredClone(fields[id]), required: Object.keys(fields[id]).filter(k => k !== 'cursor'),
    },
  }))
}
export function execute(db: DatabaseSync, handle: StaffSubject, surface: Surface, id: Staff, major: number, input: unknown, at = 100, audience = '', visible?: Projection) {
  const nested = db.isTransaction
  db.exec(nested ? 'SAVEPOINT calendar_action' : 'BEGIN IMMEDIATE')
  let released = false
  try {
    const person = allowed(db, handle, id, surface, at)
    if (!person || major !== inventory[id].major) return denied
    if (!validInput(id, input)) return { error: 'invalid' }
    if (id === 'bookings.calendar') {
      const q = input as Proposal['bookings.calendar']['input']
      if (q.entry !== query.entry || q.from !== query.from || q.until !== query.until || q.limit < 10)
        return { error: 'invalid' }
      const page = summaries(db, q, JSON.stringify([id, person, handle, digest, audience, q.entry, q.from, q.until]),
        undefined, visible)
      if (!page) return { error: 'invalid' }
      return { stage: 'test', asOf: new Date(Date.parse(query.from) + (at - 100) * 1000).toISOString(), slots: schedule(db),
        ...page }
    }
    const q = input as Input
    const fingerprint = canonical(q)
    const approval = db.prepare(`SELECT used FROM approvals WHERE plan=? AND approval=? AND person=? AND operation=?
      AND input=? AND generation=3 AND expires>?`).get(q.plan, q.approval, person, id, fingerprint, at)
    if (!approval) return denied
    const previous = db.prepare('SELECT input,result FROM outcomes WHERE person=? AND operation=? AND token=?')
      .get(person, id, q.key)
    if (previous) return previous.input === fingerprint
      ? { ...JSON.parse(String(previous.result)), replayed: true } : { error: 'key-conflict' }
    if (approval.used !== 0) return denied
    const target = id === 'bookings.capacity'
      ? db.prepare('SELECT revision FROM slots WHERE ref=? AND resource=?').get(q.ref, query.entry)
      : db.prepare('SELECT revision,state,eligible,member FROM records WHERE ref=?').get(q.ref)
    if (!target) return denied
    if (target.revision !== q.revision) return { error: 'stale' }
    const result = { ref: q.ref, revision: q.revision + 1, receipt: randomUUID(), replayed: false }
    if (id === 'bookings.capacity' && 'capacity' in q) {
      const used = db.prepare("SELECT coalesce(sum(units),0) n FROM records WHERE slot=? AND state IN ('held','confirmed')").get(q.ref)!
      if (q.capacity < Number(used.n)) return { error: 'full' }
      db.prepare('UPDATE slots SET capacity=?,revision=revision+1 WHERE ref=?').run(q.capacity, q.ref)
    } else if (id === 'bookings.cancel') {
      if (target.state !== 'held' && target.state !== 'confirmed') return { error: 'stale' }
      db.prepare("UPDATE records SET state='cancelled',revision=revision+1 WHERE ref=?").run(q.ref)
      Object.assign(result, { state: 'cancelled' })
    } else if (id === 'bookings.erase') {
      if (target.eligible !== 1 || !target.member || !['expired','cancelled'].includes(String(target.state))) return denied
      db.prepare('UPDATE records SET member=NULL,revision=revision+1 WHERE ref=?').run(q.ref)
    } else if (id === 'bookings.export' && 'columns' in q) {
      const row = db.prepare('SELECT ref,revision,slot,state FROM records WHERE ref=?').get(q.ref)!
      const body = Object.fromEntries(q.columns.map(column => [column, row[column]]))
      const download = randomUUID()
      db.prepare('INSERT INTO downloads VALUES(?,?,?,101)').run(download, person, JSON.stringify(body))
      Object.assign(result, { download, revision: q.revision })
    } else return denied
    db.prepare('UPDATE approvals SET used=1 WHERE plan=?').run(q.plan)
    db.prepare('INSERT INTO outcomes VALUES(?,?,?,?,?)').run(person, id, q.key, fingerprint, JSON.stringify(result))
    db.prepare('INSERT INTO events VALUES(?,?)').run(result.receipt, id)
    db.exec(nested ? 'RELEASE calendar_action' : 'COMMIT')
    released = true
    return result
  } finally {
    if (!released && db.isTransaction)
      db.exec(nested ? 'ROLLBACK TO calendar_action; RELEASE calendar_action' : 'ROLLBACK')
  }
}
export function download(db: DatabaseSync, handle: string, ref: string) {
  const person = allowed(db, handle, 'bookings.export', 'MCP')
  if (!person) return denied
  const row = db.prepare('SELECT body FROM downloads WHERE handle=? AND person=? AND expires>100').get(ref, person)
  return row ? JSON.parse(String(row.body)) : denied
}
export function invoke(db: DatabaseSync, handle: string, tool: string, input: unknown) {
  const id = operations.find(id => name(id) === tool)
  const result = id ? execute(db, handle, 'MCP', id, inventory[id].major, input) : denied
  return { isError: 'error' in result, structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] }
}
