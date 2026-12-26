// Installation writer only. Never pass this pool to a listener or the Test host.
import {verify} from 'node:crypto';
import type {Pool} from 'pg';
import {heldPlan,type Supervisor} from '../../bridge/src/keeper-off.ts';
import {PEOPLE_TURN} from './database.ts';
type Decision={action:'install-off';job:string;fingerprint:string};
type Owner={session:{actor:string;id:string};epoch:string};

export function deliveryMessage(s:Supervisor,owner:Owner,decision:Decision){
  const {plan,fingerprint}=heldPlan(s);
  if(plan.review.owner!==owner.session.actor||!owner.session.id||decision.action!=='install-off'||
     !/^[0-9a-f]{64}$/.test(decision.job)||fingerprint!==decision.fingerprint||
     !/^[1-9][0-9]*:[1-9][0-9]*$/.test(owner.epoch))throw Error('Invalid OFF decision');
  return Buffer.from(JSON.stringify(['wiblet-explicit-test-off/v1',plan.systems.management,plan.systems.test,
    plan.systems.production,owner.epoch,decision.action,decision.job,fingerprint]));
}

// One separately signed decision for this job, never an upsert or implicit retry.
// The existing owner_delivery function consumes it under the owner session lock.
export async function approveDelivery(writer:Pool,s:Supervisor,owner:Owner,decision:Decision,signature:Buffer){
  const {plan,current,fingerprint}=heldPlan(s);
  const {session,epoch}=structuredClone({session:owner.session,epoch:owner.epoch});
  const approval=structuredClone(decision),r=plan.review;
  const message=deliveryMessage(s,{session,epoch},approval);
  if(!verify(null,message,s.trusted,signature))throw Error('Missing explicit owner approval');
  await current();
  const db=await writer.connect();
  let committing=false;
  try{
    await db.query('BEGIN');
    await db.query("SET LOCAL search_path=pg_catalog;SET LOCAL lock_timeout='2s';SET LOCAL transaction_timeout='6s'");
    await db.query(PEOPLE_TURN);
    const row=await db.query(`INSERT INTO installation.owner_deliveries(job,actor,site,request,fingerprint,expires)
      SELECT $1,$2,$3,$4,$5,to_timestamp($6::double precision)
      WHERE current_user='postgres' AND session_user=current_user AND inet_server_addr() IS NULL
        AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
        AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
        AND (pg_control_system()).system_identifier::text=$7
        AND identity.hold_agent_session($8,$2) IS TRUE
        AND drafts.hold_credential_owner($3,$2)=$9
        AND installation.off_pending($8,$2,$3,$4)=$10
        AND to_timestamp($6::double precision)>clock_timestamp()
      RETURNING job`,[approval.job,session.actor,r.site,r.request,fingerprint,r.expires,plan.systems.management,session.id,epoch,r.installation]);
    if(row.rowCount!==1||row.rows[0].job!==approval.job||s.signal.aborted)throw Error();
    await current();
    committing=true;
    if((await db.query('COMMIT')).command!=='COMMIT')throw Error();
  }catch{
    if(!committing)await db.query('ROLLBACK').catch(()=>{});
    throw Error(committing?'Reconcile OFF approval before continuing':'OFF approval refused');
  }finally{db.release(true);}
}
