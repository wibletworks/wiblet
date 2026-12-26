// Internal to the issuer. No authorization by client, family, session or grant alone.
import {AsyncLocalStorage} from 'node:async_hooks';
import {isDeepStrictEqual as same} from 'node:util';
import type {Value} from '../../../../internal/persistence/gateway.ts';
import type {AuthenticatedPrincipal as Principal} from './dispatch.ts';
import {bindingFor,endpoints} from './network.ts';

type Check = (v:Value,p:Principal)=>Promise<void>;
type RequestSlot = {signal:AbortSignal; closed:boolean; check?:Check};
const requests = new AsyncLocalStorage<RequestSlot>();
function lost():never { throw Error('Access unavailable'); }

// One projection per request. The SDK may return a streaming Response before
// the tool finishes. Scope each check to actual SDK callbacks, not fetch().
const inspecting=new AsyncLocalStorage<{check?:Check}>();
export function accessRequest(signal:AbortSignal) {
  let check:Check|undefined;
  let verified=false;
  return {
    async verify<T>(inspect:()=>Promise<T>){
      if(verified)lost();
      verified=true;
      const capture:{check?:Check}={};
      const result=await inspecting.run(capture,inspect);
      check=capture.check;
      return result;
    },
    async run<T>(use:()=>Promise<T>){
      const slot:RequestSlot={signal,closed:false,...(check?{check}:{})};
      try { return await requests.run(slot,use); }
      finally { slot.closed=true;delete slot.check; }
    },
  };
}

// The issuer's pathless provider endpoint has just authenticated this exact
// opaque credential. The PK lookup must use the provider's own storage API.
export async function projectAccess(origin:string,claims:Record<string,unknown>,lookup:()=>Promise<string|undefined>) {
  const capture=inspecting.getStore();
  if(!capture)return;
  if(capture.check)lost();
  const binding=bindingFor(origin,claims);
  if(!binding)return; // preserve network's insufficient_scope challenge
  const {creatorId,clientId,grantId}=binding;
  const {sid,exp}=claims;
  if(typeof exp!=='number'||(sid!==undefined&&(typeof sid!=='string'||!sid)))lost();
  const id=await lookup();
  if(typeof id!=='string'||!id||capture.check)lost();
  const resource=endpoints(origin).resource;
  capture.check=async(v,p)=>{
    const slot=requests.getStore();
    if(!slot||slot.check!==capture.check)lost();
    const active=()=>requests.getStore()===slot&&!slot.closed&&!slot.signal.aborted&&Date.now()<exp*1000;
    if(!active()||p.sponsor!==creatorId||p.client!==clientId||p.grant!==grantId||
       p.stage!=='test'||p.workspace!=='main')lost();
    const held=await v('SELECT identity.hold_test_access($1,$2,$3,$4,$5,$6,$7)',
      [id,creatorId,clientId,grantId,resource,sid??'',String(exp)]);
    if(held!=='t'||!active())lost();
  };
}

type Window = {
  principal:Principal; current:()=>Promise<void>; check:Check; slot:RequestSlot;
  phase:'initial'|'busy'|'discovered'|'finished'|'failed';
};
const windows=new WeakMap<Value,Window>();
// Only installed-https calls this, around one dispatch in its issuer transaction.
export async function issuedWindow<T>(v:Value,p:Principal,current:()=>Promise<void>,run:()=>Promise<T>){
  const slot=requests.getStore();
  if(!slot?.check)return run(); // ordinary read remains unavailable
  if(windows.has(v))lost();
  const window:Window={principal:structuredClone(p),current,check:slot.check,slot,phase:'initial'};
  windows.set(v,window);
  try {
    const result=await run();
    if(window.phase==='busy'||window.phase==='failed')lost();
    if(window.phase!=='initial'){await current();await window.check(v,window.principal);}
    return result;
  } finally {windows.delete(v);}
}

// For the future fixed reader inside database.transact only. The workflow must
// still hold and audit its own plugin grant on this same Value.
export async function withIssuedRead<T>(v:Value,p:Principal,kind:'discover'|'read',read:()=>Promise<T>){
  const w=windows.get(v);
  if(!w||w.slot!==requests.getStore()||!same(w.principal,p))lost();
  if(!(kind==='discover'&&w.phase==='initial'||kind==='read'&&w.phase==='discovered'))lost();
  w.phase='busy';
  async function check(){
    if(!w||windows.get(v)!==w||!same(w.principal,p))lost();
    await w.current();
    await w.check(v,w.principal);
    if(windows.get(v)!==w||!same(w.principal,p))lost();
  }
  try {
    await check();
    const result=await read();
    await check();
    w.phase=kind==='discover'?'discovered':'finished';
    return result;
  } catch(error){w.phase='failed';throw error;}
}
