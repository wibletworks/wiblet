import type { DatabaseSync } from 'node:sqlite';
import { partition, type DirectoryScope } from './contacts.ts';

// The Contacts store's side of the ledger in contact-authority.sql. It says how far this store has come, and
// carries out here what the ledger says happened. Entries are applied once and in order, in one transaction with the mark.

export interface Mark { turn: number; seq: number; digest: string }
export interface Entry { seq: number; kind: string; subject: string; digest: string }
export interface Detachment { id: string; ref: string; participant: string[]; expected: number; evidence: string; actor: string; reviewer: string }

/** What plugins/contacts/plugin.json declares for both states. A site's own answer is `keepDays`: nothing is removed because of this number alone. */
export const KEEP_DAYS = 365;

export function contactLedger(db: DatabaseSync, scope: DirectoryScope, keepDays: number | null) {
  if (keepDays !== null && !(Number.isSafeInteger(keepDays) && keepDays > 0)) throw Error('Say for how many days Contacts keeps people, or null to remove nobody by age');
  // Without the package digest: what was ended stays ended in the next version of the package.
  const directory = JSON.stringify([scope.installation, scope.site, scope.stage, scope.instance]);
  const tenant = partition(scope);
  db.exec(`CREATE TABLE IF NOT EXISTS contacts_mark (
    directory TEXT PRIMARY KEY, turn INTEGER NOT NULL, seq INTEGER NOT NULL, digest TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS contacts_withdrawn (directory TEXT, participant TEXT, PRIMARY KEY(directory,participant)) STRICT;
    PRAGMA secure_delete=ON`);
  // Every version of the package that kept people here.
  const every = directory.slice(0, -1) + ',';

  function mark(): Mark {
    const row = db.prepare('SELECT turn,seq,digest FROM contacts_mark WHERE directory=?').get(directory);
    return row ? { turn: Number(row.turn), seq: Number(row.seq), digest: String(row.digest) } : { turn: 0, seq: 0, digest: '' };
  }
  let erased = false;
  function erase(ref: string) {
    erased = true;
    for (const table of ['contacts_directory', 'contacts_history', 'contacts_touched'])
      db.prepare(`DELETE FROM ${table} WHERE substr(tenant,1,length(?1))=?1 AND ref=?2`).run(every, ref);
    // The digest is made from the name. Without the row a late retry of the first request would add the person again.
    db.prepare("UPDATE contacts_requests SET digest='' WHERE substr(tenant,1,length(?1))=?1 AND ref=?2").run(every, ref);
  }
  /** Noted by the store itself, so that no way of changing a person can forget it. The tables are made by `contacts`. */
  function watch() {
    db.exec(`CREATE TABLE IF NOT EXISTS contacts_touched (tenant TEXT, ref TEXT, at INTEGER NOT NULL, PRIMARY KEY(tenant,ref)) STRICT;
      INSERT OR IGNORE INTO contacts_touched SELECT tenant,ref,unixepoch() FROM contacts_directory;
      ${['INSERT ON contacts_directory', 'UPDATE ON contacts_directory', 'INSERT ON contacts_history'].map((on, i) =>
        `CREATE TRIGGER IF NOT EXISTS contacts_touched_${i} AFTER ${on} BEGIN
          INSERT INTO contacts_touched VALUES (NEW.tenant,NEW.ref,unixepoch()) ON CONFLICT(tenant,ref) DO UPDATE SET at=excluded.at; END;`).join('')}`);
  }
  function expired() {
    if (keepDays === null) return 0;
    const refs = db.prepare('SELECT DISTINCT ref FROM contacts_touched WHERE substr(tenant,1,length(?1))=?1 AND at<=unixepoch()-?2').all(every, keepDays * 86400);
    for (const { ref } of refs) erase(String(ref));
    return refs.length;
  }
  function carryOut(entry: Entry) {
    switch (entry.kind) {
      case 'erased': return erase(entry.subject);
      case 'withdrawn': {
        const participant = JSON.stringify(JSON.parse(entry.subject));
        db.prepare('INSERT OR IGNORE INTO contacts_withdrawn VALUES (?,?)').run(directory, participant);
        db.prepare('DELETE FROM contacts_history WHERE substr(tenant,1,length(?1))=?1 AND participant=?2').run(every, participant);
        return;
      }
      // Only kept here so that a management database from before it can't bring the grant back.
      case 'ended': return;
      default: throw Error('This version of Contacts doesn’t know the ledger entry ' + entry.kind);
    }
  }
  function slot(participant: readonly string[]) {
    const row = db.prepare('SELECT ref,action,version FROM contacts_history WHERE tenant=? AND participant=? ORDER BY version DESC LIMIT 1')
      .get(tenant, JSON.stringify(participant));
    return row ? { ref: String(row.ref), linked: row.action === 'link', version: Number(row.version) } : { ref: null, linked: false, version: 0 };
  }
  function alone<T>(run: () => T): T {
    if (db.isTransaction) throw Error('The Contacts store is in use');
    db.exec('BEGIN IMMEDIATE');
    try {
      watch();
      const result = run();
      db.exec('COMMIT');
      // A store that keeps a write-ahead log would still have the old page in it.
      if (erased) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      erased = false;
      return result;
    } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
  }
  function apply(turn: number, entries: readonly Entry[], detached: readonly Detachment[] = []) {
    alone(() => {
      let { seq, digest } = mark();
      for (const entry of entries) {
        if (entry.seq !== seq + 1) throw Error('The Contacts ledger has a gap');
        carryOut(entry);
        ({ seq, digest } = entry);
      }
      // Only the very link that was reviewed. One made since then has a later version.
      for (const d of detached) {
        const last = slot(d.participant);
        if (last.linked && last.ref === d.ref && last.version === d.expected) db.prepare('INSERT INTO contacts_history VALUES (?,?,?,?,?,?,?,?,?)')
          .run(tenant, JSON.stringify(d.participant), d.expected + 1, d.ref, 'detach', d.actor, d.reviewer, d.evidence, d.id);
      }
      db.prepare('INSERT INTO contacts_mark VALUES (?,?,?,?) ON CONFLICT(directory) DO UPDATE SET turn=excluded.turn,seq=excluded.seq,digest=excluded.digest')
        .run(directory, turn, seq, digest);
      expired();
    });
  }
  function person(ref: string) {
    const row = db.prepare('SELECT name,state,revision FROM contacts_directory WHERE tenant=? AND ref=?').get(tenant, ref);
    return row && { ref, name: String(row.name), state: String(row.state), revision: Number(row.revision) };
  }
  /**
   * The records linked to this person now, under any version of the package. One that was detached was somebody else's.
   * Null when nobody has this reference.
   */
  function linked(ref: string): string[][] | null {
    if (!db.prepare('SELECT 1 FROM contacts_directory WHERE substr(tenant,1,length(?1))=?1 AND ref=?2').get(every, ref)) return null;
    return db.prepare(`SELECT DISTINCT participant FROM contacts_history h WHERE substr(tenant,1,length(?1))=?1 AND ref=?2 AND action='link'
      AND version=(SELECT max(version) FROM contacts_history l WHERE l.tenant=h.tenant AND l.participant=h.participant)`).all(every, ref)
      .map(row => JSON.parse(String(row.participant)) as string[]);
  }
  const withdrawn = (participant: readonly string[]) => !!db.prepare('SELECT 1 FROM contacts_withdrawn WHERE directory=? AND participant=?').get(directory, JSON.stringify(participant));
  return { mark, apply, person, slot, linked, withdrawn, expire: () => alone(expired) };
}
