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
