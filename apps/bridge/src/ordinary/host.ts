import { isDeepStrictEqual as same } from 'node:util';
import type { PoolClient } from 'pg';
import { Refusal } from '../../../../internal/bridge/link.ts';
import { areaOf, CALL, CARRIES, decide, inspectOrdinary, layoutOf, nothing, signedDecision, type Family, type Files, type Receipt, type Scope } from '../../../../internal/plugin/ordinary.mts';
import { closed, expecting, follow, inOrder, keepFence, newFence, readFence, type Fence, type Point, type Step } from '../../../../internal/plugin/ordinary-fence.mts';
import { reachFile, selfFile } from '../folder.ts';
import { operate, planned, type Answer, type Who } from './operate.ts';

// The Bridge's part for ordinary plugins on Test. It takes a decision that the owner signed, over the paired link, and keeps the
// package with it in one transaction. It runs nothing from a package. Only the owner's decision to turn one on does that, and only
// if the host supplied `on`.

export interface Stage {
  folder: string; scope: Scope; ownerSpki: string;
  /** Aborted as soon as the pairing or the owner is lost. */
  signal: AbortSignal;
  /** A connection of `ordinary_writer`. */
  connect(): Promise<PoolClient>;
  /** Without this, no plugin can be turned on here, and one that was on is closed. */
  on?: {
    /** A connection of one plugin's own login, from `prepareTables`. */
    connect(area: string): Promise<PoolClient>;
    /** Whether this stage still allows this exact plugin to be on. Asked again before each commit. */
    allows(plugin: Family): Promise<boolean>;
    /** 32 bytes from the vault that stay the same, for telling a repeated act from another one. */
    key: Uint8Array;
  };
}
/** What is here, without any file. `damaged` means that the record or the package didn't pass its checks. It can still be withdrawn.
 * `ready` means that its operations are answered now. It can be on and not ready, such as after a new pairing. */
export type Listed = Family & { damaged: boolean; ready: boolean };
/** For the admin, which remembers the steps too. */
export type Look = { at: Point; /** The next ones after what it knew, at most 100. */ steps: Step[]; plugins: Listed[] };
/** What a page is read under, for a program on the admin's side that has to know exactly that. */
export type Proof = { /** The owner's signed yes that the plugin is on under. */ message: string; signature: string;
  /** The server and login of the connection that reads, as that connection says. */ system: string; login: string };
