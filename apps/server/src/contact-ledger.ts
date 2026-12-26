import type { DatabaseSync } from 'node:sqlite';
import type { DirectoryScope } from './contacts.ts';

// The Contacts store's side of the ledger in contact-authority.sql. It says how far this store has come, and
// carries out here what the ledger says happened. Entries are applied once and in order, in one transaction with the mark.

export interface Mark { turn: number; seq: number; digest: string }
export interface Entry { seq: number; kind: string; subject: string; digest: string }

export function contactLedger(db: DatabaseSync, scope: DirectoryScope) {
  // Without the package digest: what was ended stays ended in the next version of the package.
  const directory = JSON.stringify([scope.installation, scope.site, scope.stage, scope.instance]);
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
  function apply(turn: number, entries: readonly Entry[]) {
    if (db.isTransaction) throw Error('The Contacts store is in use');
    db.exec('BEGIN IMMEDIATE');
    try {
      let { seq, digest } = mark();
      for (const entry of entries) {
        if (entry.seq !== seq + 1) throw Error('The Contacts ledger has a gap');
        carryOut(entry);
        ({ seq, digest } = entry);
      }
      db.prepare('INSERT INTO contacts_mark VALUES (?,?,?,?) ON CONFLICT(directory) DO UPDATE SET turn=excluded.turn,seq=excluded.seq,digest=excluded.digest')
        .run(directory, turn, seq, digest);
      db.exec('COMMIT');
    } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
  }
  return { directory, mark, apply };
}
