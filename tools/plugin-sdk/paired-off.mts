// Private Test-only inspection. No install, provider dispatch, key issuance or registration.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { peerFile, reachFile, selfFile } from '../../apps/bridge/src/folder.ts';
import { asking } from '../../internal/bridge/link.ts';
import { reopenOff } from '../../internal/plugin/store.mts';
import type { Pin } from './index.mjs';
import type { Admission } from './management.mts';
import type { Client } from './postgres-off.mts';

export type Review = {
  installation:string; site:string; owner:string; database:string; epoch:number; generation:number;
  admin:string; bridge:string; ownerSpki:string; policy:number; sourcePin:string; request:string;
  pin:Pin; operations:string[]; expires:number;
};
type Query = { action:'grants'|'list' } | { action:'status'; operation:string };
type Scope = { agent:string; site:string; stage:'test' };
type Catalogue = (scope:Scope, host:{
  withPlugins<T>(use:(snapshot:Scope & {
    authenticated:true; current:true; generation:number; expires:number;
    packages:Awaited<ReturnType<typeof reopenOff>>[];
    grants:{pin:Pin; operations:string[]; services:false}[];
  },now:number)=>T):Promise<T | undefined>
})=>{ call(name:string,args:unknown):Promise<{structuredContent?:unknown}> };
type Owner = { auth:Admission; socket:string; folder:string; review:Review };
type Stage = { folder:string; store:string; review:Review; connect():Promise<Client>; catalogue:Catalogue };
const call='plugin.off.inspect.v1';
const hash=/^[a-f0-9]{64}$/;
const integer=(v:number)=>Number.isSafeInteger(v) && v>0;
const seconds=()=>Math.floor(Date.now()/1000);
function check(v:unknown):asserts v { if(!v) throw Error('Unavailable'); }
function exact(value:unknown,keys:string):asserts value is Record<string,unknown> {
  check(value && Object.getPrototypeOf(value)===Object.prototype &&
    isDeepStrictEqual(Object.keys(value).sort(),keys.split(' ').sort()));
}
function query(q:Query,r:Review) {
  exact(q,q.action==='status'?'action operation':'action');
  check(q.action==='list'||q.action==='grants'||(q.action==='status' && r.operations.includes(q.operation)));
}

export function inspectionFingerprint(r:Review) {
  exact(r,'installation site owner database epoch generation admin bridge ownerSpki policy sourcePin request pin operations expires');
  const p=r.pin;
  exact(p,'id publisher version digest');
  for(const value of [r.installation,r.site,r.owner,r.database,r.admin,r.bridge,r.ownerSpki,p.publisher,p.id,p.version])
    check(typeof value==='string' && value.length>0 && value.length<=128);
  for(const digest of [r.sourcePin,r.request,p.digest]) check(typeof digest==='string' && hash.test(digest));
  check(integer(r.epoch) && integer(r.generation) && integer(r.policy+1) && integer(r.expires) && seconds()<r.expires);
  check(Array.isArray(r.operations) && r.operations.length>0 && r.operations.length<=32 &&
    new Set(r.operations).size===r.operations.length && r.operations.every(op=>typeof op==='string' &&
    /^[a-z][a-z0-9-]{0,60}\.[a-z][a-z0-9-]{0,60}$/.test(op) && op.startsWith(p.id+'.')));
  return createHash('sha256').update(JSON.stringify(['wiblet-owner-inspection/v1','test',r.installation,
    r.site,r.owner,r.database,r.epoch,r.generation,r.admin,r.bridge,r.ownerSpki,r.policy,r.sourcePin,r.request,
    p.id,p.publisher,p.version,p.digest,r.operations,r.expires])).digest('hex');
}

function answer(r:Review,q:Query) {
  if(q.action==='status') return {v:1,status:'off',operation:q.operation};
  if(q.action==='grants') return {v:1,status:'off',inspectionOnly:true,pin:{...r.pin},operations:[...r.operations]};
  return {v:1,status:'off',operations:[...r.operations]};
}

