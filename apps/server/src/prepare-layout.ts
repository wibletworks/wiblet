// Private, explicit Keeper operation on the confirmed OFF handle. No activation or signing.
import {isDeepStrictEqual as same} from 'node:util';
import {heldPlan} from '../../bridge/src/keeper-off.ts';
import {openTestStage} from '../../bridge/src/test-runtime.ts';
import {visitorWriter} from '../../bridge/src/visitor-writer.ts';
import {prepareLayoutIn} from '../../bridge/src/keeper-layout.ts';
import {reopenOff} from '../../../internal/plugin/store.mts';
import {verifyFormsPlan,type IntakeSource} from './first-intake.ts';
import {ownerAdmission,type OffSupervisor} from './test-off-supervisor.ts';

function need(ok:unknown):asserts ok {if(!ok)throw Error('Private Test preparation refused');}
export type LayoutSource=Pick<IntakeSource,'keeper'|'signed'|'form'>;
export async function prepareLayout(off:OffSupervisor,exchange:Parameters<typeof openTestStage>[1],input:LayoutSource){
  const {supervisor,owner,socket,vault}=off;
  const held=heldPlan(supervisor),r=held.plan.review;
  const {keeper}=input;
  const {signed,form}=structuredClone({signed:input.signed,form:input.form});
  const plan=structuredClone(keeper.plan());
  need(signed.socket===socket&&owner.session.actor===r.owner&&r.ownerSpki!==r.admin&&r.ownerSpki!==r.bridge);
  verifyFormsPlan(r,plan,signed);
  const stage=await openTestStage(supervisor,exchange);
  let committing=false;
  try{
    const host=stage.supervise(keeper);
    const decision={scope:stage.scope,pin:r.pin,receipt:structuredClone(exchange.receipt),
      revision:0,active:null,action:'install-off'};
    async function current(){
      need(same(await host.current(),{decision,witness:null}));
      await held.current();
      need(!stage.signal.aborted&&!keeper.signal.aborted&&same(plan,keeper.plan()));
      verifyFormsPlan(r,plan,signed);
      await host.disk(r.pin);
    }
    return await ownerAdmission(owner,r.site).held.transact(async value=>{
      need(await value('SELECT installation.hold_private_test($1,$2)',[r.site,r.owner])==='t');
      await current();
      const {files}=await reopenOff(stage.store,r.pin);
      const db=await vault.connect();
      try{
        await db.query('BEGIN');
        const result=await prepareLayoutIn(db,{database:r.database,epoch:r.epoch,system:held.plan.systems.test,
          form,policy:r.policy,schema:plan.release.schema,layout:plan.release.layout,message:plan.message,
          decision,job:decision.receipt.job,fingerprint:held.fingerprint},files,current);
        committing=true;
        need((await db.query('COMMIT')).command==='COMMIT');
        const target={area:result.area,database:r.database,epoch:r.epoch,system:held.plan.systems.test};
        return {result,measure:(client:Parameters<typeof visitorWriter>[0],expires:number)=>
          visitorWriter(client,()=>vault.connect(),target,expires)};
      }catch(error){
        if(!committing)await db.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{db.release(true);}
    });
  }catch{
    throw Error(committing?'Test layout requires reconciliation':'Test layout unavailable');
  }finally{stage.close();}
}
