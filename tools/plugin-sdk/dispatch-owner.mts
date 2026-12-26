// Host-only Test binding. No owner key or authority is taken from the request.
import { createPublicKey, verify } from 'node:crypto';
import { inspectionFingerprint, type Review } from './paired-off.mts';
import type { routeOff } from './off-dispatch.mts';

type Runtime = NonNullable<Parameters<typeof routeOff>[0]>;
type Lease = Parameters<Parameters<Runtime['serialize']>[0]>[0];
export type DispatchBinding = Pick<Runtime,'host'|'connect'|'review'|'original'> & {
  // Trusted stage-local loss signal. Never acquire a management lock here.
  ownerCurrent(job: string, fingerprint: string): Promise<boolean>;
};
type Live = Pick<Runtime,'ready'|'folder'|'write'> & {
  withPolicy(run: (policy: Lease['policy']) => Promise<void>): Promise<void>;
};
function check(value: unknown): asserts value { if (!value) throw Error('Dispatch unavailable'); }

export function installDecision(review: Review, job: string) {
  check(typeof job === 'string' && /^[0-9a-f]{64}$/.test(job));
  return Buffer.from(JSON.stringify(['wiblet-test-install-off/v1',inspectionFingerprint(review),job]));
}

export function bindDispatch(binding: DispatchBinding, live: Live): Runtime {
  const {host,connect,review,original}=binding;
  const {ready,folder,write}=live;
  return {host,connect,review,original,ready,folder,write,
    async serialize(use) {
      const r=structuredClone(review), fingerprint=inspectionFingerprint(r), job=original.job;
      const message=installDecision(r,job);
      const spki=Buffer.from(r.ownerSpki,'base64url');
      const key=createPublicKey({key:spki,type:'spki',format:'der'});
      check(key.asymmetricKeyType==='ed25519' &&
        key.export({type:'spki',format:'der'}).toString('base64url')===r.ownerSpki);
      const db=await connect();
      let done=false,entered=false;
      try {
        await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await db.query('SET LOCAL search_path = pg_catalog');
        await db.query("SET LOCAL lock_timeout = '500ms'");
        await db.query("SET LOCAL statement_timeout = '1s'");
        const read=async()=>{
          check(!done && await binding.ownerCurrent(job,fingerprint)===true &&
            inspectionFingerprint(review)===fingerprint && original.job===job);
          const result=await db.query(`SELECT proof,nonce FROM plugin_off.dispatch_test($1,$2,$3,$4,$5,$6,$7,$8,$9)
            WHERE session_user=current_user AND current_user='off_writer'`,
            [job,fingerprint,r.owner,spki,r.site,r.database,r.epoch,r.generation,r.expires]);
          const row=result.rows[0];
          check(result.rowCount===1 && row && Buffer.isBuffer(row.proof) && row.proof.length===64 &&
            verify(null,message,key,row.proof));
          const nonce=row.nonce;
          check(nonce===null || (typeof nonce==='string' && /^[A-Za-z0-9_-]{24}$/.test(nonce)));
          return nonce;
        };
        await read();
        await live.withPolicy(async policy=>{
          check(!entered && !done);
          entered=true;
          const fresh=()=>{
            const age=policy.age();
            check(policy.number===r.policy && Number.isSafeInteger(policy.seconds) && policy.seconds>0 &&
              Number.isFinite(age) && age>=0 && age<=policy.seconds*1000);
          };
          fresh();
          await use({policy,reservation:read,async current(){
            await read();
            return {action:'install-off',stage:'test',owner:r.owner,job,fingerprint};
          }});
          await read();
          fresh();
        });
        check(entered);
        await read();
        done=true;
        check((await db.query('COMMIT')).command==='COMMIT');
      } finally {
        try { if (!done) await db.query('ROLLBACK'); }
        finally { done=true; db.release(true); }
      }
    },
  };
}