/** Only a signed affirmative response permits disclosure of the reviewed local projection. */
export async function inspectOwned(host:Owner,requested:Query) {
  try {
    const r=structuredClone(host.review), fingerprint=inspectionFingerprint(r), q=structuredClone(requested);
    query(q,r);
    const session=await host.auth.current();
    check(session && session.actor===r.owner && await host.auth.site()===r.site);
    return await host.auth.held(session).transact(async value=>{
      const authorize=async()=>{
        check(await value('SELECT installation.off_inspect($1,$2,$3,$4)',
          [session.id,session.actor,r.site,r.installation])===fingerprint);
        const p=peerFile.read(host.folder);
        check(p && p.format===1 && p.stage==='test' && p.name===r.database && p.epoch===r.epoch &&
          p.key.public===r.admin && p.bridge===r.bridge && inspectionFingerprint(host.review)===fingerprint);
        return asking(host.socket,{stage:p.stage,epoch:p.epoch,key:p.key,bridge:p.bridge});
      };
      const ask=await authorize();
      const ready=async()=>{
        const s=await ask<Record<string,unknown>>('status',null,1200);
        check(s?.speaks===1 && s.stage==='test' && s.name===r.database && s.epoch===r.epoch &&
          s.state==='ready' && s.policy===r.policy);
      };
      await ready();
      const reply=await ask(call,{fingerprint,q},1800);
      check(isDeepStrictEqual(reply,{fingerprint,q,off:true}));
      await ready();
      await authorize();
      return answer(r,q);
    });
  } catch { return {v:1,status:'unavailable'}; }
}

async function custody(db:Client,r:Review) {
  const result=await db.query(`SELECT plugin_off.inspect_test($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    AS generation WHERE current_user=session_user AND session_user='off_writer'`,
    [r.site,r.database,r.epoch,r.owner,Buffer.from(r.ownerSpki,'base64url'),r.pin.id,r.sourcePin,
      r.pin.version,r.pin.publisher,r.pin.digest,r.request,r.generation,r.expires]);
  check(result.rowCount===1 && Number(result.rows[0]?.generation)===r.generation);
}

// Only for a private signed Bridge call table. Never accept a caller's pins or grants.
export function stageInspection(stage:Stage) {
  return { [call]:async (arg:unknown)=>{
    try {
      exact(arg,'fingerprint q');
      const r=structuredClone(stage.review),fingerprint=inspectionFingerprint(r),q=structuredClone(arg.q) as Query;
      check(fingerprint===arg.fingerprint);
      query(q,r);
      const paired=()=>{
        const self=selfFile.read(stage.folder), reach=reachFile.read(stage.folder);
        check(self && self.format===1 && self.stage==='test' && self.epoch===r.epoch && self.admin===r.admin &&
          self.key.public===r.bridge && reach && reach.format===1 && reach.stage==='test' && reach.established===true &&
          reach.name===r.database && reach.database==='wiblet_test' && inspectionFingerprint(stage.review)===fingerprint);
      };
      paired();
      const db=await stage.connect();
      try {
        await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await db.query("SET LOCAL lock_timeout='500ms'");
        await db.query("SET LOCAL statement_timeout='1s'");
        await custody(db,r);
        const pkg=await reopenOff(stage.store,r.pin);
        const scope={site:r.site,stage:'test' as const,agent:r.owner};
        const registry=stage.catalogue(scope,{async withPlugins(use) {
          return use({...scope,authenticated:true,current:true,generation:r.generation,expires:r.expires,
            packages:[pkg],grants:[{pin:pkg.pin,operations:r.operations,services:false}]},seconds());
        }});
        const found=(await registry.call('core_plugin_operations_find_v1',{})).structuredContent;
        exact(found,'v status operations services');
        check(found.v===1 && found.status==='ok' && isDeepStrictEqual(found.services,[]) && Array.isArray(found.operations));
        const names=found.operations.map(op=>{
          check(op.status==='off' && op.major===1 && op.actor==='delegable' &&
            ((op.action==='list' && op.right==='read') || (op.action==='move' && op.right==='handle')) &&
            isDeepStrictEqual(op.pin,pkg.pin));
          return op.operation;
        });
        check(isDeepStrictEqual(names.sort(),[...r.operations].sort()));
        if(q.action==='status') {
          const status=await registry.call('core_plugin_operation_check_v1',{operation:q.operation,major:1,digest:r.pin.digest});
          check(isDeepStrictEqual(status.structuredContent,{v:1,status:'off'}));
        }
        await custody(db,r);
        paired();
        return {fingerprint,q,off:true};
      } finally {
        try { await db.query('ROLLBACK'); } finally { db.release(true); }
      }
    } catch { return null; }
  }};
}
