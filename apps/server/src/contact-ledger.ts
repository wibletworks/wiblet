import type { DatabaseSync } from 'node:sqlite';
import { partition, type DirectoryScope } from './contacts.ts';

// The Contacts store's side of the ledger in contact-authority.sql. It says how far this store has come, and
// carries out here what the ledger says happened. Entries are applied once and in order, in one transaction with the mark.

export interface Mark { turn: number; seq: number; digest: string }
export interface Entry { seq: number; kind: string; subject: string; digest: string }
export interface Detachment { id: string; ref: string; participant: string[]; expected: number; evidence: string; actor: string; reviewer: string }

export function contactLedger(db: DatabaseSync, scope: DirectoryScope) {
  // Without the package digest: what was ended stays ended in the next version of the package.
  const directory = JSON.stringify([scope.installation, scope.site, scope.stage, scope.instance]);
  const tenant = partition(scope);
  db.exec(`CREATE TABLE IF NOT EXISTS contacts_mark (
    directory TEXT PRIMARY KEY, turn INTEGER NOT NULL, seq INTEGER NOT NULL, digest TEXT NOT NULL) STRICT`);

  function mark(): Mark {
    const row = db.prepare('SELECT turn,seq,digest FROM contacts_mark WHERE directory=?').get(directory);
    return row ? { turn: Number(row.turn), seq: Number(row.seq), digest: String(row.digest) } : { turn: 0, seq: 0, digest: '' };
  }
  function carryOut(entry: Entry) {
    switch (entry.kind) {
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
  function apply(turn: number, entries: readonly Entry[], detached: readonly Detachment[] = []) {
    if (db.isTransaction) throw Error('The Contacts store is in use');
    db.exec('BEGIN IMMEDIATE');
    try {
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
      db.exec('COMMIT');
    } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
  }
  function person(ref: string) {
    const row = db.prepare('SELECT name,state,revision FROM contacts_directory WHERE tenant=? AND ref=?').get(tenant, ref);
    return row && { ref, name: String(row.name), state: String(row.state), revision: Number(row.revision) };
  }
  return { mark, apply, person, slot };
}
