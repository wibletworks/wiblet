// Host-private decision writer. Only Live can pass an authenticated request.
// No session, signing key, role or review is taken from the wire.
import { receiveOwnerChange } from '../../../tools/plugin-sdk/owner-channel.mts';
import { inspectionFingerprint } from '../../../tools/plugin-sdk/paired-off.mts';
import type { DispatchBinding } from '../../../tools/plugin-sdk/dispatch-owner.mts';
import type { Client } from '../../../tools/plugin-sdk/postgres-off.mts';

export type DecisionWriter = { signal:AbortSignal; connect():Promise<Client> };
export const ownerCall='plugin.off.owner.v1';
function need(valid:unknown):asserts valid { if (!valid) throw Error('Decision unavailable'); }

export async function decideOff(binding:DispatchBinding, writer:DecisionWriter, request:unknown, ready:()=>Promise<boolean>) {
  const {signal}=writer, review=structuredClone(binding.review), {job}=binding.original;
  const fingerprint=inspectionFingerprint(review);
  const current=async()=>{
    need(await ready() && !signal.aborted && signal===writer.signal && binding.original.job===job &&
      inspectionFingerprint(binding.review)===fingerprint);
  };
  await current();
  const ack=await receiveOwnerChange({review,signal,job,async commit(m){
    await current();
    const db=await writer.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await db.query("SET LOCAL statement_timeout='2s'");
      await current();
      const result=await db.query('SELECT plugin_off.owner_change($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS stored',
        [job,fingerprint,review.owner,Buffer.from(review.ownerSpki,'base64url'),review.site,review.database,
          review.epoch,review.generation,review.expires,review.request,m.action,m.once,Buffer.from(m.proof,'base64url')]);
      need(result.rowCount===1 && result.rows[0]?.stored===true);
      await current();
      need((await db.query('COMMIT')).command==='COMMIT');
      return true;
    } finally { db.release(true); }
  }},request);
  need(ack);
  await current();
  return ack;
}
