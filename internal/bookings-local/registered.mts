// Host-owned synthetic Test binding. No production listener, account or plugin activation.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { register, type Definitions } from '../../tools/plugin-sdk/typed-registration.mts'
import { inventory, validInput, type Proposal } from '../../docs/plugins/bookings/contract.mts'
import { summaries, type Projection } from './pages.mts'
import { schedule, fits, current, allowed, fields, execute, type Staff } from './stage.mts'
import { query, stageScreen, type Decision } from './calendar.mts'

type Id = keyof Proposal
type Member = Exclude<Id, Staff>
type Command = Proposal['bookings.hold' | 'bookings.confirm']['input']
const token = { type: 'string', pattern: '^[A-Za-z0-9._~-]{1,256}$' }
const integer = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const command = { ref: token, revision: integer, key: token }
const schema = <T extends Record<string, object>>(properties: T, required = Object.keys(properties)) =>
  ({ properties, required })
const { cursor, ...windowFields } = fields['bookings.calendar']
const definitions = {
  'bookings.calendar': { ...inventory['bookings.calendar'], effect: 'read', schema: schema(fields['bookings.calendar'], Object.keys(windowFields)) },
  'bookings.capacity': { ...inventory['bookings.capacity'], effect: 'write', schema: schema(fields['bookings.capacity']) },
  'bookings.cancel': { ...inventory['bookings.cancel'], effect: 'write', schema: schema(fields['bookings.cancel']) },
  'bookings.export': { ...inventory['bookings.export'], effect: 'disclosure', schema: schema(fields['bookings.export']) },
  'bookings.erase': { ...inventory['bookings.erase'], effect: 'erase', schema: schema(fields['bookings.erase']) },
  'bookings.slots': { ...inventory['bookings.slots'], effect: 'read', schema: schema(windowFields) },
  'bookings.mine': { ...inventory['bookings.mine'], effect: 'read',
    schema: schema({ ref: token, cursor, limit: { type: 'integer', minimum: 1, maximum: 50 } }, ['limit']) },
  'bookings.hold': { ...inventory['bookings.hold'], effect: 'write', schema: schema({ ...command, units: integer }) },
  'bookings.confirm': { ...inventory['bookings.confirm'], effect: 'write', schema: schema(command) },
  'bookings.cancel-own': { ...inventory['bookings.cancel-own'], effect: 'write', schema: schema(command) },
} satisfies Definitions<Proposal>
const ids = Object.keys(definitions) as Id[]
const revision = createHash('sha256')
for (const file of ['registered.mts','pages.mts','stage.mts','calendar.mts','../../docs/plugins/bookings/contract.mts',
  '../../tools/plugin-sdk/typed-registration.mts']) {
  revision.update(file).update(createHash('sha256').update(readFileSync(new URL(file, import.meta.url))).digest())
}
export const sourceRevision = revision.digest('hex')
const denied = { error: 'denied' } as const

