import { isDeepStrictEqual as same } from 'node:util';
import type { PoolClient } from 'pg';
import { Refusal } from '../../../../internal/bridge/link.ts';
import { CALL, decide, inspectOrdinary, nothing, signedDecision, type Family, type Files, type Receipt, type Scope } from '../../../../internal/plugin/ordinary.mts';
import { reachFile, selfFile } from '../folder.ts';

// The Bridge's part for ordinary plugins on Test. It takes a decision that the owner signed, over the paired link, and keeps the
// package with it in one transaction. It runs nothing from a package, and has no way to turn one on.

export interface Stage {
  folder: string; scope: Scope; ownerSpki: string;
  /** Aborted as soon as the pairing or the owner is lost. */
  signal: AbortSignal;
  /** A connection of `ordinary_writer`. */
  connect(): Promise<PoolClient>;
}
/** What is here, without any file. `damaged` means that the record or the package didn't pass its checks. It can still be withdrawn. */
export type Listed = Family & { damaged: boolean };
const says: { [word: string]: string } = {
  binding: 'That decision was for another installation, owner or pairing.',
  once: 'That decision was used for something else.',
  expired: 'That decision has run out. Review it again.',
  reserved: 'This plugin has its own installation path.',
  revision: 'The plugin changed after it was reviewed. Review it again.',
  publisher: 'Another publisher has this ID here.',
  bytes: 'This version was here with other bytes. Give the changed package a new version.',
  withdrawn: 'This version was withdrawn and can’t come back. Use a newer one.',
  installed: 'What is installed isn’t what the decision says.',
  older: 'An update needs a newer version of an installed plugin.',
  full: 'This stage has 32 plugins, which is the most it takes.',
  package: 'The package isn’t the one that was signed.',
};
const refuse = (word: string) => new Refusal('plugin-' + word, says[word]!);
const bounded = (value: unknown, fields: string[]): value is Record<string, unknown> =>
  Object(value) === value && !Array.isArray(value) && same(Object.keys(value as object).sort(), fields);

function unpack(given: unknown): Files {
  if (!Array.isArray(given) || given.length > 256) throw refuse('package');
  const files = new Map<string, Buffer>();
  for (const item of given) {
    const [path, text] = Array.isArray(item) && item.length === 2 ? item : [];
    const bytes = typeof text === 'string' ? Buffer.from(text, 'base64') : null;
    if (typeof path !== 'string' || files.has(path) || !bytes || bytes.toString('base64') !== text) throw refuse('package');
    files.set(path, bytes);
  }
  return files;
}

export function ordinaryStage(stage: Stage) {
  const { folder, ownerSpki, signal } = stage, scope = structuredClone(stage.scope);
  /** The private folder still names this pairing and this database. */
  function held() {
    const self = selfFile.read(folder), reach = reachFile.read(folder);
    if (signal.aborted || scope.stage !== 'test' || self?.stage !== 'test' || self.epoch !== scope.epoch || !self.admin ||
      reach?.stage !== 'test' || !reach.established || reach.name !== scope.database || reach.database !== 'wiblet_test') throw refuse('binding');
  }
  async function inTurn<T>(begin: string, run: (db: PoolClient) => Promise<T>): Promise<T> {
    held();
    const db = await stage.connect(); let done = false;
    try {
      await db.query(`${begin}; SET LOCAL search_path = pg_catalog; SET LOCAL statement_timeout = '8s'; SET LOCAL transaction_timeout = '12s'; SET LOCAL synchronous_commit = on`);
      const got = await run(db);
      held();
      done = true; // From here on nobody can tell, unless it answers. The same decision may be sent again.
      if ((await db.query('COMMIT')).command !== 'COMMIT') throw new Error('the plugin change did not commit');
      return got;
    } catch (error) {
      if (!done) await db.query('ROLLBACK').catch(() => {});
      const { code, message } = error as { code?: string; message: string };
      throw code === 'WB001' && Object.hasOwn(says, message) ? refuse(message) : error;
    } finally { db.release(true); }
  }

  async function change(given: Record<string, unknown>): Promise<Receipt> {
    const { message, signature, files } = given;
    let decision, bytes: Files | null = null;
    try { decision = signedDecision(message as string, signature as string, ownerSpki); } catch { throw new Refusal('plugin-signature', 'That isn’t a decision by this stage’s owner.'); }
    if (decision.action === 'install' || decision.action === 'update') {
      bytes = unpack(files);
      const { publisher, id, version, digest } = decision;
      try { if (!same(inspectOrdinary(bytes).pin, { publisher, id, version, digest })) throw new Error(); } catch { throw refuse('package'); }
    } else if (files !== null) throw refuse('package');
    return inTurn('BEGIN', async db => (await db.query('SELECT ordinary.apply($1, $2, $3, $4, $5) AS receipt',
      [message, signature, ownerSpki, bytes && [...bytes.keys()], bytes && [...bytes.values()]])).rows[0].receipt);
  }

  /** Every signature and step again, from nothing, and for an installed one its bytes. One that fails says so and hides no other. */
  async function look(db: PoolClient): Promise<{ listed: Listed; files: Files | null }[]> {
    const record = (await db.query('SELECT ordinary.record() AS record')).rows[0].record;
    if (!record || record.current.owner_spki !== ownerSpki || record.current.owner_id !== scope.owner || record.current.epoch !== scope.epoch ||
      record.current.installation !== scope.installation || record.current.site !== scope.site || record.current.database_id !== scope.database) throw refuse('binding');
    const found = [];
    for (const { changes, ...family } of record.families) {
      let files: Files | null = null, damaged = false;
      try {
        let at = nothing();
        for (const { message, signature, receipt, by: { spki, ...by } } of changes) {
          const d = signedDecision(message, signature, spki), { installation, site, database, epoch, owner, once, action } = d;
          if (!same({ installation, site, database, epoch, owner }, by)) throw new Error();
          at = decide(at, d, family.instance);
          if (!same(receipt, { ...at.family, once, action })) throw new Error();
        }
        if (!same(at.family, family)) throw new Error();
        if (family.state !== 'removed') {
          files = new Map((await db.query('SELECT path, bytes FROM ordinary.files($1)', [family.id])).rows.map(({ path, bytes }) => [path, bytes]));
          const { publisher, id, version, digest } = family;
          if (!same(inspectOrdinary(files).pin, { publisher, id, version, digest })) throw new Error();
        }
      } catch (error) {
        if ((error as { code?: string }).code) throw error; // The database, and not what is in it.
        damaged = true; files = null;
      }
      found.push({ listed: { ...family, damaged }, files });
    }
    return found;
  }
  const looking = () => inTurn('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', look);

  return {
    /** For the table of what the paired admin may ask. The link has checked who asks. */
    calls: { async [CALL](given: unknown): Promise<unknown> {
      if (bounded(given, ['do']) && given.do === 'list') return (await looking()).map(({ listed }) => listed);
      if (bounded(given, ['do', 'files', 'message', 'signature']) && given.do === 'change') return change(given);
      throw refuse('package');
    } },
    /** Inside this Bridge only: the installed package, checked, with copies of its files. For reviewing a later step, not for running it. */
    async reopen(id: string) {
      const found = (await looking()).find(({ listed }) => listed.id === id);
      if (!found?.files || found.listed.state !== 'off') throw refuse('installed');
      return { ...found.listed, files: found.files };
    },
  };
}
