// Synthetic storage exercise only. No Bridge connection or readiness decision.
import { createHmac } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { operationEngine, type Access, type OperationTransaction, type Row, type Scope } from './operations.mts';

export type Destination = Scope & {
  database: string; schema: string; candidate: string; generation: number;
};
// Supplied by a trusted host, never parsed from a page or a preparedness check.
// issued is the authenticated original issue time for the key, including on retries.
export type Decision = Access & Destination & {
  issued?: number;
  changeKey?: string;
  answers?: readonly { digest: string; column: string; question: string }[];
};
const lifetime = 90 * 86400000;

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Storage refused.');
}

/** Use a dedicated private SQLite file and an independent 32-byte key per fixture.
 * Creation is explicit. A missing binding on reopen must never initialise a new store. */
export function operationStorage(db: DatabaseSync, destination: Destination, key: Uint8Array,
    packages: Parameters<typeof operationEngine>[1], forms: Parameters<typeof operationEngine>[2],
    mode: 'create' | 'open', clock = Date.now) {
  const scope = structuredClone(destination);
  const { database, schema, candidate, generation, site, stage, pin } = scope;
  const engine = operationEngine(scope, packages, forms);
  check(database.trim() && schema === engine.schema && /^sha256:[a-f0-9]{64}$/.test(candidate) &&
    Number.isSafeInteger(generation) && generation > 0 && key.byteLength === 32);
  const secret = Uint8Array.from(key);
  const mac = (text: string) => createHmac('sha256', secret).update(text).digest('hex');
  const binding = mac(JSON.stringify([1, site, stage, database, schema, candidate, generation,
    pin.publisher, pin.id, pin.version, pin.digest, forms]));
  const bound = () => {
    const record = db.prepare('SELECT binding, high_water FROM destination WHERE id=1').get();
    check(record?.binding === binding && typeof record.high_water === 'number');
    return record.high_water;
  };
  if (mode === 'create') {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE destination(id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL, high_water INTEGER NOT NULL) STRICT;
        CREATE TABLE entries(seq INTEGER PRIMARY KEY, target TEXT NOT NULL, ref TEXT NOT NULL UNIQUE,
          version INTEGER NOT NULL CHECK(version>0), cells TEXT NOT NULL, event TEXT NOT NULL) STRICT;
        CREATE INDEX ordered ON entries(target,seq);
        CREATE TABLE attempts(token TEXT PRIMARY KEY, proof TEXT NOT NULL, issued INTEGER NOT NULL,
          result TEXT NOT NULL CHECK(result IN ('added','changed'))) STRICT;
        CREATE INDEX expiry ON attempts(issued);
      `);
      db.prepare('INSERT INTO destination VALUES(1, ?, 0)').run(binding);
      db.exec('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  bound();

  // Database contents are trusted fixture state. No manifest string becomes SQL.
  function unpack(record: Record<string, unknown>): Row {
    const { target, ref, version, cells, event } = record;
    check(typeof target === 'string' && typeof ref === 'string' && typeof version === 'number' &&
      typeof cells === 'string' && typeof event === 'string');
    return { table: target, ref, version, cells: JSON.parse(cells), event: JSON.parse(event) };
  }

  return function invoke(current: () => Decision, request: string) {
    if (db.isTransaction) return { result: 'refused' } as const;
    let committing = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      const now = clock();
      check(Number.isSafeInteger(now) && now >= bound());
      const decision = structuredClone(current());
      check(decision.database === database && decision.schema === schema &&
        decision.candidate === candidate && decision.generation === generation);
      const issued = decision.issued;
      const authorised = decision.kind === 'visitor' ? 'visitor/' + decision.key :
        JSON.stringify([decision.actor, decision.changeKey]);
      db.prepare('UPDATE destination SET high_water=? WHERE id=1').run(now);
      db.prepare('DELETE FROM attempts WHERE issued<=?').run(now - lifetime);
      const tx: OperationTransaction = {
        now, secret, exact: true,
        *rows(target) {
          const query = db.prepare('SELECT * FROM entries WHERE target=? ORDER BY seq');
          for (const record of query.iterate(target)) yield unpack(record);
        },
        get(target, ref) {
          const row = db.prepare('SELECT * FROM entries WHERE target=? AND ref=?').get(target, ref);
          return row && unpack(row);
        },
        insert(row) {
          db.prepare('INSERT INTO entries(target,ref,version,cells,event) VALUES(?,?,?,?,?)')
            .run(row.table, row.ref, row.version, JSON.stringify(row.cells), JSON.stringify(row.event));
        },
        change(row, remove) {
          const args = [row.table, row.ref, row.version];
          const result = remove
            ? db.prepare('DELETE FROM entries WHERE target=? AND ref=? AND version=?').run(...args)
            : db.prepare('UPDATE entries SET version=version+1,cells=? WHERE target=? AND ref=? AND version=?')
              .run(JSON.stringify(row.cells), ...args);
          check(result.changes === 1);
        },
        replay(attempt, proof, result) {
          check(attempt === authorised);
          check(typeof issued === 'number' && Number.isSafeInteger(issued) && issued > now - lifetime && issued <= now);
          const prior = db.prepare('SELECT issued,proof,result FROM attempts WHERE token=?').get(mac(attempt));
          if (!prior) return false;
          check(prior.issued === issued && prior.proof === proof && prior.result === result);
          return true;
        },
        remember(attempt, proof, result) {
          check(issued !== undefined);
          const count = db.prepare('SELECT count(*) AS total FROM attempts').get();
          check(typeof count?.total === 'number' && count.total < 10000);
          db.prepare('INSERT INTO attempts(token,proof,issued,result) VALUES(?,?,?,?)')
            .run(mac(attempt), proof, issued, result);
        },
        answerAllowed(digest, column, question) {
          return decision.answers?.some(a => a.digest === digest && a.column === column && a.question === question) === true;
        },
      };
      const reply = engine.execute(decision, request, tx);
      check(Buffer.byteLength(JSON.stringify(reply)) <= 256 * 1024);
      // No async gap between the host's final decision and the commit.
      check(isDeepStrictEqual(decision, current()));
      committing = true;
      db.exec('COMMIT');
      return reply;
    } catch {
      try { if (db.isTransaction) db.exec('ROLLBACK'); }
      catch { return { result: 'unknown' } as const; }
      return { result: committing ? 'unknown' : 'refused' } as const;
    }
  };
}
