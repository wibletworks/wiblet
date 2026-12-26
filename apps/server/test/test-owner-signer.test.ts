import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign,randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {forms111} from '../../../internal/bridge/forms-pin.ts';
import {oneProof,operatorKey,enrollmentMessage,decisionMessage,matchPlan,testOwnerSigner} from '../src/test-owner-signer.ts';
import {heldPlan} from '../../bridge/src/keeper-off.ts';

function fixture(){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const der=publicKey.export({type:'spki',format:'der'}),spki=der.toString('base64url');
  const fingerprint=createHash('sha256').update(der).digest('hex');
  const scope={installation:randomUUID(),site:'site',stage:'test' as const,management:'7000000000000000001'};
  const b={...scope,lease:randomUUID(),actor:'person',epoch:'1:2',sessionHash:'e'.repeat(64),spki,expires:Date.now()+600000};
  const deadline=Date.now()+60000, message=enrollmentMessage(b,deadline);
  const pin={id:'forms',publisher:'wiblet-works',version:'1.1.1',digest:forms111};
  const review={installation:b.installation,site:b.site,owner:b.actor,database:randomUUID(),epoch:1,generation:1,
    admin:'admin',bridge:'bridge',ownerSpki:spki,policy:1,sourcePin:'d'.repeat(64),request:'a'.repeat(64),
    pin,operations:['forms.read'],expires:Math.floor(Date.now()/1000)+120};
  const plan={review,systems:{management:b.management,test:'7000000000000000002',production:'7000000000000000003'}};
  const decision={action:'switch' as const,scope:{site:b.site,installation:b.installation,stage:b.stage,owner:b.actor,
    database:review.database,epoch:1,ownerSpki:spki,publisher:pin.publisher,id:pin.id},pin,
    active:null,revision:1,receipt:{job:'f'.repeat(64),request:review.request,proof:'b'.repeat(64),generation:1,
      sourcePin:review.sourcePin},release:{generation:1,bundle:'c'.repeat(64)}};
  return {scope,b,deadline,message,plan,decision,publicKey,fingerprint,sign:(bytes:Buffer)=>sign(null,bytes,privateKey)};
}

