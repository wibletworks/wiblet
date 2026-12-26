// One short, private Test placement. No wire-supplied pool, package, key or transport.
import {createHash,randomUUID} from 'node:crypto';
import {stat} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual as same} from 'node:util';
import type {PoolClient} from 'pg';
import {stageProvider} from '../../../internal/plugin/provider-stage.mts';
import {providerRecorder} from '../../../internal/plugin/provider-journal.mts';
import type {TestCapture} from '../../../internal/plugin/form-notice-worker.mts';
import {reopenOff} from '../../../internal/plugin/store.mts';
import type {Value} from '../../../internal/persistence/gateway.ts';
import {forms111} from '../../bridge/src/forms-receipt.ts';
import type {InstalledIntake} from '../../bridge/src/installed-visitor.ts';
import {heldPlan,testPlanMessage,type Supervisor} from '../../bridge/src/keeper-off.ts';
import {ageOf,type Clock} from '../../bridge/src/clock.ts';
import {schedule,tick} from '../../bridge/src/jobs.ts';
import {oneProof} from './test-owner-signer.ts';
import type {ProviderTurn} from './provider-settings.ts';

type Args=Parameters<typeof stageProvider>;
type Target=Parameters<ReturnType<typeof stageProvider>['pendingIn']>[1];
type Booking=Target['booking'];
type Role='notice_settings'|'notice_recorder';
export type NoticePorts={
  connect(role:Role):Promise<PoolClient>;
  clock:Clock;
  // Fixed trusted plugin composition supplied by the supervisor. No HTTP implementation.
  resendTestCapture(site:string,generation:number,route:string,script:readonly {status:number;body:{id:string}}[]):
    {capture:TestCapture;requests():readonly unknown[]};
  // Bound to the enrolled owner and the same signed plan, never a visitor session.
  guard:<T>(supervisor:Supervisor,run:(current:()=>Promise<void>)=>Promise<T>)=>Promise<T>;
};
const digest=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const mail=['hello@example.invalid','desk@example.invalid'];
const provider:TestCapture['provider']=Object.freeze({publisher:'wiblet-works',id:'resend',version:'0.2.1',contract:1,
  digest:'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8'});
const profile=digest(JSON.stringify(['test-recorder/v1',provider,mail]));
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test notice unavailable');}
const noManagementSql:Value=async()=>{throw Error('No management SQL in visitor');};

