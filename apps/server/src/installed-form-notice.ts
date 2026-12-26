// Synthetic Test only. Installation remains OFF. Capture adapters run only under the held Test lease.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { decide, notice, type Pin, type Registry } from '../../../internal/plugin/providers.mts';
import { formNoticeAdmission } from '../../bridge/src/form-notice-admission.ts';
import { placementNoticeWorker } from '../../../internal/plugin/form-notice-worker.mts';
import type { Value } from '../../../internal/persistence/gateway.ts';

type Worker=Parameters<typeof placementNoticeWorker>[0];
type Job=Parameters<ReturnType<typeof placementNoticeWorker>['run']>[0];
type Registration=Omit<Job,'decision'> & {installation:string; generation:number; expires:number;
  routeGeneration:number;consumer:Pin;provider:Pin};
type Package=Omit<Pin,'contract'>;
type Inputs=Omit<Worker,'review'> & {
  session:{id:string;actor:string};
  registration:Registration;
  reopen:(pin:Package)=>Promise<{pin:Package;state:'off';files:Map<string,Buffer>}>;
  // The session host takes PEOPLE_TURN before acquiring the paired Keeper lease.
  holdStage:<T>(run:(lease:{site:string;source:Job['source'];release:string;policy:number;generation:number;
    restored:boolean;withdrawn:AbortSignal;receipt:(key:string)=>Promise<Job|undefined>})=>Promise<T>)=>Promise<T>;
};
const tuple=(p:Pin)=>[p.publisher,p.id,p.version,p.digest,p.contract];
const hash=/^[0-9a-f]{64}$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function check(ok:unknown):asserts ok { if (!ok) throw Error('Test registration unavailable'); }

export function noticeFingerprint(r:Registration) {
  check(r.source.stage==='test' && uuid.test(r.source.name) && uuid.test(r.installation) &&
    r.site && r.owner && r.release && r.consumer.id==='forms' && r.consumer.contract===1 &&
    r.provider.contract===1 && r.provider.id!==r.consumer.id && hash.test(r.digest) &&
    hash.test(r.route) && /^[a-z][a-z0-9-]{0,60}$/.test(r.form) &&
    [r.source.epoch,r.epoch,r.policy,r.generation,r.routeGeneration,r.revision,r.expires].every(n=>Number.isSafeInteger(n)&&n>0));
  return createHash('sha256').update(JSON.stringify(['forms-test-mock/v1',r.installation,r.site,
    r.source.stage,r.source.name,r.source.epoch,r.epoch,r.owner,r.release,r.policy,r.form,r.digest,
    r.revision,r.route,r.routeGeneration,r.generation,r.expires,tuple(r.consumer),tuple(r.provider),notice])).digest('hex');
}