export type Proven = Proof & { page: Extract<Answer, { result: 'page' }> };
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
  on: 'Turn the plugin off first.',
  earlier: 'Going back needs an earlier version that was here.',
  tables: 'The plugin’s own tables aren’t ready for exactly this package.',
  closed: 'This plugin can’t be used on this stage now.',
  restored: 'Test’s record of plugins isn’t the one that was here before. All plugins stay closed.',
  request: 'The plugin refused this request.',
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
  async function inTurn<T>(begin: string, run: (db: PoolClient) => Promise<T>, connect = stage.connect, seconds = 12): Promise<T> {
    held();
    const db = await connect(); let done = false;
    try {
      await db.query(`${begin}; SET LOCAL search_path = pg_catalog; SET LOCAL statement_timeout = '8s'; SET LOCAL transaction_timeout = '${seconds}s'; SET LOCAL synchronous_commit = on`);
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

  /** Every signature and step again, from nothing, and for an installed one its bytes. One that fails says so and hides no other. */
  async function look(db: PoolClient): Promise<{ family: Family; ready: boolean; damaged: boolean; files: Files | null; kept: Set<string>; last?: Step }[]> {
    const record = (await db.query('SELECT ordinary.record() AS record')).rows[0].record;
    if (!record || record.current.owner_spki !== ownerSpki || record.current.owner_id !== scope.owner || record.current.epoch !== scope.epoch ||
      record.current.installation !== scope.installation || record.current.site !== scope.site || record.current.database_id !== scope.database) throw refuse('binding');
    const found = [];
    for (const { changes, ready, ...family } of record.families) {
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
      found.push({ family, ready, damaged, files, kept: new Set<string>(changes.map(({ message }: Step) => message)), last: changes.at(-1) });
    }
    return found;
  }
  /** The record while no change can happen, held against what this Bridge remembers. A change with a lost answer has ended by then. */
  const looking = (since?: number) => inOrder(folder, () => seen(since));
  async function seen(since?: number) {
    const got = await inTurn('BEGIN READ ONLY', async db => {
      await db.query('SELECT pg_advisory_xact_lock_shared(7224)');
      const found = await look(db), at: Point = (await db.query('SELECT ordinary.point() AS at')).rows[0].at;
      const after = async (number: number): Promise<Step[]> => (await db.query('SELECT ordinary.steps($1) AS steps', [number])).rows[0].steps;
      // A stage that never had a decision starts it. Any other needs what was remembered.
      const known = readFence(folder) ?? (at.number === 0 ? newFence(scope.database) : null);
      const steps: Step[] = [];
      while (known && known.number + steps.length < at.number) {
        const more = await after(known.number + steps.length);
        if (!more.length) break;
        steps.push(...more);
      }
      let fence: Fence | null = null;
      try {
        for (const { message, signature, spki } of steps) signedDecision(message, signature, spki);
        fence = known && follow(known, scope.database, at, steps);
      } catch { /* A step that nobody signed. */ }
      if (!fence) throw refuse('restored');
      return { found, at, known, fence, steps: since === undefined ? [] : await after(since) };
    });
    if (!same(got.known, got.fence) || !readFence(folder)) keepFence(folder, got.fence);
    return got;
  }
  const usable = ({ family, ready, damaged }: Awaited<ReturnType<typeof look>>[number], fence: Fence) => !!stage.on && ready && !damaged && !closed(fence, family);

  const change = (given: Record<string, unknown>) => inOrder(folder, async (): Promise<Receipt> => {
    const { files, message, signature } = given as { files: unknown; message: string; signature: string };
    let d, bytes: Files | null = null;
    try { d = signedDecision(message, signature, ownerSpki); } catch { throw new Refusal('plugin-signature', 'That isn’t a decision by this stage’s owner.'); }
    if (CARRIES.includes(d.action)) {
      bytes = unpack(files);
      const { publisher, id, version, digest } = d;
      try { if (!same(inspectOrdinary(bytes).pin, { publisher, id, version, digest })) throw new Error(); } catch { throw refuse('package'); }
    } else if (files !== null) throw refuse('package');
    const { found, fence } = await seen(), here = found.find(({ family }) => family.id === d.id);
    let allowed = async () => true;
    if (!here?.kept.has(message)) {
      if ((bytes || d.action === 'turn-on') && fence.withdrawn.includes(`${d.id}@${d.version}`)) throw refuse('withdrawn');
      if (d.action === 'turn-on') {
        const { on } = stage;
        if (!here?.files || here.damaged || here.family.digest !== d.digest) throw refuse('installed');
        const { digest, open } = layoutOf(here.files), { services } = inspectOrdinary(here.files).brings;
        if (digest !== d.layout) throw refuse('tables');
        // Nothing here gives a plugin a service or an answer to a visitor, so one that is promised either stays off.
        if (!on || services.length || !d.allows!.every(operation => open.includes(operation))) throw refuse('closed');
        const plugin = { ...here.family, allows: d.allows! };
        allowed = async () => await on.allows(structuredClone(plugin)) === true;
      }
    }
    if (!await allowed()) throw refuse('closed');
    // Kept first. If the answer is lost, the plugin stays closed and a withdrawal counts, also if the database is then put back.
    keepFence(folder, expecting(fence, message));
    let receipt: Receipt;
    try {
      receipt = await inTurn('BEGIN', async db => {
        const got = (await db.query('SELECT ordinary.apply($1, $2, $3, $4, $5) AS receipt', [message, signature, ownerSpki, bytes && [...bytes.keys()], bytes && [...bytes.values()]])).rows[0].receipt;
        if (!await allowed()) throw refuse('closed');
        return got;
      });
    } catch (error) {
      if (error instanceof Refusal) keepFence(folder, fence); // It certainly didn't happen.
      throw error;
    }
    // It did, and that is the answer, whatever happens to this next look.
    await seen().then(({ at }) => { if (at.number === fence.number) keepFence(folder, fence); }).catch(() => {});
    return receipt;
  });

  async function use(given: Record<string, unknown>): Promise<Answer | Proof | Proven> {
    const plain = given.do === 'use', read = given.do !== 'inspect';
    const { id, instance, revision, at, who, request } = given as { id: string; instance: string; revision: number; at: Point; who: Who; request: string };
    const { on } = stage, now = await looking(), here = now.found.find(({ family }) => family.id === id);
    if (!on || !here?.files || !usable(here, now.fence)) throw refuse('closed');
    if (!same(at, now.at) || here.family.instance !== instance || here.family.revision !== revision) throw refuse('revision');
    const { publisher, version, digest, allows } = here.family, pin = { publisher, id, version, digest }, area = areaOf(scope.database, instance);
    let ready;
    try { ready = planned({ site: scope.site, pin, files: here.files, allows }, who, request); } catch { throw refuse('request'); }
    if (!plain && ready.plan.kind !== 'page') throw refuse('request');
    const allowed = async () => { if (await on.allows(structuredClone(here.family)) !== true) throw refuse('closed'); };
    await allowed();
    // Shorter than a change waits, so turning off always gets its turn.
    return inTurn('BEGIN', async db => {
      const open = await db.query('SELECT ordinary.hold($1, $2, $3, $4, $5, $6, $7) AS open', [id, instance, revision, digest, ready.operation, at.number, at.head]);
      if (open.rows[0].open !== true) throw refuse('closed');
      let got: Answer | undefined;
      try { if (read) got = await operate(db, area, on.key, revision, who, request, ready); } catch (error) {
        if ((error as { code?: string }).code) throw error;
        throw refuse('request');
      }
      await allowed();
      if (plain) return got!;
      const { system, login } = (await db.query('SELECT (pg_control_system()).system_identifier::text AS system, session_user::text AS login')).rows[0];
      const proof = { message: here.last!.message, signature: here.last!.signature, system, login };
      return got?.result === 'page' ? { ...proof, page: got } : proof;
    }, () => on.connect(area), 4);
  }

  return {
    /** For the table of what the paired admin may ask. The link has checked who asks. */
    calls: { async [CALL](given: unknown): Promise<unknown> {
      if (bounded(given, ['do', 'since']) && given.do === 'list' && Number.isSafeInteger(given.since) && (given.since as number) >= 0) {
        const { at, steps, found, fence } = await looking(given.since as number);
        return { at, steps, plugins: found.map(one => ({ ...one.family, damaged: one.damaged, ready: usable(one, fence) })) } satisfies Look;
      }
      if (bounded(given, ['do', 'files', 'message', 'signature']) && given.do === 'change') return change(given);
      if (bounded(given, ['at', 'do', 'id', 'instance', 'request', 'revision', 'who']) && ['use', 'inspect', 'read'].includes(given.do as string)) return use(given);
      throw refuse('package');
    } },
    /** Inside this Bridge only: the installed package, checked, with copies of its files. For reviewing a later step, not for running it. */
    async reopen(id: string) {
      const here = (await looking()).found.find(({ family }) => family.id === id);
      if (!here?.files || here.damaged || here.family.state !== 'off') throw refuse('installed');
      return { ...here.family, files: here.files };
    },
  };
}
