// Host-only Test rehearsal. Only a pinned synchronous Test recorder. No credentials or network.
import { isDeepStrictEqual } from 'node:util';
import type { Host, Value } from '../persistence/gateway.ts';
import type { storeJob } from '../../apps/bridge/src/job-store.ts';
import { tick, type Job } from '../../apps/bridge/src/jobs.ts';
import { notice, request, type Intent, type Registry } from './providers.mts';
import type { formNotifications } from './form-notifications.mts';

type Source=Parameters<typeof storeJob>[1];
type Command=Parameters<typeof storeJob>[2];
type Authority=ReturnType<typeof formNotifications>['authority'];
type NoticeJob={site:string; source:Source; policy:number; release:string; owner:string;
  form:string; digest:string; revision:number; route:string; epoch:number; decision:Intent};
type Review={job:NoticeJob; registry:Registry; enabled:boolean; expires:number};
export type TestCapture={
  provider:Intent['provider'];
  prepare:(intent:Intent,route:string)=>undefined|{start:()=>string|{waitSeconds:number}};
};
type Worker={
  capture?:TestCapture;
  // Only a definitive rate refusal can request this journal CAS. The host
  // verifies original schedule, generation and attempts under the job lock.
  deferRate?:(source:Source,sending:Job,due:number)=>Promise<Job|null>;
  clock:Parameters<typeof storeJob>[3];
  host:Host; authority:Authority;
  // Lock and reconstruct from current release, grant, receipt and approved route.
  review:(value:Value, job:string)=>Promise<Review|undefined>;
  // Bind storeJob to the paired database and trusted clock outside the resolver.
  store:(source:Source,command:Command)=>Promise<Job|null>;
};
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
const digest=(s:string)=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const people="SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0))";

// Same immutable bytes at enqueue and recordSend. No visitor fields or mailbox.
export function noticeJobBytes(job:NoticeJob) {
  const {site,source,policy,release,owner,form,digest:definition,revision,route,epoch,decision}=job;
  const {stage,name,epoch:bridgeEpoch}=source;
  const pin=({publisher,id,version,digest,contract}:Intent['consumer'])=>({publisher,id,version,digest,contract});
  return JSON.stringify({site,stage,name,bridgeEpoch,policy,release,owner,form,definition,revision,route,epoch,
    event:decision.event,job:decision.job,consumer:pin(decision.consumer),provider:pin(decision.provider),
    generation:decision.generation});
}

// The signed instance metadata checks exactly these two fields. The full
// identity must be independently reconstructed from the immutable receipt.
export function placementRequest(route:string) {
  if (!digest(route)) throw Error('Invalid approval');
  return JSON.stringify({template:notice.template,route});
}
export function noticeWorker(worker:Worker) { return makeWorker(worker,false); }
export function placementNoticeWorker(worker:Omit<Worker,'review'> & {
  review:(value:Value,job:string)=>Promise<(Review & {receipt:NoticeJob})|undefined>
}) { return makeWorker(worker,true); }

function makeWorker({host,authority,review,store,clock,capture,deferRate}:Worker,placement:boolean) {
  const captures:string[]=[];
  async function run(input:NoticeJob,claim:Job) {
    const job=structuredClone(input), row=structuredClone(claim);
    const {site,source,decision,policy}=job;
    const key=decision.job;
    let reserved=false;
    if (source.stage!=='test'||row.stage!==source.stage||row.name!==source.name||row.key!==key||
      row.kind!=='external'||row.state!=='claimed'||!positive(row.revision)||decision.site!==site||
      decision.stage!==source.stage||decision.consumer.id!=='forms'||!job.owner||!job.release||
      !/^[a-z][a-z0-9-]{0,60}$/.test(job.form)||!digest(job.digest)||!digest(job.route)||
      ![job.revision,job.epoch,source.epoch,policy].every(positive)) return 'held';
    const unchanged=authority.hold();
    try {
      return await host.transact(async value=>{
        await value(people,[]);
        if (await value('SELECT installation.site()',[])!==site ||
          await value('SELECT id FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE',
            [site,source.stage])!==source.stage) return 'held';
        const check=async()=>{
          const live=structuredClone(await review(value,key));
          if (placement && (!live || !('receipt' in live) || !isDeepStrictEqual(live.receipt,job))) return;
          if (!live || live.enabled!==true || !positive(live.expires) || !isDeepStrictEqual(live.job,job) ||
            !request(live.registry,{site,stage:source.stage,consumer:decision.consumer,event:decision.event,job:key},
              true,decision)) return;
          if (await value('SELECT CASE WHEN clock_timestamp() < to_timestamp($1::double precision / 1000) THEN $2::text END',
            [String(live.expires),key])===key && unchanged()) return live;
        };
        const held=await check();
        if (!held) return 'held';
        // No fallback to recording an ID for an arbitrary provider.
        const recorder=decision.provider.id==='recorder' && decision.provider.publisher==='example' &&
          decision.provider.version==='1.0.0' && decision.provider.contract===1 &&
          decision.provider.digest==='1ab3aa564963a402a63dbaa44ab97bf915ffa1e296f40ec84a03e7c1cb29e7b9';
        const attempt=capture ? (isDeepStrictEqual(capture.provider,decision.provider)
          ? capture.prepare(structuredClone(decision),job.route) : undefined)
          : recorder ? {start:()=> 'accepted'} : undefined;
        if (!attempt || !unchanged()) return 'held';
        reserved=true;
        const sending=await store({...source},{role:'worker',action:'recordSend',key,revision:row.revision,
          policy,request:placement?placementRequest(job.route):noticeJobBytes(job)});
        if (!sending) return 'stale';
        if (sending.state!=='sending'||!isDeepStrictEqual(sending,{...row,state:'sending',revision:row.revision+1}))
          return 'unknown';
        const fresh=await check();
        const now=clock();
        const ready=isDeepStrictEqual(fresh,held)&&now.wall<held.expires &&
          tick(source,[sending],now,false)[0]===sending && unchanged();
        // recordSend must have committed separately. No await between fence and start.
        let result:ReturnType<NonNullable<typeof attempt>['start']>='unknown';
        if (ready) {
          try { result=attempt.start(); } catch { result='unknown'; }
          captures.push(key);
        }
        const accepted=result==='accepted';
        if (ready && typeof result==='object' && result && deferRate && sending.tries<3 &&
            positive(result.waitSeconds) && result.waitSeconds<=300) {
          const due=now.wall+result.waitSeconds*1000;
          if (positive(due) && due<held.expires && unchanged()) {
            const waiting=await deferRate({...source},structuredClone(sending),due);
            if (isDeepStrictEqual(waiting,{stage:source.stage,name:source.name,key,kind:'external',
                tries:sending.tries,revision:sending.revision+1,state:'waiting',due})) return 'waiting';
          }
        }
        const outcome=await store({...source},{role:'worker',action:accepted?'confirmed':'uncertain',
          key,revision:sending.revision});
        return accepted && outcome?.state==='done' && outcome.revision===sending.revision+1 &&
          outcome.key===key && outcome.stage===source.stage && outcome.name===source.name ? 'recorded':'unknown';
      });
    } catch { return reserved?'unknown':'held'; }
  }
  return {run,captures:()=>[...captures]};
}