export function installedFormNotice(input:Inputs) {
  const {session,registration:r}=structuredClone({session:input.session,registration:input.registration});
  const fingerprint=noticeFingerprint(r);
  const {host,authority,clock,store,holdStage,reopen}=input;
  async function manifest(pin:Pin) {
    const {contract,...expected}=pin;
    const pkg=await reopen({...expected});
    const [actual]=validatePlugins([pkg.files]);
    check(pkg.state==='off' && isDeepStrictEqual(actual,expected) && isDeepStrictEqual(pkg.pin,expected));
    const data=JSON.parse(pkg.files.get('plugin.json')!.toString('utf8'));
    check(data.contract===contract && data.needs.length===0);
    return data;
  }
  async function approved(value:Value) {
    if (!session.id || session.actor!==r.owner) return false;
    return await value('SELECT installation.hold_form_notice_mock($1,$2,$3,$4,$5,$6,$7)',
      [session.id,session.actor,r.site,r.installation,r.form,fingerprint,String(r.expires)])===fingerprint;
  }
  type Lease=Parameters<Parameters<Inputs['holdStage']>[0]>[0];
  const current=(lease:Lease)=>lease.restored===false && !lease.withdrawn.aborted &&
    lease.site===r.site && lease.release===r.release && lease.policy===r.policy &&
    lease.generation===r.generation && isDeepStrictEqual(lease.source,r.source);
  async function resolve(value:Value,lease:Lease) {
    if (!current(lease)||!await approved(value)) return;
    const {site,source,generation,consumer,provider}=r;
    const {uses}=await manifest(consumer), {provides}=await manifest(provider);
    const scope={site,stage:source.stage};
    const active={...scope,installed:true,enabled:true};
    const binding={...scope,generation,provider,service:notice.uses,major:notice.major};
    const registry:Registry={...scope,generation,registrations:[
      {...active,pin:consumer,uses},{...active,pin:provider,provides}],
      bindings:[binding],ownerGrants:[{...binding,consumer,right:'notify',...uses[0],...provides[0]}]};
    if (await approved(value) && current(lease)) return registry;
  }
  async function central(value:Value) {
    await value("SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0))",[]);
    return await value('SELECT installation.site()',[])===r.site &&
      await value('SELECT id FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE',
        [r.site,'test'])==='test' && await approved(value);
  }
  // Host-only. The caller keeps the visitor transaction open until the final
  // check succeeds. A rejected callback must unwind all provisional writes.
  type Booking=Parameters<typeof formNoticeAdmission>[0];
  type Bind=(args:Pick<Booking,'gate'|'template'|'reserveMockIn'>)=>ReturnType<typeof formNoticeAdmission>;
  async function withAdmission<T>(write:(bind:Bind,valid:()=>boolean)=>Promise<T>) {
    return host.transact(async value=>{
      if (!await central(value)) return;
      return holdStage(async lease=>{
        const unchanged=authority.hold();
        const registry=await resolve(value,lease);
        if (!registry) return;
        let active=true;
        const valid=()=>{
          const at=clock().wall;
          return active && Number.isSafeInteger(at) && at>0 && at<r.expires && current(lease) && unchanged();
        };
        try {
          if (!valid()) return;
          let used=false;
          const bind:Bind=({gate,template,reserveMockIn})=>{
            check(!used && valid() && gate.status==='eligible' && gate.revision===r.revision &&
              gate.route?.approval===r.route && gate.route.generation===r.routeGeneration);
            used=true;
            const {site,source,form,digest}=r;
            return formNoticeAdmission({site,source,form,digest,template,gate,reserveMockIn,
              approval:{...r,registry},current:valid,clock:()=>clock().wall});
          };
          const result=await write(bind,valid);
          check(await approved(value) && valid());
          return result;
        } finally { active=false; }
      });
    });
  }
  // Every claim gets its own lease. All workers share the store's revision CAS.
  const captured:string[]=[];
  const run:ReturnType<typeof placementNoticeWorker>['run']=async (job,claim)=>{
    const proposal=structuredClone(job), row=structuredClone(claim);
    let started=false;
    try {
      return await host.transact(async value=>{
        if (!await central(value)) return 'held';
        return holdStage(async lease=>{
          check(!started);
          started=true;
          const worker=placementNoticeWorker({authority,clock,store,
            ...(input.capture ? {capture:input.capture} : {}),
            ...(input.deferRate ? {deferRate:input.deferRate} : {}),host:{transact:use=>use(value)},
            async review(actual,key) {
              const registry=await resolve(actual,lease);
              if (!registry) return;
              const original=structuredClone(await lease.receipt(key));
              if (!original || original.decision.job!==key || !uuid.test(original.decision.event)) return;
              const {site,source,owner,release,policy,form,digest,revision,route,epoch,consumer}=r;
              const event={site,stage:source.stage,consumer,event:original.decision.event,job:key};
              const {decision}=decide(registry,event,true,notice,'new');
              if (decision.status!=='queued'||!current(lease)) return;
              const job={site,source,owner,release,policy,form,digest,revision,route,epoch,decision};
              return {receipt:original,job,registry,enabled:true,expires:r.expires};
            }});
          const invalidate=()=>authority.invalidate();
          lease.withdrawn.addEventListener('abort',invalidate,{once:true});
          try { return await worker.run(proposal,row); }
          finally {
            lease.withdrawn.removeEventListener('abort',invalidate);
            captured.push(...worker.captures());
          }
        });
      });
    } catch { return started?'unknown':'held'; }
  };
  return {run,captures:()=>[...captured],withAdmission};
}
