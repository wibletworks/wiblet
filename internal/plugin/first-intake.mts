// Private Keeper only. There is no transport, signing operation or deployment here.
import {createHmac,createPublicKey,verify} from 'node:crypto';
import {canonical,sha256} from '../publishing/delivery.ts';
import {forms111,testFormsPin} from '../bridge/forms-pin.ts';
import type {Host,IntakeApproval} from './stage-host.mts';

export type Website={source:string;generation:number;bundle:string;candidate:string;digest:string;approval:string;policy:string};
export type FirstIntake={website:Website;form:'question'|'enquiry';key:Uint8Array;signature:string;message:string;
  current():Promise<void>};
function need(ok:unknown):asserts ok{if(!ok)throw Error('First Test intake unavailable');}
const hash=(x:string)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function firstIntent(approval:IntakeApproval,plan:ReturnType<Host['plan']>,
    anchor:Awaited<ReturnType<Host['anchor']>>,website:Website,form:FirstIntake['form'],digest:string,key:Uint8Array){
  const d=approval.decision,s=d.scope,r=plan.release;
  need(approval.action==='open-submissions'&&d.action==='switch'&&s.stage==='test'&&s.id==='forms'&&
    s.publisher==='wiblet-works'&&testFormsPin(d.pin)&&d.pin.digest===forms111&&d.revision===1&&d.active===null&&
    r.stage==='test'&&r.site===s.site&&r.database===s.database&&r.generation===d.release.generation&&
    plan.installation===s.installation&&plan.epoch===s.epoch&&plan.policy===approval.policy&&
    r.candidate===approval.candidate&&canonical(r.pin)===canonical(d.pin)&&sha256(plan.message)===d.release.bundle&&
    Number.isSafeInteger(approval.expires)&&approval.expires>Date.now()&&approval.expires<=Date.now()+600000&&
    Number.isSafeInteger(website.generation)&&website.generation>0&&website.generation===r.generation&&
    /^c-[1-9][0-9]*$/.test(website.candidate)&&/^[1-9][0-9]*$/.test(website.approval)&&/^p[1-9][0-9]*$/.test(website.policy)&&
    /^sha256:[0-9a-f]{64}$/.test(website.digest)&&website.digest===r.candidate&&
    [website.bundle,website.source,digest,r.binding,r.schema,r.layout].every(hash)&&
    (form==='question'||form==='enquiry')&&key.byteLength===32);
  if(approval.replaces!==undefined){
    const {first,generation}=approval.replaces;
    need(hash(first)&&Number.isSafeInteger(generation)&&generation>0&&generation<r.generation&&
      canonical(approval.replaces)===canonical({first,generation}));
  }
  // Same visitor-only MAC as postgresOperations. No arbitrary subject, operation or person grant.
  const grant=createHmac('sha256',key).update(JSON.stringify(['grant',r.binding,r.generation,
    r.candidate,r.layout,'forms.send',['visitor',digest]])).digest('hex');
  const {first:_commitment,...command}=approval;
  const message=canonical(['wiblet-test-first-intake/v1',command,anchor,website,form,digest,sha256(grant)]);
  return {message,grant};
}

export function verifyFirst(approval:IntakeApproval,commitment:string,message:string,signature:string){
  const ownerSpki=approval.decision.scope.ownerSpki;
  const envelope=JSON.parse(message);
  need(Array.isArray(envelope)&&envelope.length===6&&envelope[0]==='wiblet-owner-decision/v1'&&
    envelope[3]==='open-submissions'&&canonical(envelope[5])===canonical(approval)&&
    approval.first===sha256(commitment));
  const key=createPublicKey({key:Buffer.from(ownerSpki,'base64url'),format:'der',type:'spki'});
  need(key.asymmetricKeyType==='ed25519'&&/^[a-f0-9]{128}$/.test(signature)&&
    verify(null,Buffer.from(message),key,Buffer.from(signature,'hex')));
}
