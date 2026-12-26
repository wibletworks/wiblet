import { closeSync, constants, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import type { Custody } from '../install/recovery.mts';
import type { Destination } from '../install/recipe.mts';

type Target = Destination['target'];
type Cut = Omit<Custody, 'oldWriterRevoked' | 'oldWriterStopped'> & { old: Target; next: Target };
function requireState(ok: unknown): asserts ok {
  if (!ok) throw Error('Writer held');
}
function durable(root: string, name: string, data: string) {
  const fd = openSync(join(root, name), 'wx', 0o600);
  try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
  const dir = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

// Only the supervisor can reach this directory. Every simulated effect admission
// and the final fence use the same write lock. No provider or dispatch capability.
export function supervisor(root: string, initial?: Target) {
  const file = join(root, 'ledger');
  if (initial) {
    requireState(initial.stage === 'test' && initial.epoch === 1);
    durable(root, 'ledger', '');
  } else {
    const fd = openSync(file, 'r+');
    closeSync(fd);
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE');
  if (initial) {
    db.exec("CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), writer TEXT, cut TEXT, seq INTEGER)");
    db.prepare('INSERT INTO state VALUES(1,?,NULL,0)').run(canonical(initial));
  }
  function locked<T>(operation: (state: Record<string, unknown>) => T) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const state = db.prepare('SELECT * FROM state WHERE id=1').get();
      requireState(state);
      const result = operation(state);
      db.exec('COMMIT');
      return result;
    } catch {
      db.exec('ROLLBACK');
      throw Error('Writer held');
    }
  }
  return {
    probe(writer: Target, seq: number) {
      return locked(state => {
        requireState(state.writer === canonical(writer) && state.cut === null &&
          Number.isSafeInteger(seq) && Number(state.seq) + 1 === seq);
        // Even a rewound database or interrupted commit must see the stop file.
        requireState(lstatSync(join(root, 'stop'), { throwIfNoEntry: false }) === undefined);
        db.prepare('UPDATE state SET seq=? WHERE id=1').run(seq);
        return { admitted: seq, sends: 0 };
      });
    },
    fence(cut: Cut, finalSequence: number) {
      return locked(state => {
        const { old, next } = cut;
        requireState(state.writer === canonical(old) && state.cut === null && state.seq === finalSequence &&
          old.site === next.site && old.stage === next.stage && next.stage === 'test' &&
          next.epoch === old.epoch + 1 && old.binding !== next.binding &&
          old.release === next.release && old.candidate === next.candidate &&
          cut.oldBinding === old.binding && cut.management.binding === old.binding);
        const payload = canonical(cut);
        const pin = sha256(payload);
        durable(root, 'stop', pin);
        db.prepare('UPDATE state SET writer=NULL, cut=? WHERE id=1').run(payload);
        return pin;
      });
    },
    custody(pin: string, target: Target): Custody & { old: Target; next: Target } {
      return locked(state => {
        const marker = lstatSync(join(root, 'stop'));
        requireState(marker.isFile() && marker.nlink === 1 && (marker.mode & 0o777) === 0o600);
        requireState(state.writer === null && typeof state.cut === 'string' && sha256(state.cut) === pin &&
          readFileSync(join(root, 'stop'), 'utf8') === pin);
        const { old, next, ...cut } = JSON.parse(state.cut) as Cut;
        requireState(canonical(next) === canonical(target) && old.binding === cut.oldBinding);
        return { ...cut, old, next, oldWriterRevoked: true, oldWriterStopped: true };
      });
    },
    close() { db.close(); },
  };
}