export function installedNotices(s:Supervisor,ports:NoticePorts,management:string,folder:string,signal:AbortSignal){
  const held=heldPlan(s),r=held.plan.review;
  const {site,owner,installation,database:name,epoch}=r;
  const scope={site,installation,source:{name,epoch,stage:'test' as const}};
  const source=scope.source;
  const who={site,stage:'test' as const,actor:owner,human:owner,issuer:null,grant:null};
  const state=new WeakMap<PoolClient,()=>Promise<void>>();
  let approved:Booking|undefined;
  async function check(){signal.throwIfAborted();await held.current();signal.throwIfAborted();}
  async function copies(pin:typeof provider){
    const {contract,...expected}=pin;
    const [aa,bb]=await Promise.all([stat(management),stat(join(folder,'plugins'))]);
    need(aa.dev!==bb.dev||aa.ino!==bb.ino);
    const [a,b]=await Promise.all([reopenOff(management,expected),reopenOff(join(folder,'plugins'),expected)]);
    need(contract===1 && same(a,b));
    return {pin,management:a.files,stage:b.files};
  }
  const authorize:Args[2]=async(_value,target,actual)=>{
    if(!same(scope,actual)||target.actor!==owner||target.human!==owner||target.issuer!==null||
       target.grant!==null||target.site!==site||target.stage!=='test')return;
    const current=async()=>{
      await check();
      return !('booking' in target) || (same(approved,target.booking) && Date.now()<target.booking.expires);
    };
    if(!await current())return;
    const [consumer,seller]=await Promise.all([copies(forms111),copies(provider)]);
    return {scope,target,profile,ready:true,consumer,provider:seller,withdrawn:signal,current};
  };
  async function transaction<T>(role:Role,use:(db:PoolClient)=>Promise<T>){
    await check();
    const db=await ports.connect(role);
    try{
      await db.query("BEGIN; SET LOCAL search_path=pg_catalog,pg_temp; SET LOCAL transaction_timeout='5s'; SET LOCAL lock_timeout='2s'");
      const result=await db.query(`SELECT 1 FROM pg_roles r WHERE r.rolname=session_user AND current_user=session_user
        AND current_database()='wiblet_test' AND session_user=$1 AND inet_server_addr() IS NULL
        AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
        AND rolcanlogin AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
        AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid)
        AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
        AND plugin_off.target($2,$3,$4)`,[role,name,epoch,held.plan.systems.test]);
      need(result.rowCount===1);
      const answer=await use(db);
      await check();
      need((await db.query('COMMIT')).command==='COMMIT');
      return answer;
    }finally{db.release(true);}
  }
  const email:ProviderTurn={within:(_value,use)=>ports.guard(s,()=>transaction('notice_settings',
    db=>use(stageProvider(db,scope,authorize))))};
  const visitor:Required<Pick<InstalledIntake,'noticeTurn'|'noticeIn'>>={
    noticeTurn(db,run){
      if(!approved || approved.expires<=Date.now())return run(check);
      return ports.guard(s,async current=>{
        need(!state.has(db));state.set(db,current);
        try{return await run(current);}finally{state.delete(db);}
      });
    },
    async noticeIn(db,form,definition){
      const current=state.get(db), booking=approved;
      if(!current||!booking||form!==booking.form||definition!==booking.digest||Date.now()>=booking.expires)return null;
      await current();
      return {value:noManagementSql,authorize,target:{...who,booking:structuredClone(booking)}};
    }
  };
  async function review(form:'enquiry'|'question',definition:string,revision:number,binding:InstalledIntake['binding']){
    const b=structuredClone(binding);
    need(!approved && b.stage==='test' && b.owner===owner && b.site===site && b.database===name && b.installation===installation &&
      b.epoch===epoch && b.policy===r.policy && b.admin===r.admin && b.bridge===r.bridge &&
      Number.isSafeInteger(revision) && revision>0 && /^[0-9a-f]{64}$/.test(definition));
    need(form==='question' || form==='enquiry');
    const generation=await ports.guard(s,()=>transaction('notice_recorder',async db=>{
      const {rows}=await db.query(`SELECT p.generation FROM notice_trial.policy p
        JOIN plugin_ops.current_release x ON x.site=p.site AND x.database_id=p.name AND x.stage=p.stage
        JOIN form_receipts.intake i ON i.generation=x.generation AND i.candidate=x.candidate AND i.plugin=x.plugin
        WHERE p.installation=$1 AND p.site=$2 AND p.stage='test' AND p.name=$3 AND p.epoch=$4
          AND p.external AND p.profile=$5 AND p.pins=$6::jsonb AND x.enabled AND x.plugin='forms'
          AND x.generation=$7 AND x.candidate=$8 AND x.package=$9 AND NOT i.closed
          AND i.policy=$10 AND i.build=$11 AND i.nonce=$12 AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
          AND i.decision#>>'{scope,owner}'=$13 AND i.decision#>>'{scope,installation}'=p.installation::text
          AND i.decision#>>'{scope,epoch}'=p.epoch::text
          AND EXISTS(SELECT FROM notice_trial.forms_received f JOIN form_receipts.pending w USING(receipt,ref)
            WHERE f.installation=p.installation AND f.name=p.name AND f.epoch=p.epoch AND f.activation=x.generation
              AND f.policy=i.policy AND f.release=x.candidate AND f.site=p.site AND f.stage='test' AND f.consumer=x.package)
          FOR SHARE OF p,i,x`,
        [installation,site,name,epoch,profile,{consumer:forms111,provider},b.generation,b.candidate,forms111.digest,b.policy,b.build,b.once,owner]);
      need(rows.length===1);return Number(rows[0].generation);
    }));
    need(Number.isSafeInteger(generation)&&generation>0);
    const route=digest(JSON.stringify([profile,scope,form,definition,revision,generation]));
    const booking={owner,epoch,release:b.candidate,policy:r.policy,form,digest:definition,revision,route,
      generation,routeGeneration:generation,expires:r.expires*1000};
    const deadline=Math.min(Date.now()+60000,booking.expires);
    const message=Buffer.from(JSON.stringify(['wiblet-test-synthetic-notice/v1',digest(testPlanMessage(held.plan)),scope,
      b.generation,b.build,b.once,booking,provider,forms111,mail,'capture-only',deadline,randomUUID()]));
    const consume=oneProof(s.trusted,message,deadline);
    return {message:Buffer.from(message),approve:(proof:Buffer)=>ports.guard(s,async current=>{
      await current();need(!approved);consume(proof);approved=booking;
    })};
  }
  async function record(receipt:string){
    const booking=approved;
    need(booking && Date.now()<booking.expires && /^[0-9a-f-]{36}$/.test(receipt));
    const target={...who,booking:structuredClone(booking)};
    const claim=await ports.guard(s,current=>transaction('notice_recorder',async db=>{
      const {rows}=await db.query(`SELECT q.key,q.due,y.wall,y.up,y.boot,y.fresh FROM notice_trial.forms_received f
        JOIN form_receipts.pending x ON x.receipt=f.receipt AND x.ref=f.ref
        JOIN plugin_ops.journal j ON j.job=f.job AND j.receipt=f.receipt AND j.ref=f.ref AND j.writer=f.writer
          AND j.notice='queued' AND j.visitor_receipt=j.receipt AND j.notice_generation=f.registry_generation
        JOIN notice_trial.evidence e ON e.job=f.job AND e.receipt=f.receipt AND e.writer=f.writer
        JOIN notice_trial.policy p ON p.site=f.site AND p.name=f.name AND p.epoch=f.epoch AND p.installation=f.installation
          AND p.generation=f.registry_generation AND p.external AND p.stage='test'
        JOIN live.policy y ON y.number=f.policy
        JOIN job_trial.jobs q ON q.key=f.job AND q.kind='external' AND q.state='waiting' AND q.revision=1 AND q.tries=0
        JOIN plugin_ops.current_release a ON a.site=f.site AND a.database_id=f.name AND a.plugin='forms' AND a.enabled
          AND a.stage='test' AND a.generation=f.activation AND a.candidate=f.release AND a.package=f.consumer
        JOIN form_receipts.intake i ON i.plugin=a.plugin AND i.generation=f.activation AND i.candidate=f.release AND i.policy=f.policy
        WHERE f.receipt=$1 AND f.installation=$2 AND f.name=$3 AND f.epoch=$4 AND f.site=$5 AND f.stage='test'
          AND f.status='queued' AND f.registry_generation=$6 AND e.proof->'booking'=$7::jsonb AND NOT i.closed
          AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN greatest(a.high_water,y.wall) AND least(f.expires,i.expires)-1
        FOR UPDATE OF q SKIP LOCKED FOR SHARE OF p,y,a,i`,[receipt,installation,name,epoch,site,booking.generation,booking]);
      if(rows.length!==1)return;
      const row=rows[0],now=ports.clock();
      need(now.boot && ageOf({wall:Number(row.wall),up:Number(row.up),boot:row.boot},now)<Number(row.fresh)*1000);
      const [job]=tick(source,[schedule(source,row.key,'external',Number(row.due))],now);
      need(job?.state==='claimed');
      await current();
      need((await db.query(`UPDATE job_trial.jobs SET state='claimed',revision=2,tries=1,due=NULL,wall=$2,up=$3,boot=$4
        WHERE key=$1 AND state='waiting' AND revision=1 AND tries=0`,[job.key,now.wall,now.up,now.boot])).rowCount===1);
      need(await stageProvider(db,scope,authorize).pendingIn(noManagementSql,target,job.key));
      return job;
    }));
    if(!claim)return {status:'held' as const,captured:0};
    // The synthetic recorder has no network client and receives only invented mailbox values.
    const sink=ports.resendTestCapture(site,booking.generation,booking.route,[{status:200,body:{id:randomUUID()}}]);
    need(same(provider,sink.capture.provider));
    const run=providerRecorder(scope,{transport:'test-recorder',capture:sink.capture,clock:ports.clock,
      transact:(key,use)=>ports.guard(s,current=>transaction('notice_recorder',async db=>{
        need(key===claim.key);
        return use({db,authorize,target,value:noManagementSql,current:async()=>{await current();return !signal.aborted;}});
      }))});
    return {status:await run(claim),captured:sink.requests().length};
  }
  return {email,visitor,review,record};
}