// Only called on a fresh disposable database after provision(). One resource, overlapping slots.
export function prepareRegistration(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE registered(site TEXT,stage TEXT,revision TEXT,generation INTEGER,operation TEXT PRIMARY KEY,major INTEGER);
    CREATE TABLE delegates(actor TEXT PRIMARY KEY NOT NULL,creator TEXT NOT NULL,preset TEXT NOT NULL,
      deadline TEXT NOT NULL,ended INTEGER NOT NULL,site TEXT NOT NULL,issuer TEXT REFERENCES delegates(actor));
    CREATE TRIGGER require_existing_parent BEFORE INSERT ON delegates
    WHEN NEW.issuer IS NOT NULL AND NOT EXISTS (SELECT 1 FROM delegates WHERE actor=NEW.issuer)
    BEGIN SELECT RAISE(ABORT,'Missing issuer'); END;
    CREATE TRIGGER fixed_parent BEFORE UPDATE OF issuer,site ON delegates
    WHEN NEW.issuer IS NOT OLD.issuer OR NEW.site IS NOT OLD.site
    BEGIN SELECT RAISE(ABORT,'Immutable issuer'); END;
    CREATE TRIGGER retire_changed_issuer AFTER UPDATE OF actor,creator,preset ON delegates
    WHEN NEW.actor IS NOT OLD.actor OR NEW.creator IS NOT OLD.creator OR NEW.preset IS NOT OLD.preset
    BEGIN UPDATE delegates SET ended=1 WHERE actor=NEW.actor; END;
    CREATE TABLE owners(person TEXT PRIMARY KEY);
    CREATE TABLE principals(person TEXT PRIMARY KEY,site TEXT,stage TEXT,active INTEGER);
    INSERT INTO principals VALUES('p1','demo','test',1);
    CREATE TRIGGER end_delegation AFTER DELETE ON owners BEGIN
      UPDATE delegates SET ended=1 WHERE creator=OLD.person AND preset='owner-v1';
    END;
    CREATE TABLE selections(actor TEXT,operation TEXT,revision TEXT,generation INTEGER,PRIMARY KEY(actor,operation));
    CREATE TABLE member_rights(person TEXT,operation TEXT,PRIMARY KEY(person,operation));
    CREATE TABLE deadlines(ref TEXT PRIMARY KEY,until_tick INTEGER);
    CREATE TABLE audit_log(receipt TEXT PRIMARY KEY,operation TEXT,actor TEXT,principal TEXT);
    CREATE TABLE clock(tick INTEGER);
    INSERT INTO clock VALUES(100);
    INSERT INTO owners VALUES('p1');
    INSERT INTO delegates VALUES('owner-agent','p1','owner-v1','never',0,'demo',NULL), ('limited','p1','granular','101',0,'demo',NULL);
  `)
  for (const id of ids) {
    db.prepare("INSERT INTO registered VALUES('demo','test',?,3,?,1)").run(sourceRevision, id)
    if (definitions[id].realm === 'member') {
      for (const person of ['m1','m2']) db.prepare('INSERT INTO member_rights VALUES(?,?)').run(person, id)
    }
  }
  db.prepare("INSERT INTO selections VALUES('limited','bookings.calendar',?,3)").run(sourceRevision)
}

function memberCall(db: DatabaseSync, member: string, id: Member, raw: Proposal[Member]['input'], tick: number, audience: string) {
  const asOf = new Date(Date.parse(query.from) + (tick - 100) * 1000).toISOString()
  if (id === 'bookings.slots') {
    return { rows: schedule(db) }
  }
  if (id === 'bookings.mine') {
    const q = raw as Proposal['bookings.mine']['input']
    const page = summaries(db, q, JSON.stringify([id, audience]), member)
    return page ? { stage: 'test', asOf, ...page } : { error: 'invalid' }
  }
  const q = raw as Command
  const fingerprint = JSON.stringify([q.ref, q.revision, 'units' in q ? q.units : null])
  const who = 'member:' + member
  const previous = db.prepare('SELECT input,result FROM outcomes WHERE person=? AND operation=? AND token=?')
    .get(who, id, q.key)
  if (previous) {
    if (previous.input !== fingerprint) return { error: 'key-conflict' }
    const historical = JSON.parse(String(previous.result))
    if (!db.prepare('SELECT 1 FROM records WHERE ref=? AND member=?').get(historical.ref, member)) return denied
    return { ...historical, replayed: true }
  }
  const receipt = randomUUID()
  let result
  if (id === 'bookings.hold' && 'units' in q) {
    const slot = db.prepare("SELECT revision FROM slots WHERE ref=? AND resource=?").get(q.ref, query.entry)
    if (!slot) return denied
    if (slot.revision !== q.revision) return { error: 'stale' }
    if (!fits(db, q.ref, q.units)) return { error: 'full' }
    const ref = randomUUID(), until = tick + 60
    db.prepare("INSERT INTO records VALUES(?,1,?,'held',?,?,0)").run(ref, q.ref, member, q.units)
    db.prepare('INSERT INTO deadlines VALUES(?,?)').run(ref, until)
    result = { receipt, ref, revision: 1, replayed: false, state: 'held',
      expires: new Date(Date.parse(asOf) + 60000).toISOString() }
  } else {
    const target = db.prepare('SELECT revision,state FROM records WHERE ref=? AND member=?').get(q.ref, member)
    if (!target) return denied
    if (target.revision !== q.revision || !(target.state === 'held' ||
        (target.state === 'confirmed' && id === 'bookings.cancel-own'))) return { error: 'stale' }
    const state = id === 'bookings.confirm' ? 'confirmed' : 'cancelled'
    db.prepare('UPDATE records SET state=?,revision=revision+1 WHERE ref=?').run(state, q.ref)
    result = { receipt, ref: q.ref, revision: q.revision + 1, replayed: false, state }
  }
  db.prepare('INSERT INTO outcomes VALUES(?,?,?,?,?)').run(who, id, q.key, fingerprint, JSON.stringify(result))
  db.prepare('INSERT INTO events VALUES(?,?)').run(receipt, id)
  return result
}

// Only the test clock driver runs expiry, never a read or a refused command.
export function advance(db: DatabaseSync, tick: number) {
  db.exec('BEGIN IMMEDIATE')
  try {
    if (!Number.isSafeInteger(tick) || tick <= Number(db.prepare('SELECT tick FROM clock').get()!.tick))
      throw Error('Expected a later test instant')
    db.prepare('UPDATE clock SET tick=?').run(tick)
    db.prepare(`UPDATE records SET state='expired',revision=revision+1 WHERE state='held'
      AND ref IN (SELECT ref FROM deadlines WHERE until_tick<=?)`).run(tick)
    db.exec('COMMIT')
  } finally { if (db.isTransaction) db.exec('ROLLBACK') }
}

// Only a failed BEGIN is known to have run no handler. Never classify a failed commit this way.
class WriterBusy extends Error {}
function begin(db: DatabaseSync) {
  try { db.exec('BEGIN IMMEDIATE') }
  catch (error) {
    if (error instanceof Error && 'errcode' in error && error.errcode === 5) throw new WriterBusy()
    throw error
  }
}
function onBusy<T, F>(run: () => T, fallback: F): T | F {
  try { return run() }
  catch (error) {
    if (error instanceof WriterBusy) return fallback
    throw error
  }
}

// Supplied only by the authenticated host. Persisted authority must agree on every check.
export type Subject = { site: string, stage: string } & (
  | { session: string, realm: 'staff' | 'member', person: string }
  | { agent: string, sponsor: string, preset: 'owner-v1' | 'granular' }
)
export function bindStage(db: DatabaseSync, identity: Subject) {
  // The assembler resolves a single authenticated subject. Never decode it from request data.
  const subject = structuredClone(identity)
  const audience = JSON.stringify([sourceRevision, Object.entries(subject).sort()])
  function registered(id: Id) {
    return db.prepare(`SELECT 1 FROM registered WHERE site='demo' AND stage='test' AND generation=3
      AND operation=? AND major=1 AND revision=?`).get(id, sourceRevision)
  }
  const tick = () => Number(db.prepare('SELECT tick FROM clock').get()!.tick)
  const registryFor = (projection?: Projection) => register<Proposal, DatabaseSync>(definitions, {
    hold(run) {
      const nested = db.isTransaction
      if (nested) db.exec('SAVEPOINT sdk_request')
      else begin(db)
      try {
        const result = run(db)
        db.exec(nested ? 'RELEASE sdk_request' : 'COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec(nested ? 'ROLLBACK TO sdk_request; RELEASE sdk_request' : 'ROLLBACK')
        throw error
      }
    },
    allows(tx, id, surface) {
      if (!registered(id) || subject?.site !== 'demo' || subject.stage !== 'test' ||
          Object.keys(subject).length !== 5) return false
      if ('session' in subject) {
        if (subject.realm !== definitions[id].realm || !subject.person || typeof subject.session !== 'string' ||
            current(tx, subject.session, subject.realm) !== subject.person) return false
      } else if (!subject.sponsor || typeof subject.agent !== 'string' || !subject.agent) return false
      if (definitions[id].realm === 'member') {
        if (!('session' in subject)) return false
        const person = subject.person
        return typeof person === 'string' && !!tx.prepare('SELECT 1 FROM member_rights WHERE person=? AND operation=?').get(person, id)
      }
      if (!registered('bookings.calendar')) return false
      if ('session' in subject) return surface !== 'MCP' && !!allowed(tx, { sponsor: subject.person }, id as Staff, 'API', tick())
      if (surface !== 'MCP' && surface !== 'CLI') return false
      // UNION terminates even on corrupt cycles. Require an unbroken path to a human-issued key.
      const chain = tx.prepare(`WITH RECURSIVE lineage AS (
        SELECT * FROM delegates WHERE actor=?
        UNION SELECT parent.* FROM lineage child JOIN delegates parent ON parent.actor=child.issuer
      ) SELECT * FROM lineage`).all(subject.agent)
      if (!chain.some(row => row.issuer === null)) return false
      const now = tick()
      for (const row of chain) {
        if (row.ended !== 0 || row.site !== subject.site || row.creator !== subject.sponsor ||
            row.actor === subject.sponsor || row.preset !== (row.actor === subject.agent ? subject.preset : 'owner-v1') ||
            !(row.deadline === 'never' || (typeof row.deadline === 'string' && /^[1-9][0-9]*$/.test(row.deadline) &&
              Number.isSafeInteger(Number(row.deadline)) && Number(row.deadline) > now))) return false
      }
      if ((chain.length > 1 || subject.preset === 'owner-v1') &&
          !tx.prepare('SELECT 1 FROM owners WHERE person=?').get(subject.sponsor)) return false
      const sponsor = { sponsor: subject.sponsor }
      if (subject.preset === 'owner-v1') return !!allowed(tx, sponsor, id as Staff, 'API', now)
      return subject.preset === 'granular' && !!allowed(tx, sponsor, id as Staff, 'MCP', now) &&
        ['bookings.calendar', id].every(op => tx.prepare('SELECT 1 FROM selections WHERE actor=? AND operation=? AND revision=? AND generation=3')
          .get(subject.agent, op, sourceRevision))
    },
    validate(id, data) {
      if (!validInput(id, data) || !data || typeof data !== 'object' || (id === 'bookings.slots' && 'cursor' in data)) return false
      return !('entry' in data) || (data.entry === query.entry && 'from' in data && data.from === query.from &&
        'until' in data && data.until === query.until && 'limit' in data && Number(data.limit) >= 10)
    },
    execute(tx, id, data) {
      const now = tick()
      const principal = 'session' in subject ? subject.person : subject.sponsor
      const handle = 'session' in subject ? subject.session : { sponsor: principal }
      const result = definitions[id].realm === 'member'
        ? memberCall(tx, principal, id as Member, data as Proposal[Member]['input'], now, audience)
        : execute(tx, handle, 'API', id as Staff, 1, data, now, audience, projection)
      if ('receipt' in result && !result.replayed)
        tx.prepare('INSERT INTO audit_log VALUES(?,?,?,?)').run(result.receipt, id,
          'agent' in subject ? subject.agent : principal, principal)
      return result
    },
  })
  const registry = registryFor()
  // The opaque handle is never sufficient authority. Repeat the exact export check
  // under the same lock and bind the private content to the original principal.
  function download(ref: string) {
    const nested = db.isTransaction
    if (!nested) begin(db)
    try {
      const agent = 'agent' in subject
      if (!registry.list(agent ? 'MCP' : 'API').some(d => d.id === 'bookings.export')) return denied
      const person = agent ? subject.sponsor : subject.person
      if (typeof person !== 'string') return denied
      const row = db.prepare('SELECT body FROM downloads WHERE handle=? AND person=? AND expires>?')
        .get(ref, person, tick())
      return row ? JSON.parse(String(row.body)) : denied
    } finally { if (!nested) db.exec('ROLLBACK') }
  }
  const unavailable = Object.freeze({ error: 'unavailable' } as const)
  type Surface = Parameters<typeof registry.list>[0]
  return Object.freeze({
    // A page decision can narrow the authenticated staff scope, never substitute a different actor.
    calendarView(access: Decision, cursor?: string) {
      if (!('session' in subject) || subject.realm !== 'staff' || subject.person !== access.person ||
          subject.site !== access.site || subject.stage !== access.stage) return
      return onBusy(() => {
        const nested = db.isTransaction
        if (!nested) begin(db)
        try {
          if (access.expires <= tick()) return
          const page = registryFor({ rows: access.rows, slots: access.slots })
          const request = cursor === undefined ? query : { ...query, cursor }
          return stageScreen(access, page.call('UI', 'bookings.calendar', 1, request))
        } finally { if (!nested) db.exec('ROLLBACK') }
      }, undefined)
    },
    list: (surface: Surface) => onBusy(() => registry.list(surface), []),
    call: <K extends Id>(surface: Surface, id: K, major: number, data: Proposal[K]['input']) =>
      onBusy(() => registry.call(surface, id, major, data), unavailable),
    mcp: (name: string, args: unknown) => onBusy(() => registry.mcp(name, args), {
      isError: true, structuredContent: unavailable,
      content: [{ type: 'text', text: JSON.stringify(unavailable) }],
    }),
    download: (ref: string) => onBusy(() => download(ref), unavailable),
  })
}
