// Test-only host adapter. Run once, inside the winning visits() transaction.
import { isDeepStrictEqual as same } from 'node:util';
import { stageProvider } from '../../../internal/plugin/provider-stage.mts';
import { notice } from '../../../internal/plugin/providers.mts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { formNoticeAdmission } from './form-notice-admission.ts';
import type { Act } from './acts.ts';

type Provider = Parameters<typeof stageProvider>;
type Admit = Parameters<ReturnType<typeof stageProvider>['admitIn']>;
type Run = Parameters<Act['run']>;
type Bytes = Parameters<typeof validatePlugins>[0][number];
export const forms111 = Object.freeze({publisher:'wiblet-works',id:'forms',version:'1.1.1',
  digest:'3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01',contract:1 as const});
const definitions = {
  enquiry:'391a612efc5010dffbd6252ade9762e95afff98ecd84619f57e0334a69de4035',
  question:'7c50295989f0675db3cb700ff2c93383646b321441cb987ea94d44a4cb55a27e'
};
export type FormsLease = {
  scope: Provider[1]; release:string; activation:number; policy:number; revision:number;
  form:keyof typeof definitions; digest:string; expires:number;
  // Replacement locks, current creator and activation must outlive the stage commit.
  reopenIn:(db:Run[0])=>Promise<{management:Bytes;stage:Bytes}>;
  withdrawn:AbortSignal; current:()=>boolean; clock:()=>number;
  // No form opt-in requires no dummy mailbox, provider or owner grant.
  notification:null | { value:Admit[0]; target:Admit[1]; authorize:Provider[2] };
};
type Plan = {kind:'add';target:'enquiry';cells:Record<string,unknown>};
function need(ok:unknown):asserts ok { if (!ok) throw Error('Forms receipt refused'); }
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// No transaction control, independent pool or replay lookup. A thrown error must roll back the attempt.
export async function storeFormsReceiptIn(db:Run[0],input:Run[1],winner:Run[2],plan:Plan,held:FormsLease & { insertIn(client:Run[0]): Promise<{ ref:string; number:string }> }) {
  const {insertIn,notification,reopenIn,withdrawn,current,clock,...binding}=held;
  const {scope,form,digest,policy,activation,release,revision,expires}=structuredClone(binding);
  const {site,installation,source}=scope;
  const {name,epoch,stage}=source;
  const [attempt,taken,entry]=structuredClone([input,winner,plan] as const);
  const {receipt,rush}=taken;
  need(notification===null || notification?.target?.booking);
  const target=notification && structuredClone(notification.target);
  need(stage==='test' && uuid.test(name) && uuid.test(installation) && uuid.test(receipt) &&
    [epoch,policy,activation,revision,expires].every(positive) && site && release && release.length<=128 &&
    Object.hasOwn(definitions,form) && definitions[form]===digest && attempt.digest===digest &&
    attempt.form===form && taken.form===form && typeof rush==='boolean');
  const cells=entry.cells, fields=attempt.fields;
  const {state}=cells;
  need(entry.kind==='add' && entry.target==='enquiry' && (state==='new'||state==='spam'));
  const expected=form==='enquiry' ? ['day','from','message','name'] : ['from','message'];
  need(same(Object.keys(fields).sort(),expected) && expected.every(k=>typeof fields[k]==='string'));
  const more=form==='enquiry' ? [{id:'day',question:'Which day?',value:fields.day}] : [];
  need(same(cells,{form,state,from:fields.from,message:fields.message,...(form==='enquiry'?{name:fields.name,more}:{})}));
  let previous=Date.parse(taken.at);
  let live=true;
  const valid=()=>{
    const now=clock();
    if(!live||!positive(previous)||!positive(now)||now<previous||now>=expires) return live=false;
    previous=now;
    live=current()===true && !withdrawn.aborted;
    return live;
  };
  need(valid());
  const copies=await reopenIn(db);
  for (const files of [copies.management,copies.stage]) {
    const [pin]=validatePlugins([files]);
    need(pin && same({...pin,contract:1},forms111));
  }
  need(valid());
  // Lock the exact winning attempt, current policy, pairing and independent provider generation.
  const lock=await db.query(notification===null ? `SELECT registry FROM plugin_control.hold_receipt(
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS registry WHERE registry IS NOT NULL` : `SELECT p.generation AS registry FROM live.attempts a
    JOIN live.policy y ON y.number=$1 JOIN notice_trial.policy p ON p.installation=$2 AND p.site=$3
    JOIN job_trial.binding b ON (b.stage,b.name,b.epoch)=(p.stage,p.name,p.epoch)
    JOIN live.bridge l ON (l.stage,l.name)=(b.stage,b.name)
    WHERE current_database()='wiblet_test' AND p.stage='test' AND p.name=$4 AND p.epoch=$5
      AND b.restored_from IS NULL AND y.open->a.form->>'to'='forms.send'
      AND a.receipt=$6 AND a.form=$7 AND a.key=$8 AND a.rush=$9 AND a.act='forms.send'
      AND date_trunc('milliseconds',a.at)=$10::timestamptz AND a.xmin=pg_current_xact_id()::xid
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN y.wall AND least(y.wall+y.fresh*1000,$11::bigint-1)
      AND NOT EXISTS(SELECT FROM notice_trial.decisions d WHERE d.receipt=a.receipt)
    FOR SHARE OF a,y,p,b,l`,[policy,installation,site,name,epoch,receipt,form,attempt.key,rush,taken.at,expires]);
  const generation=Number(lock.rows[0]?.registry);
  need(lock.rowCount===1 && positive(generation) && valid());
  let number:string|undefined, mapped:string|undefined;
  async function insert(client:Run[0]) {
    need(client===db && !number && valid());
    const row = await insertIn(client);
    need(uuid.test(row.ref) && /^[1-9][0-9]*$/.test(row.number) && valid());
    number = row.number;
    mapped = row.ref;
  }
  let status:'off'|'unavailable'|'queued';
  if (!notification || !target || rush || state==='spam') {
    await insert(db);
    status='off';
    need((await db.query(`INSERT INTO notice_trial.decisions(receipt,status,job,decision)
      VALUES ($1,$2,$3,$4)`,[receipt,status,null,{event:receipt,status}])).rowCount===1);
  } else {
    const b=target.booking;
    need(b.form===form && b.digest===digest && b.revision===revision && b.release===release && b.policy===policy);
    const api=stageProvider(db,scope,notification.authorize);
    status=await api.admitIn(notification.value,target,receipt,async(client,registry,reserve,mode)=>{
      need(client===db && valid());
      if(mode==='eligible') {
        need(b.generation===generation && registry?.generation===generation &&
          registry.registrations.some(item=>same(item.pin,forms111)));
      }
      const wrap=formNoticeAdmission({site,source,form,digest,template:notice.template,
        gate:{revision,status:mode,route:{approval:b.route,generation:b.routeGeneration}},
        ...(registry?{approval:{...b,consumer:forms111,registry}}:{}),
        current:valid,clock,reserveMockIn:reserve});
      const writer=wrap({check:()=>({fine:true}),run:insert},{site,stage,name,consumer:forms111});
      await writer.run(db,attempt,taken);
    });
  }
  need(number && valid());
  need(mapped);
  const ref=mapped;
  // The restricted writer may inspect the reference mapping, never the
  // enquiry body. The deferred Keeper trigger checks the physical row.
  const result=await db.query(`INSERT INTO notice_trial.forms_received
    (receipt,ref,installation,site,stage,name,epoch,release,activation,policy,consumer,form,definition,
     form_revision,registry_generation,entry,status,job,expires)
    SELECT d.receipt,$2,$3,$4,'test',$5,$6,$7,$8,$9,$10,$16::text,$11,$12,$13,$15::bigint,d.status,d.job,$14
    FROM notice_trial.decisions d JOIN plugin_ops.records e ON e.number=$15 AND e.ref=$2
      AND e.plugin='forms' AND e.operation='forms.send' AND e.digest=$11 AND e.target='enquiry'
    WHERE d.receipt=$1 AND d.status=$17 AND d.xmin=pg_current_xact_id()::xid AND e.xmin=d.xmin
      AND floor(extract(epoch FROM clock_timestamp())*1000)<$14::bigint RETURNING receipt`,
    [receipt,ref,installation,site,name,epoch,release,activation,policy,forms111.digest,digest,revision,
      generation,expires,number,form,status]);
  need(result.rowCount===1 && result.rows[0]?.receipt===receipt && valid());
  return Object.freeze({receipt,ref,entry:number,status});
}