test('only the independent operator fingerprint accepts the canonical Ed25519 public key',()=>{
  const f=fixture();
  assert.ok(operatorKey(f.b.spki,f.fingerprint).equals(f.publicKey));
  assert.throws(()=>operatorKey(fixture().b.spki,f.fingerprint));
  assert.throws(()=>operatorKey(f.b.spki+'=',f.fingerprint));
});
test('one proof cannot be reused, shared with another session or accepted after expiry',()=>{
  const {b,publicKey,sign,deadline,message}=fixture(),proof=sign(message);
  const take=oneProof(publicKey,message,deadline);
  assert.deepEqual(take(proof),proof);assert.throws(()=>take(proof));
  assert.throws(()=>oneProof(publicKey,message,0)(proof));
  for(const change of [{actor:'other'},{epoch:'2:2'},{epoch:'1:3'},{sessionHash:'f'.repeat(64)},
    {lease:randomUUID()},{site:'other'},{installation:randomUUID()}])
    assert.throws(()=>oneProof(publicKey,enrollmentMessage({...b,...change},deadline),deadline)(proof));
  assert.throws(()=>oneProof(publicKey,message,deadline)(fixture().sign(message)));
});
test('a paired service key, changed owner, foreign deployment or expired lease cannot authorize a plan',()=>{
  const {b,plan}=fixture();
  for(const change of [{admin:b.spki},{bridge:b.spki},{owner:'other'},{site:'other'},
    {installation:randomUUID()},{ownerSpki:fixture().b.spki}])
    assert.throws(()=>matchPlan(b,{...plan,review:{...plan.review,...change}}));
  assert.throws(()=>matchPlan({...b,expires:Date.now()-1},plan));
  assert.throws(()=>matchPlan({...b,stage:'production' as 'test'},plan));
});
test('the independently signed plan uses the ordinary Keeper verifier and loses authority on withdrawal',async()=>{
  const {plan,b,publicKey,sign}=fixture(),controller=new AbortController();
  const held=heldPlan({plan,signal:controller.signal,trusted:publicKey,
    signature:sign(matchPlan(b,plan)).toString('hex'),current:async()=>!controller.signal.aborted});
  await held.current();controller.abort();await assert.rejects(held.current());
});
test('opening submissions cannot authorize switching or a changed release',()=>{
  const {plan,b,decision,deadline,publicKey,sign}=fixture();
  const intake={action:'open-submissions' as const,decision,candidate:'sha256:'+'e'.repeat(64),policy:1,
    build:'e'.repeat(64),once:'v'.repeat(24),expires:deadline};
  const proof=sign(decisionMessage(plan,b.lease,intake,deadline));
  const change=decisionMessage(plan,b.lease,decision,deadline);
  assert.throws(()=>oneProof(publicKey,change,deadline)(proof));
  assert.throws(()=>oneProof(publicKey,change,deadline)(sign(decisionMessage(plan,b.lease,
    {...decision,release:{...decision.release,generation:2}},deadline))));
  assert.doesNotThrow(()=>oneProof(publicKey,change,deadline)(sign(change)));
});
test('bearer credentials cannot start enrollment or revoke even alongside a cookie',async()=>{
  const {scope,b,fingerprint}=fixture(),origin='https://owner.invalid';
  const pool={} as Pool;
  const signer=testOwnerSigner({scope,origin,identity:pool,writer:pool,secret:'s'.repeat(64),operatorFingerprint:fingerprint});
  const headers=new Headers({origin,authorization:'Bearer synthetic',cookie:'synthetic=one'});
  await assert.rejects(signer.challenge(headers,b.spki),/approval unavailable/);
  await assert.rejects(signer.revoke(headers,b.lease),/approval unavailable/);
  await assert.rejects(signer.challenge(new Headers({origin:'https://other.invalid'}),b.spki),/approval unavailable/);
});

import {checkHistory,resumeReview,resumeStage} from '../src/test-owner-resume.ts';
import {startResumed} from '../src/test-owner-https.ts';
import {inspectionFingerprint} from '../../../tools/plugin-sdk/paired-off.mts';
const native={origin:'https://127.0.0.1:47813',callback:'http://127.0.0.1/callback',clientId:'wiblet-test-desktop'};
function prior(){
  const old=fixture(),fresh=fixture(),d=old.decision;
  const b={...fresh.b,installation:old.b.installation},deadline=Date.now()+40000;
  const retained={plan:old.plan,anchor:{inventory:1,fingerprint:inspectionFingerprint(old.plan.review),
    ask:'a'.repeat(86),answer:'b'.repeat(86)},stamp:{scope:d.scope,revision:2,active:{pin:d.pin,release:d.release,receipt:d.receipt}}};
  const original=matchPlan(old.b,old.plan);
  const command=decisionMessage(old.plan,old.b.lease,d,old.deadline);
  const row={lease:old.b.lease,plan:old.sign(original),decision:command.toString(),proof:old.sign(command)};
  return {old,fresh,b,retained,row,deadline};
}
test('historical switch is evidence only, fresh lease signs one exact resume',t=>{
  const {old,fresh,b,retained,row}=prior();
  t.mock.timers.enable({apis:['Date'],now:Date.now()+121000});
  assert.throws(()=>matchPlan(old.b,old.plan));
  const deadline=Date.now()+40000;
  const review=resumeReview(b,retained,native,deadline);
  checkHistory(review,row);
  assert.throws(()=>oneProof(fresh.publicKey,review.message,deadline)(row.plan));
  const take=oneProof(fresh.publicKey,review.message,deadline),proof=fresh.sign(review.message);
  take(proof);
  assert.throws(()=>take(proof));
  const other=resumeReview(b,retained,{...native,clientId:'different'},deadline);
  assert.throws(()=>oneProof(fresh.publicKey,other.message,deadline)(proof));
});
test('resume rejects changed scope, key reuse, receipt, release, systems and history substitution',()=>{
  const {b,retained,row,deadline}=prior();
  const read=()=>resumeReview(b,retained,native,deadline);
  checkHistory(read(),row);
  for(const edit of [{actor:'stranger'},{site:'other'},{spki:retained.plan.review.ownerSpki},{expires:Date.now()}])
    assert.throws(()=>resumeReview({...b,...edit},retained,native,deadline));
  assert.throws(()=>resumeReview(b,retained,{...native,origin:'https://example.org'},deadline));
  for(const change of [(r:typeof retained)=>r.plan.systems.test=r.plan.systems.production,
    (r:typeof retained)=>r.plan.review.bridge='other',(r:typeof retained)=>r.stamp.active.receipt.proof='0'.repeat(64),
    (r:typeof retained)=>r.stamp.revision++,(r:typeof retained)=>r.stamp.active.release.bundle='0'.repeat(64)]){
    const copy=structuredClone(retained);change(copy);
    assert.throws(()=>checkHistory(resumeReview(b,copy,native,deadline),row));
  }
  assert.throws(()=>checkHistory(read(),{...row,lease:randomUUID()}));
  assert.throws(()=>checkHistory(read(),{...row,proof:row.plan}));
});
test('withdrawal prevents stage access and serialized approval cannot start a listener',async()=>{
  const {b,retained,deadline}=prior();
  const review=resumeReview(b,retained,native,deadline);
  const stage=resumeStage(review,{folder:'unopened',keeper:{}} as Parameters<typeof resumeStage>[1],AbortSignal.abort(),async()=>assert.fail());
  await assert.rejects(stage.verify(),{name:'AbortError'});
  await assert.rejects(startResumed({review},{} as never,{} as never),/approval unavailable/);
});

