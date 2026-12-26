// Operator-only. No signing keys or release selection in this module.
import {isDeepStrictEqual as same} from 'node:util';
import {canonical,sha256} from '../../../internal/publishing/delivery.ts';
import {heldPlan,type Supervisor} from '../../bridge/src/keeper-off.ts';
import type {Host,IntakeApproval} from '../../../internal/plugin/stage-host.mts';
import {verifyFormsPlan,type VerifiedPlan} from './first-intake.ts';
import type {firstOwner} from './claimed-test.ts';
type Delivered=Parameters<typeof firstOwner>[1];
type Review={project:Parameters<Delivered['reviewVisitor']>[0];release:ReturnType<Host['plan']>['release'];
  form:'question'|'enquiry';proof:Omit<VerifiedPlan,'signature'>;expires:number;replaces?:IntakeApproval['replaces']};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Private Test preparation unavailable');}

export async function reviewFirstPlan(supervisor:Supervisor,delivered:Delivered,
    access:Pick<Host,'connect'|'signal'>,input:Review){
  const held=heldPlan(supervisor),{review:r,systems}=held.plan;
  const {project,release,form,proof,expires,replaces}=structuredClone(input);
  const {installation,site,database,epoch,admin,bridge,owner,pin,policy,ownerSpki}=r;
  const receipt=structuredClone(delivered.receipt);
  const {socket,expires:until,leases,selectors}=proof;
  need(receipt.request===r.request&&receipt.generation===r.generation&&receipt.sourcePin===r.sourcePin&&
    same(release.pin,pin)&&release.stage==='test'&&release.site===site&&release.database===database&&
    (form==='question'||form==='enquiry')&&Number.isSafeInteger(expires)&&expires>Date.now()&&
    expires<=Math.min(r.expires*1000,until-5000)&&Number.isSafeInteger(until)&&socket.startsWith('/'));
  const message=canonical(['forms-start-v1',{installation,socket,epoch,admin,bridge,release},
    {policy,expires:until,leases,selectors}]);
  const plan={installation,epoch,policy,release,message};
  const current=async()=>{
    access.signal.throwIfAborted();
    await held.current();
    const db=await access.connect();
    try{
      const row=await db.query(`SELECT 1 FROM live.policy y
        WHERE current_database()='wiblet_test' AND inet_server_addr() IS NULL AND current_user=session_user
          AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
          AND plugin_off.target($2,$3,$4) AND y.number=$1
          AND y.open->$5::text->>'to'='forms.send'
          AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN y.wall
            AND least(y.wall+y.fresh*1000,$6::bigint-1)`,[policy,database,epoch,systems.test,form,expires]);
      need(row.rowCount===1);
    }finally{db.release(true);}
    await held.current();
    access.signal.throwIfAborted();
  };
  await current();
  const original=await delivered.reviewVisitor(project);
  const {once,build,forms}=original;
  const find=(id:string,candidate:string)=>{
    const item=forms.find(f=>f.id===id);
    need(item&&candidate===release.candidate);
    return {...item};
  };
  const descriptor=find(form,release.candidate);
  const scope={installation,site,database,epoch,owner,ownerSpki,stage:'test' as const,publisher:pin.publisher,id:pin.id};
  const intake:IntakeApproval={action:'open-submissions',decision:{scope,active:null,revision:1,pin,receipt,
    action:'switch',release:{generation:release.generation,bundle:sha256(message)}},candidate:release.candidate,
    policy,build,once,expires,...(replaces?{replaces}:{})};
  let used=false;
  return {message,descriptor,async confirm(signature:string){
    need(!used);used=true;
    const signed={socket,expires:until,leases,selectors,signature};
    verifyFormsPlan(r,plan,signed);
    await current();
    need(same(await delivered.reviewVisitor(project),original));
    const ports={signal:access.signal,connect:()=>access.connect(),plan(){
      verifyFormsPlan(r,plan,signed);
      return structuredClone(plan);
    },question:(candidate:string)=>find('question',candidate),enquiry:(candidate:string)=>find('enquiry',candidate)};
    return {ports,project,form,signed:structuredClone(signed),intake:structuredClone(intake),
      binding:{installation,site,database,stage:'test' as const,epoch,admin,bridge,owner,policy,
        generation:release.generation,candidate:release.candidate,build,once}};
  }};
}
