// Private Test candidate. The runtime dispatcher owns freshness and admission.
// Never register verifiedInstall as a generic payload handler.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { join, isAbsolute } from 'node:path';
import { MOST, isFrom, Refusal } from '../../internal/bridge/link.ts';
import { reopenOff } from '../../internal/plugin/store.mts';
import { inspectionFingerprint } from './paired-off.mts';
import { withStageReceipt } from './stage-receipt.mts';
import type { Client } from './postgres-off.mts';

type Repository = Parameters<typeof withStageReceipt>;
type Decision = {
  action: 'install-off'; stage: 'test'; owner: string; fingerprint: string; job: string; once: string;
};
type Runtime = {
  host: Repository[0]; connect: Repository[1]; review: Repository[2]; original: Repository[3]; folder: string;
  // Hold pairing, stage readiness and the independently approved management
  // action across use. current must read the live decision, including expiry.
  held(use: (current: () => Promise<Decision | undefined>) => Promise<void>): Promise<void>;
  write(folder: string, stage: 'test', given: unknown): Promise<unknown>;
};
function check(ok: unknown): asserts ok { if (!ok) throw Error('Unavailable'); }
function denied(): never { throw new Refusal('package', 'Installation unavailable.'); }

async function claim(db: Client, values: unknown[], attempt: string, consume: boolean) {
  const params = [...values, attempt, consume];
  const result = await db.query(`SELECT plugin_off.claim_test(${params.map((_,i) => '$'+(i+1)).join(',')})
    AS claim WHERE current_user=session_user AND session_user='off_writer'`, params);
  check(result.rowCount === 1 && result.rows[0]?.claim === attempt);
}

async function consume(connect: Runtime['connect'], values: unknown[], attempt: string) {
  const db = await connect();
  let committing = false;
  try {
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await db.query('SET LOCAL search_path = pg_catalog');
    await db.query("SET LOCAL lock_timeout = '500ms'");
    await db.query("SET LOCAL statement_timeout = '1s'");
    await db.query('SET LOCAL synchronous_commit = on');
    await claim(db, values, attempt, true);
    committing = true;
    check((await db.query('COMMIT')).command === 'COMMIT');
  } finally {
    try { if (!committing) await db.query('ROLLBACK'); }
    finally { db.release(true); }
  }
}

export function reservedReceiver(runtime: Runtime) {
  return {
    // Explicit refusal for the old payload-only table, even for a nested envelope.
    'plugins.installOff': async (_given: unknown) => denied(),
    async verifiedInstall(request: string, signature: unknown) {
      try {
        const { host, connect, original, folder, write } = runtime;
        const r = structuredClone(runtime.review), fingerprint = inspectionFingerprint(r);
        check(isAbsolute(folder) && typeof request === 'string' && Buffer.byteLength(request) <= MOST &&
          typeof signature === 'string' && signature.length === 86 &&
          Buffer.from(signature, 'base64url').toString('base64url') === signature &&
          isFrom(r.admin, 'ask', request, signature));
        const { once, moment, given } = JSON.parse(request);
        check(typeof once === 'string' && /^[A-Za-z0-9_-]{24}$/.test(once) &&
          typeof moment === 'string' && moment.length > 0 && moment.length <= 512);
        const { pin, owner, request: wanted, site, database, epoch, generation, sourcePin } = r;
        const { id, publisher, version, digest } = pin;
        const captures = original.input.captures.filter(c => c.id === id && c.sourcePin === sourcePin);
        check(captures.length === 1);
        const files = captures[0]!.files, paths = [...files.keys()].sort();
        check(Array.isArray(given.files) && given.files.length === paths.length && paths.length <= 256);
        const positions: number[] = given.files.map(([path]: [string]) => paths.indexOf(path));
        check(!positions.includes(-1) && new Set(positions).size === paths.length);
        const pairs = positions.map(i => [paths[i], Buffer.from(files.get(paths[i]!)!).toString('base64')]);
        check(request === JSON.stringify({ format: 1, stage: 'test', epoch, moment, once, call: 'plugins.installOff',
          given: { stage: 'test', action: 'install-off', owner, pin: { id, publisher, version, digest }, files: pairs } }));
        const decision = { action: 'install-off', stage: 'test', owner, fingerprint, job: original.job, once };
        const expected = { ...pin, state: 'off' };
        const attempt = randomUUID();
        let entered = false, complete = false;
        await runtime.held(async current => {
          check(!entered);
          entered = true;
          const authorize = async () => {
            check(same(await current(), decision) && runtime.folder === folder && runtime.original === original &&
              original.job === decision.job && inspectionFingerprint(runtime.review) === fingerprint);
          };
          await authorize();
          let acquisitionProof: string | undefined;
          check(await withStageReceipt(host, connect, r, original, async ({ receipt }) => {
            acquisitionProof = receipt.proof;
            return receipt.job === decision.job;
          }));
          check(acquisitionProof);
          const values = [site, database, epoch, owner, Buffer.from(r.ownerSpki, 'base64url'), id, sourcePin,
            version, publisher, digest, wanted, generation, r.expires, decision.job, acquisitionProof,
            once, moment, signature, positions];
          await authorize();
          await consume(connect, values, attempt);
          // Reacquire the complete receipt fence and hold the claimed exchange
          // on that same connection while the filesystem operation runs.
          let locked: Client;
          check(await withStageReceipt(host, async () => locked = await connect(), r, original, async ({ receipt }) => {
            check(receipt.job === decision.job && receipt.proof === acquisitionProof);
            await claim(locked, values, attempt, false);
            await authorize();
            check(same(await write(folder, 'test', given), expected));
            const reopened = await reopenOff(join(folder, 'plugins'), pin);
            check(reopened.state === 'off' && same(reopened.pin, pin));
            await authorize();
            return true;
          }));
          await authorize();
          complete = true;
        });
        check(complete && inspectionFingerprint(runtime.review) === fingerprint);
        return expected;
      } catch { return denied(); }
    },
  };
}