import {decisionSlot} from '../src/test-owner-signer.ts';
test('close, replacement and terminal withdrawal require separate exact owner decisions',()=>{
  const {plan,b,decision,deadline,publicKey,sign}=fixture();
  const {release,...copy}=decision;
  const installed={...copy,action:'install-off' as const,revision:0};
  const intake={action:'open-submissions' as const,first:'1'.repeat(64),decision,candidate:'sha256:'+'e'.repeat(64),
    policy:1,build:'e'.repeat(64),once:'v'.repeat(24),expires:deadline};
  const close={...intake,action:'close-submissions' as const};
  const withdraw={...copy,action:'withdraw' as const};
  assert.equal(decisionSlot(installed,intake,close),'close-submissions');
  assert.equal(decisionSlot(installed,intake,withdraw),'withdraw');
  const opened=sign(decisionMessage(plan,b.lease,intake,deadline));
  for(const action of [close,withdraw]){
    const bytes=decisionMessage(plan,b.lease,action,deadline);
    assert.throws(()=>oneProof(publicKey,bytes,deadline)(opened));
    assert.doesNotThrow(()=>oneProof(publicKey,bytes,deadline)(sign(bytes)));
  }
  for(const changed of [{first:'2'.repeat(64)},{expires:deadline+1},{build:'f'.repeat(64)}])
    assert.throws(()=>decisionSlot(installed,intake,{...close,...changed}));
  assert.throws(()=>decisionSlot(installed,close,decision));
  const newDecision={...decision,release:{generation:2,bundle:'3'.repeat(64)}};
  const retry={...intake,first:'2'.repeat(64),decision:newDecision,candidate:'sha256:'+'f'.repeat(64),
    replaces:{generation:release.generation,first:intake.first}};
  assert.throws(()=>decisionSlot(installed,intake,retry));
  assert.throws(()=>decisionSlot(installed,close,{...retry,decision}));
  assert.throws(()=>decisionSlot(installed,close,{...retry,replaces:{generation:1,first:'wrong'}}));
  assert.equal(decisionSlot(installed,close,retry),'retry-open');
  assert.equal(decisionSlot(installed,retry,newDecision),'retry-switch');
  const stop={...retry,action:'close-submissions' as const};
  assert.equal(decisionSlot(installed,retry,stop),'retry-close');
  assert.throws(()=>decisionSlot(installed,stop,retry));
});
