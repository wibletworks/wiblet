// Test-only NoticeAdmission. The signed operation owns the transaction and final XID proof.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { decide, notice, request, type Event, type Intent, type Pin, type Registry } from '../../../internal/plugin/providers.mts';
import { placementRequest, type noticeJobBytes } from '../../../internal/plugin/form-notice-worker.mts';
import type { Act } from './acts.ts';
import type { Stage } from './folder.ts';

type Job = Parameters<typeof noticeJobBytes>[0];
type Client = Parameters<Act['run']>[0];
type Ticket = { source:{site:string;stage:Stage;database:string;epoch:number}; event:Event;
  decision:Intent; created:number; payload:string };
type Gate = { status:'off'|'unavailable'|'eligible'; revision:number;
  route?:{ generation:number; approval:string }|undefined };
type Approval = Pick<Job,'owner'|'epoch'|'policy'|'release'|'route'> & {
  routeGeneration:number; consumer:Pin; registry:Registry; expires:number };
type Booking = Pick<Job,'site'|'source'|'form'|'digest'> & {
  gate:Gate; template:string; approval?:Approval; current:()=>boolean; clock:()=>number;
  reserveMockIn:(client:Client,ticket:Ticket)=>Promise<void> };
function check(ok:unknown):asserts ok { if (!ok) throw Error('Notice booking refused'); }
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;

export function formNoticeAdmission(input:Booking) {
  const {current,clock,reserveMockIn,...data}=input;
  const {site,source,form,digest,gate,template,approval}=structuredClone(data);
  const {stage,name,epoch}=source;
  check(stage==='test' && template===notice.template && positive(epoch) && positive(gate.revision) && /^[a-f0-9]{64}$/.test(digest));
  return (store:Act,origin:{site:string;stage:Stage;name:string;consumer:Pin}):Act=>{
    const consumer=structuredClone(origin.consumer);
    check(origin.site===site && origin.stage===stage && origin.name===name && consumer.id==='forms');
    return {check:store.check,async run(db,attempt,taken){
      check(form===attempt.form && digest===attempt.digest && taken.form===form);
      const receipt=taken.receipt, created=Date.parse(taken.at);
      check(positive(created));
      const suppressed=async(status:'off'|'unavailable')=>{
        check((await db.query(`INSERT INTO notice_trial.decisions(receipt,status,job,decision)
        VALUES ($1,$2,$3,$4)`,[receipt,status,null,{event:receipt,status}])).rowCount===1);
      };
      if (gate.status!=='eligible'||taken.rush!==false||!approval) {
        await store.run(db,attempt,taken);
        return suppressed(taken.rush!==false||gate.status==='off'?'off':'unavailable');
      }
      const a=approval;
      check(gate.route && gate.route.approval===a.route && gate.route.generation===a.routeGeneration &&
        /^[a-f0-9]{64}$/.test(a.route) && isDeepStrictEqual(consumer,a.consumer) &&
        a.owner && a.release && [a.epoch,a.policy,a.routeGeneration,a.expires].every(positive));
      let previous=created;
      const valid=()=>{
        const at=clock();
        if (!positive(at)||at<previous||at>=a.expires) return false;
        previous=at;
        return current()===true;
      };
      const policy=await db.query(`SELECT p.generation, p.external
        FROM notice_trial.policy p CROSS JOIN (job_trial.binding b JOIN live.bridge l USING (stage,name))
        WHERE p.site=$1 AND b.stage=$2 AND b.name=$3 AND b.epoch=$4 AND b.restored_from IS NULL
        FOR SHARE OF p,b,l`,[site,stage,name,epoch]);
      check(policy.rowCount===1);
      await store.run(db,attempt,taken);
      if (policy.rows[0].external!==true) return suppressed('off');
      const event={site,stage,consumer,event:receipt,job:randomUUID()};
      const {decision}=decide(a.registry,event,true,notice,'new');
      if (decision.status!=='queued'||decision.generation!==Number(policy.rows[0].generation)||
          !request(a.registry,event,true,decision)||!valid()) return suppressed('unavailable');
      const payload=placementRequest(a.route);
      const binding=await db.query(`SELECT restored_from FROM job_trial.binding JOIN live.bridge USING (stage,name)
    WHERE stage=$1 AND name=$2 AND epoch=$3 FOR SHARE`,[stage,name,epoch]);
      check(binding.rowCount===1 && binding.rows[0].restored_from===null);
      const inserted=await db.query(`INSERT INTO job_trial.jobs(key,kind,request,scheduled,revision,tries,state,due)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [event.job,'external',payload,created,1,0,'waiting',created]);
      check(inserted.rowCount===1);
      check((await db.query(`INSERT INTO notice_trial.decisions(receipt,status,job,decision)
        VALUES ($1,$2,$3,$4)`,[receipt,'queued',event.job,decision])).rowCount===1);
      await reserveMockIn(db,{source:{site,stage,database:name,epoch},event,decision,created,payload});
      check(valid());
    }};
  };
}
