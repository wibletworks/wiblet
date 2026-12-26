// Private composition for the signed G3 assembler. No activation or agent grant.
import type {Host,Value} from '../../internal/persistence/gateway.ts';
import type {Admission} from './management.mts';
import type {DispatchBinding} from './dispatch-owner.mts';
import type {Client} from './postgres-off.mts';
import type {issueOwnerChange} from './owner-channel.mts';
import {inspectionFingerprint,type Review} from './paired-off.mts';
import {ownerDelivery,ownerStage,type OwnerConnection} from './owner-session.mts';
import {newOnce} from '../../internal/bridge/link.ts';

type Session=NonNullable<Awaited<ReturnType<Admission['current']>>>;
type Issuer=Parameters<typeof issueOwnerChange>[0];
type Action=Parameters<typeof issueOwnerChange>[1];
type Sender=Omit<Issuer,'sendOnce'> & {folder:string;socket:string};
type Send=(host:Sender,action:Action)=>ReturnType<typeof issueOwnerChange>;
export type ManagementOwner=Pick<Sender,'review'|'job'|'folder'|'socket'|'signOwner'> & {
  connection:OwnerConnection;
};
export type StageOwner={
  binding:DispatchBinding;
  connection:OwnerConnection;
  freshDecider():Promise<Client>;
};

function scope(r:Review,job:string){
  return {stage:'test' as const,database:r.database,epoch:r.epoch,job,
    fingerprint:inspectionFingerprint(r),expires:r.expires};
}

// Management may deliver only an independently armed decision, once. Commit
// the reservation before signing. Do not hold a transaction across a retry.
export async function deliverDecision(host:ManagementOwner, session:Session, site:string,
  held:Host, wire:string, signal:AbortSignal, send:Send) {
  let attempted=false;
  try {
    const {job,connection,folder,socket}=host, review=structuredClone(host.review);
    const target=scope(review,job), {fingerprint,epoch}=target;
    const {action}=JSON.parse(wire);
    if(session.actor!==review.owner || site!==review.site ||
      (action!=='install-off' && action!=='withdraw-off') ||
      wire!==JSON.stringify({action,job,fingerprint}) || signal.aborted) return 'unavailable';
    const once=newOnce();
    const valid=()=>host.connection===connection && host.job===job && host.folder===folder &&
      host.socket===socket && inspectionFingerprint(host.review)===fingerprint;
    const decide=async(value:Value,mode:'reserve'|'held')=>{
      if(!valid() || signal.aborted) return false;
      const result=await value('SELECT installation.owner_delivery($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [session.id,session.actor,site,review.installation,review.request,job,fingerprint,action,once,mode]);
      return result===once && valid() && !signal.aborted;
    };
    const peerSignal=connection.signal;
    const peer={signal:AbortSignal.any([peerSignal,signal]),async current(s:typeof target){
      return await connection.current(s)===true && connection.signal===peerSignal && valid();
    }};
    const run=ownerDelivery(target,peer,action,async(intent,alive)=>{
      const reserved=await held.transact(async value=>{
        if(attempted || alive.aborted) return false;
        attempted=true;
        return decide(value,'reserve');
      }).catch(error=>{ if(attempted)throw error; return false; });
      if(!reserved) return attempted && alive.aborted ? 'reconcile':'unavailable';
      if(alive.aborted) return 'reconcile';
      const result=await send({folder,socket,job,review,signal:alive,
        auth:{current:async()=>session,site:async()=>site,held:()=>held},
        signOwner:bytes=>host.signOwner(bytes),
        async heldDecision(value,id,actor){
          if(id===session.id && actor===session.actor && await decide(value,'held'))
            return {action:intent,stage:'test',job,fingerprint,epoch};
          return undefined;
        }},intent);
      return result==='committed'?'committed':'reconcile';
    });
    return await run();
  } catch { return attempted?'reconcile':'unavailable'; }
}

// Replace the two independent Live options with one lifetime-bound pair.
export function mountedOwner(host:StageOwner) {
  const {binding,connection}=host;
  const target=scope(binding.review,binding.original.job);
  const stage=ownerStage(target,connection,()=>host.freshDecider());
  const current=()=>host.binding===binding && host.connection===connection &&
    binding.original.job===target.job && inspectionFingerprint(binding.review)===target.fingerprint;
  const off:DispatchBinding={...binding,connect:()=>binding.connect(),
    async ownerCurrent(job,fingerprint){
      return current() && await binding.ownerCurrent(job,fingerprint)===true &&
        await stage.ownerCurrent(job,fingerprint) && current();
    }};
  return {off,close:stage.close,decisions:{signal:stage.decisions.signal,async connect(){
    if(!current())throw Error('Unavailable');
    return stage.decisions.connect();
  }}};
}
