// Host-only SQLite exercise. Never expose the database, writer, grant or consent controls to a plugin.
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { client, validate } from './mock.mts';
import { fixture, type Attribution, type Provider, type Request, type Scope, type State } from './provider.mts';

type Op = Request['operation'];
export type Pin = { publisher: string; id: string; version: string; digest: string; contract: 1 };
export type Acceptance = Scope & {
  event: string; kind: 'forms.submission.accepted'; major: 1; record: string; revision: string; consumer: Pin;
};
export type Writer = { record(fact: Acceptance): { ref: string; fresh: boolean } };
type Descriptor = Readonly<{ owner: string; id: string; major: number; revision: string; fingerprint: string }>;
export type Selection = Readonly<{ grantId: string; descriptors: readonly Descriptor[] }>;
type Resolve = (context: Scope & Attribution & { actor: string; now: number }) => Selection | null;
export type Ticket = { actor: string; grant: string };
const opaque = (id: string) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const pin = (p: Pin) => [p.publisher, p.id, p.version, p.digest, p.contract];
const target = (s: Scope) => [s.installation, s.site, s.stage, s.instance];
const denied = new Error('Analytics unavailable');

// The source owner authenticates the producer and supplies its trusted scope. Only the
// source protocol applies here. A provider pin or narrower event format cannot veto intake.
function sourceFact(scope: Scope, fact: Acceptance): Acceptance {
  const { installation, site, stage, instance, event, kind, major, record, revision, consumer } = fact;
  const { publisher, id, version, digest, contract } = consumer;
  const word = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
  if (JSON.stringify(target(fact)) !== JSON.stringify(target(scope)) || (stage !== 'dev' && stage !== 'test')
    || ![installation, site, instance, event, record, revision, publisher, id].every(word)
    || kind !== 'forms.submission.accepted' || major !== 1 || contract !== 1
    || typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)
    || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid Forms source');
  return { installation, site, stage, instance, event, kind, major, record, revision,
    consumer: { publisher, id, version, digest, contract } };
}

function recordReceipt(db: DatabaseSync, scope: Scope, writer: Writer, fact: Acceptance) {
  if (!db.isTransaction) throw Error('Missing source transaction');
  const f = sourceFact(scope, fact);
  const { ref, fresh } = writer.record(structuredClone(f));
  if (typeof fresh !== 'boolean' || typeof ref !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(ref)
    || !db.isTransaction) throw Error('Invalid source receipt');
  return { ref, fresh, f };
}

// With no compatible registration the host does not even open an analytics store.
export function sourceOnly(db: DatabaseSync, scope: Scope, writer: Writer, fact: Acceptance) {
  const { ref, fresh } = recordReceipt(db, scope, writer, fact);
  return { ref, queue: fresh ? 'off' as const : 'replay' as const };
}

// Compatibility adapter for the host at a38a92a1. Its record() returns only a reference.
// Use the same connection and existing writer lock. Never infer freshness from missing analytics.
export function sqliteWriter(db: DatabaseSync, source: { record(fact: Acceptance): string }): Writer {
  return { record(fact) {
    if (!db.isTransaction) throw denied;
    const key = JSON.stringify([...target(fact), fact.event]);
    const find = db.prepare('SELECT ref FROM main.source_facts WHERE source_key=?');
    const before = find.get(key);
    const ref = source.record(fact);
    if (!db.isTransaction || find.get(key)?.ref !== ref || (before && before.ref !== ref)) throw denied;
    return { ref, fresh: before === undefined };
  } };
}

