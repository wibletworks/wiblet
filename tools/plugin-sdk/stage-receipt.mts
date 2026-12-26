// Unmounted trusted Test repository. The receipt comparison never writes.
import { createHash, createPublicKey } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { exchangeLocked, type Action } from './stage-exchange.mts';
import type { Host } from './acquisition.mts';
import { prepareOff } from './off-transaction.mts';
import { inspectionFingerprint, type Review } from './paired-off.mts';
import type { Attempt, Client } from './postgres-off.mts';
import type { reconciledBinding } from './receipt-binding.mts';

type Evidence = NonNullable<Awaited<ReturnType<Parameters<typeof reconciledBinding>[1]>>>;
export type Projection = Pick<Evidence, 'stage' | 'job' | 'receipt' | 'installed'>;
type Original = Attempt & { nonce: string; issued: number };
const fence = `SELECT plugin_off.inspect_test($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
  AS generation WHERE current_user=session_user AND session_user='off_writer'`;

// inspect_test has already locked the matching package/job link. The restricted
// login cannot read p.job. one_off_request makes (owner_id,request) unique.
const metadata = `SELECT j.job, j.issued, j.expires, j.state, a.proof, a.packages, p.record
  FROM plugin_off.job j JOIN plugin_off.receipt a USING(job,request)
  JOIN plugin_off.package p ON p.id=$1 AND p.version=$2
  WHERE j.owner_id=$3 AND j.request=$4 AND j.epoch=$5 AND j.generation=$6
    AND a.generation=j.generation+1 AND j.state='spent' AND a.packages=1
    AND j.issued<=floor(extract(epoch FROM clock_timestamp()))::bigint
    AND $7::bigint>extract(epoch FROM clock_timestamp())
    AND current_user=session_user AND session_user='off_writer'`;

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Stage receipt unavailable');
}

/** Only a stage-local, side-effect-free comparison may run while locks are held.
 * The original trusted capture and signed ticket must stay stationary. No data
 * from the comparison may be published before this returns true. */
export async function withStageReceipt(host: Host, connect: () => Promise<Client>, review: Review,
  original: Original, compare: (projection: Projection) => Promise<boolean>): Promise<boolean> {
  return transaction(host, connect, review, original, { mode: 'compare', compare });
}

// Only a fresh successful reserve permits the runtime to dispatch once.
// Any other outcome requires reconciliation. Never retry the install here.
export async function stageExchange(host: Host, connect: () => Promise<Client>, review: Review,
  original: Original, action: Action) {
  try {
    if (!action || !['read','reserve','confirm'].includes(action.mode)) return false;
    return await transaction(host, connect, review, original, action.mode === 'read'
      ? { mode: 'read', compare: action.compare } : structuredClone(action));
  } catch { return false; }
}

async function transaction(host: Host, connect: () => Promise<Client>, review: Review, original: Original,
  action: Action | { mode: 'compare'; compare: (projection: Projection) => Promise<boolean> }) {
  try {
    const r = structuredClone(review), fingerprint = inspectionFingerprint(r);
    const { site, database, epoch, generation, owner, ownerSpki, pin, sourcePin, request } = r;
    const { job, nonce, issued, signature, input, repositories } = original;
    const prior = generation - 1;
    check(r.operations.length === 1 && request === original.request &&
      typeof nonce === 'string' && /^[0-9a-f]{64}$/.test(nonce) &&
      Number.isSafeInteger(issued) && issued >= 0 && Number.isSafeInteger(issued + 300) &&
      job === createHash('sha256').update(JSON.stringify(
        ['wiblet-test-intent/v1', r.installation, nonce, issued, request])).digest('hex') &&
      same(input.scope, { site, stage: 'test', database, epoch, generation: prior }));
    const key = Buffer.from(ownerSpki, 'base64url');
    const publicKey = createPublicKey({ key, format: 'der', type: 'spki' });
    check(publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') === ownerSpki);
    const db = await connect();
    let committing = false;
    try {
      await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await db.query("SET LOCAL search_path = pg_catalog");
      await db.query("SET LOCAL lock_timeout = '500ms'");
      await db.query("SET LOCAL statement_timeout = '1s'");
      const writing = action.mode === 'reserve' || action.mode === 'confirm';
      if (writing) await db.query('SET LOCAL synchronous_commit = on');
      const params = [site, database, epoch, owner, key, pin.id, sourcePin,
        pin.version, pin.publisher, pin.digest, request, generation, r.expires];
      const locked = async () => {
        const held = await db.query(fence, params);
        check(held.rowCount === 1 && String(held.rows[0]?.generation) === String(generation));
        const rows = await db.query(metadata, [pin.id, pin.version, owner, request, epoch, prior, r.expires]);
        const row = rows.rows[0];
        check(rows.rowCount === 1 && row && row.job === job && row.state === 'spent' && row.packages === 1 &&
          String(row.issued) === String(issued) && String(row.expires) === String(issued + 300));
        return row;
      };
      const row = await locked();
      // Replay the original owner review at issue time, never renew the job.
      // The current clock is enforced independently by inspect_test and metadata.
      const write = prepareOff(host, { input, repositories, owner: { id: owner, publicKey, current: true },
        job: { id: job, request, issued, expires: issued + 300, state: 'pending-owner' },
        now: () => issued }, signature);
      const proof = createHash('sha256').update(key).update(signature).digest('hex');
      const record = write.additions[0]?.record;
      check(proof === row.proof && write.additions.length === 1 && write.nextGeneration === generation &&
        record && same(row.record, record) && same(record, { ...pin, state: 'off', sourcePin, source: record.source }));
      const evidence: Projection = {
        stage: { site, stage: 'test', database, epoch, generation, owner, ownerSpki, sourcePin, active: true },
        job: { job, request, generation: prior, epoch, owner, state: 'spent' },
        receipt: { job, request, proof, generation, packages: 1 },
        installed: { ...pin, job, state: 'off', sourcePin },
      };
      check(inspectionFingerprint(review) === fingerprint);
      if (action.mode === 'compare') check(await action.compare(evidence) === true);
      else check(await exchangeLocked(db, params, r, evidence, write.additions[0]!.files, action));
      check(same(row, await locked()) && inspectionFingerprint(review) === fingerprint);
      if (writing) {
        committing = true;
        check((await db.query('COMMIT')).command === 'COMMIT');
      }
    } finally {
      try { if (!committing) check((await db.query('ROLLBACK')).command === 'ROLLBACK'); }
      finally { db.release(true); }
    }
    return inspectionFingerprint(review) === fingerprint;
  } catch { return false; }
}
