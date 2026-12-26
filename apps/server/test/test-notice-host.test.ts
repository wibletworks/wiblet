import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import type {PoolClient} from 'pg';
import {testPlanMessage} from '../../bridge/src/keeper-off.ts';
import {provisionNoticeRoles} from '../../bridge/src/test-notice-roles.ts';
import {forms111} from '../../../internal/bridge/forms-pin.ts';
import {installedNotices,type NoticePorts} from '../src/test-notice-host.ts';

function fixture(){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const review={installation:randomUUID(),site:'site',owner:'person',database:randomUUID(),epoch:1,generation:1,
    admin:'admin',bridge:'bridge',ownerSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
    policy:1,sourcePin:'d'.repeat(64),request:'a'.repeat(64),
    pin:{id:'forms',publisher:'wiblet-works',version:'1.1.1',digest:forms111},
    operations:['forms.read'],expires:Math.floor(Date.now()/1000)+120};
  const binding={...review,stage:'test' as const,candidate:'sha256:'+'c'.repeat(64),build:'b'.repeat(64),once:randomUUID()};
  const plan={review,systems:{management:'7000000000000000001',test:'7000000000000000002',production:'7000000000000000003'}};
  const controller=new AbortController(),log:string[]=[];
  const supervisor={plan,signal:controller.signal,trusted:publicKey,
    signature:sign(null,testPlanMessage(plan),privateKey).toString('hex'),current:async()=>true};
  const state={missing:'',allowed:true};
  const db={release(destroy:boolean){assert.ok(destroy);},async query(sql:string,args:string[]){
    log.push(sql);
    if(sql.includes('FROM pg_authid') && args[0]===state.missing)return {rowCount:0};
    if(sql.startsWith('SELECT p.generation FROM notice_trial.policy')){
      assert.match(sql,/JOIN form_receipts.pending/);
      assert.equal(args[12],review.owner);
      return {rows:[{generation:'3'}]};
    }
    if(sql.startsWith('SELECT q.key')){assert.match(sql,/FOR UPDATE OF q SKIP LOCKED/);return {rows:[]};}
    return {rowCount:1,command:sql.split(' ')[0]};
  }} as unknown as PoolClient;
  const ports:NoticePorts={clock:()=>assert.fail(),resendTestCapture:()=>assert.fail(),
    connect:async role=>{assert.equal(role,'notice_recorder');return db;},
    async guard(s,use){
      assert.equal(s,supervisor);
      const current=async()=>{if(!state.allowed)throw Error('withdrawn');};
      await current();return use(current);
    }};
  const host=installedNotices(supervisor,ports,'unused','unused',controller.signal);
  return {log,db,state,controller,binding,supervisor,host,sign:(message:Buffer)=>sign(null,message,privateKey)};
}

test('owner opt-in is separate, scoped, one-use and held through completion',async()=>{
  const {host,sign,binding,db,state}=fixture(),digest='d'.repeat(64);
  const run=()=>host.visitor.noticeTurn(db,async check=>{
    const result=await host.visitor.noticeIn(db,'question',digest);await check();return result;
  });
  assert.equal(await run(),null);
  await assert.rejects(host.review('question',digest,1,{...binding,owner:'other'}));
  const pending=await host.review('question',digest,1,binding);
  assert.match(pending.message.toString(),/capture-only/);
  const proof=sign(pending.message);
  await pending.approve(proof);
  await assert.rejects(pending.approve(proof));
  assert.equal((await run())?.target.booking.generation,3);
  assert.equal(await host.visitor.noticeIn(db,'question',digest),null);
  assert.equal(await host.visitor.noticeTurn(db,()=>host.visitor.noticeIn(db,'enquiry',digest)),null);
  assert.deepEqual(await host.record(randomUUID()),{status:'held',captured:0});
  state.allowed=false;
  await assert.rejects(run(),/withdrawn/);
});

test('wrong key and lost session cannot approve',async()=>{
  const {host,binding,sign,state}=fixture();
  const review=()=>host.review('question','d'.repeat(64),1,binding);
  const ask=await review();
  await assert.rejects(ask.approve(fixture().sign(ask.message)));
  const later=await review();
  state.allowed=false;
  await assert.rejects(later.approve(sign(later.message)));
});

test('each restricted login requires its own SCRAM evidence before any grant',async()=>{
  for(const missing of ['notice_settings','notice_recorder','']){
    const {state,db,log,supervisor}=fixture();
    state.missing=missing;
    const run=provisionNoticeRoles(supervisor,{connect:async()=>db,provisionScram:async()=>{}});
    if(missing){await assert.rejects(run);assert.ok(!log.includes('COMMIT'));}
    else {await run;assert.equal(log.at(-1),'COMMIT');assert.match(log.at(-2)!,/only_notices/);}
  }
});