export function store(db: DatabaseSync, input: Provider, binding: Scope, attribution: Attribution,
  sourcePin: Pin, revision: string, now: () => number = Date.now,
  registration?: { workspace: string; packageDigest: string; existingOnly: boolean }) {
  const provider = structuredClone(input);
  validate(provider);
  const { installation, site, stage, instance } = binding;
  const { page, release, contentRevision, templateVersion } = attribution;
  const scope = { installation, site, stage, instance };
  const served = { page, release, contentRevision, templateVersion };
  const source = JSON.stringify(pin(sourcePin));
  if ((stage !== 'dev' && stage !== 'test') || ![installation, site, instance, ...Object.values(served)].every(opaque)
    || !/^[a-f0-9]{64}$/.test(revision) || !/^[a-f0-9]{64}$/.test(sourcePin.digest)
    || sourcePin.contract !== 1) throw denied;
  const identity = JSON.stringify([scope, served, provider, revision, source, 'first-write-v1',
    ...(registration ? [registration.workspace, registration.packageDigest] : [])]);
  const get = (sql: string, ...args: string[]) => db.prepare(sql).get(...args);
  const clock = () => {
    const n = now();
    if (!Number.isSafeInteger(n) || n < 0) throw denied;
    return n;
  };
  function transaction<T>(run: () => T): T {
    if (db.isTransaction) throw denied;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (get('SELECT binding FROM analytics_target WHERE id=1')?.binding !== identity) throw denied;
      const value = run();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  if (db.isTransaction) throw denied;
  if (!registration?.existingOnly) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS analytics_target(id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS analytics_grants(actor TEXT PRIMARY KEY, token TEXT UNIQUE, rights TEXT, expires INTEGER) STRICT;
      CREATE TABLE IF NOT EXISTS analytics_consent(epoch TEXT PRIMARY KEY, active INTEGER CHECK(active IN (0,1))) STRICT;
      CREATE TABLE IF NOT EXISTS analytics_changes(generation INTEGER PRIMARY KEY, mode TEXT, actor TEXT, token TEXT) STRICT;
      CREATE TABLE IF NOT EXISTS analytics_sources(event TEXT PRIMARY KEY, ref TEXT UNIQUE, kind TEXT, provenance TEXT, epoch TEXT,
        generation INTEGER, authority TEXT, captured INTEGER DEFAULT 0 CHECK(captured IN (0,1))) STRICT;
      CREATE INDEX IF NOT EXISTS analytics_pending ON analytics_sources(authority,generation) WHERE captured=0 AND epoch IS NOT NULL;
    `);
    db.prepare('INSERT OR IGNORE INTO analytics_target VALUES(1,?)').run(identity);
  }
  transaction(() => undefined);

  function grant(actor: string, rights: readonly (Op | 'collect')[], expires: number): Ticket {
    if (!opaque(actor) || !Number.isSafeInteger(expires) || !Array.isArray(rights)
      || rights.some(r => !['inspect', 'plan', 'configure', 'collect'].includes(r))) throw denied;
    const token = randomUUID();
    const selected = JSON.stringify(rights);
    return transaction(() => {
      if (expires <= clock()) throw denied;
      db.prepare('INSERT OR REPLACE INTO analytics_grants VALUES(?,?,?,?)').run(actor, token, selected, expires);
      return { actor, grant: token };
    });
  }
  function rights(actor: string, token: string): string[] {
    const row = get('SELECT rights,expires FROM analytics_grants WHERE actor=? AND token=?', actor, token);
    return row && Number(row.expires) > clock() ? JSON.parse(String(row.rights)) : [];
  }
  // Only the host may supply this resolver. It reads the current owner-reviewed selection
  // under the same transaction and intersects the registry with live actor and sponsor rights.
  function registeredSession(ticket: Ticket, approved: Selection, resolve: Resolve) {
    const actor = ticket.actor;
    function selection(value: Selection | null) {
      if (!value || !opaque(value.grantId) || !Array.isArray(value.descriptors)) throw denied;
      const pinned = new Map<Op, string>();
      for (const d of value.descriptors) {
        const op = (Object.keys(provider.operations) as Op[]).find(k => provider.operations[k].id === d.id);
        if (!op || pinned.has(op) || d.owner !== provider.publisher + '/' + provider.id
          || d.major !== 1 || d.revision !== revision || typeof d.fingerprint !== 'string'
          || !/^[a-f0-9]{64}$/.test(d.fingerprint)) throw denied;
        pinned.set(op, d.fingerprint);
      }
      if (!pinned.has('inspect')) throw denied;
      return { key: JSON.stringify([value.grantId, [...pinned].sort()]), pinned };
    }
    const saved = selection(approved);
    const liveSelection = () => {
      const live = selection(resolve({ ...scope, ...served, actor, now: clock() }));
      if (saved.key !== live.key) throw denied;
      return saved.pinned;
    };
    // A committed write can outlive permission to disclose its reply. Check again
    // while transferring the prepared bytes to the synchronous host-owned sink.
    function handoff(send: () => boolean) {
      try {
        return transaction(() => {
          const permits = rights(actor, ticket.grant);
          const selected = liveSelection();
          if (![...selected.keys()].every(op => permits.includes(op))) throw denied;
          return send() === true;
        });
      } catch { return false; }
    }
    return { ...session(ticket, liveSelection), handoff };
  }

  function session({ actor, grant: token }: Ticket, review?: () => ReadonlyMap<Op, string>) {
    const effective = () => {
      const selected = review?.();
      return rights(actor, token).filter(op => !selected || selected.has(op as Op));
    };
    let app: ReturnType<typeof fixture> | undefined;
    return client(provider, {
      discover: () => app!.discover(), api: r => app!.api(r), admin: r => app!.admin(r), mcp: r => app!.mcp(r),
    }, function locked<T>(fallback: T, run: () => T) {
      try {
        return transaction(() => {
          const permitted = effective();
          if (!permitted.includes('inspect')) throw denied;
          const state: State = { captures: new Map(), changes: [] };
          for (const row of db.prepare('SELECT generation,mode FROM analytics_changes ORDER BY generation').all()) {
            if (row.generation !== state.changes.length + 1 || (row.mode !== 'off' && row.mode !== 'capture')) throw denied;
            state.changes.push({ expected: row.generation, mode: row.mode });
          }
          for (const row of db.prepare('SELECT event,kind FROM analytics_sources WHERE captured=1 ORDER BY rowid').all()) {
            const event = String(row.event);
            if (!opaque(event) || (row.kind !== 'pageview' && row.kind !== 'conversion')) throw denied;
            state.captures.set(event, { ...scope, ...served, event, name: row.kind, major: 1 });
          }
          const before = state.changes.length;
          // The fixture converts a failed check to a closed response. Also abort the
          // surrounding transaction, even if a later read succeeds again.
          let lost = false;
          const stillHeld = () => {
            try {
              if (JSON.stringify(effective()) !== JSON.stringify(permitted)) lost = true;
            } catch { lost = true; }
            if (lost) throw denied;
          };
          app = fixture(provider, scope, served, {
            allowed: (_s, _p, op) => { stillHeld(); return permitted.includes(op); },
            withAuthorityLock: (_s, _p, fn) => fn(() => 1), // same SQLite writer transaction
            health: () => 'ready', now: clock, resolve: () => null,
          }, state);
          const value = run();
          if (state.changes.length !== before) {
            const next = state.changes[before]!;
            stillHeld();
            if (!permitted.includes('configure')) throw denied;
            db.prepare('INSERT INTO analytics_changes VALUES(?,?,?,?)').run(next.expected, next.mode, actor, token);
          }
          stillHeld();
          return value;
        });
      } catch { return fallback; }
      finally { app = undefined; }
    });
  }
  function consent() {
    const epoch = randomUUID();
    transaction(() => db.prepare('INSERT INTO analytics_consent VALUES(?,1)').run(epoch));
    return epoch;
  }
  const config = () => get('SELECT generation,mode FROM analytics_changes ORDER BY generation DESC LIMIT 1');
  function current(epoch: string, service: Ticket) {
    return get('SELECT active FROM analytics_consent WHERE epoch=?', epoch)?.active === 1
      && rights(service.actor, service.grant).includes('collect');
  }

  // Invoked by the synthetic source writer only. The authority and consent epoch are
  // fixed before the original write commits. Delivery is always a separate transaction.
  function remember(event: string, ref: string, kind: 'pageview' | 'conversion', provenance: string, epoch: string, service: Ticket, fresh?: boolean) {
    if (!opaque(event) || typeof ref !== 'string' || !/^[a-f0-9-]{32,36}$/.test(ref)) throw denied;
    const prior = get('SELECT ref,kind,provenance FROM analytics_sources WHERE event=?', event);
    if (prior) {
      if (fresh === true || prior.ref !== ref || prior.kind !== kind || prior.provenance !== provenance) throw denied;
      return ref;
    }
    // A pre-existing receipt without an original decision stays outside analytics forever.
    if (kind === 'conversion' && fresh !== true) return ref;
    const setting = config();
    const eligible = setting?.mode === 'capture' && current(epoch, service);
    db.prepare('INSERT INTO analytics_sources(event,ref,kind,provenance,epoch,generation,authority) VALUES(?,?,?,?,?,?,?)')
      .run(event, ref, kind, provenance, eligible ? epoch : null, eligible ? Number(setting.generation) : null, eligible ? service.grant : null);
    return ref;
  }
  function provenance(f: Acceptance) {
    return createHash('sha256').update(JSON.stringify([f.record, f.revision])).digest('hex');
  }

  // The source host owns BEGIN IMMEDIATE and COMMIT. This hook never waits for a worker.
  // Source conflicts remain errors. Only an optional analytics write may be discarded.
  function intake(writer: Writer, fact: Acceptance, lookup?: string | ((event: string) => string | null), service?: Ticket) {
    const { ref, fresh, f } = recordReceipt(db, scope, writer, fact);
    if (!fresh) return { ref, queue: 'replay' as const };
    if (!lookup || !service || JSON.stringify(pin(f.consumer)) !== source || !opaque(f.event)
      || !/^[a-f0-9-]{32,36}$/.test(ref)) return { ref, queue: 'off' as const };
    db.exec('SAVEPOINT optional_analytics');
    try {
      const epoch = typeof lookup === 'function' ? lookup(f.event) : lookup;
      if (!epoch || !get("SELECT 1 FROM main.sqlite_schema WHERE type='table' AND name='analytics_target'")
        || get('SELECT binding FROM analytics_target WHERE id=1')?.binding !== identity) {
        db.exec('RELEASE optional_analytics');
        return { ref, queue: 'off' as const };
      }
      remember(f.event, ref, 'conversion', provenance(f), epoch, service, true);
      const row = get('SELECT epoch FROM analytics_sources WHERE event=? AND ref=?', f.event, ref);
      if (!row || (typeof lookup === 'function' && lookup(f.event) !== epoch) || (row.epoch && !current(epoch, service))) throw denied;
      db.exec('RELEASE optional_analytics');
      return { ref, queue: row.epoch ? 'queued' as const : 'off' as const };
    } catch {
      // A database-wide abort cannot honestly be reported as an accepted receipt.
      if (!db.isTransaction) throw denied;
      db.exec('ROLLBACK TO optional_analytics; RELEASE optional_analytics');
      return { ref, queue: 'unavailable' as const };
    }
  }

  // Strict conformance probe for the original combined transaction.
  function acceptance(writer: Writer, fact: Acceptance, epoch: string, service: Ticket) {
    const f = sourceFact(scope, fact);
    if (JSON.stringify(pin(f.consumer)) !== source || !opaque(f.event)) throw denied;
    return transaction(() => {
      const { ref, fresh } = writer.record(f);
      if (typeof fresh !== 'boolean') throw denied;
      return remember(f.event, ref, 'conversion', provenance(f), epoch, service, fresh);
    });
  }
  function deliverLocked(ref: string, service: Ticket) {
    const row = get('SELECT * FROM analytics_sources WHERE ref=?', ref);
    const setting = config();
    if (!row || !row.epoch || row.authority !== service.grant || setting?.mode !== 'capture'
      || setting.generation !== row.generation || !current(String(row.epoch), service)) return 'off';
    if (row.captured === 1) return 'duplicate';
    const changed = db.prepare('UPDATE analytics_sources SET captured=1 WHERE ref=? AND captured=0').run(ref);
    if (changed.changes !== 1 || !current(String(row.epoch), service)) throw denied;
    return 'captured';
  }
  function deliver(ref: string, service: Ticket) {
    try { return transaction(() => deliverLocked(ref, service)); }
    catch { return 'unavailable'; }
  }

  // Host-only, called once at public response time. An unavailable or unstable
  // consent decision permanently excludes this occurrence from the queue.
  function servedOnce(event: string, service: Ticket, lookup: () => string | null) {
    try {
      return transaction(() => {
        if (!opaque(event)) throw denied;
        const prior = get('SELECT kind FROM analytics_sources WHERE event=?', event);
        if (prior) return prior.kind === 'pageview' ? 'replay' : 'conflict';
        const sample = () => {
          try { return lookup(); } catch { return null; }
        };
        const epoch = sample();
        remember(event, event, 'pageview', event, epoch || '', service);
        if (!get('SELECT epoch FROM analytics_sources WHERE event=?', event)?.epoch) return 'off';
        if (!epoch || sample() !== epoch || !current(epoch, service)) {
          db.prepare('UPDATE analytics_sources SET epoch=NULL,generation=NULL,authority=NULL WHERE event=?').run(event);
          return 'off';
        }
        return 'queued';
      });
    } catch { return 'unavailable'; }
  }

  // The original decision doubles as an outbox. Select and count at most one event under
  // one lock, with no lease or external acknowledgement to lose. Skip retired decisions.
  function next(service: Ticket, active: () => boolean = () => true,
    eligible: (event: string, epoch: string, kind: 'pageview' | 'conversion') => boolean = () => true) {
    try {
      return transaction(() => {
        if (active() !== true || !rights(service.actor, service.grant).includes('collect')) return 'off';
        const pending = db.prepare(`SELECT s.ref,s.event,s.epoch,s.kind FROM analytics_sources s
          JOIN analytics_consent c ON c.epoch=s.epoch AND c.active=1
          WHERE s.captured=0 AND s.epoch IS NOT NULL AND s.authority=? AND s.generation=(
            SELECT generation FROM analytics_changes ORDER BY generation DESC LIMIT 1
           ) ORDER BY s.rowid`);
        for (const row of pending.iterate(service.grant)) {
          const { event, epoch, ref, kind } = row;
          if (kind !== 'pageview' && kind !== 'conversion') throw denied;
          if (eligible(String(event), String(epoch), kind) !== true) continue;
          const status = deliverLocked(String(ref), service);
          if (active() !== true || eligible(String(event), String(epoch), kind) !== true) throw denied;
          return status;
        }
        return 'idle';
      });
    } catch { return 'unavailable'; }
  }
  return { session: (ticket: Ticket) => session(ticket), registeredSession, grant, consent, intake, servedOnce, acceptance, deliver, next,
    navigation: (event: string, epoch: string, service: Ticket) =>
      transaction(() => remember(event, event, 'pageview', event, epoch, service)),
    revoke: ({ actor, grant }: Ticket) => transaction(() =>
      db.prepare('DELETE FROM analytics_grants WHERE actor=? AND token=?').run(actor, grant)),
    withdraw: (epoch: string) => transaction(() =>
      db.prepare('UPDATE analytics_consent SET active=0 WHERE epoch=?').run(epoch)),
  };
}
